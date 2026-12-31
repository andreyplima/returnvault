import {
  dueLeadDay,
  dueRegistrationStep,
  wantsRegistrationReminder,
} from "../../../src/lib/reminder-rules";
import type { ReminderKind } from "../shared/reminder-email";

/**
 * Decides which reminders one item needs today. No AWS calls here: the rules
 * come from src/lib/reminder-rules.ts, which the app's own reminder list uses.
 */

export interface ReminderChoices {
  emailEnabled: boolean;
  leadDays: number[];
  warrantyDays: number;
}

export interface SavedItem {
  id: string;
  /** As stored on the record, and the person's id taken from it. */
  owner: string;
  ownerId: string;
  itemName: string;
  storeName: string;
  orderNumber: string;
  totalPrice: number;
  purchaseDate: string;
  returnDeadline: string;
  warrantyEndDate: string;
  registrationNeeded: string;
  registrationStatus: string;
  registrationDeadline: string;
  registrationUrl: string;
  /** One marker for every reminder step already sent. */
  sentMarkers: string[];
}

export interface DueReminder {
  kind: ReminderKind;
  deadline: string;
  daysLeft: number;
  marker: string;
}

export function parseLeadDays(csv: string): number[] {
  return csv
    .split(",")
    .filter((part) => part.trim())
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 0);
}

function daysBetween(from: string, to: string): number {
  const day = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, (m || 1) - 1, d || 1);
  };
  return Math.round((day(to) - day(from)) / 86_400_000);
}

/**
 * The first version recorded the day a reminder was sent instead of its step.
 * This finds the step for such a record, so nobody gets the same one twice.
 */
function sentByFirstVersion(
  markers: string[],
  prefix: string,
  isSameStep: (sentOn: string) => boolean
): boolean {
  return markers
    .filter((m) => m.startsWith(prefix))
    .map((m) => m.slice(prefix.length))
    .some((sentOn) => /^\d{4}-\d{2}-\d{2}$/.test(sentOn) && isSameStep(sentOn));
}

function dueBefore(
  kind: ReminderKind,
  deadline: string,
  leadDays: number[],
  item: SavedItem,
  today: string
): DueReminder[] {
  if (!deadline) return [];
  const daysLeft = daysBetween(today, deadline);
  const lead = dueLeadDay(daysLeft, leadDays);
  if (lead === null) return [];
  const prefix = `${kind}:${deadline}:`;
  const sameStep = (sentOn: string) => dueLeadDay(daysBetween(sentOn, deadline), leadDays) === lead;
  if (sentByFirstVersion(item.sentMarkers, prefix, sameStep)) return [];
  return [{ kind, deadline, daysLeft, marker: `${prefix}lead${lead}` }];
}

function dueRegistration(item: SavedItem, leadDays: number[], today: string): DueReminder[] {
  const wanted = wantsRegistrationReminder({
    needed: item.registrationNeeded,
    status: item.registrationStatus,
    deadline: item.registrationDeadline,
    url: item.registrationUrl,
  });
  if (!wanted) return [];
  if (item.registrationDeadline) {
    return dueBefore("registration", item.registrationDeadline, leadDays, item, today);
  }
  // No deadline saved: 3 days after purchase, then weekly, up to 4 times.
  if (!item.purchaseDate) return [];
  const step = dueRegistrationStep(daysBetween(item.purchaseDate, today));
  const marker = `registration:nodl:${step}`;
  if (step === null || sentByFirstVersion(item.sentMarkers, `${marker}:`, () => true)) return [];
  return [{ kind: "registration", deadline: today, daysLeft: 0, marker }];
}

export function findDueReminders(
  item: SavedItem,
  { leadDays, warrantyDays }: ReminderChoices,
  today: string
): DueReminder[] {
  const warrantyLeads = [warrantyDays, 7, 1].filter((d) => warrantyDays > 0 && d <= warrantyDays);
  return [
    ...dueBefore("return", item.returnDeadline, leadDays, item, today),
    ...dueBefore("warranty", item.warrantyEndDate, warrantyLeads, item, today),
    ...dueRegistration(item, leadDays, today),
  ].filter(({ marker }) => !item.sentMarkers.includes(marker));
}
