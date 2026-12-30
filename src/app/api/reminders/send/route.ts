import { NextResponse } from "next/server";
import { formatCurrency, formatShortDate } from "@/lib/dates";

interface SendReminderBody {
  kind?: "return" | "warranty" | "registration";
  recipientEmail: string;
  itemId: string;
  itemName: string;
  storeName: string;
  price: number;
  returnDeadline: string;
  daysLeft: number;
  orderNumber?: string;
}

/**
 * Local sandbox SES email preview endpoint.
 * Never sends live AWS SES emails from an unauthenticated Next.js HTTP route;
 * in Amplify mode, live SES emails run exclusively through the Cognito-authenticated
 * Amplify AppSync `sendReminderEmail` mutation (restricted to the caller's verified email).
 */
export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_BACKEND_MODE === "amplify") {
    return NextResponse.json(
      {
        error:
          "Unauthenticated HTTP reminder dispatch is disabled in Amplify mode. Sign in with Cognito to invoke Amplify Data sendReminderEmail.",
      },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as SendReminderBody;

    if (!body.recipientEmail || !body.recipientEmail.includes("@")) {
      return NextResponse.json(
        { error: "Enter a valid recipient email address." },
        { status: 400 }
      );
    }

    const isWarranty = body.kind === "warranty";
    const isRegistration = body.kind === "registration";
    const urgency = isRegistration
      ? body.daysLeft <= 0
        ? "Warranty registration reminder"
        : body.daysLeft === 1
          ? "1 day left to register warranty"
          : `${body.daysLeft} days left to register warranty`
      : isWarranty
      ? body.daysLeft <= 0
        ? "Warranty coverage ends today"
        : body.daysLeft === 1
          ? "Warranty expires in 1 day"
          : `Warranty expires in ${body.daysLeft} days`
      : body.daysLeft <= 0
        ? "Return window closes today"
        : body.daysLeft === 1
          ? "1 day left to return"
          : `${body.daysLeft} days left to return`;

    const subject = `ReturnVault reminder: ${urgency} (${body.itemName})`;
    const textBody = [
      isRegistration
        ? `Warranty registration reminder`
        : isWarranty
          ? `Warranty expiration reminder`
          : `Return deadline reminder`,
      ``,
      `Item: ${body.itemName}`,
      `Store: ${body.storeName}`,
      `Purchase value: ${formatCurrency(body.price)}`,
      body.orderNumber ? `Order #: ${body.orderNumber}` : null,
      isRegistration && body.daysLeft <= 0
        ? `Reminder date: ${formatShortDate(body.returnDeadline)} (${urgency})`
        : `${isRegistration ? "Registration deadline" : isWarranty ? "Warranty end date" : "Return deadline"}: ${formatShortDate(body.returnDeadline)} (${urgency})`,
      ``,
      isRegistration
        ? `Some brands require or recommend registration. Open ReturnVault, use Register warranty to copy your purchase details, and mark it registered when done.`
        : isWarranty
        ? `Your archived receipt copy and one-click warranty letter are ready in ReturnVault.`
        : `Your unfaded receipt copy and one-click return letter are ready in ReturnVault.`,
    ]
      .filter((line): line is string => line !== null)
      .join("\n");

    return NextResponse.json({
      id: `preview-${Date.now()}`,
      itemId: body.itemId,
      itemName: body.itemName,
      storeName: body.storeName,
      channel: "EMAIL_SES",
      recipient: body.recipientEmail,
      subject,
      bodyPreview: textBody,
      sentAt: new Date().toISOString(),
      status: "PREVIEW",
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to prepare reminder preview." },
      { status: 400 }
    );
  }
}
