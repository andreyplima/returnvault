import { defineBackend } from "@aws-amplify/backend";
import { Effect, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { auth } from "./auth/resource";
import { data } from "./data/resource";
import { storage } from "./storage/resource";
import { extractReceipt } from "./functions/extract-receipt/resource";
import { draftClaim } from "./functions/draft-claim/resource";
import { sendReminders } from "./functions/send-reminders/resource";

const backend = defineBackend({
  auth,
  data,
  storage,
  extractReceipt,
  draftClaim,
  sendReminders,
});

const bedrockPolicy = new PolicyStatement({
  effect: Effect.ALLOW,
  actions: ["bedrock:InvokeModel"],
  resources: [
    "arn:aws:bedrock:*::foundation-model/amazon.nova-*",
    "arn:aws:bedrock:*::foundation-model/anthropic.claude-*",
    "arn:aws:bedrock:*:*:inference-profile/us.amazon.nova-*",
    "arn:aws:bedrock:*:*:inference-profile/us.anthropic.claude-*",
  ],
});

backend.extractReceipt.resources.lambda.addToRolePolicy(bedrockPolicy);
backend.draftClaim.resources.lambda.addToRolePolicy(bedrockPolicy);

const receiptBucket = backend.storage.resources.bucket;
backend.extractReceipt.addEnvironment("RECEIPT_VAULT_BUCKET_NAME", receiptBucket.bucketName);
backend.extractReceipt.addEnvironment(
  "AUTH_USER_POOL_ID",
  backend.auth.resources.userPool.userPoolId
);
backend.extractReceipt.addEnvironment(
  "AUTH_IDENTITY_POOL_ID",
  backend.auth.resources.cfnResources.cfnIdentityPool.ref
);
backend.extractReceipt.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    effect: Effect.ALLOW,
    actions: ["s3:GetObject"],
    resources: [
      receiptBucket.arnForObjects("receipts/*"),
      receiptBucket.arnForObjects("extraction-temp/*"),
    ],
  })
);
backend.extractReceipt.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    effect: Effect.ALLOW,
    actions: ["s3:PutObject", "s3:DeleteObject"],
    resources: [receiptBucket.arnForObjects("extraction-temp/*")],
  })
);

backend.extractReceipt.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    effect: Effect.ALLOW,
    actions: ["s3:GetObject", "s3:PutObject"],
    resources: [receiptBucket.arnForObjects("registration-url-cache/*")],
  })
);

const trackedItemTable = backend.data.resources.tables["TrackedItem"];
const reminderPrefTable = backend.data.resources.tables["ReminderPreference"];
const reminderLogTable = backend.data.resources.tables["ReminderLog"];

if (trackedItemTable) {
  trackedItemTable.grantReadWriteData(backend.sendReminders.resources.lambda);
  backend.sendReminders.addEnvironment(
    "TRACKED_ITEM_TABLE_NAME",
    trackedItemTable.tableName
  );
}
if (reminderPrefTable) {
  reminderPrefTable.grantReadData(backend.sendReminders.resources.lambda);
  backend.sendReminders.addEnvironment(
    "REMINDER_PREF_TABLE_NAME",
    reminderPrefTable.tableName
  );
}
if (reminderLogTable) {
  reminderLogTable.grantReadWriteData(backend.sendReminders.resources.lambda);
  backend.sendReminders.addEnvironment(
    "REMINDER_LOG_TABLE_NAME",
    reminderLogTable.tableName
  );
}

backend.sendReminders.addEnvironment(
  "USER_POOL_ID",
  backend.auth.resources.userPool.userPoolId
);
backend.sendReminders.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    effect: Effect.ALLOW,
    actions: ["cognito-idp:AdminGetUser"],
    resources: [backend.auth.resources.userPool.userPoolArn],
  })
);

backend.sendReminders.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    effect: Effect.ALLOW,
    actions: ["ses:SendEmail", "ses:SendRawEmail"],
    resources: ["*"],
  })
);
