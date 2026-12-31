"use client";

import { useEffect, useState } from "react";
import {
  confirmResetPassword,
  confirmSignUp,
  resendSignUpCode,
  resetPassword,
  signIn,
  signUp,
} from "aws-amplify/auth";
import { EMAIL_REMINDERS_ON } from "@/lib/email-reminders";

export type AuthView = "signin" | "signup" | "confirm" | "forgot" | "reset";

interface AuthPanelProps {
  view: AuthView;
  onChangeView: (view: AuthView) => void;
  onSignedIn: () => void;
}

const PASSWORD_HINT =
  "At least 8 characters, with an uppercase letter, a lowercase letter, a number, and a symbol.";

/** Turns Cognito error names into plain sentences. */
export function authErrorMessage(err: unknown): string {
  const name = err && typeof err === "object" && "name" in err ? String(err.name) : "";
  switch (name) {
    case "NotAuthorizedException":
      return "That email and password do not match.";
    case "UserNotFoundException":
      return "No account uses that email address.";
    case "UsernameExistsException":
      return "An account with this email already exists. Sign in, or choose Forgot password.";
    case "CodeMismatchException":
      return "That code is not right. Check the newest email and try again.";
    case "ExpiredCodeException":
      return "That code has expired. Ask for a new one.";
    case "InvalidPasswordException":
      return "Choose a stronger password. " + PASSWORD_HINT;
    case "LimitExceededException":
    case "TooManyRequestsException":
    case "TooManyFailedAttemptsException":
      return "Too many tries. Wait a few minutes, then try again.";
    case "CodeDeliveryFailureException":
      return "The email could not be sent. Check the address and try again.";
    default:
      return err instanceof Error && err.message
        ? err.message
        : "Something went wrong. Try again.";
  }
}

export function AuthPanel({ view, onChangeView, onSignedIn }: AuthPanelProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setError("");
  }, [view]);

  const username = email.trim();

  const go = (next: AuthView, message = "") => {
    setCode("");
    setNotice(message);
    onChangeView(next);
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const doSignIn = async () => {
    const res = await signIn({ username, password });
    switch (res.nextStep?.signInStep) {
      case "DONE":
        setPassword("");
        onSignedIn();
        return;
      case "CONFIRM_SIGN_UP":
        go("confirm", "Confirm your email first. Enter the code we sent, or ask for a new one.");
        return;
      case "RESET_PASSWORD":
        await resetPassword({ username });
        setPassword("");
        go("reset", "This account needs a new password. We emailed you a code.");
        return;
      default:
        throw new Error("This account needs a sign-in step that ReturnVault does not support.");
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (view === "signin") {
        await doSignIn();
      } else if (view === "signup") {
        await signUp({
          username,
          password,
          options: { userAttributes: { email: username } },
        });
        go("confirm", `We emailed a 6-digit code to ${username}.`);
      } else if (view === "confirm") {
        await confirmSignUp({ username, confirmationCode: code.trim() });
        setCode("");
        if (password) await doSignIn();
        else go("signin", "Your email is confirmed. Sign in to continue.");
      } else if (view === "forgot") {
        await resetPassword({ username });
        setPassword("");
        go("reset", `If ${username} has an account, a code is on its way.`);
      } else {
        await confirmResetPassword({
          username,
          confirmationCode: code.trim(),
          newPassword: password,
        });
        setCode("");
        await doSignIn();
      }
    });
  };

  const resend = () =>
    void run(async () => {
      if (!username) throw new Error("Enter your email address first.");
      if (view === "reset") await resetPassword({ username });
      else await resendSignUpCode({ username });
      setNotice("We sent a new code. Use the newest email.");
    });

  const needsCode = view === "confirm" || view === "reset";
  const needsPassword = view === "signin" || view === "signup" || view === "reset";
  const newPassword = view === "signup" || view === "reset";
  const submitLabel = {
    signin: "Sign in",
    signup: "Create account",
    confirm: "Confirm email",
    forgot: "Email me a code",
    reset: "Save new password",
  }[view];
  const inputClass =
    "mt-1 h-11 w-full rounded border border-[#C7CDC5] bg-white px-3 text-[16px] text-[#12191C]";
  const linkClass =
    "min-h-11 text-[14px] font-medium text-[#0F766E] underline disabled:opacity-50";

  return (
    <div className="space-y-3 rounded border border-[#E2E5E0] bg-white p-4">
      {view === "signin" || view === "signup" ? (
        <div className="flex gap-2 text-[14px] font-medium">
          {(["signin", "signup"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => go(v)}
              className={`h-11 rounded px-3 ${
                view === v ? "bg-[#0F766E] text-white" : "text-[#47545C]"
              }`}
            >
              {v === "signin" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>
      ) : (
        <h4 className="text-[15px] font-semibold text-[#12191C]">
          {view === "confirm"
            ? "Confirm your email"
            : view === "forgot"
              ? "Reset your password"
              : "Choose a new password"}
        </h4>
      )}

      {notice && (
        <p role="status" className="text-[14px] text-[#0F766E]">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[14px] font-medium text-[#BE123C]">
          {error}
        </p>
      )}

      <form onSubmit={submit} className="space-y-3">
        <label className="block text-[13px] text-[#47545C]">
          Email
          <input
            type="email"
            required
            autoComplete="username"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </label>
        {needsCode && (
          <label className="block text-[13px] text-[#47545C]">
            6-digit code from the email
            <input
              type="text"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={inputClass}
            />
            <span className="mt-1 block text-[13px]">
              No email after a minute? Check your spam folder.
            </span>
          </label>
        )}
        {needsPassword && (
          <label className="block text-[13px] text-[#47545C]">
            {view === "reset" ? "New password" : "Password"}
            <input
              type="password"
              required
              minLength={8}
              autoComplete={newPassword ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
            />
            {newPassword && <span className="mt-1 block text-[13px]">{PASSWORD_HINT}</span>}
          </label>
        )}
        {view === "signup" && EMAIL_REMINDERS_ON && (
          <p className="text-[13px] text-[#47545C]">
            With an account, ReturnVault emails you before a return window or warranty ends. You
            can turn these emails off under Deadline reminders.
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="btn-interactive btn-primary-hover h-11 rounded bg-[#0F766E] px-4 text-[15px] font-medium text-white disabled:opacity-60"
        >
          {busy ? "Please wait..." : submitLabel}
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-x-4">
        {view === "signin" && (
          <button type="button" disabled={busy} onClick={() => go("forgot")} className={linkClass}>
            Forgot password?
          </button>
        )}
        {needsCode && (
          <button type="button" disabled={busy} onClick={resend} className={linkClass}>
            Send a new code
          </button>
        )}
        {view !== "signin" && view !== "signup" && (
          <button type="button" disabled={busy} onClick={() => go("signin")} className={linkClass}>
            Back to sign in
          </button>
        )}
      </div>
    </div>
  );
}
