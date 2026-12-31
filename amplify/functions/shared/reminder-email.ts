import {
  AdminGetUserCommand,
  type CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import { SendEmailCommand, type SESClient } from "@aws-sdk/client-ses";
import { settings } from "./settings";

export type ReminderKind = "return" | "warranty" | "registration";

export interface ReminderEmail {
  subject: string;
  textBody: string;
}

interface ReminderDetails {
  kind: ReminderKind;
  itemName: string;
  storeName: string;
  price: number;
  deadlineDate: string;
  daysLeft: number;
  orderNumber?: string | null;
  appUrl: string;
}

const WORDING: Record<
  ReminderKind,
  {
    title: string;
    dateLabel: string;
    today: string;
    daysLeft: (days: string) => string;
    nextStep: string;
  }
> = {
  return: {
    title: "Return deadline reminder from ReturnVault",
    dateLabel: "Return deadline",
    today: "Return window closes today",
    daysLeft: (days) => `${days} left to return`,
    nextStep: "Open ReturnVault to review your purchase details or draft a return request:",
  },
  warranty: {
    title: "Warranty expiration reminder from ReturnVault",
    dateLabel: "Warranty end date",
    today: "Warranty coverage ends today",
    daysLeft: (days) => `Warranty expires in ${days}`,
    nextStep: "Open ReturnVault to review your purchase details or draft a warranty inquiry:",
  },
  registration: {
    title: "Warranty registration reminder from ReturnVault",
    dateLabel: "Registration deadline",
    today: "Warranty registration reminder",
    daysLeft: (days) => `${days} left to register warranty`,
    nextStep:
      "Some brands require or recommend registration. Open ReturnVault, use Register warranty to copy your purchase details, and mark it registered when done:",
  },
};

export function buildReminderEmailText(details: ReminderDetails): ReminderEmail {
  const { kind, itemName, storeName, deadlineDate, daysLeft, orderNumber, appUrl } = details;
  const words = WORDING[kind];
  const price = `$${details.price.toFixed(2)}`;
  const urgency =
    daysLeft <= 0 ? words.today : words.daysLeft(daysLeft === 1 ? "1 day" : `${daysLeft} days`);
  // A registration reminder with no saved deadline carries the day it was sent.
  const dateLabel = kind === "registration" && daysLeft <= 0 ? "Reminder date" : words.dateLabel;
  return {
    subject: `[ReturnVault] ${urgency}: ${itemName} (${price})`,
    textBody: [
      words.title,
      "",
      `Item: ${itemName}`,
      `Store: ${storeName}`,
      `Purchase value: ${price}`,
      ...(orderNumber ? [`Order #: ${orderNumber}`] : []),
      `${dateLabel}: ${deadlineDate} (${urgency})`,
      "",
      words.nextStep,
      appUrl,
    ].join("\n"),
  };
}

/** Sends one plain-text email and returns its message id. */
export async function sendReminder(
  ses: Pick<SESClient, "send">,
  to: string,
  { subject, textBody }: ReminderEmail
): Promise<string | undefined> {
  const { MessageId } = await ses.send(
    new SendEmailCommand({
      Source: settings.emailSender(),
      Destination: { ToAddresses: [to] },
      Message: {
        Subject: { Data: subject, Charset: "UTF-8" },
        Body: { Text: { Data: textBody, Charset: "UTF-8" } },
      },
    })
  );
  return MessageId;
}

/**
 * The confirmed email address on the person's account, or null. Reminders never
 * go to an address typed in the app, so nobody can send them to someone else.
 */
export async function findVerifiedEmail(
  cognito: Pick<CognitoIdentityProviderClient, "send">,
  username: string
): Promise<string | null> {
  const userPoolId = settings.userPoolId();
  if (!userPoolId || !username) return null;
  try {
    const { UserAttributes = [] } = await cognito.send(
      new AdminGetUserCommand({ UserPoolId: userPoolId, Username: username })
    );
    const read = (name: string) => UserAttributes.find((a) => a.Name === name)?.Value?.trim();
    const email = read("email") ?? "";
    return read("email_verified") === "true" && email.includes("@") ? email : null;
  } catch {
    return null;
  }
}
