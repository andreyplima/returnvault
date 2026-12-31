"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  Check,
  FileText,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import {
  computeMetrics,
  filterItems,
  formatCurrency,
  formatShortDate,
  getReturnCountdown,
  getUpcomingReminders,
  getWarrantyStatus,
  todayIso,
} from "@/lib/dates";
import {
  type CloudConnectionState,
  deleteAmplifyItem,
  detectCloudConnectionState,
  getBackendMode,
  hasStoredCloudSession,
  loadAmplifyCloudItems,
  loadAmplifyCloudLogs,
  loadAmplifyCloudPrefs,
  loadLocalItems,
  loadLocalLogs,
  loadLocalPrefs,
  resetDemoSamplesOnly,
  saveAmplifyCloudPrefs,
  saveItemsToAmplifyCloud,
  saveLocalItems,
  saveLocalLogs,
  saveLocalPrefs,
  updateAmplifyItemRegistration,
  updateAmplifyItemStatus,
} from "@/lib/data-adapter";
import { countPendingRegistrations, getRegistrationInfo } from "@/lib/registration";
import type { RegistrationPatch } from "./RegistrationCard";
import { buildDemoItems, DEFAULT_REMINDER_PREFS } from "@/lib/sample-data";
import type {
  FilterTab,
  ReminderLogEntry,
  ReminderPreference,
  TrackedItem,
} from "@/lib/types";
import { AddReceiptDrawer } from "./AddReceiptDrawer";
import type { AuthView } from "./AuthPanel";
import { DemoIntro } from "./DemoIntro";
import { InstallHint } from "./InstallHint";
import { ClaimLetterDrawer } from "./ClaimLetterDrawer";
import { ReceiptVaultModal } from "./ReceiptVaultModal";
import { RemindersDrawer } from "./RemindersDrawer";
import { SettingsDrawer } from "./SettingsDrawer";

interface ReturnVaultAppProps {
  initialReferenceDate: string;
}

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "returnable", label: "Returnable" },
  { id: "urgent", label: "Urgent" },
  { id: "warranty", label: "Warranty" },
  { id: "register", label: "Register warranties" },
  { id: "closed", label: "Closed" },
];

export function ReturnVaultApp({ initialReferenceDate }: ReturnVaultAppProps) {
  // Initialize with deterministic demo items so SSR and first paint match with zero CLS
  const [items, setItems] = useState<TrackedItem[]>(() =>
    buildDemoItems(initialReferenceDate)
  );
  const [prefs, setPrefs] = useState<ReminderPreference>(DEFAULT_REMINDER_PREFS);
  const [logs, setLogs] = useState<ReminderLogEntry[]>([]);
  const [customerName, setCustomerName] = useState("Jordan Demo");

  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Drawers & modals
  const [addOpen, setAddOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TrackedItem | null>(null);
  const [vaultItem, setVaultItem] = useState<TrackedItem | null>(null);
  const [claimItem, setClaimItem] = useState<TrackedItem | null>(null);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [authView, setAuthView] = useState<AuthView>("signin");
  const ledgerRef = useRef<HTMLDivElement>(null);

  const [referenceDate, setReferenceDate] = useState(initialReferenceDate);
  const [cloudState, setCloudState] = useState<CloudConnectionState>(
    getBackendMode() === "amplify" ? "signed_out" : "local"
  );
  // True while a returning user's saved session is being restored.
  const [restoring, setRestoring] = useState(false);
  const [cloudEmail, setCloudEmail] = useState("");
  const [cloudPrefId, setCloudPrefId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  // Visitors without an account use the demo: sample purchases kept in this browser.
  const isCloud = cloudState === "connected";
  const isDemo = !isCloud;
  const authSeqRef = useRef(0);
  const lastOwnerKeyRef = useRef<string>("init");
  const latestPrefsRef = useRef<ReminderPreference>(prefs);
  latestPrefsRef.current = prefs;

  const showToast = (message: string) => {
    setToastMessage(message);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === message ? null : prev));
    }, 3200);
  };

  const syncDataStore = async () => {
    const seq = ++authSeqRef.current;
    const conn = await detectCloudConnectionState();
    if (seq !== authSeqRef.current) return;

    const ownerKey = `${conn.state}:${conn.email}`;
    if (lastOwnerKeyRef.current !== "init" && lastOwnerKeyRef.current !== ownerKey) {
      // Clear ALL account-specific drawers, queries, selections, and signer name on any account/auth switch
      setEditingItem(null);
      setVaultItem(null);
      setClaimItem(null);
      setAddOpen(false);
      setRemindersOpen(false);
      setSettingsOpen(false);
      setSearchQuery("");
      setActiveTab("all");
      setCustomerName(conn.state === "connected" ? "" : "Jordan Demo");
    }
    lastOwnerKeyRef.current = ownerKey;

    setCloudState(conn.state);
    setCloudEmail(conn.email);
    if (conn.state === "connected") {
      try {
        const [cloudRows, cloudPrefRes, cloudLogRows] = await Promise.all([
          loadAmplifyCloudItems(),
          loadAmplifyCloudPrefs(conn.email),
          loadAmplifyCloudLogs(),
        ]);
        if (seq !== authSeqRef.current) return;
        setItems(cloudRows);
        setCloudPrefId(cloudPrefRes.id);
        setPrefs(cloudPrefRes.prefs);
        setLogs(cloudLogRows);
      } catch {
        if (seq !== authSeqRef.current) return;
        // Never fall back to shared localStorage while authenticated in cloud mode
        setItems([]);
        setLogs([]);
        setPrefs({ ...DEFAULT_REMINDER_PREFS, email: conn.email });
        showToast("Could not load your purchases. Check your connection and reload.");
      } finally {
        if (seq === authSeqRef.current) setRestoring(false);
      }
      return;
    }
    // Still waiting for the sign-in settings of a returning user.
    if (conn.state === "unconfigured" && hasStoredCloudSession()) return;
    // No account: demo purchases live in this browser only, never in the cloud.
    setRestoring(false);
    setCloudPrefId(null);
    setItems(loadLocalItems());
    setPrefs(loadLocalPrefs());
    setLogs(loadLocalLogs());
  };

  useEffect(() => {
    let giveUp: number | undefined;
    if (hasStoredCloudSession()) {
      // Never flash sample purchases at someone who has an account.
      setRestoring(true);
      setItems([]);
      giveUp = window.setTimeout(() => setRestoring(false), 12_000);
    }
    void syncDataStore();
    const onAmplifyReady = () => {
      void syncDataStore();
    };
    window.addEventListener("returnvault:amplify-ready", onAmplifyReady);
    return () => {
      window.clearTimeout(giveUp);
      window.removeEventListener("returnvault:amplify-ready", onAmplifyReady);
    };
  }, []);

  const openAuth = (view: AuthView) => {
    setAuthView(view);
    setSettingsOpen(true);
  };

  // Keep referenceDate current across midnight rollovers and tab wakeups
  useEffect(() => {
    const refreshClock = () => {
      const current = todayIso();
      setReferenceDate((prev) => (prev === current ? prev : current));
    };
    refreshClock();
    const timer = window.setInterval(refreshClock, 60_000);
    const onVis = () => {
      if (document.visibilityState === "visible") refreshClock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const metrics = useMemo(
    () => computeMetrics(items, referenceDate),
    [items, referenceDate]
  );

  const filteredItems = useMemo(
    () => filterItems(items, activeTab, searchQuery, referenceDate),
    [items, activeTab, searchQuery, referenceDate]
  );

  const pendingRegistrationCount = useMemo(
    () => countPendingRegistrations(items, referenceDate),
    [items, referenceDate]
  );

  const upcomingReminders = useMemo(
    () => getUpcomingReminders(items, prefs, referenceDate),
    [items, prefs, referenceDate]
  );

  const criticalItem = useMemo(
    () =>
      upcomingReminders.find((r) => r.kind === "return" && r.daysLeft <= 3) ??
      null,
    [upcomingReminders]
  );

  const handleSaveItems = async (
    saved: TrackedItem[],
    isEdit: boolean
  ): Promise<boolean> => {
    const seq = authSeqRef.current;
    if (cloudState === "connected") {
      try {
        const persisted = await saveItemsToAmplifyCloud(saved, isEdit);
        if (seq !== authSeqRef.current) return false;
        setItems((prev) =>
          isEdit
            ? prev.map((item) =>
                item.id === persisted[0].id ? persisted[0] : item
              )
            : [...persisted, ...prev]
        );
        showToast(
          isEdit
            ? `Updated ${persisted[0].itemName}.`
            : `Saved ${persisted.length} ${persisted.length === 1 ? "item" : "items"} to your account.`
        );
        return true;
      } catch (err) {
        if (seq !== authSeqRef.current) return false;
        showToast(
          err instanceof Error
            ? err.message
            : "Could not save this purchase."
        );
        return false;
      }
    }
    const candidate = isEdit
      ? items.map((item) => (item.id === saved[0].id ? saved[0] : item))
      : [...saved, ...items];
    const saveRes = saveLocalItems(candidate);
    if (!saveRes.ok) {
      showToast(saveRes.error ?? "Storage full — changes were not saved.");
      return false;
    }
    setItems(candidate);
    showToast(
      isEdit
        ? `Updated ${saved[0].itemName}.`
        : saved.length === 1
          ? `Saved ${saved[0].itemName} to your vault.`
          : `Saved ${saved.length} items from ${saved[0].storeName}.`
    );
    return true;
  };

  const handleToggleReturned = async (item: TrackedItem) => {
    const seq = authSeqRef.current;
    const nextStatus = item.status === "RETURNED" ? "ACTIVE" : "RETURNED";
    if (cloudState === "connected") {
      try {
        await updateAmplifyItemStatus(
          item.id,
          nextStatus as TrackedItem["status"]
        );
        if (seq !== authSeqRef.current) return;
        setItems((prev) =>
          prev.map((row) =>
            row.id === item.id
              ? { ...row, status: nextStatus as TrackedItem["status"] }
              : row
          )
        );
        showToast(
          nextStatus === "RETURNED"
            ? `Marked ${item.itemName} as returned.`
            : `Restored ${item.itemName} to active tracking.`
        );
      } catch (err) {
        if (seq !== authSeqRef.current) return;
        showToast(
          err instanceof Error ? err.message : "Could not update status."
        );
      }
      return;
    }

    const candidate = items.map((row) =>
      row.id === item.id
        ? { ...row, status: nextStatus as TrackedItem["status"] }
        : row
    );
    const saveRes = saveLocalItems(candidate);
    if (!saveRes.ok) {
      showToast(saveRes.error ?? "Could not save status change.");
      return;
    }
    setItems(candidate);
    showToast(
      nextStatus === "RETURNED"
        ? `Marked ${item.itemName} as returned.`
        : `Restored ${item.itemName} to active tracking.`
    );
  };

  const handleUpdateRegistration = async (
    item: TrackedItem,
    patch: RegistrationPatch
  ): Promise<boolean> => {
    const seq = authSeqRef.current;
    const updated: TrackedItem = { ...item, ...patch };
    if (cloudState === "connected") {
      try {
        await updateAmplifyItemRegistration(updated);
        if (seq !== authSeqRef.current) return false;
        setItems((prev) => prev.map((row) => (row.id === item.id ? updated : row)));
        setVaultItem((prev) => (prev && prev.id === item.id ? updated : prev));
        showToast(`Updated registration for ${item.itemName}.`);
        return true;
      } catch (err) {
        if (seq !== authSeqRef.current) return false;
        showToast(
          err instanceof Error ? err.message : "Could not update registration."
        );
        return false;
      }
    }
    const candidate = items.map((row) => (row.id === item.id ? updated : row));
    const saveRes = saveLocalItems(candidate);
    if (!saveRes.ok) {
      showToast(saveRes.error ?? "Could not save registration change.");
      return false;
    }
    setItems(candidate);
    setVaultItem((prev) => (prev && prev.id === item.id ? updated : prev));
    showToast(
      patch.registrationStatus === "registered"
        ? `Marked ${item.itemName} as registered.`
        : `Updated registration for ${item.itemName}.`
    );
    return true;
  };

  const handleDeleteItem = async (item: TrackedItem) => {
    if (!window.confirm(`Delete ${item.itemName}? This cannot be undone.`)) return;
    const seq = authSeqRef.current;
    if (cloudState === "connected") {
      try {
        await deleteAmplifyItem(item, items);
        if (seq !== authSeqRef.current) return;
        setItems((prev) => prev.filter((row) => row.id !== item.id));
        showToast(`Removed ${item.itemName}.`);
      } catch (err) {
        if (seq !== authSeqRef.current) return;
        showToast(
          err instanceof Error ? err.message : "Could not delete item."
        );
      }
      return;
    }

    const candidate = items.filter((row) => row.id !== item.id);
    const saveRes = saveLocalItems(candidate);
    if (!saveRes.ok) {
      showToast(saveRes.error ?? "Could not persist deletion.");
      return;
    }
    setItems(candidate);
    showToast(`Removed ${item.itemName}.`);
  };

  const handleUpdatePrefs = async (
    nextOrUpdater:
      | ReminderPreference
      | ((prev: ReminderPreference) => ReminderPreference)
  ) => {
    const seq = authSeqRef.current;
    const next =
      typeof nextOrUpdater === "function"
        ? nextOrUpdater(latestPrefsRef.current)
        : nextOrUpdater;
    if (cloudState === "connected") {
      const optimistic = { ...next, email: cloudEmail };
      latestPrefsRef.current = optimistic;
      setPrefs(optimistic);
      try {
        const id = await saveAmplifyCloudPrefs(cloudPrefId, cloudEmail, optimistic);
        if (seq !== authSeqRef.current) return;
        setCloudPrefId(id);
      } catch (err) {
        if (seq !== authSeqRef.current) return;
        showToast(
          err instanceof Error
            ? err.message
            : "Could not save cloud reminder preferences."
        );
      }
      return;
    }
    const res = saveLocalPrefs(next);
    if (!res.ok) {
      showToast(res.error ?? "Could not save reminder preferences.");
      return;
    }
    latestPrefsRef.current = next;
    setPrefs(next);
  };

  const handleDismissReminder = (reminderId: string) => {
    void handleUpdatePrefs((prev) => ({
      ...prev,
      dismissedIds: [...prev.dismissedIds, reminderId],
    }));
  };

  const handleLogSent = (entry: ReminderLogEntry, originSeq?: number) => {
    if (originSeq !== undefined && originSeq !== authSeqRef.current) return;
    if (cloudState === "connected") {
      setLogs((prev) => [entry, ...prev]);
    } else {
      const candidate = [entry, ...logs];
      const res = saveLocalLogs(candidate);
      if (res.ok) {
        setLogs(candidate);
      }
    }
    showToast(
      entry.status === "SENT"
        ? `Sent reminder to ${entry.recipient}.`
        : "Reminder preview ready. The demo does not send email."
    );
  };

  const handleResetDemo = () => {
    if (isCloud) return;
    const persistedLocal = loadLocalItems();
    const restored = resetDemoSamplesOnly(persistedLocal);
    if (!restored.ok) {
      showToast(restored.error ?? "Could not restore sample receipts.");
      return;
    }
    setItems(restored.items);
    setActiveTab("all");
    setSearchQuery("");
    setSettingsOpen(false);
    showToast("Sample purchases restored. Anything you added was kept.");
  };

  return (
    <div className="min-h-screen bg-[#F5F6F4] text-[#12191C]">
      {/* Single-line sticky navigation bar */}
      <header className="app-header sticky top-0 z-30 border-b border-[#E2E5E0] bg-white">
        <div className="mx-auto flex h-full max-w-[1140px] items-center justify-between gap-2 px-3.5 sm:gap-4 sm:px-6">
          <div className="flex shrink-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded bg-[#0F766E] text-white"
            >
              <Receipt className="h-4 w-4" />
            </span>
            <span className="text-[17px] font-bold tracking-[-0.025em] text-[#12191C] sm:text-[18px]">
              ReturnVault
            </span>
          </div>

          <div className="flex shrink-0 items-center sm:gap-2">
            <button
              type="button"
              onClick={() => setRemindersOpen(true)}
              aria-label="Deadline reminders"
              className="btn-interactive btn-ghost-hover inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded px-1.5 text-[14px] font-medium text-[#47545C] sm:gap-1.5 sm:px-2.5"
            >
              <Bell className="h-4 w-4" />
              <span className="hidden sm:inline">Reminders</span>
              {prefs.inAppEnabled && upcomingReminders.length > 0 && (
                <span className="inline-flex min-w-[20px] items-center justify-center rounded bg-[#FFE4E6] px-1.5 py-0.5 text-[13px] font-semibold text-[#BE123C] tabular">
                  {upcomingReminders.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings and account"
              className="btn-interactive btn-ghost-hover inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded px-2 text-[14px] font-medium text-[#47545C] sm:px-2.5"
            >
              <Settings className="h-4 w-4" />
              <span className="hidden sm:inline">Settings</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setAddOpen(true);
              }}
              className="btn-interactive btn-primary-hover inline-flex h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded bg-[#0F766E] px-2.5 text-[13px] font-medium text-white sm:gap-1.5 sm:px-3.5 sm:text-[14px]"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Add receipt</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main ledger content: opens straight into live data */}
      <main className="app-main mx-auto max-w-[1140px] px-4 py-6 sm:px-6 sm:py-8">
        {isDemo && !restoring ? (
          <DemoIntro
            canSignIn={cloudState !== "local"}
            onTryDemo={() =>
              ledgerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
            onCreateAccount={() => openAuth("signup")}
            onSignIn={() => openAuth("signin")}
          />
        ) : (
          <h1 className="sr-only">ReturnVault: your return windows and warranties</h1>
        )}

        {/* Primary Returnable Balance Ledger Strip */}
        <div ref={ledgerRef} className="scroll-mt-20" />
        <section
          aria-label="Returnable balance summary"
          className="rounded-lg border border-[#E2E5E0] bg-white"
        >
          <div className="grid grid-cols-3 divide-y divide-[#E2E5E0] lg:grid-cols-[1.5fr_1fr_1fr_1fr] lg:divide-x lg:divide-y-0">
            <div className="col-span-3 p-5 sm:p-6 lg:col-span-1">
              <p className="text-[13px] font-medium text-[#5E6B73]">
                Still returnable today
              </p>
              <p className="mt-1.5 text-[clamp(2rem,3.6vw,2.75rem)] leading-[1.05] font-bold tracking-[-0.035em] text-[#0F766E] tabular">
                {formatCurrency(metrics.totalReturnableAmount)}
              </p>
              <p className="mt-2 text-[14px] text-[#47545C] tabular">
                {metrics.returnableCount}{" "}
                {metrics.returnableCount === 1 ? "item" : "items"} with open
                return windows
              </p>
            </div>

            <div className="flex flex-col justify-center border-r border-[#E2E5E0] p-3.5 sm:p-5 lg:border-r-0 lg:p-6">
              <p className="text-[13px] font-medium text-[#5E6B73]">
                Closing soon
              </p>
              <p
                className="mt-1 text-[18px] font-semibold tracking-[-0.02em] tabular sm:text-[22px]"
                style={{
                  color:
                    metrics.closingSoonCount > 0
                      ? "var(--status-critical-fg)"
                      : "var(--ink-primary)",
                }}
              >
                {metrics.closingSoonCount}{" "}
                {metrics.closingSoonCount === 1 ? "item" : "items"}
              </p>
              <p className="mt-0.5 text-[13px] text-[#5E6B73] tabular">
                {formatCurrency(metrics.closingSoonAmount)}
              </p>
            </div>

            <div className="flex flex-col justify-center border-r border-[#E2E5E0] p-3.5 sm:p-5 lg:border-r-0 lg:p-6">
              <p className="text-[13px] font-medium text-[#5E6B73]">
                Warranties
              </p>
              <p className="mt-1 text-[18px] font-semibold tracking-[-0.02em] text-[#12191C] tabular sm:text-[22px]">
                {metrics.activeWarrantyCount}{" "}
                {metrics.activeWarrantyCount === 1 ? "item" : "items"}
              </p>
              <p className="mt-0.5 text-[13px] text-[#5E6B73] tabular">
                {formatCurrency(metrics.activeWarrantyValue)}
              </p>
            </div>

            <div className="flex flex-col justify-center p-3.5 sm:p-5 lg:p-6">
              <p className="text-[13px] font-medium text-[#5E6B73]">
                Receipts
              </p>
              <p className="mt-1 text-[18px] font-semibold tracking-[-0.02em] text-[#12191C] tabular sm:text-[22px]">
                {metrics.vaultedReceiptsCount}{" "}
                {metrics.vaultedReceiptsCount === 1 ? "copy" : "copies"}
              </p>
              <p className="mt-0.5 text-[13px] text-[#5E6B73]">
                Saved copies
              </p>
            </div>
          </div>

          {/* Urgent deadline footer strip inside the ledger sheet (zero nested card) */}
          {prefs.inAppEnabled && criticalItem && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E5E0] bg-[#FFF5F6] px-5 py-3 text-[14px] sm:px-6">
              <p className="text-[#12191C] tabular">
                <span className="font-semibold text-[#BE123C]">
                  {criticalItem.daysLeft === 0
                    ? "Return closes today:"
                    : `${criticalItem.daysLeft} ${criticalItem.daysLeft === 1 ? "day" : "days"} left:`}
                </span>{" "}
                {criticalItem.item.itemName} at {criticalItem.item.storeName} (
                {formatCurrency(
                  criticalItem.item.price * Math.max(1, criticalItem.item.quantity)
                )}
                ) closes {formatShortDate(criticalItem.deadlineDate)}.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setClaimItem(criticalItem.item)}
                  className="btn-interactive btn-secondary-hover rounded border border-[#E2E5E0] bg-white px-3 py-1.5 text-[13px] font-medium text-[#12191C]"
                >
                  Draft return letter
                </button>
                <button
                  type="button"
                  onClick={() => setRemindersOpen(true)}
                  className="btn-interactive btn-ghost-hover rounded px-2.5 py-1.5 text-[13px] font-medium text-[#BE123C]"
                >
                  See reminder
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Warranty registration helper strip */}
        <button
          type="button"
          onClick={() =>
            setActiveTab((prev) => (prev === "register" ? "all" : "register"))
          }
          aria-pressed={activeTab === "register"}
          className={`btn-interactive mt-4 flex w-full items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left sm:px-5 ${
            activeTab === "register"
              ? "border-[#0F766E] bg-[#E8F5F3]"
              : "border-[#E2E5E0] bg-white"
          }`}
        >
          <span className="min-w-0">
            <span className="flex items-center gap-2 text-[15px] font-semibold text-[#12191C]">
              Register warranties
              <span className="inline-flex min-w-[22px] items-center justify-center rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[13px] font-semibold text-[#B45309] tabular">
                {pendingRegistrationCount}
              </span>
            </span>
            <span className="mt-0.5 block text-[13px] text-[#5E6B73]">
              {pendingRegistrationCount === 0
                ? "All purchases are registered or marked not needed."
                : `${pendingRegistrationCount} ${pendingRegistrationCount === 1 ? "purchase" : "purchases"} not registered yet. Open a receipt to register in about a minute.`}
            </span>
          </span>
          <span className="shrink-0 text-[13px] font-medium text-[#0F766E]">
            {activeTab === "register" ? "Show all" : "Show"}
          </span>
        </button>

        <InstallHint />

        {/* Filter & Search bar */}
        <section
          aria-label="Filter purchases"
          className="mt-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
        >
          <div
            role="tablist"
            aria-label="Filter items by status"
            className="grid w-full grid-cols-3 gap-1 rounded bg-[#ECEEEB] p-1 md:inline-flex md:w-auto md:gap-0"
          >
            {FILTER_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`btn-interactive min-h-10 min-w-0 whitespace-nowrap rounded px-1.5 py-1.5 text-center text-[13px] font-medium md:min-h-0 md:flex-initial md:px-2.5 md:text-[14px] lg:px-3 ${
                    active
                      ? "bg-white text-[#0F766E] ring-1 ring-[#E2E5E0]"
                      : "text-[#47545C]"
                  }`}
                >
                  {tab.id === "register" ? (
                    <>
                      <span className="md:hidden">Register</span>
                      <span className="hidden md:inline">{tab.label}</span>
                    </>
                  ) : (
                    tab.label
                  )}
                  {tab.id === "register" && pendingRegistrationCount > 0 && (
                    <span className="ml-1.5 inline-flex min-w-[18px] items-center justify-center rounded bg-[#FEF3C7] px-1 text-[12px] font-semibold text-[#B45309] tabular">
                      {pendingRegistrationCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-72">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#5E6B73]"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search store, item, or order #"
              aria-label="Search store, item, or order number"
              className="h-9 w-full rounded border border-[#E2E5E0] bg-white pr-3 pl-9 text-[14px] text-[#12191C] placeholder:text-[#5E6B73] focus:border-[#0F766E] focus:outline-none"
            />
          </div>
        </section>

        {/* Interactive Purchase Ledger Table */}
        <section
          aria-label="Tracked purchases"
          className="mt-4 overflow-hidden rounded-lg border border-[#E2E5E0] bg-white"
        >
          {/* Desktop table header */}
          <div className="hidden grid-cols-[minmax(0,2fr)_96px_minmax(0,1.25fr)_124px_268px] items-center gap-4 border-b border-[#E2E5E0] bg-[#FAFBF9] px-5 py-3 text-[13px] font-medium text-[#5E6B73] md:grid">
            <span>Purchase</span>
            <span className="text-right">Price</span>
            <span>Return countdown</span>
            <span>Warranty ends</span>
            <span className="text-right">Actions</span>
          </div>

          {filteredItems.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-[15px] font-medium text-[#12191C]">
                {restoring
                  ? "Loading your purchases..."
                  : items.length === 0
                    ? "No purchases yet"
                    : "No matching items in this view"}
              </p>
              {!restoring && (
                <p className="mt-1 text-[13px] text-[#5E6B73]">
                  {items.length === 0
                    ? "Add a receipt photo or paste an order email to start."
                    : "Try another filter or a different search."}
                </p>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-[#E2E5E0]">
              {filteredItems.map((item) => {
                const countdown = getReturnCountdown(item, referenceDate);
                const warranty = getWarrantyStatus(item, referenceDate);
                const lineTotal = item.price * Math.max(1, item.quantity);

                const barColor =
                  countdown.urgency === "critical"
                    ? "#BE123C"
                    : countdown.urgency === "urgent"
                      ? "#B45309"
                      : countdown.urgency === "safe"
                        ? "#0F766E"
                        : "#C7CDC5";

                return (
                  <li
                    key={item.id}
                    className="row-interactive grid grid-cols-1 gap-3.5 px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,2fr)_96px_minmax(0,1.25fr)_124px_268px] md:items-center md:gap-4"
                  >
                    {/* Thumbnail + Item & Store */}
                    <div className="flex min-w-0 items-start gap-3.5">
                      <button
                        type="button"
                        onClick={() => setVaultItem(item)}
                        aria-label={`View archived receipt for ${item.itemName}`}
                        className="btn-interactive relative h-12 w-9 shrink-0 overflow-hidden rounded border border-[#E2E5E0] bg-[#F5F6F4]"
                      >
                        {item.receiptImageUrl ? (
                          <img
                            src={item.receiptImageUrl}
                            alt=""
                            width={36}
                            height={48}
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-[#5E6B73]">
                            <FileText className="h-4 w-4" />
                          </span>
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2 md:block">
                          <p className="truncate text-[15px] font-semibold text-[#12191C]">
                            {item.itemName}
                          </p>
                          <span className="shrink-0 text-[15px] font-semibold text-[#12191C] tabular md:hidden">
                            {formatCurrency(lineTotal)}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[13px] text-[#5E6B73] tabular">
                          {item.storeName} · {formatShortDate(item.purchaseDate)}
                          {item.orderNumber ? ` · #${item.orderNumber}` : ""}
                        </p>
                        {(() => {
                          const reg = getRegistrationInfo(item, referenceDate);
                          if (reg.status === "not_started" && reg.needed !== "yes") return null;
                          return (
                            <span
                              className={`mt-1 inline-flex rounded px-1.5 py-0.5 text-[12px] font-semibold ${
                                reg.status === "registered"
                                  ? "bg-[#E6F4F1] text-[#0F766E]"
                                  : reg.status === "not_needed"
                                    ? "bg-[#EEF0EE] text-[#526069]"
                                    : "bg-[#FEF3C7] text-[#B45309]"
                              }`}
                            >
                              {reg.status === "not_started" ? reg.countdownLabel : reg.label}
                            </span>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Desktop Price */}
                    <div className="hidden text-right md:block">
                      <p className="text-[15px] font-semibold text-[#12191C] tabular">
                        {formatCurrency(lineTotal)}
                      </p>
                      {item.quantity > 1 && (
                        <p className="text-[13px] text-[#5E6B73] tabular">
                          Qty {item.quantity}
                        </p>
                      )}
                    </div>

                    {/* Return Countdown + Progress Bar */}
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className="text-[14px] font-semibold tabular"
                          style={{ color: countdown.isOpen ? barColor : "#526069" }}
                        >
                          {countdown.label}
                        </span>
                        <span className="text-[13px] text-[#5E6B73] tabular">
                          {countdown.isOpen
                            ? formatShortDate(item.returnDeadline)
                            : `${item.returnWindowDays}d policy`}
                        </span>
                      </div>
                      <div
                        aria-hidden="true"
                        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-sm bg-[#ECEEEB]"
                      >
                        <div
                          className="h-full rounded-sm"
                          style={{
                            width: `${countdown.percentRemaining}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                    </div>

                    {/* Warranty End Date */}
                    <div className="flex items-baseline justify-between gap-2 md:block">
                      <span className="text-[13px] text-[#5E6B73] md:hidden">
                        Warranty
                      </span>
                      <div className="text-right md:text-left">
                        <p className="text-[14px] font-medium text-[#12191C] tabular">
                          {warranty.label}
                        </p>
                        <p className="text-[13px] text-[#5E6B73] tabular">
                          {warranty.detail}
                        </p>
                      </div>
                    </div>

                    {/* Row Quick Actions */}
                    <div className="flex flex-wrap items-center justify-start gap-1 border-t border-[#ECEEEB] pt-2.5 md:flex-nowrap md:gap-1.5 md:justify-end md:border-t-0 md:pt-0">
                      <button
                        type="button"
                        onClick={() => setVaultItem(item)}
                        className="btn-interactive btn-secondary-hover whitespace-nowrap rounded border border-[#E2E5E0] bg-white px-2 py-2.5 text-[13px] md:px-2.5 md:py-1.5 font-medium text-[#12191C]"
                      >
                        Receipt
                      </button>
                      <button
                        type="button"
                        onClick={() => setClaimItem(item)}
                        className="btn-interactive btn-secondary-hover whitespace-nowrap rounded border border-[#E2E5E0] bg-white px-2 py-2.5 text-[13px] md:px-2.5 md:py-1.5 font-medium text-[#0F766E]"
                      >
                        Claim letter
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleReturned(item)}
                        title={
                          item.status === "RETURNED"
                            ? "Restore to active"
                            : "Mark returned"
                        }
                        aria-label={
                          item.status === "RETURNED"
                            ? `Restore ${item.itemName} to active`
                            : `Mark ${item.itemName} as returned`
                        }
                        className="btn-interactive btn-ghost-hover flex h-11 w-11 items-center justify-center rounded md:h-8 md:w-8 text-[#47545C]"
                      >
                        {item.status === "RETURNED" ? (
                          <RotateCcw className="h-4 w-4" />
                        ) : (
                          <Check className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingItem(item);
                          setAddOpen(true);
                        }}
                        title="Edit purchase"
                        aria-label={`Edit ${item.itemName}`}
                        className="btn-interactive btn-ghost-hover flex h-11 w-11 items-center justify-center rounded md:h-8 md:w-8 text-[#47545C]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item)}
                        title="Delete purchase"
                        aria-label={`Delete ${item.itemName}`}
                        className="btn-interactive btn-ghost-hover flex h-11 w-11 items-center justify-center rounded md:h-8 md:w-8 text-[#5E6B73]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Quiet archival footer */}
        <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#5E6B73]">
          <p>
            ReturnVault runs on AWS Amplify. AI reading and letters use OpenAI.
          </p>
          <p>
            {isCloud
              ? `Signed in as ${cloudEmail}`
              : "Demo with made-up purchases, saved only in this browser"}
          </p>
        </footer>
      </main>

      {/* Drawers & Lightbox */}
      <AddReceiptDrawer
        key={`add-${cloudState}-${cloudEmail}`}
        open={addOpen}
        editingItem={editingItem}
        isCloud={isCloud}
        onClose={() => {
          setAddOpen(false);
          setEditingItem(null);
        }}
        onSaveItems={handleSaveItems}
      />

      <ReceiptVaultModal
        key={`vault-${cloudState}-${cloudEmail}`}
        item={vaultItem}
        referenceDate={referenceDate}
        cloudState={cloudState}
        onClose={() => setVaultItem(null)}
        onOpenClaim={(item) => setClaimItem(item)}
        ownerName={customerName}
        ownerEmail={
          cloudState === "connected" ? cloudEmail || prefs.email : prefs.email
        }
        onUpdateRegistration={handleUpdateRegistration}
      />

      <ClaimLetterDrawer
        key={`claim-${cloudState}-${cloudEmail}`}
        item={claimItem}
        referenceDate={referenceDate}
        defaultCustomerName={customerName}
        isCloud={isCloud}
        onClose={() => setClaimItem(null)}
      />

      <RemindersDrawer
        key={`rem-${cloudState}-${cloudEmail}`}
        open={remindersOpen}
        isCloud={isCloud}
        reminders={upcomingReminders}
        prefs={prefs}
        logs={logs}
        onClose={() => setRemindersOpen(false)}
        onUpdatePrefs={handleUpdatePrefs}
        onDismissReminder={handleDismissReminder}
        onLogSent={(entry) => handleLogSent(entry, authSeqRef.current)}
      />

      <SettingsDrawer
        key={`set-${cloudState}-${cloudEmail}`}
        open={settingsOpen}
        cloudState={cloudState}
        cloudEmail={cloudEmail}
        authView={authView}
        onChangeAuthView={setAuthView}
        onAuthChanged={() => void syncDataStore()}
        customerName={customerName}
        onChangeCustomerName={setCustomerName}
        onResetDemo={handleResetDemo}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Non-layout-shifting status toast */}
      <div
        role="status"
        aria-live="polite"
        className={`app-toast pointer-events-none fixed z-50 rounded border border-[#12191C]/10 bg-[#12191C] px-4 py-2.5 text-[14px] font-medium text-white transition-[opacity,transform] duration-200 ease-out ${
          toastMessage
            ? "translate-y-0 opacity-100"
            : "translate-y-2 opacity-0"
        }`}
      >
        {toastMessage}
      </div>
    </div>
  );
}
