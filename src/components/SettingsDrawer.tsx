"use client";

import { useEffect, useState } from "react";
import { signOut } from "aws-amplify/auth";
import { Cloud, Database, HardDrive, LogOut, Mail, RotateCcw, Shield, X } from "lucide-react";
import type { CloudConnectionState } from "@/lib/data-adapter";
import { AuthPanel, type AuthView } from "./AuthPanel";
import { RegistrationProfileForm } from "./RegistrationProfileForm";

interface SettingsDrawerProps {
  open: boolean;
  cloudState: CloudConnectionState;
  cloudEmail: string;
  authView: AuthView;
  onChangeAuthView: (view: AuthView) => void;
  onAuthChanged: () => void;
  customerName: string;
  onChangeCustomerName: (name: string) => void;
  onResetDemo: () => void;
  onClose: () => void;
}

const AMPLIFY_RESOURCES = [
  {
    icon: Shield,
    name: "Amplify Auth (Amazon Cognito)",
    file: "amplify/auth/resource.ts",
    tier: "Sign-in, codes, and password reset",
  },
  {
    icon: Database,
    name: "Amplify Data (AppSync + DynamoDB)",
    file: "amplify/data/resource.ts",
    tier: "Each account sees only its own records",
  },
  {
    icon: HardDrive,
    name: "Amplify Storage (Amazon S3 Vault)",
    file: "amplify/storage/resource.ts",
    tier: "Private receipt photos",
  },
  {
    icon: Cloud,
    name: "Amplify Functions (Lambda calling OpenAI)",
    file: "amplify/functions/extract-receipt & draft-claim",
    tier: "Daily limits per person",
  },
  {
    icon: Mail,
    name: "Scheduled Reminders (EventBridge + SES)",
    file: "amplify/functions/send-reminders/resource.ts",
    tier: "Checks every morning, US Eastern time",
  },
];

export function SettingsDrawer({
  open,
  cloudState,
  cloudEmail,
  authView,
  onChangeAuthView,
  onAuthChanged,
  customerName,
  onChangeCustomerName,
  onResetDemo,
  onClose,
}: SettingsDrawerProps) {
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const handleSignOut = async () => {
    setAuthBusy(true);
    setAuthError("");
    try {
      await signOut();
      onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign-out failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const signedIn = cloudState === "connected";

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
        aria-label="Settings and account"
        data-open={open}
        className="drawer-panel flex h-full w-full max-w-lg flex-col border-l border-[#E2E5E0] bg-white"
      >
        <div className="flex items-center justify-between border-b border-[#E2E5E0] px-6 py-4">
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#12191C]">
              Settings and account
            </h2>
            <p className="mt-0.5 text-[13px] text-[#5E6B73]">
              Your account, registration details, and how the app is built.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings drawer"
            className="btn-interactive btn-ghost-hover flex h-9 w-9 items-center justify-center rounded text-[#5E6B73]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 divide-y divide-[#E2E5E0] overflow-y-auto">
          <section className="space-y-3 px-6 py-5">
            <h3 className="text-[15px] font-semibold text-[#12191C]">
              Account
            </h3>
            <div className="rounded border border-[#E2E5E0] bg-[#F5F6F4] p-4 text-[13px] text-[#47545C]">
              <p className="font-semibold text-[#12191C]">
                {signedIn ? `Signed in as ${cloudEmail}` : "You are using the demo"}
              </p>
              <p className="mt-1">
                {signedIn
                  ? "Your purchases and receipt photos are saved privately to your account."
                  : "The purchases shown are made up, and anything you add stays in this browser. Create a free account for AI receipt reading, email reminders, and purchases on every device."}
              </p>
            </div>

            {cloudState === "connected" && (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignOut}
                className="btn-interactive btn-secondary-hover inline-flex items-center gap-2 rounded border border-[#E2E5E0] bg-white px-3.5 py-2 text-[13px] font-medium text-[#12191C]"
              >
                <LogOut className="h-4 w-4 text-[#5E6B73]" />
                Sign out
              </button>
            )}

            {cloudState === "signed_out" && (
              <AuthPanel
                view={authView}
                onChangeView={onChangeAuthView}
                onSignedIn={onAuthChanged}
              />
            )}
            {cloudState === "unconfigured" && (
              <p className="text-[13px] text-[#47545C]">
                Sign-in is not available on this copy of the app.
              </p>
            )}
            {authError && (
              <p role="alert" className="text-[13px] font-medium text-[#BE123C]">{authError}</p>
            )}
          </section>

          <section className="space-y-3 px-6 py-5">
            <RegistrationProfileForm
              key={cloudState + cloudEmail}
              fallback={{
                name: signedIn ? customerName : customerName || "Jordan Demo",
                email: signedIn ? cloudEmail : "demo.user@example.com",
              }}
            />
            <a href="/autofill" className="inline-block text-[13px] font-medium text-[#0F766E] underline">
              Set up Fill with ReturnVault (desktop autofill)
            </a>
          </section>

          <section className="space-y-3 px-6 py-5">
            <h3 className="text-[15px] font-semibold text-[#12191C]">
              Claim letter sign-off
            </h3>
            <div>
              <label
                htmlFor="default-signer-name"
                className="mb-1 block text-[13px] font-medium text-[#47545C]"
              >
                Default name for generated letters
              </label>
              <input
                id="default-signer-name"
                type="text"
                value={customerName}
                onChange={(e) => onChangeCustomerName(e.target.value)}
                className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          </section>

          <section className="space-y-3 px-6 py-5">
            <h3 className="text-[15px] font-semibold text-[#12191C]">
              Built with AWS Amplify Gen 2
            </h3>
            <ul className="divide-y divide-[#E2E5E0] rounded border border-[#E2E5E0]">
              {AMPLIFY_RESOURCES.map((res) => {
                const Icon = res.icon;
                return (
                  <li key={res.name} className="flex items-start gap-3 p-3.5">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-[#12191C]">
                        {res.name}
                      </p>
                      <p className="text-[13px] text-[#5E6B73]">
                        {res.file} · {res.tier}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {!signedIn && (
            <section className="space-y-3 px-6 py-5">
              <h3 className="text-[15px] font-semibold text-[#12191C]">
                Sample purchases
              </h3>
              <p className="text-[13px] text-[#5E6B73]">
                Put the 6 sample purchases back the way they were. Anything you added is kept.
              </p>
              <button
                type="button"
                onClick={onResetDemo}
                className="btn-interactive btn-secondary-hover inline-flex items-center gap-2 rounded border border-[#E2E5E0] bg-white px-3.5 py-2 text-[14px] font-medium text-[#12191C]"
              >
                <RotateCcw className="h-4 w-4 text-[#5E6B73]" />
                Restore sample purchases
              </button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
