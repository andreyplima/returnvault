"use client";

import { useEffect, useState } from "react";
import {
  loadRegistrationProfile,
  saveRegistrationProfile,
  type LoadedProfile,
} from "@/lib/registration-client";
import { PACKET_FIELDS, PROFILE_FIELDS } from "@/lib/registration-packet";

const autocomplete: Record<string, string> = {
  phone: "tel",
  address1: "address-line1",
  address2: "address-line2",
  city: "address-level2",
  state: "address-level1",
  postalCode: "postal-code",
  country: "country-name",
};

export function RegistrationProfileForm({
  fallback,
  onSaved,
}: {
  fallback?: { name: string; email: string };
  onSaved?: (profile: LoadedProfile) => void;
}) {
  const [profile, setProfile] = useState<LoadedProfile | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const name = fallback?.name ?? "Jordan Demo";
  const email = fallback?.email ?? "demo.user@example.com";

  useEffect(() => {
    let active = true;
    loadRegistrationProfile({ name, email })
      .then((p) => { if (active) setProfile(p); })
      .catch((e) => { if (active) setMessage(e instanceof Error ? e.message : "Could not load profile."); });
    return () => { active = false; };
  }, [name, email]);

  const save = async () => {
    if (!profile) return;
    setBusy(true);
    setMessage("");
    try {
      await saveRegistrationProfile(profile);
      setMessage("Registration profile saved.");
      onSaved?.(profile);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not save profile.");
    } finally {
      setBusy(false);
    }
  };

  const inputClass = "mt-1 h-9 w-full min-w-0 rounded border border-[#E2E5E0] bg-white px-2 text-[14px] text-[#12191C]";
  return (
    <section aria-label="Registration profile" className="space-y-3 rounded border border-[#E2E5E0] bg-white p-3">
      <div>
        <h4 className="text-[14px] font-semibold text-[#12191C]">Registration profile</h4>
        <p className="text-[12px] text-[#5E6B73]">
          Save your address and phone once to reuse them for every product registration.
        </p>
      </div>
      {profile && (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(["firstName", "lastName"] as const).map((k) => (
              <label key={k} className="text-[12px] text-[#5E6B73]">
                {k === "firstName" ? "First name" : "Last name"}
                <input
                  className={inputClass}
                  autoComplete={k === "firstName" ? "given-name" : "family-name"}
                  value={profile[k]}
                  onChange={(e) => setProfile({ ...profile, [k]: e.target.value })}
                />
              </label>
            ))}
            <label className="text-[12px] text-[#5E6B73] sm:col-span-2">
              Email
              <input className={inputClass} value={profile.email} readOnly />
            </label>
            {PROFILE_FIELDS.map((k) => (
              <label key={k} className="text-[12px] text-[#5E6B73]">
                {PACKET_FIELDS.find(([key]) => key === k)?.[1]}
                <input
                  className={inputClass}
                  type={k === "phone" ? "tel" : "text"}
                  autoComplete={autocomplete[k]}
                  maxLength={300}
                  value={profile.contact[k]}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      contact: { ...profile.contact, [k]: e.target.value },
                    })
                  }
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save()}
            className="h-9 rounded bg-[#0F766E] px-3 text-[13px] font-medium text-white disabled:opacity-50"
          >
            {busy ? "Saving..." : "Save registration profile"}
          </button>
        </>
      )}
      {!profile && !message && <p className="text-[13px] text-[#5E6B73]">Loading profile...</p>}
      {message && <p role="status" className="text-[13px] text-[#47545C]">{message}</p>}
    </section>
  );
}
