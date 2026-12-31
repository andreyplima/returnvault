import { defineFunction } from "@aws-amplify/backend";
import { REMINDER_TIME_ZONE } from "../../../src/lib/reminder-rules";

/**
 * Amazon SES reminder function. Runs at 8 AM US Eastern time, and again at noon
 * to catch up on anything the first run missed. A reminder is sent once.
 * Grouped into the "data" stack (`resourceGroupName: "data"`) to avoid
 * CDK circular stack dependencies between AppSync resolvers and DynamoDB tables.
 */
export const sendReminders = defineFunction({
  name: "send-reminders",
  entry: "./handler.ts",
  resourceGroupName: "data",
  schedule: [
    { cron: "0 8 * * ?", timezone: REMINDER_TIME_ZONE },
    { cron: "0 12 * * ?", timezone: REMINDER_TIME_ZONE },
  ],
  timeoutSeconds: 300,
  memoryMB: 256,
  environment: {
    // No sender means email reminders are paused.
    SES_FROM_EMAIL: process.env.SES_FROM_EMAIL ?? "",
    APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? "https://main.dp6mtxk8pyqsq.amplifyapp.com",
  },
});
