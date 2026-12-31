import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import type { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { SESClient } from "@aws-sdk/client-ses";
import type { Schema } from "../../data/resource";
import {
  buildReminderEmailText,
  findVerifiedEmail,
  sendReminder,
  type ReminderKind,
} from "../shared/reminder-email";
import { AWS_REGION, settings } from "../shared/settings";
import { countUsage } from "../shared/usage";

export interface SendReminderEvent {
  arguments: Schema["sendReminderEmail"]["args"];
  identity?: {
    sub?: string;
    username?: string;
    claims?: Record<string, string | boolean | undefined>;
  } | null;
}

interface Clients {
  ses: Pick<SESClient, "send">;
  cognito: Pick<CognitoIdentityProviderClient, "send">;
  ddb?: Pick<DynamoDBClient, "send">;
}

const defaultClients: Clients = {
  ses: new SESClient({ region: AWS_REGION }),
  cognito: new CognitoIdentityProviderClient({ region: AWS_REGION }),
};

/** One line and a limited length, because the caller chooses these values. */
function oneLine(value: unknown, max: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function readKind(kind: unknown): ReminderKind {
  return kind === "warranty" || kind === "registration" ? kind : "return";
}

/** The address in the sign-in token, when Cognito says it is confirmed. */
function emailFromToken(identity: SendReminderEvent["identity"]): string | null {
  const { email, email_verified: verified } = identity?.claims ?? {};
  const confirmed = verified === true || verified === "true";
  return confirmed && typeof email === "string" && email.includes("@") ? email.trim() : null;
}

/** Emails the signed-in person, at their own confirmed address only. */
export async function sendRequestedReminder(
  { arguments: args, identity }: SendReminderEvent,
  clients: Partial<Clients> = {}
) {
  const { ses, cognito, ddb } = { ...defaultClients, ...clients };
  if (!settings.emailSender()) {
    throw new Error("Email reminders are off. Reminders in the app still work.");
  }
  const username = identity?.username?.trim() || identity?.sub?.trim() || "";
  const recipient = emailFromToken(identity) ?? (await findVerifiedEmail(cognito, username));
  if (!recipient) throw new Error("Sign in with a verified email address to send reminders.");

  const email = buildReminderEmailText({
    kind: readKind(args.kind),
    itemName: oneLine(args.itemName, 150),
    storeName: oneLine(args.storeName, 100),
    price: args.price,
    deadlineDate: oneLine(args.returnDeadline, 10),
    daysLeft: args.daysLeft,
    orderNumber: oneLine(args.orderNumber, 60),
    appUrl: settings.appUrl(),
  });
  await countUsage(identity?.sub, "email", ddb);
  const messageId = await sendReminder(ses, recipient, email);
  return {
    messageId: messageId ?? "sent",
    recipient,
    subject: email.subject,
    bodyPreview: email.textBody,
    sentAt: new Date().toISOString(),
    channel: "EMAIL_SES",
    status: "SENT",
  };
}

/** Answers the sendReminderEmail mutation. */
export const handler = async (event: SendReminderEvent) => sendRequestedReminder(event);
