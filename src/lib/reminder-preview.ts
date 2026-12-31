import { formatCurrency, formatShortDate } from "./dates";
import type { ReminderLogEntry, UpcomingReminder } from "./types";

/** Shows what a reminder email says. Used by the demo, which sends nothing. */
export function buildReminderPreview(
  reminder: UpcomingReminder,
  recipient: string
): ReminderLogEntry {
  const { item, kind, daysLeft, deadlineDate } = reminder;
  const days = daysLeft === 1 ? "1 day" : `${daysLeft} days`;
  const copy = {
    return: {
      headline: daysLeft <= 0 ? "Return window closes today" : `${days} left to return`,
      dateLabel: "Return deadline",
      closing: "Your saved receipt and return letter are ready in ReturnVault.",
    },
    warranty: {
      headline: daysLeft <= 0 ? "Warranty ends today" : `Warranty ends in ${days}`,
      dateLabel: "Warranty end date",
      closing: "Your saved receipt and warranty letter are ready in ReturnVault.",
    },
    registration: {
      headline: daysLeft <= 0 ? "Warranty registration reminder" : `${days} left to register`,
      dateLabel: daysLeft <= 0 ? "Reminder date" : "Registration deadline",
      closing: "Open ReturnVault to copy your purchase details into the brand's form.",
    },
  }[kind];
  const now = new Date();
  return {
    id: `preview-${now.getTime()}`,
    itemId: item.id,
    itemName: item.itemName,
    storeName: item.storeName,
    channel: "EMAIL_SES",
    recipient,
    subject: `ReturnVault reminder: ${copy.headline} (${item.itemName})`,
    bodyPreview: [
      copy.headline,
      "",
      `Item: ${item.itemName}`,
      `Store: ${item.storeName}`,
      `Purchase value: ${formatCurrency(item.price * Math.max(1, item.quantity))}`,
      ...(item.orderNumber ? [`Order #: ${item.orderNumber}`] : []),
      `${copy.dateLabel}: ${formatShortDate(deadlineDate)}`,
      "",
      copy.closing,
    ].join("\n"),
    sentAt: now.toISOString(),
    status: "PREVIEW",
  };
}
