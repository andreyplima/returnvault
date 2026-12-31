import { defineFunction } from "@aws-amplify/backend";
import { emailEnvironment } from "../shared/email-environment";

/**
 * Sends one reminder to the person who asks for it. Separate from the scheduled
 * run, so the function that people can call has no access to the data tables.
 */
export const sendReminderEmail = defineFunction({
  name: "send-reminder-email",
  entry: "./handler.ts",
  runtime: 22,
  timeoutSeconds: 30,
  memoryMB: 256,
  environment: emailEnvironment,
});
