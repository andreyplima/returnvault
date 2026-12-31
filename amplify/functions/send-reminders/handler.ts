import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { SESClient } from "@aws-sdk/client-ses";
import { easternDate } from "../../../src/lib/reminder-rules";
import { buildReminderEmailText, findVerifiedEmail, sendReminder } from "../shared/reminder-email";
import { AWS_REGION, settings } from "../shared/settings";
import { countUsage } from "../shared/usage";
import { findDueReminders } from "./due-reminders";
import {
  claimReminder,
  defaultChoices,
  readActiveItems,
  readChoices,
  releaseReminder,
  saveMarkers,
  type Database,
} from "./reminder-tables";

export { buildReminderEmailText };

interface Clients {
  ses: Pick<SESClient, "send">;
  cognito: Pick<CognitoIdentityProviderClient, "send">;
  ddb: Database;
}

const defaultClients: Clients = {
  ses: new SESClient({ region: AWS_REGION }),
  cognito: new CognitoIdentityProviderClient({ region: AWS_REGION }),
  ddb: new DynamoDBClient({ region: AWS_REGION }),
};

/** Checks every active item and emails its owner about anything due today. */
export async function runReminderHandler(
  event: { referenceDate?: string },
  clients: Partial<Clients> = {}
) {
  const { ses, cognito, ddb } = { ...defaultClients, ...clients };
  if (!settings.emailSender()) return { mode: "scheduled_sweep", sentCount: 0, status: "paused" };
  if (!settings.itemTable() || !settings.preferenceTable() || !settings.reminderLogTable()) {
    throw new Error("The reminder run needs the item, preference and log table names.");
  }

  const today = event.referenceDate ?? easternDate();
  const choices = await readChoices(ddb);
  const fallback = defaultChoices();
  const addresses = new Map<string, string | null>();
  let sentCount = 0;

  for (const item of await readActiveItems(ddb)) {
    const { ownerId } = item;
    const wanted = choices.get(ownerId) ?? fallback;
    if (!wanted.emailEnabled) continue;
    const due = findDueReminders(item, wanted, today);
    if (!due.length) continue;

    if (!addresses.has(ownerId)) addresses.set(ownerId, await findVerifiedEmail(cognito, ownerId));
    const recipient = addresses.get(ownerId);
    if (!recipient) continue;

    const markers = [...item.sentMarkers];
    for (const { kind, deadline, daysLeft, marker } of due) {
      const email = buildReminderEmailText({
        kind,
        itemName: item.itemName,
        storeName: item.storeName,
        price: item.totalPrice,
        deadlineDate: deadline,
        daysLeft,
        orderNumber: item.orderNumber,
        appUrl: settings.appUrl(),
      });
      if (!(await claimReminder(ddb, item, marker, recipient, email))) continue;
      try {
        await countUsage(ownerId, "reminder", ddb);
        await sendReminder(ses, recipient, email);
      } catch (err) {
        // One failed email must not stop everyone else's reminders.
        await releaseReminder(ddb, item, marker);
        console.error("Reminder not sent for item", item.id, err);
        continue;
      }
      sentCount += 1;
      markers.push(marker);
      await saveMarkers(ddb, item, markers);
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

export const handler = async () => runReminderHandler({});
