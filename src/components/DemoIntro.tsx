"use client";

interface DemoIntroProps {
  canSignIn: boolean;
  onTryDemo: () => void;
  onCreateAccount: () => void;
  onSignIn: () => void;
}

/** First screen for visitors without an account. */
export function DemoIntro({
  canSignIn,
  onTryDemo,
  onCreateAccount,
  onSignIn,
}: DemoIntroProps) {
  return (
    <section
      aria-label="About ReturnVault"
      className="mb-4 rounded-lg border border-[#0F766E]/30 bg-[#E8F5F3] p-5 sm:p-6"
    >
      <h1 className="max-w-2xl text-[22px] leading-tight font-bold tracking-[-0.025em] text-[#12191C] sm:text-[26px]">
        Never miss a return window or a warranty again.
      </h1>
      <p className="mt-2 max-w-2xl text-[15px] text-[#34424A]">
        Snap a receipt or paste an order email, and ReturnVault tracks each
        deadline, reminds you in time, and writes the return or warranty letter.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={onTryDemo}
          className="btn-interactive btn-primary-hover h-11 rounded bg-[#0F766E] px-4 text-[15px] font-medium text-white"
        >
          Try the demo
        </button>
        {canSignIn && (
          <>
            <button
              type="button"
              onClick={onCreateAccount}
              className="btn-interactive btn-secondary-hover h-11 rounded border border-[#0F766E] bg-white px-4 text-[15px] font-medium text-[#0F766E]"
            >
              Create account
            </button>
            <button
              type="button"
              onClick={onSignIn}
              className="btn-interactive h-11 rounded px-2 text-[14px] font-medium text-[#0F766E] underline"
            >
              Sign in
            </button>
          </>
        )}
      </div>
      <p className="mt-3 text-[13px] text-[#47545C]">
        The demo works without an account. Its purchases are made up, and
        anything you add stays in this browser.
      </p>
    </section>
  );
}
