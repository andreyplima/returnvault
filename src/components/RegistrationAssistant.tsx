"use client";

import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import type { TrackedItem } from "@/lib/types";
import { SAMPLE_REGISTRATION_PATH } from "@/lib/registration";
import {
  PACKET_FIELDS,
  buildPacket,
  curatedLink,
  encodePacket,
  isHttpPacketUrl,
  knownBrand,
  packetText,
  parseLabelData,
  type AIMeta,
  type LinkResult,
  type RegistrationPacket,
  type ReviewResult,
  type ReviewStatus,
} from "@/lib/registration-packet";
import {
  copyRegistrationText,
  findRegistrationLink,
  isDailyLimitMessage,
  isRegistrationCloud,
  loadRegistrationProfile,
  prepareProduct,
  reviewRegistrationForm,
  type LoadedProfile,
} from "@/lib/registration-client";
import { RegistrationProfileForm } from "./RegistrationProfileForm";
import { UsageNote } from "./ProductLabelScan";
import type { RegistrationPatch } from "./RegistrationCard";

const secondary =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded border border-[#E2E5E0] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F766E] disabled:opacity-45";
const primary =
  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded bg-[#0F766E] px-3 py-2 text-[14px] font-medium text-white disabled:opacity-45";
const colors: Record<ReviewStatus, string> = {
  pass: "bg-[#E6F4F1] text-[#0F766E]",
  warn: "bg-[#FEF3C7] text-[#92400E]",
  fail: "bg-[#FFE4E6] text-[#BE123C]",
};

export function RegistrationAssistant({
  item,
  referenceDate,
  ownerName,
  ownerEmail,
  serialDraft,
  onUpdate,
}: {
  item: TrackedItem;
  referenceDate: string;
  ownerName: string;
  ownerEmail: string;
  serialDraft: string;
  onUpdate: (item: TrackedItem, patch: RegistrationPatch) => Promise<boolean> | boolean;
}) {
  const [packet, setPacket] = useState<RegistrationPacket | null>(null);
  const [profile, setProfile] = useState<LoadedProfile | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [link, setLink] = useState<LinkResult | null>(null);
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [calls, setCalls] = useState<(AIMeta & { label: string })[]>([]);
  const [screenshots, setScreenshots] = useState<File[]>([]);
  const [review, setReview] = useState<ReviewResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const generation = useRef(0);
  const latestItem = useRef(item);
  latestItem.current = item;

  useEffect(() => {
    generation.current += 1;
    setPacket(null);
    setLink(null);
    setReview(null);
    setScreenshots([]);
    setShowProfile(false);
    setCalls([]);
    setError("");
    setConfirming(false);
    setBusy(false);
    setStatus("");
    return () => { generation.current += 1; };
  }, [item.id]);

  useEffect(() => {
    setPacket(null);
    setReview(null);
    setConfirming(false);
  }, [item.labelData, item.serialNumber]);

  const record = (label: string, data: AIMeta) => {
    if (data.usage) setCalls((prev) => [...prev, { label, model: data.model, usage: data.usage }]);
  };

  const save = async (patch: RegistrationPatch) => {
    const ok = await onUpdate(latestItem.current, patch);
    if (ok !== false) latestItem.current = { ...latestItem.current, ...patch };
    return ok;
  };

  const findLink = async (brand: string, suggested: string | null, gen: number) => {
    setStatus("Finding the official registration page...");
    setDomain(suggested || knownBrand(brand)?.domain || "");
    const result = await findRegistrationLink(brand, suggested);
    if (gen !== generation.current) return;
    setLink(result);
    record("Registration page lookup", result);
    if (result.registrationUrl && result.origin !== "curated") {
      await save({ registrationUrl: result.registrationUrl });
    }
  };

  const prepare = async () => {
    const gen = ++generation.current;
    setBusy(true);
    setError("");
    setReview(null);
    setConfirming(false);
    setCalls([]);
    setStatus("Preparing registration...");
    try {
      const pr = await loadRegistrationProfile({ name: ownerName, email: ownerEmail });
      if (gen !== generation.current) return;
      setProfile(pr);
      const current = { ...latestItem.current, serialNumber: serialDraft.trim() || null };
      let next = buildPacket(current, pr);
      let suggestedDomain: string | null = null;
      const cloud = await isRegistrationCloud();
      if (cloud) {
        try {
          const prepared = await prepareProduct(current, next);
          if (gen !== generation.current) return;
          record("Prepare registration", prepared);
          next = {
            ...next,
            brand: prepared.brand || next.brand,
            productType: prepared.productType || next.productType,
            modelNumber: prepared.modelNumber || next.modelNumber,
          };
          suggestedDomain = prepared.officialDomain;
        } catch (err) {
          if (gen !== generation.current) return;
          const reason = err instanceof Error && isDailyLimitMessage(err.message)
            ? err.message
            : "AI could not prepare the packet.";
          setError(reason + " The saved receipt and label details are shown instead.");
        }
      }
      if (gen !== generation.current) return;
      setPacket(next);
      setShowProfile(!pr.contact.phone || !pr.contact.address1);
      setLink(null);

      const curated = curatedLink(next.brand);
      if (latestItem.current.registrationUrl === SAMPLE_REGISTRATION_PATH) {
        setLink({
          registrationUrl: window.location.origin + SAMPLE_REGISTRATION_PATH,
          sourceUrl: null,
          origin: "curated",
        });
      } else if (curated) {
        setLink(curated);
      } else {
        await findLink(next.brand, suggestedDomain || knownBrand(next.brand)?.domain || null, gen);
      }
    } catch (e) {
      if (gen === generation.current) {
        setError(e instanceof Error ? e.message : "Could not prepare registration.");
      }
    } finally {
      if (gen === generation.current) {
        setBusy(false);
        setStatus("");
      }
    }
  };

  const retryLink = async () => {
    if (!packet) return;
    const gen = ++generation.current;
    setBusy(true);
    setError("");
    try {
      await findLink(packet.brand, domain.trim() || null, gen);
    } catch (e) {
      if (gen === generation.current) setError(e instanceof Error ? e.message : "Could not find the registration page.");
    } finally {
      if (gen === generation.current) {
        setBusy(false);
        setStatus("");
      }
    }
  };

  const copy = async (key: string, value: string) => {
    const ok = await copyRegistrationText(value);
    setCopied(ok ? key : "");
    if (!ok) setError("Could not copy. Select the text and copy it manually.");
    window.setTimeout(() => setCopied((c) => (c === key ? "" : c)), 1800);
  };

  const check = async () => {
    if (!packet || !screenshots.length) return;
    const gen = generation.current;
    setBusy(true);
    setError("");
    setReview(null);
    setConfirming(false);
    setStatus("Checking your form...");
    try {
      const result = await reviewRegistrationForm(packet, screenshots);
      if (gen !== generation.current) return;
      setReview(result);
      record("Form review", result);
    } catch (e) {
      if (gen === generation.current) setError(e instanceof Error ? e.message : "Could not check the form.");
    } finally {
      if (gen === generation.current) {
        setBusy(false);
        setStatus("");
      }
    }
  };

  const isSamplePage = Boolean(link?.registrationUrl?.endsWith(SAMPLE_REGISTRATION_PATH));

  const openBrand = async () => {
    if (!packet || !link?.registrationUrl) return;
    if (!isSamplePage && !isHttpPacketUrl(link.registrationUrl)) return;
    // Copy synchronously as part of the click so the browser allows clipboard access.
    const copying = copyRegistrationText(encodePacket(packet));
    window.open(link.registrationUrl, "_blank", "noopener,noreferrer");
    const ok = await copying;
    setCopied(ok ? "autofill" : "");
  };

  return (
    <div className="space-y-3">
      <button type="button" disabled={busy} onClick={() => void prepare()} className={primary + " w-full sm:w-auto"}>
        {busy && !packet ? "Preparing..." : packet ? "Prepare registration again" : "Prepare registration"}
      </button>
      {status && <p role="status" className="text-[13px] text-[#47545C]">{status}</p>}
      {error && <p role="alert" className="text-[13px] text-[#BE123C]">{error}</p>}

      {packet && (
        <section aria-label="Registration packet" className="space-y-3 rounded border border-[#C9DDD8] bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[14px] font-semibold text-[#12191C]">Registration packet</h4>
            <button type="button" className={secondary} aria-label="Copy entire registration packet"
              onClick={() => void copy("all", packetText(packet))}>
              <Copy className="h-3.5 w-3.5" />
              {copied === "all" ? "Copied all" : "Copy all"}
            </button>
          </div>
          <p className="text-[12px] text-[#5E6B73]">Review and edit anything that needs correcting before using this packet.</p>

          {showProfile ? (
            <RegistrationProfileForm
              fallback={{ name: ownerName, email: ownerEmail }}
              onSaved={(pr) => {
                setProfile(pr);
                setPacket((prev) => prev ? {
                  ...prev,
                  ...pr.contact,
                  firstName: pr.firstName,
                  lastName: pr.lastName,
                  email: pr.email,
                } : prev);
                setReview(null);
                setShowProfile(false);
              }}
            />
          ) : (
            <button type="button" className="text-[13px] text-[#0F766E] underline" onClick={() => setShowProfile(true)}>
              {profile?.contact.address1 ? "Edit saved address and phone" : "Add address and phone"}
            </button>
          )}

          <div className="rounded bg-[#F4F7F5] p-3 text-[13px]" data-testid="registration-link">
            {link?.registrationUrl ? (
              <div className="space-y-1 break-words">
                <p className="font-medium text-[#12191C]">
                  {isSamplePage ? "Practice registration page (made-up brand)" : "Official registration page"}
                  {isSamplePage ? "" : link.cached ? " (cached)" : link.origin === "curated" ? " (from ReturnVault brand list)" : ""}
                </p>
                <a href={link.registrationUrl} target="_blank" rel="noopener noreferrer" className="block break-all text-[#0F766E] underline">
                  {link.registrationUrl}
                </a>
                {link.sourceUrl && (
                  <p className="break-all text-[12px] text-[#5E6B73]">
                    Source:{" "}
                    <a href={link.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">
                      {link.sourceUrl}
                    </a>
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[#47545C]">{busy ? "Looking up..." : link?.message || "No official registration page found."}</p>
            )}
            {link && link.origin !== "curated" && (
              <details className="mt-2" open={!link.registrationUrl}>
                <summary className="cursor-pointer text-[12px] text-[#47545C]">Search again using the brand's website</summary>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                  <input
                    aria-label="Official brand website"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="example.com"
                    className="h-9 min-w-0 flex-1 rounded border border-[#E2E5E0] px-2 text-[13px]"
                  />
                  <button type="button" disabled={busy || !packet.brand} onClick={() => void retryLink()} className={secondary}>
                    Find registration page
                  </button>
                </div>
              </details>
            )}
          </div>

          <dl className="divide-y divide-[#E2E5E0] rounded border border-[#E2E5E0]">
            {PACKET_FIELDS.map(([key, label]) => (
              <div key={key} className="flex items-center gap-2 px-2.5 py-1.5">
                <div className="min-w-0 flex-1">
                  <dt>
                    <label htmlFor={"packet-" + item.id + "-" + key} className="text-[12px] text-[#5E6B73]">{label}</label>
                  </dt>
                  <dd>
                    <input
                      id={"packet-" + item.id + "-" + key}
                      type={key === "purchaseDate" ? "date" : "text"}
                      value={packet[key]}
                      disabled={busy}
                      onChange={(e) => {
                        setPacket({ ...packet, [key]: e.target.value });
                        setReview(null);
                        setConfirming(false);
                      }}
                      placeholder="Not saved"
                      className="w-full min-w-0 rounded border border-transparent bg-transparent px-0 py-0.5 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
                    />
                  </dd>
                </div>
                <button type="button" disabled={!packet[key]} aria-label={"Copy packet " + label}
                  onClick={() => void copy(key, packet[key])} className={secondary}>
                  {copied === key ? "Copied" : "Copy"}
                </button>
              </div>
            ))}
          </dl>

          <button
            type="button"
            disabled={busy}
            className={secondary}
            onClick={async () => {
              const old = parseLabelData(latestItem.current.labelData);
              const next = {
                ...old,
                brand: packet.brand.trim(),
                modelNumber: packet.modelNumber.trim(),
                serialNumber: packet.serialNumber.trim(),
                manufactureDate: packet.manufactureDate.trim(),
              };
              const ok = await save({
                labelData: JSON.stringify(next),
                serialNumber: packet.serialNumber.trim() || null,
              });
              setStatus(ok === false ? "" : "Product details saved.");
            }}
          >
            Save product details
          </button>

          <div className="space-y-2 border-t border-[#E2E5E0] pt-3">
            <h4 className="text-[14px] font-semibold text-[#12191C]">Autofill on desktop</h4>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondary}
                onClick={() => void copy("autofill", encodePacket(packet))}>
                {copied === "autofill" ? "Autofill packet copied" : "Copy autofill packet"}
              </button>
              {link?.registrationUrl && (
                <button type="button" className={secondary} onClick={() => void openBrand()}>
                  Open brand page for autofill
                </button>
              )}
            </div>
            <p className="text-[12px] text-[#5E6B73]">
              Then click the <strong>Fill with ReturnVault</strong> bookmark on the brand's page.{" "}
              <a href="/autofill" target="_blank" rel="noopener noreferrer" className="text-[#0F766E] underline">
                Set up the autofill bookmark
              </a>
            </p>
          </div>

          <section aria-label="Check registration form" className="space-y-2 border-t border-[#E2E5E0] pt-3">
            <h4 className="text-[14px] font-semibold text-[#12191C]">Check my form before submitting</h4>
            <label className="block text-[12px] text-[#5E6B73]">
              Upload up to 3 screenshots of the filled brand form.
              <input
                type="file"
                accept="image/*"
                multiple
                aria-label="Filled form screenshots"
                disabled={busy}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  setReview(null);
                  setConfirming(false);
                  if (files.length > 3) {
                    setError("Upload up to 3 screenshots at a time.");
                    setScreenshots([]);
                    e.target.value = "";
                    return;
                  }
                  setError("");
                  setScreenshots(files);
                }}
                className="mt-1 block w-full max-w-full text-[13px] text-[#12191C]"
              />
            </label>
            <button type="button" disabled={busy || screenshots.length === 0}
              onClick={() => void check()} className={secondary}>
              Check my form before submitting
            </button>
            {review && (
              <div className="space-y-2" data-testid="form-review-result">
                <p className={"rounded px-2 py-1.5 text-[13px] font-semibold " + colors[review.overall]}>
                  {review.overall === "pass"
                    ? "Pass: no problems found in these screenshots."
                    : review.overall === "fail"
                      ? "Fail: correct the fields marked Fail before submitting."
                      : "Warn: review the fields marked Warn before submitting."}
                </p>
                <p className="text-[12px] text-[#5E6B73]">
                  This is only a review. ReturnVault has not submitted anything to the brand.
                </p>
                <ul className="divide-y divide-[#E2E5E0] rounded border border-[#E2E5E0]">
                  {review.checks.map((c, i) => (
                    <li key={i} className="px-2.5 py-2 text-[13px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 font-medium text-[#12191C]">{c.field}</span>
                        <span className={"shrink-0 rounded px-1.5 py-0.5 text-[12px] font-semibold capitalize " + colors[c.status]}>
                          {c.status}
                        </span>
                      </div>
                      {(c.expected || c.observed) && (
                        <p className="mt-0.5 break-words text-[12px] text-[#47545C]">
                          {c.status === "pass"
                            ? c.observed || c.expected
                            : "Expected: " + (c.expected || "—") + " · On form: " + (c.observed || "empty or not visible")}
                        </p>
                      )}
                      {c.note && <p className="mt-0.5 break-words text-[12px] text-[#5E6B73]">{c.note}</p>}
                    </li>
                  ))}
                </ul>
                {item.registrationStatus === "registered" ? (
                  <p className="text-[13px] font-medium text-[#0F766E]">Marked as registered in ReturnVault.</p>
                ) : confirming ? (
                  <div className="space-y-2 rounded border border-[#E2E5E0] p-2">
                    <p className="text-[13px] text-[#12191C]">Have you submitted this registration on the brand's website yourself?</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={primary}
                        onClick={async () => {
                          const ok = await save({ registrationStatus: "registered", registeredOn: referenceDate });
                          if (ok !== false) setConfirming(false);
                        }}>
                        Yes, mark as registered
                      </button>
                      <button type="button" className={secondary} onClick={() => setConfirming(false)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className={secondary} onClick={() => setConfirming(true)}>
                    I submitted it. Mark registration as done
                  </button>
                )}
              </div>
            )}
          </section>
        </section>
      )}
      {calls.length > 0 && (
        <details className="text-[12px] text-[#5E6B73]">
          <summary className="cursor-pointer">AI usage for this registration</summary>
          {calls.map((c, i) => (
            <div key={i} className="mt-1">{c.label}<UsageNote data={c} /></div>
          ))}
        </details>
      )}
    </div>
  );
}
