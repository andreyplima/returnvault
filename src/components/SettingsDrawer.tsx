"use client";

import { useEffect, useState } from "react";
import {
  confirmSignUp,
  signIn,
  signOut,
  signUp,
} from "aws-amplify/auth";
import { Cloud, Database, HardDrive, LogOut, Mail, RotateCcw, Shield, X } from "lucide-react";
import type { CloudConnectionState } from "@/lib/data-adapter";
import { RegistrationProfileForm } from "./RegistrationProfileForm";

interface SettingsDrawerProps {
  open: boolean;
  cloudState: CloudConnectionState;
  cloudEmail: string;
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
    tier: "Free tier: 10,000 MAUs",
  },
  {
    icon: Database,
    name: "Amplify Data (AppSync + DynamoDB)",
    file: "amplify/data/resource.ts",
    tier: "Free tier: 25 GB always free",
  },
  {
    icon: HardDrive,
    name: "Amplify Storage (Amazon S3 Vault)",
    file: "amplify/storage/resource.ts",
    tier: "Free tier: 5 GB private storage",
  },
  {
    icon: Cloud,
    name: "Amplify Functions (Bedrock AI)",
    file: "amplify/functions/extract-receipt & draft-claim",
    tier: "Free tier: 1M Lambda invocations/mo",
  },
  {
    icon: Mail,
    name: "Scheduled Reminders (EventBridge + SES)",
    file: "amplify/functions/send-reminders/resource.ts",
    tier: "Free tier: daily schedule + SES quota",
  },
];

export function SettingsDrawer({
  open,
  cloudState,
  cloudEmail,
  onAuthChanged,
  customerName,
  onChangeCustomerName,
  onResetDemo,
  onClose,
}: SettingsDrawerProps) {
  const [authTab, setAuthTab] = useState<"signin" | "signup" | "confirm">("signin");
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [codeInput, setCodeInput] = useState("");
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

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    try {
      const res = await signIn({
        username: emailInput.trim(),
        password: passwordInput,
      });
      if (res.nextStep?.signInStep === "CONFIRM_SIGN_UP") {
        setAuthTab("confirm");
      } else {
        setPasswordInput("");
        onAuthChanged();
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Cognito sign-in failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    try {
      await signUp({
        username: emailInput.trim(),
        password: passwordInput,
        options: { userAttributes: { email: emailInput.trim() } },
      });
      setAuthTab("confirm");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Cognito sign-up failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConfirmCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    try {
      await confirmSignUp({
        username: emailInput.trim(),
        confirmationCode: codeInput.trim(),
      });
      await signIn({ username: emailInput.trim(), password: passwordInput });
      setPasswordInput("");
      setCodeInput("");
      onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Verification code failed.");
    } finally {
      setAuthBusy(false);
    }
  };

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

  const statusTitle =
    cloudState === "connected"
      ? `Connected to AWS Amplify Gen 2 (${cloudEmail || "Cognito user"})`
      : cloudState === "signed_out"
        ? "AWS Amplify Gen 2 configured — sign in required"
        : cloudState === "unconfigured"
          ? "Amplify mode selected — amplify_outputs.json not generated yet"
          : "Local sandbox mode (no AWS account touched)";

  const statusBody =
    cloudState === "connected"
      ? "Receipts, private S3 vault uploads, Bedrock extraction, and verified SES emails are syncing to your Amplify Gen 2 stack."
      : cloudState === "signed_out"
        ? "Sign in with Amazon Cognito below to access your private DynamoDB items, S3 receipt vault, Bedrock extraction, and SES reminders."
        : cloudState === "unconfigured"
          ? "Run npx ampx sandbox to generate amplify_outputs.json. Using local browser storage until Amplify outputs are present."
          : "Running with local browser persistence, offline parser/letter composer, and 6 synthetic demo receipts.";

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
        aria-label="Workspace settings and AWS Amplify architecture"
        data-open={open}
        className="drawer-panel flex h-full w-full max-w-lg flex-col border-l border-[#E2E5E0] bg-white"
      >
        <div className="flex items-center justify-between border-b border-[#E2E5E0] px-6 py-4">
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#12191C]">
              Settings and backend
            </h2>
            <p className="mt-0.5 text-[13px] text-[#5E6B73]">
              Profile preferences, Cognito sign-in, and AWS Amplify Gen 2 stack overview.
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
              Runtime mode
            </h3>
            <div className="rounded border border-[#E2E5E0] bg-[#F5F6F4] p-4 text-[13px] text-[#47545C]">
              <p className="font-semibold text-[#12191C]">{statusTitle}</p>
              <p className="mt-1">{statusBody}</p>
            </div>

            {cloudState === "connected" && (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignOut}
                className="btn-interactive btn-secondary-hover inline-flex items-center gap-2 rounded border border-[#E2E5E0] bg-white px-3.5 py-2 text-[13px] font-medium text-[#12191C]"
              >
                <LogOut className="h-4 w-4 text-[#5E6B73]" />
                Sign out of Cognito
              </button>
            )}

            {cloudState === "signed_out" && (
              <div className="space-y-3 rounded border border-[#E2E5E0] bg-white p-4">
                <div className="flex gap-2 text-[13px] font-medium">
                  <button
                    type="button"
                    onClick={() => setAuthTab("signin")}
                    className={`rounded px-2.5 py-1 ${
                      authTab === "signin"
                        ? "bg-[#0F766E] text-white"
                        : "text-[#47545C]"
                    }`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthTab("signup")}
                    className={`rounded px-2.5 py-1 ${
                      authTab === "signup"
                        ? "bg-[#0F766E] text-white"
                        : "text-[#47545C]"
                    }`}
                  >
                    Create account
                  </button>
                </div>

                {authError && (
                  <p className="text-[13px] font-medium text-[#BE123C]">
                    {authError}
                  </p>
                )}

                {authTab === "confirm" ? (
                  <form onSubmit={handleConfirmCode} className="space-y-2.5">
                    <input
                      type="text"
                      required
                      placeholder="6-digit email verification code"
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value)}
                      className="w-full rounded border border-[#E2E5E0] px-3 py-2 text-[14px]"
                    />
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="rounded bg-[#0F766E] px-3.5 py-2 text-[13px] font-medium text-white"
                    >
                      Verify and sign in
                    </button>
                  </form>
                ) : (
                  <form
                    onSubmit={authTab === "signin" ? handleSignIn : handleSignUp}
                    className="space-y-2.5"
                  >
                    <input
                      type="email"
                      required
                      placeholder="Email address"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      className="w-full rounded border border-[#E2E5E0] px-3 py-2 text-[14px]"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      placeholder="Password (min 8 chars)"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      className="w-full rounded border border-[#E2E5E0] px-3 py-2 text-[14px]"
                    />
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="rounded bg-[#0F766E] px-3.5 py-2 text-[13px] font-medium text-white"
                    >
                      {authTab === "signin" ? "Sign in" : "Send verification code"}
                    </button>
                  </form>
                )}
              </div>
            )}
          </section>

          <section className="space-y-3 px-6 py-5">
            {(cloudState === "connected" || cloudState === "local") ? (
              <RegistrationProfileForm
                key={cloudState + cloudEmail}
                fallback={{
                  name: customerName,
                  email: cloudState === "connected" ? cloudEmail : "demo.user@example.com",
                }}
              />
            ) : (
              <p className="text-[13px] text-[#5E6B73]">Sign in to save your registration address and phone number.</p>
            )}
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
              AWS Amplify Gen 2 free-tier architecture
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

          {cloudState === "local" && (
            <section className="space-y-3 px-6 py-5">
              <h3 className="text-[15px] font-semibold text-[#12191C]">
                Sample demo receipts
              </h3>
              <p className="text-[13px] text-[#5E6B73]">
                Re-seed the 6 synthetic example receipts while keeping your own added receipts, preferences, and reminder history intact.
              </p>
              <button
                type="button"
                onClick={onResetDemo}
                className="btn-interactive btn-secondary-hover inline-flex items-center gap-2 rounded border border-[#E2E5E0] bg-white px-3.5 py-2 text-[14px] font-medium text-[#12191C]"
              >
                <RotateCcw className="h-4 w-4 text-[#5E6B73]" />
                Re-seed 6 sample demo receipts
              </button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
