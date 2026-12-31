import { defineBackend } from "@aws-amplify/backend";
import { auth } from "./auth/resource";
import { useOwnAccountEmailSender } from "./custom/account-email";
import {
  allowBedrockFallback,
  allowReadingReceipts,
  allowSendingEmail,
} from "./custom/permissions";
import { createUsageTable } from "./custom/usage-limits";
import { data } from "./data/resource";
import { draftClaim } from "./functions/draft-claim/resource";
import { extractReceipt } from "./functions/extract-receipt/resource";
import { sendReminderEmail } from "./functions/send-reminder-email/resource";
import { sendReminders } from "./functions/send-reminders/resource";
import { bedrockFallbackEnabled } from "./functions/shared/ai-environment";
import { reminderSender } from "./functions/shared/email-environment";
import { storage } from "./storage/resource";

const backend = defineBackend({
  auth,
  data,
  storage,
  extractReceipt,
  draftClaim,
  sendReminders,
  sendReminderEmail,
});

const aiFunctions = [backend.extractReceipt, backend.draftClaim];
const emailFunctions = [backend.sendReminders, backend.sendReminderEmail];

// Sign-in. Amplify lets visitors without an account get AWS credentials unless
// this is off. ReturnVault stores data for signed-in people only.
const { userPool, cfnResources: authResources } = backend.auth.resources;
authResources.cfnIdentityPool.allowUnauthenticatedIdentities = false;

const accountEmailSender = process.env.AUTH_FROM_EMAIL?.trim();
if (accountEmailSender) useOwnAccountEmailSender(authResources.cfnUserPool, accountEmailSender);

// Daily limits. A function can add to a counter, and nothing else.
const usageTable = createUsageTable(backend.createStack("usage-limits"));
for (const fn of [...aiFunctions, ...emailFunctions]) {
  usageTable.grant(fn.resources.lambda, "dynamodb:UpdateItem");
  fn.addEnvironment("USAGE_TABLE_NAME", usageTable.tableName);
}

// AI. The Bedrock permission exists only while the Bedrock backup is on.
if (bedrockFallbackEnabled) {
  for (const fn of aiFunctions) allowBedrockFallback(fn.resources.lambda);
}

// Optional: caps how many copies of the AI functions run at once. Off by default
// because new AWS accounts often allow only 10 in total, and reserving any of
// those makes the publish fail.
const aiConcurrency = Number(process.env.AI_RESERVED_CONCURRENCY);
if (Number.isInteger(aiConcurrency) && aiConcurrency > 0) {
  for (const fn of aiFunctions) {
    fn.resources.cfnResources.cfnFunction.reservedConcurrentExecutions = aiConcurrency;
  }
}

// Receipt reader. The two ids let it check that a photo belongs to the person who
// asks.
const { bucket } = backend.storage.resources;
allowReadingReceipts(backend.extractReceipt.resources.lambda, bucket);
backend.extractReceipt.addEnvironment("RECEIPT_VAULT_BUCKET_NAME", bucket.bucketName);
backend.extractReceipt.addEnvironment("AUTH_USER_POOL_ID", userPool.userPoolId);
backend.extractReceipt.addEnvironment("AUTH_IDENTITY_POOL_ID", authResources.cfnIdentityPool.ref);

// Reminder emails. The address always comes from the person's account. The
// permission to send exists only while a sender is set.
for (const fn of emailFunctions) {
  userPool.grant(fn.resources.lambda, "cognito-idp:AdminGetUser");
  fn.addEnvironment("USER_POOL_ID", userPool.userPoolId);
  if (reminderSender) allowSendingEmail(fn.resources.lambda);
}

// The scheduled run works on three tables, with only the actions it uses.
const { TrackedItem, ReminderPreference, ReminderLog } = backend.data.resources.tables;
const reminderRun = backend.sendReminders.resources.lambda;
TrackedItem.grant(reminderRun, "dynamodb:Scan", "dynamodb:UpdateItem");
ReminderPreference.grant(reminderRun, "dynamodb:Scan");
ReminderLog.grant(reminderRun, "dynamodb:PutItem", "dynamodb:DeleteItem");
backend.sendReminders.addEnvironment("TRACKED_ITEM_TABLE_NAME", TrackedItem.tableName);
backend.sendReminders.addEnvironment("REMINDER_PREF_TABLE_NAME", ReminderPreference.tableName);
backend.sendReminders.addEnvironment("REMINDER_LOG_TABLE_NAME", ReminderLog.tableName);
