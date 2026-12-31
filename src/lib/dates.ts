import type {
  DashboardMetrics,
  FilterTab,
  ReminderPreference,
  TrackedItem,
  UpcomingReminder,
} from "./types";
import { getRegistrationInfo, getRegistrationReminderHit } from "./registration";

const MS_PER_DAY = 86_400_000;

export function todayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseUtcDate(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

function formatUtcIso(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(isoDate: string, days: number): string {
  const dt = parseUtcDate(isoDate);
  dt.setUTCDate(dt.getUTCDate() + Math.round(days));
  return formatUtcIso(dt);
}

export function addMonths(isoDate: string, months: number): string | null {
  if (months <= 0) return null;
  const dt = parseUtcDate(isoDate);
  const originalDay = dt.getUTCDate();
  dt.setUTCDate(1);
  dt.setUTCMonth(dt.getUTCMonth() + Math.round(months));
  const lastDay = new Date(
    Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)
  ).getUTCDate();
  dt.setUTCDate(Math.min(originalDay, lastDay));
  return formatUtcIso(dt);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = parseUtcDate(fromIso).getTime();
  const to = parseUtcDate(toIso).getTime();
  return Math.round((to - from) / MS_PER_DAY);
}

export interface ReturnCountdownInfo {
  isOpen: boolean;
  daysLeft: number;
  totalDays: number;
  percentRemaining: number;
  urgency: "critical" | "urgent" | "safe" | "closed";
  label: string;
}

export function getReturnCountdown(
  item: TrackedItem,
  referenceDate: string = todayIso()
): ReturnCountdownInfo {
  if (item.status === "RETURNED") {
    return {
      isOpen: false,
      daysLeft: 0,
      totalDays: item.returnWindowDays,
      percentRemaining: 0,
      urgency: "closed",
      label: "Returned",
    };
  }
  if (item.status === "KEPT") {
    return {
      isOpen: false,
      daysLeft: 0,
      totalDays: item.returnWindowDays,
      percentRemaining: 0,
      urgency: "closed",
      label: "Marked kept",
    };
  }
  if (item.status === "CLAIMED") {
    return {
      isOpen: false,
      daysLeft: 0,
      totalDays: item.returnWindowDays,
      percentRemaining: 0,
      urgency: "closed",
      label: "Warranty claimed",
    };
  }

  const daysLeft = daysBetween(referenceDate, item.returnDeadline);
  const totalDays = Math.max(1, item.returnWindowDays);

  if (daysLeft < 0) {
    return {
      isOpen: false,
      daysLeft,
      totalDays,
      percentRemaining: 0,
      urgency: "closed",
      label: "Return window closed",
    };
  }

  const percentRemaining = Math.max(
    4,
    Math.min(100, Math.round((Math.max(daysLeft, 0.5) / totalDays) * 100))
  );

  let urgency: ReturnCountdownInfo["urgency"] = "safe";
  if (daysLeft <= 3) urgency = "critical";
  else if (daysLeft <= 7) urgency = "urgent";

  const label =
    daysLeft === 0
      ? "Closes today"
      : daysLeft === 1
        ? "1 day left"
        : `${daysLeft} days left`;

  return {
    isOpen: true,
    daysLeft,
    totalDays,
    percentRemaining,
    urgency,
    label,
  };
}

export interface WarrantyStatusInfo {
  active: boolean;
  daysLeft: number;
  endDate: string | null;
  label: string;
  detail: string;
}

export function getWarrantyStatus(
  item: TrackedItem,
  referenceDate: string = todayIso()
): WarrantyStatusInfo {
  if (!item.warrantyEndDate || item.warrantyMonths <= 0) {
    return {
      active: false,
      daysLeft: 0,
      endDate: null,
      label: "No warranty",
      detail: "None recorded",
    };
  }

  if (item.status === "RETURNED") {
    return {
      active: false,
      daysLeft: 0,
      endDate: item.warrantyEndDate,
      label: "Returned",
      detail: `Ended (${formatShortDate(item.warrantyEndDate)})`,
    };
  }

  const daysLeft = daysBetween(referenceDate, item.warrantyEndDate);
  if (daysLeft < 0) {
    return {
      active: false,
      daysLeft,
      endDate: item.warrantyEndDate,
      label: "Expired",
      detail: `Ended ${formatShortDate(item.warrantyEndDate)}`,
    };
  }

  const monthsLeft = Math.max(1, Math.round(daysLeft / 30.4));
  const detail =
    daysLeft <= 45
      ? `${daysLeft}d left`
      : monthsLeft >= 12
        ? `${(monthsLeft / 12).toFixed(1).replace(/\.0$/, "")} yr left`
        : `${monthsLeft} mo left`;

  return {
    active: true,
    daysLeft,
    endDate: item.warrantyEndDate,
    label: formatShortDate(item.warrantyEndDate),
    detail,
  };
}

export function computeMetrics(
  items: TrackedItem[],
  referenceDate: string = todayIso()
): DashboardMetrics {
  let totalReturnableAmount = 0;
  let returnableCount = 0;
  let closingSoonCount = 0;
  let closingSoonAmount = 0;
  let activeWarrantyCount = 0;
  let activeWarrantyValue = 0;
  let vaultedReceiptsCount = 0;

  const seenReceipts = new Set<string>();

  for (const item of items) {
    const lineTotal = roundCents(item.price * Math.max(1, item.quantity));
    const countdown = getReturnCountdown(item, referenceDate);
    const warranty = getWarrantyStatus(item, referenceDate);

    if (countdown.isOpen) {
      totalReturnableAmount = roundCents(totalReturnableAmount + lineTotal);
      returnableCount += 1;

      if (countdown.daysLeft <= 7) {
        closingSoonCount += 1;
        closingSoonAmount = roundCents(closingSoonAmount + lineTotal);
      }
    }

    if (warranty.active) {
      activeWarrantyCount += 1;
      activeWarrantyValue = roundCents(activeWarrantyValue + lineTotal);
    }

    if (item.receiptImageUrl) {
      seenReceipts.add(item.receiptImageUrl);
    }
  }

  vaultedReceiptsCount = seenReceipts.size;

  return {
    totalReturnableAmount,
    returnableCount,
    closingSoonCount,
    closingSoonAmount,
    activeWarrantyCount,
    activeWarrantyValue,
    vaultedReceiptsCount,
  };
}

export function filterItems(
  items: TrackedItem[],
  tab: FilterTab,
  query: string,
  referenceDate: string = todayIso()
): TrackedItem[] {
  const q = query.trim().toLowerCase();

  return items
    .filter((item) => {
      if (q) {
        const hay =
          `${item.storeName} ${item.itemName} ${item.category} ${item.orderNumber} ${item.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      const countdown = getReturnCountdown(item, referenceDate);
      const warranty = getWarrantyStatus(item, referenceDate);

      switch (tab) {
        case "returnable":
          return countdown.isOpen;
        case "urgent":
          return countdown.isOpen && countdown.daysLeft <= 7;
        case "warranty":
          return warranty.active;
        case "register":
          return getRegistrationInfo(item, referenceDate).pending;
        case "closed":
          return !countdown.isOpen;
        case "all":
        default:
          return true;
      }
    })
    .sort((a, b) => {
      const ca = getReturnCountdown(a, referenceDate);
      const cb = getReturnCountdown(b, referenceDate);
      if (ca.isOpen && !cb.isOpen) return -1;
      if (!ca.isOpen && cb.isOpen) return 1;
      if (ca.isOpen && cb.isOpen) return ca.daysLeft - cb.daysLeft;
      return b.purchaseDate.localeCompare(a.purchaseDate);
    });
}

const STANDARD_LEAD_BUCKETS: { day: number; min: number; max: number }[] = [
  { day: 1, min: 0, max: 1 },
  { day: 3, min: 2, max: 3 },
  { day: 7, min: 4, max: 7 },
  { day: 14, min: 8, max: 14 },
];

export function matchesSelectedLeadDays(
  daysLeft: number,
  leadDays: number[]
): boolean {
  if (daysLeft < 0 || leadDays.length === 0) return false;
  for (const selected of leadDays) {
    const bucket = STANDARD_LEAD_BUCKETS.find((b) => b.day === selected);
    if (bucket) {
      if (daysLeft >= bucket.min && daysLeft <= bucket.max) return true;
    } else if (daysLeft === selected) {
      return true;
    }
  }
  return false;
}

export function getUpcomingReminders(
  items: TrackedItem[],
  prefs: ReminderPreference,
  referenceDate: string = todayIso()
): UpcomingReminder[] {
  const reminders: UpcomingReminder[] = [];

  for (const item of items) {
    const countdown = getReturnCountdown(item, referenceDate);
    if (
      countdown.isOpen &&
      matchesSelectedLeadDays(countdown.daysLeft, prefs.leadDays)
    ) {
      const itemValue = item.price * Math.max(1, item.quantity);
      const id = `return:${item.id}:${item.returnDeadline}`;
      if (!prefs.dismissedIds.includes(id)) {
        reminders.push({
          id,
          item,
          kind: "return",
          daysLeft: countdown.daysLeft,
          deadlineDate: item.returnDeadline,
          urgency: countdown.daysLeft <= 3 ? "critical" : "urgent",
          summary:
            countdown.daysLeft === 0
              ? `Return window for ${item.itemName} closes today (${formatCurrency(itemValue)}).`
              : `${countdown.daysLeft} ${countdown.daysLeft === 1 ? "day" : "days"} left to return ${item.itemName} to ${item.storeName} (${formatCurrency(itemValue)}).`,
        });
      }
    }

    const warranty = getWarrantyStatus(item, referenceDate);
    if (
      warranty.active &&
      warranty.endDate &&
      warranty.daysLeft <= prefs.warrantyNoticeDays
    ) {
      const id = `warranty:${item.id}:${warranty.endDate}`;
      if (!prefs.dismissedIds.includes(id)) {
        reminders.push({
          id,
          item,
          kind: "warranty",
          daysLeft: warranty.daysLeft,
          deadlineDate: warranty.endDate,
          urgency: "info",
          summary: `Warranty for ${item.itemName} expires in ${warranty.daysLeft} days (${formatShortDate(warranty.endDate)}).`,
        });
      }
    }
  }

  for (const item of items) {
    const hit = getRegistrationReminderHit(
      item,
      referenceDate,
      prefs.leadDays,
      matchesSelectedLeadDays
    );
    if (!hit) continue;
    const id = `registration:${item.id}:${hit.date}`;
    if (prefs.dismissedIds.includes(id)) continue;
    const info = getRegistrationInfo(item, referenceDate);
    let summary: string;
    if (hit.occurrence !== null) {
      summary = `Check whether ${item.itemName} should be registered with the brand (reminder ${hit.occurrence} of 4).`;
    } else if (hit.daysLeft === 0) {
      summary = `Registration deadline for ${item.itemName} is today (${formatShortDate(hit.date)}).`;
    } else {
      summary = `${hit.daysLeft} ${hit.daysLeft === 1 ? "day" : "days"} left to register ${item.itemName} (${formatShortDate(hit.date)}).`;
    }
    reminders.push({
      id,
      item,
      kind: "registration",
      daysLeft: info.deadline ? hit.daysLeft : 0,
      deadlineDate: hit.date,
      urgency:
        info.deadline && hit.daysLeft <= 3
          ? "critical"
          : info.deadline
            ? "urgent"
            : "info",
      summary,
    });
  }

  return reminders.sort((a, b) => a.daysLeft - b.daysLeft);
}

export function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatShortDate(isoDate: string): string {
  const dt = parseUtcDate(isoDate);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}
