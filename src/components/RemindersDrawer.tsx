"use client";

import { useEffect, useState } from "react";
import { Bell, CheckCircle2, Loader2, Mail, Send, X } from "lucide-react";
import { formatCurrency, formatShortDate } from "@/lib/dates";
import { EMAIL_REMINDERS_ON } from "@/lib/email-reminders";
import { buildReminderPreview } from "@/lib/reminder-preview";
import type {
  ReminderLogEntry,
  ReminderPreference,
  UpcomingReminder,
} from "@/lib/types";

interface RemindersDrawerProps {
  open: boolean;
  isCloud: boolean;
  reminders: UpcomingReminder[];
  prefs: ReminderPreference;
  logs: ReminderLogEntry[];
  onClose: () => void;
  onUpdatePrefs: (
    next:
      | ReminderPreference
      | ((prev: ReminderPreference) => ReminderPreference)
  ) => void;
  onDismissReminder: (reminderId: string) => void;
  onLogSent: (entry: ReminderLogEntry) => void;
}

const LEAD_DAY_OPTIONS = [14, 7, 3, 1];

export function RemindersDrawer({
  open,
  isCloud,
  reminders,
  prefs,
  logs,
  onClose,
  onUpdatePrefs,
  onDismissReminder,
  onLogSent,
}: RemindersDrawerProps) {
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const toggleLeadDay = (day: number) => {
    onUpdatePrefs((prev) => {
      const exists = prev.leadDays.includes(day);
      const nextLeadDays = exists
        ? prev.leadDays.filter((d) => d !== day)
        : [...prev.leadDays, day].sort((a, b) => b - a);
      return { ...prev, leadDays: nextLeadDays };
    });
  };

  const handleSend = async (reminder: UpcomingReminder) => {
    setSendingId(reminder.id);
    setErrorMsg("");
    try {
      let json: ReminderLogEntry;
      if (isCloud) {
        const { invokeAmplifySendReminder } = await import("@/lib/data-adapter");
        json = await invokeAmplifySendReminder({
          kind: reminder.kind,
          itemId: reminder.item.id,
          itemName: reminder.item.itemName,
          storeName: reminder.item.storeName,
          price: reminder.item.price * Math.max(1, reminder.item.quantity),
          returnDeadline: reminder.deadlineDate,
          daysLeft: reminder.daysLeft,
          orderNumber: reminder.item.orderNumber,
        });
      } else {
        json = buildReminderPreview(reminder, prefs.email);
      }
      onLogSent(json);
      setExpandedLogId(json.id);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not send reminder."
      );
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div
      className="drawer-backdrop fixed inset-0 z-50 flex justify-end bg-[#12191C]/40"
      data-open={open}
      aria-hidden={!open}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Return deadline reminders"
        data-open={open}
        className="drawer-panel flex h-full w-full max-w-xl flex-col border-l border-[#E2E5E0] bg-white"
      >
        <div className="flex items-center justify-between border-b border-[#E2E5E0] px-6 py-4">
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#12191C]">
              Deadline reminders
            </h2>
            <p className="mt-0.5 text-[13px] text-[#5E6B73]">
              {EMAIL_REMINDERS_ON
                ? "Alerts here, plus an email around 8 AM US Eastern time on the days you choose."
                : "Alerts show in the app on the days you choose."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reminders drawer"
            className="btn-interactive btn-ghost-hover flex h-9 w-9 items-center justify-center rounded text-[#5E6B73]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 divide-y divide-[#E2E5E0] overflow-y-auto">
          {/* Active reminders queue */}
          <section className="px-6 py-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#12191C]">
                Upcoming deadlines ({reminders.length})
              </h3>
              {prefs.dismissedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => onUpdatePrefs({ ...prefs, dismissedIds: [] })}
                  className="btn-interactive btn-ghost-hover rounded px-2 py-1 text-[13px] font-medium text-[#0F766E]"
                >
                  Restore dismissed
                </button>
              )}
            </div>

            {errorMsg && (
              <p className="mt-2 text-[13px] font-medium text-[#BE123C]">
                {errorMsg}
              </p>
            )}

            {reminders.length === 0 ? (
              <div className="mt-4 flex items-center gap-3 rounded border border-[#E2E5E0] bg-[#F5F6F4] p-4 text-[14px] text-[#47545C]">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#0F766E]" />
                <span>
                  No return or warranty deadlines fall inside your current reminder window.
                </span>
              </div>
            ) : (
              <div className="mt-3 divide-y divide-[#E2E5E0] rounded border border-[#E2E5E0]">
                {reminders.map((rem) => {
                  const isSending = sendingId === rem.id;
                  const urgencyColor =
                    rem.urgency === "critical"
                      ? "var(--status-critical-fg)"
                      : rem.urgency === "urgent"
                        ? "var(--status-urgent-fg)"
                        : "var(--accent-primary)";
                  return (
                    <div key={rem.id} className="space-y-2.5 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold text-[#12191C]">
                            {rem.item.itemName}
                          </p>
                          <p className="mt-0.5 text-[13px] text-[#5E6B73] tabular">
                            {rem.item.storeName} ·{" "}
                            {formatCurrency(
                              rem.item.price * Math.max(1, rem.item.quantity)
                            )}{" "}
                            · Due {formatShortDate(rem.deadlineDate)}
                          </p>
                        </div>
                        <span
                          className="shrink-0 text-[13px] font-semibold tabular"
                          style={{ color: urgencyColor }}
                        >
                          {rem.daysLeft === 0
                            ? "Today"
                            : rem.daysLeft === 1
                              ? "1 day left"
                              : `${rem.daysLeft} days left`}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {EMAIL_REMINDERS_ON && (
                          <button
                            type="button"
                            onClick={() => void handleSend(rem)}
                            disabled={isSending || (isCloud && !prefs.emailEnabled)}
                            className="btn-interactive btn-secondary-hover inline-flex items-center gap-1.5 rounded border border-[#E2E5E0] bg-white px-3 py-1.5 text-[13px] font-medium text-[#12191C] disabled:opacity-45"
                          >
                            {isSending ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F766E]" />
                            ) : (
                              <Send className="h-3.5 w-3.5 text-[#0F766E]" />
                            )}
                            {isCloud ? "Email me this now" : "Preview the email"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDismissReminder(rem.id)}
                          className="btn-interactive btn-ghost-hover rounded px-2.5 py-1.5 text-[13px] font-medium text-[#5E6B73]"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Preferences */}
          <section className="space-y-4 px-6 py-5">
            <h3 className="text-[15px] font-semibold text-[#12191C]">
              Notification settings
            </h3>

            {EMAIL_REMINDERS_ON && (
              <div>
                <label
                  htmlFor="reminder-recipient"
                  className="mb-1 block text-[13px] font-medium text-[#47545C]"
                >
                  Emails go to
                </label>
                <input
                  id="reminder-recipient"
                  type="email"
                  value={prefs.email}
                  readOnly={isCloud}
                  onChange={(e) =>
                    onUpdatePrefs({ ...prefs, email: e.target.value })
                  }
                  placeholder="you@example.com"
                  className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
                />
                <p className="mt-1 text-[13px] text-[#5E6B73]">
                  {isCloud
                    ? "Reminders always go to the email you sign in with."
                    : "The demo never sends email. Create an account to get real reminders."}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {EMAIL_REMINDERS_ON && (
                <label className="flex cursor-pointer items-center justify-between rounded border border-[#E2E5E0] px-3.5 py-2.5 text-[14px]">
                  <span className="inline-flex items-center gap-2 font-medium text-[#12191C]">
                    <Mail className="h-4 w-4 text-[#0F766E]" />
                    Email reminders
                  </span>
                  <input
                    type="checkbox"
                    checked={prefs.emailEnabled}
                    onChange={(e) =>
                      onUpdatePrefs({ ...prefs, emailEnabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#0F766E]"
                  />
                </label>
              )}

              <label className="flex cursor-pointer items-center justify-between rounded border border-[#E2E5E0] px-3.5 py-2.5 text-[14px]">
                <span className="inline-flex items-center gap-2 font-medium text-[#12191C]">
                  <Bell className="h-4 w-4 text-[#0F766E]" />
                  In-app alerts
                </span>
                <input
                  type="checkbox"
                  checked={prefs.inAppEnabled}
                  onChange={(e) =>
                    onUpdatePrefs({ ...prefs, inAppEnabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#0F766E]"
                />
              </label>
            </div>

            <div>
              <p className="mb-2 text-[13px] font-medium text-[#47545C]">
                Remind me before return deadline
              </p>
              <div className="grid grid-cols-4 rounded bg-[#ECEEEB] p-1">
                {LEAD_DAY_OPTIONS.map((day) => {
                  const active = prefs.leadDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleLeadDay(day)}
                      className={`btn-interactive rounded py-1.5 text-[13px] font-medium tabular ${
                        active
                          ? "bg-white text-[#0F766E] ring-1 ring-[#0F766E]"
                          : "text-[#5E6B73]"
                      }`}
                    >
                      {day}d before
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Delivery log: emails only */}
          {EMAIL_REMINDERS_ON && (
            <section className="px-6 py-5">
              <h3 className="text-[15px] font-semibold text-[#12191C]">
                Reminder history ({logs.length})
              </h3>
              {logs.length === 0 ? (
                <p className="mt-2 text-[13px] text-[#5E6B73]">
                  {isCloud
                    ? "Emails you receive are listed here."
                    : "Choose Preview the email on a deadline above to see what it says."}
                </p>
              ) : (
                <div className="mt-3 divide-y divide-[#E2E5E0] rounded border border-[#E2E5E0]">
                  {logs.map((entry) => {
                    const expanded = expandedLogId === entry.id;
                    return (
                      <div key={entry.id} className="p-3.5 text-[13px]">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-[#12191C]">
                              {entry.subject}
                            </p>
                            <p className="mt-0.5 text-[#5E6B73] tabular">
                              To: {entry.recipient} ·{" "}
                              {entry.status === "SENT"
                                ? "Sent"
                                : "Preview, not sent"}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLogId(expanded ? null : entry.id)
                            }
                            className="btn-interactive btn-ghost-hover shrink-0 rounded px-2 py-1 font-medium text-[#0F766E]"
                          >
                            {expanded ? "Hide" : "Preview"}
                          </button>
                        </div>
                        {expanded && (
                          <pre className="mt-2.5 overflow-x-auto whitespace-pre-wrap rounded border border-[#E2E5E0] bg-[#F5F6F4] p-3 font-sans text-[13px] leading-relaxed text-[#12191C]">
                            {entry.bodyPreview}
                          </pre>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
