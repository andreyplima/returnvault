/**
 * Reminder rules shared by the web app and the send-reminders Lambda, so the
 * in-app list and the emails always agree. No browser or AWS imports here.
 */

export const REMINDER_TIME_ZONE = "America/New_York";

/** Calendar date (YYYY-MM-DD) in US Eastern time. */
export function easternDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: REMINDER_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * The reminder step that applies today: the smallest chosen lead day that is
 * still at or above the days left. With leads 7, 3, 1 and 5 days left the
 * 7-day reminder is due. Because it stays due until the next step starts, a
 * missed run is caught up by the next one instead of being lost.
 */
export function dueLeadDay(daysLeft: number, leadDays: number[]): number | null {
  if (daysLeft < 0) return null;
  const reached = leadDays.filter((lead) => lead >= daysLeft);
  return reached.length ? Math.min(...reached) : null;
}

/** Days after purchase for registration reminders when no deadline is saved. */
export const REGISTRATION_STEPS = [3, 10, 17, 24];

/** 1 to 4 while that reminder is due, otherwise null. */
export function dueRegistrationStep(daysSincePurchase: number): number | null {
  if (daysSincePurchase < 3 || daysSincePurchase > 30) return null;
  return Math.floor((daysSincePurchase - 3) / 7) + 1;
}

/**
 * Remind when the user marked registration as needed, saved a registration
 * deadline, or the item has a registration page to go to. "No" always wins.
 */
export function wantsRegistrationReminder(item: {
  needed?: string | null;
  status?: string | null;
  deadline?: string | null;
  url?: string | null;
}): boolean {
  if ((item.status || "not_started") !== "not_started") return false;
  if (item.needed === "no") return false;
  return item.needed === "yes" || Boolean(item.deadline) || Boolean(item.url);
}
