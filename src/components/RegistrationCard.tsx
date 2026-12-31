"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ClipboardCopy,
  Copy,
  ExternalLink,
  Search,
  ShieldCheck,
} from "lucide-react";
import { formatShortDate } from "@/lib/dates";
import {
  REGISTRATION_NEUTRAL_NOTE,
  buildRegistrationDetails,
  computeRegistrationDeadline,
  formatRegistrationDetailsText,
  getRegistrationInfo,
} from "@/lib/registration";
import { ProductLabelScan } from "./ProductLabelScan";
import { RegistrationAssistant } from "./RegistrationAssistant";
import { parseLabelData } from "@/lib/registration-packet";
import type {
  RegistrationNeeded,
  RegistrationStatus,
  TrackedItem,
} from "@/lib/types";

export interface RegistrationPatch {
  labelData?: string | null;
  serialNumber?: string | null;
  registrationNeeded?: RegistrationNeeded | null;
  registrationDeadline?: string | null;
  registrationUrl?: string | null;
  registrationStatus?: RegistrationStatus | null;
  registeredOn?: string | null;
}

interface RegistrationCardProps {
  item: TrackedItem;
  referenceDate: string;
  ownerName: string;
  ownerEmail: string;
  onUpdate: (item: TrackedItem, patch: RegistrationPatch) => Promise<boolean> | boolean;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy copy
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function RegistrationCard({
  item,
  referenceDate,
  ownerName,
  ownerEmail,
  onUpdate,
}: RegistrationCardProps) {
  const info = getRegistrationInfo(item, referenceDate);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [serialDraft, setSerialDraft] = useState(item.serialNumber ?? "");
  const [deadlineDraft, setDeadlineDraft] = useState(item.registrationDeadline ?? "");
  const [daysDraft, setDaysDraft] = useState("");
  const [urlDraft, setUrlDraft] = useState(item.registrationUrl ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSerialDraft(item.serialNumber ?? "");
    setDeadlineDraft(item.registrationDeadline ?? "");
    setUrlDraft(item.registrationUrl ?? "");
    setDaysDraft("");
    setCopiedKey(null);
  }, [item.id, item.serialNumber, item.registrationDeadline, item.registrationUrl]);

  const details = useMemo(
    () =>
      buildRegistrationDetails(
        { ...item, serialNumber: serialDraft },
        { name: ownerName, email: ownerEmail }
      ),
    [item, serialDraft, ownerName, ownerEmail]
  );

  const flash = (key: string) => {
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const save = async (patch: RegistrationPatch) => {
    setSaving(true);
    try {
      await onUpdate(item, patch);
    } finally {
      setSaving(false);
    }
  };

  const countdownColor =
    info.status !== "not_started"
      ? "#0F766E"
      : info.daysLeft === null
        ? "#47545C"
        : info.daysLeft <= 3
          ? "#BE123C"
          : info.daysLeft <= 7
            ? "#B45309"
            : "#0F766E";

  const openLabel =
    info.urlKind === "search" ? "Search registration page" : "Open registration page";

  return (
    <section
      aria-label="Register warranty"
      className="mt-5 rounded-lg border border-[#E2E5E0] bg-[#FAFBF9]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E2E5E0] px-4 py-3">
        <div className="min-w-0">
          <h3 className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#12191C]">
            <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
            Register warranty
          </h3>
          <p className="mt-0.5 text-[13px] font-medium tabular" style={{ color: countdownColor }}>
            {info.countdownLabel}
            {info.deadline && info.status === "not_started"
              ? " · by " + formatShortDate(info.deadline)
              : ""}
          </p>
        </div>
        <span
          className={
            "shrink-0 rounded px-2 py-0.5 text-[13px] font-semibold " +
            (info.status === "registered"
              ? "bg-[#E6F4F1] text-[#0F766E]"
              : info.status === "not_needed"
                ? "bg-[#EEF0EE] text-[#526069]"
                : info.needed === "yes"
                  ? "bg-[#FEF3C7] text-[#B45309]"
                  : "bg-[#ECEEEB] text-[#47545C]")
          }
        >
          {info.label}
        </span>
      </div>

      <div className="space-y-4 px-4 py-4">
        <p className="text-[13px] text-[#5E6B73]">
          {REGISTRATION_NEUTRAL_NOTE}
          {info.brand ? " Brand detected: " + info.brand + "." : ""}
        </p>

        <a
          href={info.url}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-interactive btn-primary-hover inline-flex h-10 w-full items-center justify-center gap-2 rounded bg-[#0F766E] px-4 text-[14px] font-medium text-white sm:w-auto"
        >
          {info.urlKind === "search" ? (
            <Search className="h-4 w-4" />
          ) : (
            <ExternalLink className="h-4 w-4" />
          )}
          {openLabel}
        </a>
        {info.urlKind === "search" && (
          <p className="-mt-2 text-[13px] text-[#5E6B73]">
            No verified official registration page is saved for this brand, so this opens a web search.
          </p>
        )}

        <ProductLabelScan
          key={"label-" + item.id}
          current={item.labelData}
          onApply={(values) => {
            const previous = parseLabelData(item.labelData);
            return onUpdate(item, {
              labelData: JSON.stringify(values),
              ...(values.serialNumber && (values.serialNumber !== previous.serialNumber || !item.serialNumber)
                ? { serialNumber: values.serialNumber }
                : {}),
            });
          }}
        />

        <RegistrationAssistant
          item={item}
          referenceDate={referenceDate}
          ownerName={ownerName}
          ownerEmail={ownerEmail}
          serialDraft={serialDraft}
          onUpdate={onUpdate}
        />

        <details className="rounded border border-[#E2E5E0] px-3 py-2">
        <summary className="cursor-pointer text-[13px] font-medium text-[#47545C]">Quick copy and receipt image</summary>
        {/* Copy details */}
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[14px] font-semibold text-[#12191C]">Copy details</p>
            <button
              type="button"
              onClick={async () => {
                if (await copyText(formatRegistrationDetailsText(details))) flash("all");
              }}
              className="btn-interactive btn-secondary-hover inline-flex items-center gap-1.5 rounded border border-[#E2E5E0] bg-white px-2.5 py-1.5 text-[13px] font-medium text-[#0F766E]"
            >
              <ClipboardCopy className="h-3.5 w-3.5" />
              {copiedKey === "all" ? "Copied all" : "Copy all"}
            </button>
          </div>
          <dl className="mt-2 divide-y divide-[#E2E5E0] rounded border border-[#E2E5E0] bg-white">
            {details.map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <dt className="text-[13px] text-[#5E6B73]">{row.label}</dt>
                  <dd className="truncate text-[14px] text-[#12191C] tabular">
                    {row.value || <span className="text-[#8D989F]">Not saved</span>}
                  </dd>
                </div>
                <button
                  type="button"
                  disabled={!row.value}
                  aria-label={"Copy " + row.label}
                  onClick={async () => {
                    if (await copyText(row.value)) flash(row.key);
                  }}
                  className="btn-interactive btn-ghost-hover inline-flex h-8 shrink-0 items-center gap-1 rounded px-2 text-[13px] font-medium text-[#47545C] disabled:opacity-40"
                >
                  {copiedKey === row.key ? (
                    <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === row.key ? "Copied" : "Copy"}
                </button>
              </div>
            ))}
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <dt className="text-[13px] text-[#5E6B73]">Receipt image</dt>
                <dd className="truncate text-[14px] text-[#12191C]">
                  {item.receiptImageUrl ? item.receiptFileName ?? "Archived receipt" : "No receipt image"}
                </dd>
              </div>
              {item.receiptImageUrl && (
                <a
                  href={item.receiptImageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-interactive btn-ghost-hover inline-flex h-8 shrink-0 items-center gap-1 rounded px-2 text-[13px] font-medium text-[#0F766E]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open
                </a>
              )}
            </div>
          </dl>
        </div>

        </details>

        {/* Editable registration details */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={"reg-serial-" + item.id} className="mb-1 block text-[13px] text-[#5E6B73]">
              Model / serial number
            </label>
            <div className="flex gap-1.5">
              <input
                id={"reg-serial-" + item.id}
                type="text"
                value={serialDraft}
                onChange={(e) => setSerialDraft(e.target.value)}
                placeholder="From the box or device"
                className="h-9 min-w-0 flex-1 rounded border border-[#E2E5E0] bg-white px-2.5 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
              />
              <button
                type="button"
                disabled={saving || serialDraft.trim() === (item.serialNumber ?? "")}
                onClick={() => void save({ serialNumber: serialDraft.trim() || null })}
                className="btn-interactive btn-secondary-hover h-9 rounded border border-[#E2E5E0] bg-white px-2.5 text-[13px] font-medium text-[#12191C] disabled:opacity-40"
              >
                Save
              </button>
            </div>
          </div>

          <div>
            <label htmlFor={"reg-needed-" + item.id} className="mb-1 block text-[13px] text-[#5E6B73]">
              Registration needed?
            </label>
            <select
              id={"reg-needed-" + item.id}
              value={info.needed}
              disabled={saving}
              onChange={(e) => {
                const needed = e.target.value as RegistrationNeeded;
                void save({
                  registrationNeeded: needed,
                  ...(needed === "no"
                    ? { registrationStatus: "not_needed" as const }
                    : info.status === "not_needed"
                      ? { registrationStatus: "not_started" as const }
                      : {}),
                });
              }}
              className="h-9 w-full rounded border border-[#E2E5E0] bg-white px-2 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
            >
              <option value="yes">Yes</option>
              <option value="no">No</option>
              <option value="unknown">Unknown</option>
            </select>
          </div>

          <div>
            <label htmlFor={"reg-deadline-" + item.id} className="mb-1 block text-[13px] text-[#5E6B73]">
              Registration deadline
            </label>
            <div className="flex gap-1.5">
              <input
                id={"reg-deadline-" + item.id}
                type="date"
                value={deadlineDraft}
                onChange={(e) => setDeadlineDraft(e.target.value)}
                className="h-9 min-w-0 flex-1 rounded border border-[#E2E5E0] bg-white px-2.5 text-[14px] text-[#12191C] tabular focus:border-[#0F766E] focus:outline-none"
              />
              <button
                type="button"
                disabled={saving || deadlineDraft === (item.registrationDeadline ?? "")}
                onClick={() => void save({ registrationDeadline: deadlineDraft || null })}
                className="btn-interactive btn-secondary-hover h-9 rounded border border-[#E2E5E0] bg-white px-2.5 text-[13px] font-medium text-[#12191C] disabled:opacity-40"
              >
                Save
              </button>
            </div>
            <div className="mt-1.5 flex items-center gap-1.5">
              <input
                type="number"
                min="1"
                inputMode="numeric"
                value={daysDraft}
                onChange={(e) => setDaysDraft(e.target.value)}
                placeholder="Days after purchase"
                aria-label="Registration deadline in days after purchase"
                className="h-8 min-w-0 flex-1 rounded border border-[#E2E5E0] bg-white px-2.5 text-[13px] text-[#12191C] tabular focus:border-[#0F766E] focus:outline-none"
              />
              <button
                type="button"
                disabled={saving || !computeRegistrationDeadline(item.purchaseDate, Number(daysDraft))}
                onClick={() => {
                  const d = computeRegistrationDeadline(item.purchaseDate, Number(daysDraft));
                  if (d) void save({ registrationDeadline: d });
                }}
                className="btn-interactive btn-secondary-hover h-8 rounded border border-[#E2E5E0] bg-white px-2.5 text-[13px] font-medium text-[#12191C] disabled:opacity-40"
              >
                Set
              </button>
            </div>
          </div>

          <div>
            <label htmlFor={"reg-url-" + item.id} className="mb-1 block text-[13px] text-[#5E6B73]">
              Registration page URL
            </label>
            <div className="flex gap-1.5">
              <input
                id={"reg-url-" + item.id}
                type="url"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="https://"
                className="h-9 min-w-0 flex-1 rounded border border-[#E2E5E0] bg-white px-2.5 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
              />
              <button
                type="button"
                disabled={
                  saving ||
                  urlDraft.trim() === (item.registrationUrl ?? "") ||
                  (urlDraft.trim() !== "" && !/^https?:\/\//i.test(urlDraft.trim()))
                }
                onClick={() => void save({ registrationUrl: urlDraft.trim() || null })}
                className="btn-interactive btn-secondary-hover h-9 rounded border border-[#E2E5E0] bg-white px-2.5 text-[13px] font-medium text-[#12191C] disabled:opacity-40"
              >
                Save
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#E2E5E0] pt-3">
          {info.status !== "registered" ? (
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void save({
                  registrationStatus: "registered",
                  registeredOn: referenceDate,
                  serialNumber: serialDraft.trim() || null,
                })
              }
              className="btn-interactive btn-primary-hover inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded bg-[#0F766E] px-3 text-[14px] font-medium text-white disabled:opacity-45 sm:flex-none"
            >
              <Check className="h-4 w-4" />
              Mark as registered
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void save({ registrationStatus: "not_started", registeredOn: null })
              }
              className="btn-interactive btn-secondary-hover inline-flex h-10 flex-1 items-center justify-center rounded border border-[#E2E5E0] bg-white px-3 text-[14px] font-medium text-[#12191C] sm:flex-none"
            >
              Undo registered
            </button>
          )}
          {info.status !== "not_needed" ? (
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void save({
                  registrationStatus: "not_needed",
                  registrationNeeded: "no",
                  registeredOn: null,
                })
              }
              className="btn-interactive btn-secondary-hover inline-flex h-10 flex-1 items-center justify-center rounded border border-[#E2E5E0] bg-white px-3 text-[14px] font-medium text-[#47545C] sm:flex-none"
            >
              Not needed
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void save({
                  registrationStatus: "not_started",
                  registrationNeeded: "unknown",
                })
              }
              className="btn-interactive btn-secondary-hover inline-flex h-10 flex-1 items-center justify-center rounded border border-[#E2E5E0] bg-white px-3 text-[14px] font-medium text-[#12191C] sm:flex-none"
            >
              Track registration
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
