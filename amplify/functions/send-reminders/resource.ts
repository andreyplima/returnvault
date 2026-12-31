import { defineFunction } from "@aws-amplify/backend";
import { emailEnvironment } from "../shared/email-environment";

// The same zone as REMINDER_TIME_ZONE in src/lib/reminder-rules.ts. It is
// written out because this file runs while the backend is being published, where
// code from src/ can't be imported on every Node version.
const timezone = "America/New_York";

/**
 * Checks every saved item at 8 AM, and again at noon to catch up on anything
 * the first run missed. It runs on a schedule only: nobody can call it from the
 * app. It lives in the data stack because it works on the data tables.
 */
export const sendReminders = defineFunction({
  name: "send-reminders",
  entry: "./handler.ts",
  runtime: 22,
  resourceGroupName: "data",
  schedule: [
    { cron: "0 8 * * ?", timezone },
    { cron: "0 12 * * ?", timezone },
  ],
  timeoutSeconds: 300,
  memoryMB: 256,
  environment: emailEnvironment,
});
