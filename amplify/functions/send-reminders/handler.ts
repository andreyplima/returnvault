import {
  AdminGetUserCommand,
  CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  DeleteItemCommand,
  DynamoDBClient,
  PutItemCommand,
  ScanCommand,
  UpdateItemCommand,
  type AttributeValue,
} from "@aws-sdk/client-dynamodb";
import { SESClient, SendEmailCommand } from "@aws-sdk/client-ses";
import {
  dueLeadDay,
  dueRegistrationStep,
  easternDate,
  wantsRegistrationReminder,
} from "../../../src/lib/reminder-rules";
import { countUsage } from "../shared/usage";

export interface SendReminderArguments {
  kind?: "return" | "warranty" | "registration" | string | null;
  itemName: string;
  storeName: string;
  price: number;
  returnDeadline: string;
  daysLeft: number;
  orderNumber?: string | null;
}

export interface AppSyncOrScheduleEvent {
  arguments?: SendReminderArguments;
  identity?: {
    sub?: string;
    username?: string;
    claims?: Record<string, string | boolean | undefined>;
  };
  source?: string;
  referenceDate?: string;
}

interface ReminderClients {
  ses?: Pick<SESClient, "send">;
  ddb?: Pick<DynamoDBClient, "send">;
  cognito?: Pick<CognitoIdentityProviderClient, "send">;
}

const defaultSes = new SESClient({
  region: process.env.AWS_REGION ?? "us-east-1",
});
const defaultDdb = new DynamoDBClient({
  region: process.env.AWS_REGION ?? "us-east-1",
});
const defaultCognito = new CognitoIdentityProviderClient({
  region: process.env.AWS_REGION ?? "us-east-1",
});

function parseLeadDaysCsv(csv: string | undefined): number[] {
  if (csv !== undefined) {
    if (!csv.trim()) return [];
    return csv
      .split(",")
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isInteger(n) && n >= 0);
  }
  const fallback = process.env.REMINDER_DEFAULT_LEAD_DAYS ?? "7,3,1";
  return fallback
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0);
}

function diffUtcDays(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const start = Date.UTC(fy, (fm || 1) - 1, fd || 1);
  const end = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.round((end - start) / 86_400_000);
}

/** One line, bounded length: these values come from the caller. */
function clean(value: unknown, max: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/**
 * Earlier versions recorded the day a reminder was sent instead of its step.
 * This finds the step for such a record, so nobody gets the same one twice.
 */
function sentOnLegacyDate(
  markers: string[],
  prefix: string,
  isSameStep: (sentOn: string) => boolean
): boolean {
  return markers.some((m) => {
    if (!m.startsWith(prefix)) return false;
    const sentOn = m.slice(prefix.length);
    return /^\d{4}-\d{2}-\d{2}$/.test(sentOn) && isSameStep(sentOn);
  });
}

export function buildReminderEmailText(params: {
  kind: "return" | "warranty" | "registration";
  itemName: string;
  storeName: string;
  price: number;
  deadlineDate: string;
  daysLeft: number;
  orderNumber?: string | null;
  appUrl: string;
}): { subject: string; textBody: string } {
  const isWarranty = params.kind === "warranty";
  const isRegistration = params.kind === "registration";
  const urgencyLabel = isRegistration
    ? params.daysLeft <= 0
      ? "Warranty registration reminder"
      : params.daysLeft === 1
        ? "1 day left to register warranty"
        : `${params.daysLeft} days left to register warranty`
    : isWarranty
    ? params.daysLeft <= 0
      ? "Warranty coverage ends today"
      : params.daysLeft === 1
        ? "Warranty expires in 1 day"
        : `Warranty expires in ${params.daysLeft} days`
    : params.daysLeft <= 0
      ? "Return window closes today"
      : params.daysLeft === 1
        ? "1 day left to return"
        : `${params.daysLeft} days left to return`;

  const subject = `[ReturnVault] ${urgencyLabel}: ${params.itemName} ($${params.price.toFixed(2)})`;
  const textBody = [
    isRegistration
      ? "Warranty registration reminder from ReturnVault"
      : isWarranty
        ? "Warranty expiration reminder from ReturnVault"
        : "Return deadline reminder from ReturnVault",
    "",
    `Item: ${params.itemName}`,
    `Store: ${params.storeName}`,
    `Purchase value: $${params.price.toFixed(2)}`,
    params.orderNumber ? `Order #: ${params.orderNumber}` : null,
    isRegistration && params.daysLeft <= 0
      ? `Reminder date: ${params.deadlineDate} (${urgencyLabel})`
      : `${isRegistration ? "Registration deadline" : isWarranty ? "Warranty end date" : "Return deadline"}: ${params.deadlineDate} (${urgencyLabel})`,
    "",
    isRegistration
      ? "Some brands require or recommend registration. Open ReturnVault, use Register warranty to copy your purchase details, and mark it registered when done:"
      : isWarranty
        ? "Open ReturnVault to review your purchase details or draft a warranty inquiry:"
        : "Open ReturnVault to review your purchase details or draft a return request:",
    params.appUrl,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  return { subject, textBody };
}

function readStr(attr: AttributeValue | undefined): string {
  return attr?.S ?? "";
}

function readNum(attr: AttributeValue | undefined, fallback = 0): number {
  return attr?.N !== undefined ? Number(attr.N) : fallback;
}

function readStrList(attr: AttributeValue | undefined): string[] {
  if (attr?.L) return attr.L.map((entry) => entry.S ?? "").filter(Boolean);
  if (attr?.SS) return attr.SS.filter(Boolean);
  return [];
}

async function scanAllItems(
  ddb: Pick<DynamoDBClient, "send">,
  tableName: string,
  extra: Omit<ConstructorParameters<typeof ScanCommand>[0], "TableName" | "ExclusiveStartKey"> = {}
): Promise<Record<string, AttributeValue>[]> {
  const rows: Record<string, AttributeValue>[] = [];
  let startKey: Record<string, AttributeValue> | undefined;
  do {
    const page = await ddb.send(
      new ScanCommand({
        TableName: tableName,
        ...extra,
        ...(startKey ? { ExclusiveStartKey: startKey } : {}),
      })
    );
    if (page.Items) rows.push(...page.Items);
    startKey = page.LastEvaluatedKey;
  } while (startKey);
  return rows;
}

async function resolveVerifiedCognitoEmail(
  cognito: Pick<CognitoIdentityProviderClient, "send">,
  userPoolId: string,
  usernameOrSub: string,
  cache: Map<string, string | null>
): Promise<string | null> {
  const cleanKey = usernameOrSub.split("::")[0]?.trim() || "";
  if (!userPoolId || !cleanKey) return null;
  if (cache.has(cleanKey)) return cache.get(cleanKey) ?? null;

  try {
    const res = await cognito.send(
      new AdminGetUserCommand({
        UserPoolId: userPoolId,
        Username: cleanKey,
      })
    );
    const attrs = new Map(
      (res.UserAttributes ?? []).map((a) => [a.Name ?? "", a.Value ?? ""])
    );
    const email = (attrs.get("email") ?? "").trim();
    const verified = attrs.get("email_verified") === "true";
    const resolved = verified && email.includes("@") ? email : null;
    cache.set(cleanKey, resolved);
    return resolved;
  } catch {
    cache.set(cleanKey, null);
    return null;
  }
}

export async function runReminderHandler(
  event: AppSyncOrScheduleEvent,
  clients: ReminderClients = {}
) {
  const ses = clients.ses ?? defaultSes;
  const ddb = clients.ddb ?? defaultDdb;
  const cognito = clients.cognito ?? defaultCognito;
  const fromEmail = process.env.SES_FROM_EMAIL?.trim() ?? "";
  if (!fromEmail) {
    if (event.arguments) {
      throw new Error("Email reminders are off. Reminders in the app still work.");
    }
    return { mode: "scheduled_sweep", sentCount: 0, status: "paused" };
  }
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const userPoolId = process.env.USER_POOL_ID ?? "";
  const verifiedCache = new Map<string, string | null>();

  // 1. Authenticated on-demand AppSync mutation: resolve verified email directly from Cognito User Pool
  if (event.arguments) {
    const callerKey =
      event.identity?.username?.trim() || event.identity?.sub?.trim() || "";
    const claimVerified =
      event.identity?.claims?.email_verified === true ||
      event.identity?.claims?.email_verified === "true";
    const claimEmail =
      typeof event.identity?.claims?.email === "string"
        ? event.identity.claims.email.trim()
        : "";

    const verifiedOwnerEmail =
      (claimVerified && claimEmail.includes("@") ? claimEmail : null) ??
      (await resolveVerifiedCognitoEmail(
        cognito,
        userPoolId,
        callerKey,
        verifiedCache
      ));

    if (!verifiedOwnerEmail) {
      throw new Error(
        "Sign in with a verified email address to send reminders."
      );
    }

    const kind: "return" | "warranty" | "registration" =
      event.arguments.kind === "warranty"
        ? "warranty"
        : event.arguments.kind === "registration"
          ? "registration"
          : "return";
    const { subject, textBody } = buildReminderEmailText({
      kind,
      itemName: clean(event.arguments.itemName, 150),
      storeName: clean(event.arguments.storeName, 100),
      price: event.arguments.price,
      deadlineDate: clean(event.arguments.returnDeadline, 10),
      daysLeft: event.arguments.daysLeft,
      orderNumber: clean(event.arguments.orderNumber, 60) || null,
      appUrl,
    });
    await countUsage(event.identity?.sub, "email", ddb);

    const result = await ses.send(
      new SendEmailCommand({
        Source: fromEmail,
        Destination: { ToAddresses: [verifiedOwnerEmail] },
        Message: {
          Subject: { Data: subject, Charset: "UTF-8" },
          Body: { Text: { Data: textBody, Charset: "UTF-8" } },
        },
      })
    );

    return {
      messageId: result.MessageId ?? "sent",
      recipient: verifiedOwnerEmail,
      subject,
      bodyPreview: textBody,
      sentAt: new Date().toISOString(),
      channel: "EMAIL_SES",
      status: "SENT",
    };
  }

  // 2. Scheduled EventBridge sweep (8 AM and noon US Eastern) with full pagination, verified Cognito email lookup,
  //    default lead-day fallback for owners without custom ReminderPreference rows,
  //    and atomic pre-send conditional deduplication so retries never double-send.
  const itemTable = process.env.TRACKED_ITEM_TABLE_NAME ?? "";
  const prefTable = process.env.REMINDER_PREF_TABLE_NAME ?? "";
  const logTable = process.env.REMINDER_LOG_TABLE_NAME ?? "";
  const today = event.referenceDate ?? easternDate();

  if (!itemTable || !prefTable) {
    throw new Error(
      "Scheduled reminder sweep requires TRACKED_ITEM_TABLE_NAME and REMINDER_PREF_TABLE_NAME."
    );
  }

  const prefRows = await scanAllItems(ddb, prefTable);
  const prefsByOwner = new Map<
    string,
    { emailEnabled: boolean; leadDays: number[]; warrantyDays: number }
  >();
  for (const row of prefRows) {
    const ownerKey = readStr(row.owner).split("::")[0] ?? "";
    if (!ownerKey) continue;
    prefsByOwner.set(ownerKey, {
      emailEnabled: row.emailEnabled?.BOOL !== false,
      leadDays: parseLeadDaysCsv(
        row.leadDaysCsv?.S !== undefined ? row.leadDaysCsv.S : undefined
      ),
      warrantyDays: readNum(row.warrantyNoticeDays, 30),
    });
  }

  const defaultLeadDays = parseLeadDaysCsv(undefined);
  const itemRows = await scanAllItems(ddb, itemTable, {
    FilterExpression: "#st = :active",
    ExpressionAttributeNames: { "#st": "status" },
    ExpressionAttributeValues: { ":active": { S: "ACTIVE" } },
  });

  let sentCount = 0;
  for (const row of itemRows) {
    const itemId = readStr(row.id);
    const rawOwner = readStr(row.owner);
    const ownerSub = rawOwner.split("::")[0] ?? "";
    if (!itemId || !ownerSub) continue;

    const pref = prefsByOwner.get(ownerSub) ?? {
      emailEnabled: true,
      leadDays: defaultLeadDays,
      warrantyDays: 30,
    };
    if (!pref.emailEnabled) continue;

    // Never trust user-editable preference email strings — verify directly against Cognito User Pool!
    const verifiedEmail = await resolveVerifiedCognitoEmail(
      cognito,
      userPoolId,
      ownerSub,
      verifiedCache
    );
    if (!verifiedEmail) continue;

    const itemName = readStr(row.itemName);
    const storeName = readStr(row.storeName);
    const orderNumber = readStr(row.orderNumber);
    const price = readNum(row.price, 0) * Math.max(1, readNum(row.quantity, 1));
    const returnDeadline = readStr(row.returnDeadline);
    const warrantyEndDate = readStr(row.warrantyEndDate);
    const sentMarkers = readStrList(row.reminderSentDates);

    const candidates: {
      kind: "return" | "warranty" | "registration";
      deadline: string;
      daysLeft: number;
      marker: string;
    }[] = [];
    const addDeadline = (
      kind: "return" | "warranty" | "registration",
      deadline: string,
      leads: number[]
    ) => {
      const daysLeft = diffUtcDays(today, deadline);
      const lead = dueLeadDay(daysLeft, leads);
      if (lead === null) return;
      const prefix = `${kind}:${deadline}:`;
      if (
        sentOnLegacyDate(
          sentMarkers,
          prefix,
          (sentOn) => dueLeadDay(diffUtcDays(sentOn, deadline), leads) === lead
        )
      ) {
        return;
      }
      candidates.push({ kind, deadline, daysLeft, marker: `${prefix}lead${lead}` });
    };
    if (returnDeadline) addDeadline("return", returnDeadline, pref.leadDays);
    if (warrantyEndDate && pref.warrantyDays > 0) {
      const leads = [pref.warrantyDays, 7, 1].filter((d) => d <= pref.warrantyDays);
      addDeadline("warranty", warrantyEndDate, leads);
    }

    const registrationDeadline = readStr(row.registrationDeadline);
    const purchaseDate = readStr(row.purchaseDate);
    if (
      wantsRegistrationReminder({
        needed: readStr(row.registrationNeeded),
        status: readStr(row.registrationStatus),
        deadline: registrationDeadline,
        url: readStr(row.registrationUrl),
      })
    ) {
      if (registrationDeadline) {
        addDeadline("registration", registrationDeadline, pref.leadDays);
      } else if (purchaseDate) {
        // No deadline saved: 3 days after purchase, then weekly, up to 4 times.
        const step = dueRegistrationStep(diffUtcDays(purchaseDate, today));
        const marker = `registration:nodl:${step}`;
        if (step !== null && !sentOnLegacyDate(sentMarkers, marker + ":", () => true)) {
          candidates.push({ kind: "registration", deadline: today, daysLeft: 0, marker });
        }
      }
    }

    const currentMarkers = [...sentMarkers];
    for (const cand of candidates) {
      if (currentMarkers.includes(cand.marker)) continue;
      const lockId = `${itemId}:${cand.marker}`;
      const { subject, textBody } = buildReminderEmailText({
        kind: cand.kind,
        itemName,
        storeName,
        price,
        deadlineDate: cand.deadline,
        daysLeft: cand.daysLeft,
        orderNumber,
        appUrl,
      });

      // Atomic idempotency claim BEFORE sending SES email so retries cannot double-send
      if (logTable) {
        const nowIso = new Date().toISOString();
        try {
          await ddb.send(
            new PutItemCommand({
              TableName: logTable,
              ConditionExpression: "attribute_not_exists(id)",
              Item: {
                id: { S: lockId },
                owner: { S: rawOwner },
                itemId: { S: itemId },
                itemName: { S: itemName },
                storeName: { S: storeName },
                channel: { S: "EMAIL_SES" },
                recipient: { S: verifiedEmail },
                subject: { S: subject },
                bodyPreview: { S: textBody },
                sentAt: { S: nowIso },
                createdAt: { S: nowIso },
                updatedAt: { S: nowIso },
                status: { S: "SENT" },
              },
            })
          );
        } catch (err) {
          if (
            err &&
            typeof err === "object" &&
            "name" in err &&
            err.name === "ConditionalCheckFailedException"
          ) {
            continue;
          }
          // One failed write must not stop everyone else's reminders. The noon
          // run tries this one again.
          console.error("Reminder log write failed for item", itemId, err);
          continue;
        }
      }

      try {
        await countUsage(ownerSub, "reminder", ddb);
        await ses.send(
          new SendEmailCommand({
            Source: fromEmail,
            Destination: { ToAddresses: [verifiedEmail] },
            Message: {
              Subject: { Data: subject, Charset: "UTF-8" },
              Body: { Text: { Data: textBody, Charset: "UTF-8" } },
            },
          })
        );
      } catch (sesErr) {
        if (logTable) {
          await ddb
            .send(
              new DeleteItemCommand({
                TableName: logTable,
                Key: { id: { S: lockId } },
              })
            )
            .catch(() => {});
        }
        // One failed email must not stop everyone else's reminders.
        console.error("Reminder not sent for item", itemId, sesErr);
        continue;
      }

      currentMarkers.push(cand.marker);
      sentCount += 1;
      await ddb
        .send(
          new UpdateItemCommand({
            TableName: itemTable,
            Key: { id: { S: itemId } },
            UpdateExpression: "SET reminderSentDates = :dates",
            // Do not bring back an item its owner deleted during this run.
            ConditionExpression: "attribute_exists(id)",
            ExpressionAttributeValues: {
              ":dates": { L: currentMarkers.map((m) => ({ S: m })) },
            },
          })
        )
        .catch((err: unknown) => {
          // The log entry above already prevents a second email.
          console.error("Could not mark reminder on item", itemId, err);
        });
    }
  }

  return {
    mode: "scheduled_sweep",
    checkedAt: new Date().toISOString(),
    referenceDate: today,
    sentCount,
    status: "ok",
  };
}

export const handler = async (event: AppSyncOrScheduleEvent) =>
  runReminderHandler(event);
