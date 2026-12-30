import { defineFunction } from "@aws-amplify/backend";

/**
 * Amazon SES return-deadline reminder function.
 * Grouped into the "data" stack (`resourceGroupName: "data"`) to avoid
 * CDK circular stack dependencies between AppSync resolvers and DynamoDB tables.
 */
export const sendReminders = defineFunction({
  name: "send-reminders",
  entry: "./handler.ts",
  resourceGroupName: "data",
  schedule: "every day",
  timeoutSeconds: 60,
  memoryMB: 256,
  environment: {
    SES_FROM_EMAIL: process.env.SES_FROM_EMAIL ?? "reminders@example.com",
    APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  },
});
