/** Email reminders are paused while this is empty. */
export const reminderSender = process.env.SES_FROM_EMAIL?.trim() ?? "";

/** Settings for the two functions that write reminder emails. */
export const emailEnvironment = {
  SES_FROM_EMAIL: reminderSender,
  APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? "https://main.dp6mtxk8pyqsq.amplifyapp.com",
  REMINDER_DEFAULT_LEAD_DAYS: process.env.REMINDER_DEFAULT_LEAD_DAYS ?? "7,3,1",
};
