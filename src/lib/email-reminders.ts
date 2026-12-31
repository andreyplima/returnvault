/**
 * Email reminders are off unless the website is built with
 * NEXT_PUBLIC_EMAIL_REMINDERS=on. While they are off, the app neither offers nor
 * promises them. Turn this on only when the backend has a SES_FROM_EMAIL sender
 * and SES production access.
 */
export const EMAIL_REMINDERS_ON = process.env.NEXT_PUBLIC_EMAIL_REMINDERS === "on";
