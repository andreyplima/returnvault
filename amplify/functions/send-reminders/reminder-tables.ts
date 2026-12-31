import {
  DeleteItemCommand,
  PutItemCommand,
  ScanCommand,
  UpdateItemCommand,
  type AttributeValue,
  type DynamoDBClient,
  type ScanCommandInput,
} from "@aws-sdk/client-dynamodb";
import type { ReminderEmail } from "../shared/reminder-email";
import { settings } from "../shared/settings";
import { isConditionFailure } from "../shared/usage";
import { parseLeadDays, type ReminderChoices, type SavedItem } from "./due-reminders";

/** Everything the scheduled run reads from and writes to the data tables. */

export type Database = Pick<DynamoDBClient, "send">;
type Row = Record<string, AttributeValue>;

const text = (value?: AttributeValue): string => value?.S ?? "";
const number = (value: AttributeValue | undefined, fallback: number): number =>
  value?.N === undefined ? fallback : Number(value.N);
const list = (value?: AttributeValue): string[] =>
  (value?.L?.map(text) ?? value?.SS ?? []).filter(Boolean);
/** Records store the owner as "id::username". */
const ownerId = (row: Row): string => text(row.owner).split("::")[0];

async function scanAll(db: Database, input: ScanCommandInput): Promise<Row[]> {
  const rows: Row[] = [];
  let next: Row | undefined;
  do {
    const page = await db.send(new ScanCommand({ ...input, ExclusiveStartKey: next }));
    rows.push(...(page.Items ?? []));
    next = page.LastEvaluatedKey;
  } while (next);
  return rows;
}

export function defaultChoices(): ReminderChoices {
  return {
    emailEnabled: true,
    leadDays: parseLeadDays(settings.defaultLeadDays()),
    warrantyDays: 30,
  };
}

/** Saved reminder choices, by person. */
export async function readChoices(db: Database): Promise<Map<string, ReminderChoices>> {
  const rows = await scanAll(db, { TableName: settings.preferenceTable() });
  return new Map(
    rows.filter(ownerId).map((row) => [
      ownerId(row),
      {
        emailEnabled: row.emailEnabled?.BOOL !== false,
        leadDays: parseLeadDays(row.leadDaysCsv?.S ?? settings.defaultLeadDays()),
        warrantyDays: number(row.warrantyNoticeDays, 30),
      },
    ])
  );
}

export async function readActiveItems(db: Database): Promise<SavedItem[]> {
  const rows = await scanAll(db, {
    TableName: settings.itemTable(),
    FilterExpression: "#status = :active",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: { ":active": { S: "ACTIVE" } },
  });
  return rows
    .filter((row) => text(row.id) && ownerId(row))
    .map((row) => ({
      id: text(row.id),
      owner: text(row.owner),
      ownerId: ownerId(row),
      itemName: text(row.itemName),
      storeName: text(row.storeName),
      orderNumber: text(row.orderNumber),
      totalPrice: number(row.price, 0) * Math.max(1, number(row.quantity, 1)),
      purchaseDate: text(row.purchaseDate),
      returnDeadline: text(row.returnDeadline),
      warrantyEndDate: text(row.warrantyEndDate),
      registrationNeeded: text(row.registrationNeeded),
      registrationStatus: text(row.registrationStatus),
      registrationDeadline: text(row.registrationDeadline),
      registrationUrl: text(row.registrationUrl),
      sentMarkers: list(row.reminderSentDates),
    }));
}

const logId = (item: SavedItem, marker: string): string => `${item.id}:${marker}`;

/**
 * Writes the log entry before the email goes out. Its id is unique to the step,
 * so when two runs overlap only one of them gets true.
 */
export async function claimReminder(
  db: Database,
  item: SavedItem,
  marker: string,
  recipient: string,
  email: ReminderEmail
): Promise<boolean> {
  const now = new Date().toISOString();
  const entry = {
    id: logId(item, marker),
    owner: item.owner,
    itemId: item.id,
    itemName: item.itemName,
    storeName: item.storeName,
    channel: "EMAIL_SES",
    recipient,
    subject: email.subject,
    bodyPreview: email.textBody,
    sentAt: now,
    createdAt: now,
    updatedAt: now,
    status: "SENT",
  };
  try {
    await db.send(
      new PutItemCommand({
        TableName: settings.reminderLogTable(),
        ConditionExpression: "attribute_not_exists(id)",
        Item: Object.fromEntries(Object.entries(entry).map(([key, S]) => [key, { S }])),
      })
    );
    return true;
  } catch (err) {
    // The noon run tries again after any other error.
    if (!isConditionFailure(err)) {
      console.error("Reminder log write failed for item", item.id, err);
    }
    return false;
  }
}

/** Takes the log entry back when the email could not be sent. */
export async function releaseReminder(
  db: Database,
  item: SavedItem,
  marker: string
): Promise<void> {
  await db
    .send(
      new DeleteItemCommand({
        TableName: settings.reminderLogTable(),
        Key: { id: { S: logId(item, marker) } },
      })
    )
    .catch(() => {});
}

export async function saveMarkers(
  db: Database,
  item: SavedItem,
  markers: string[]
): Promise<void> {
  await db
    .send(
      new UpdateItemCommand({
        TableName: settings.itemTable(),
        Key: { id: { S: item.id } },
        UpdateExpression: "SET reminderSentDates = :dates",
        // Do not bring back an item its owner deleted during this run.
        ConditionExpression: "attribute_exists(id)",
        ExpressionAttributeValues: { ":dates": { L: markers.map((S) => ({ S })) } },
      })
    )
    .catch((err: unknown) => {
      // The log entry already prevents a second email.
      console.error("Could not mark reminder on item", item.id, err);
    });
}
