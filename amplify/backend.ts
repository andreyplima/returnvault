import { defineBackend } from "@aws-amplify/backend";
import { RemovalPolicy, Stack } from "aws-cdk-lib";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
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

// Guest access is on by default in Amplify Gen 2. ReturnVault only stores data
// and receipt images for signed-in users, so unauthenticated identities are off.
backend.auth.resources.cfnResources.cfnIdentityPool.allowUnauthenticatedIdentities = false;

// Daily usage counters. Its own stack and table, so nothing depends in a circle
// on the app data. Rows delete themselves after three days.
const usageTable = new Table(backend.createStack("usage-limits"), "UsageCounters", {
  partitionKey: { name: "pk", type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  timeToLiveAttribute: "expiresAt",
  removalPolicy: RemovalPolicy.DESTROY,
});
for (const fn of [backend.extractReceipt, backend.draftClaim, backend.sendReminders]) {
  usageTable.grant(fn.resources.lambda, "dynamodb:UpdateItem");
  fn.addEnvironment("USAGE_TABLE_NAME", usageTable.tableName);
}

// Optional: caps how many copies of the AI functions can run at once. Off by
// default because new AWS accounts often allow only 10 in total, and reserving
// any of those makes the deploy fail.
const aiConcurrency = Number(process.env.AI_RESERVED_CONCURRENCY);
if (Number.isInteger(aiConcurrency) && aiConcurrency > 0) {
  for (const fn of [backend.extractReceipt, backend.draftClaim]) {
    fn.resources.cfnResources.cfnFunction.reservedConcurrentExecutions = aiConcurrency;
  }
}

// Optional: send account codes from your own domain through Amazon SES instead of
// Cognito's shared address, which often lands in spam. Turn it on only after SES
// production access is approved: in the SES sandbox, codes would reach verified
// addresses only, so nobody new could sign up. The domain must be verified in SES.
const authFromEmail = process.env.AUTH_FROM_EMAIL?.trim();
if (authFromEmail) {
  const domain = /^[^\s@<>]+@([^\s@<>]+\.[^\s@<>]+)$/.exec(authFromEmail)?.[1];
  if (!domain) throw new Error("AUTH_FROM_EMAIL must be a plain email address.");
  const { cfnUserPool } = backend.auth.resources.cfnResources;
  cfnUserPool.emailConfiguration = {
    emailSendingAccount: "DEVELOPER",
    from: `ReturnVault <${authFromEmail}>`,
    sourceArn: Stack.of(cfnUserPool).formatArn({
      service: "ses",
      resource: "identity",
      resourceName: domain,
    }),
  };
}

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

// Limit SES to identities in this account and region. Email reminders stay
// paused while SES_FROM_EMAIL is unset.
const reminderStack = Stack.of(backend.sendReminders.resources.lambda);
backend.sendReminders.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    effect: Effect.ALLOW,
    actions: ["ses:SendEmail", "ses:SendRawEmail"],
    resources: [
      reminderStack.formatArn({
        service: "ses",
        resource: "identity",
        resourceName: "*",
      }),
    ],
  })
);
