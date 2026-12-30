"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { logAnalyticsEvent } from "@/lib/firebase";
import { trackFunnel } from "@/lib/funnel";
import { oauthRedirectTo } from "@/lib/authRedirect";
import { createClient } from "@/lib/supabase/client";
import PaddleCheckoutButton from "@/components/PaddleCheckoutButton";
import { PADDLE_PRICES } from "@/lib/paddlePrices";
import { PLANS } from "@/lib/plans";
import { savePendingFile } from "@/lib/pendingFile";

export type QuotaLimitVariant =
  | "guest"
  | "download_signin"
  | "sheet_signin"
  | "out_of_credits"
  | "pro_feature"
  | "file_too_large"
  | "batch"
  | "pages_limit";

const GUEST_VARIANT_COPY: Record<string, { icon: string; title: string; body: string }> = {
  guest: {
    icon: "🎁",
    title: "Get 3 Free Pages Every Month",
    body: "You've used your free guest conversion. Sign in free — one click with Google — and get 3 pages every month. No credit card needed.",
  },
  download_signin: {
    icon: "📥",
    title: "Your File is Ready — Sign In to Download",
    body: "Previewing is free. Sign in with Google (one click, no credit card) to download the Excel file — you'll also get 3 free pages every month.",
  },
  sheet_signin: {
    icon: "📊",
    title: "Your Sheet is Ready — Sign In to Open It",
    body: "Previewing is free. Sign in with Google (one click, no credit card) to open your data in Google Sheets — you'll also get 3 free pages every month.",
  },
};

const PAID_VARIANT_COPY: Record<string, { title: string; body: string }> = {
  out_of_credits: {
    title: "You're Out of Pages",
    body: `Keep going right now with a $${PLANS.weekPass.price} Week Pass — ${PLANS.weekPass.pages} pages over 7 days, one-time payment, nothing to cancel.`,
  },
  pro_feature: {
    title: "QuickBooks Export is a Paid Feature",
    body: `Unlock QuickBooks-ready CSV exports and ${PLANS.weekPass.pages} pages with a $${PLANS.weekPass.price} Week Pass — one-time payment, nothing to cancel.`,
  },
  file_too_large: {
    title: "Files Over 5MB Need a Paid Plan",
    body: `Big statements and long documents (up to 23MB) are a paid feature. Unlock them with a $${PLANS.weekPass.price} Week Pass — one-time payment, nothing to cancel.`,
  },
  batch: {
    title: "Batch Upload is a Paid Feature",
    body: `Convert a whole stack of statements at once — one merged Excel file, one sheet per document. Unlock it with a $${PLANS.weekPass.price} Week Pass.`,
  },
  pages_limit: {
    title: "Free Plan Covers the First 10 Pages",
    body: `We extracted the first 10 pages of your document. Unlock up to ${PLANS.weekPass.pages} pages, and files up to 23MB, with a $${PLANS.weekPass.price} Week Pass. One-time payment.`,
  },
};

type QuotaLimitModalProps = {
  open: boolean;
  onClose: () => void;
  variant: QuotaLimitVariant;
  /**
   * The document the user is trying to unlock. Supplying it turns the paywall
   * into a two-click flow for guests: the file is stashed before the Google
   * redirect and restored afterwards, so paying never costs them a re-upload.
   */
  unlockContext?: { file: File; tool: string; pagesTotal: number } | null;
  /**
   * The document a guest was blocked from converting (free conversion used
   * up). Stashed before the Google redirect so it converts on return instead
   * of asking for a re-upload.
   */
  retryContext?: { file: File; tool: string } | null;
  /** Fired after a completed checkout so the caller can finish the job. */
  onPurchased?: () => void;
};

export default function QuotaLimitModal({
  open,
  onClose,
  variant,
  unlockContext,
  retryContext,
  onPurchased,
}: QuotaLimitModalProps) {
  const supabase = useMemo(() => createClient(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | undefined>(undefined);

  const tool = unlockContext?.tool ?? retryContext?.tool ?? null;
  const pagesTotal = unlockContext?.pagesTotal ?? null;
  // Never promise the whole document when it is longer than the pass.
  const unlockLabel =
    pagesTotal != null && pagesTotal <= PLANS.weekPass.pages
      ? `Unlock all ${pagesTotal} pages`
      : `Unlock ${PLANS.weekPass.pages} pages`;

  useEffect(() => {
    if (!open) return;
    logAnalyticsEvent("quota_limit_popup", { variant });
    trackFunnel("paywall_shown", { variant, tool, pagesTotal });
  }, [open, variant, tool, pagesTotal]);

  // Every way out without acting (Close, backdrop, Escape) counts as a dismiss.
  const dismiss = useCallback(() => {
    trackFunnel("paywall_dismiss", { variant, tool, pagesTotal });
    onClose();
  }, [onClose, variant, tool, pagesTotal]);

  useEffect(() => {
    if (!open) return;
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUserId(session?.user?.id ?? null);
      setUserEmail(session?.user?.email ?? undefined);
    });
  }, [open, supabase]);

  useEffect(() => {
    if (!open) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", handleEscape);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleEscape);
      document.body.style.overflow = "";
    };
  }, [open, dismiss]);

  if (!open) return null;

  const isGuest = variant === "guest" || variant === "download_signin" || variant === "sheet_signin";
  const guestCopy = GUEST_VARIANT_COPY[variant] ?? GUEST_VARIANT_COPY.guest!;
  const canBuyWeekPass = !isGuest && Boolean(userId && PADDLE_PRICES.weekPass);
  // A paywall hit with no account: offer sign-in-then-pay in place rather
  // than a link to /pricing that loses the document.
  const needsAccountToBuy = !isGuest && !userId && Boolean(PADDLE_PRICES.weekPass);

  const handleGoogle = async () => {
    trackFunnel("paywall_google_click", { variant, tool, pagesTotal });
    if (unlockContext) {
      await savePendingFile(unlockContext.file, {
        tool: unlockContext.tool,
        fileName: unlockContext.file.name,
        pagesTotal: unlockContext.pagesTotal,
        kind: "unlock",
      });
    } else if (retryContext) {
      await savePendingFile(retryContext.file, {
        tool: retryContext.tool,
        fileName: retryContext.file.name,
        pagesTotal: 0,
        kind: "convert",
      });
    }
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: oauthRedirectTo() },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="limit-modal-title"
    >
      <button
        type="button"
        onClick={dismiss}
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
        aria-label="Close"
      />
      <div className="relative w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl ring-1 ring-slate-200/50">
        <div className="flex flex-col items-center text-center">
          <div
            className={
              isGuest
                ? "flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"
                : "flex h-14 w-14 items-center justify-center rounded-full bg-blue-100 text-blue-600"
            }
          >
            <span className="text-2xl" aria-hidden>
              {isGuest ? guestCopy.icon : "🎟️"}
            </span>
          </div>
          <h2 id="limit-modal-title" className="mt-4 text-lg font-semibold text-slate-900">
            {isGuest
              ? guestCopy.title
              : (PAID_VARIANT_COPY[variant] ?? PAID_VARIANT_COPY.out_of_credits!).title}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {isGuest
              ? guestCopy.body
              : (PAID_VARIANT_COPY[variant] ?? PAID_VARIANT_COPY.out_of_credits!).body}
          </p>
          <div className="mt-6 flex w-full flex-col gap-3">
            {isGuest ? (
              <>
                <button
                  type="button"
                  onClick={handleGoogle}
                  className="inline-flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50"
                >
                  <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden>
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.77.43 3.45 1.18 4.94l3.66-2.84z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                  </svg>
                  Continue with Google
                </button>
                <Link
                  href="/login"
                  onClick={() => trackFunnel("paywall_email_click", { variant, tool, pagesTotal })}
                  className="text-center text-sm font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
                >
                  or sign up with email
                </Link>
              </>
            ) : (
              <>
                {canBuyWeekPass ? (
                  <PaddleCheckoutButton
                    priceId={PADDLE_PRICES.weekPass}
                    userId={userId ?? undefined}
                    userEmail={userEmail}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-md transition-all hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    successMessage={`Your Week Pass is active — ${PLANS.weekPass.pages} pages for the next 7 days.`}
                    onPurchased={onPurchased}
                    source={`paywall:${variant}`}
                  >
                    {unlockContext
                      ? `${unlockLabel} — $${PLANS.weekPass.price}`
                      : `Get ${PLANS.weekPass.pages} pages for 7 days — $${PLANS.weekPass.price}`}
                  </PaddleCheckoutButton>
                ) : needsAccountToBuy ? (
                  /*
                   * Not signed in, but there is a document waiting. Every
                   * paywall hit so far has been a guest, and sending them to
                   * /pricing meant signing in, paying, coming back and
                   * re-uploading — so buying starts here instead, with the
                   * file carried across the redirect.
                   */
                  <>
                    <button
                      type="button"
                      onClick={handleGoogle}
                      className="inline-flex w-full items-center justify-center gap-2.5 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-md transition-colors hover:bg-blue-700"
                    >
                      <svg className="h-5 w-5 rounded-full bg-white p-0.5" viewBox="0 0 24 24" aria-hidden>
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                        <path fill="#FBBC05" d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.77.43 3.45 1.18 4.94l3.66-2.84z" />
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                      </svg>
                      Continue with Google to unlock
                    </button>
                    <p className="text-center text-xs text-slate-500">
                      {unlockContext
                        ? `Your document stays loaded — no re-upload. One click to sign in, then $${PLANS.weekPass.price} for ${PLANS.weekPass.pages} pages over 7 days.`
                        : `One click to sign in, then $${PLANS.weekPass.price} — no credit card details stored by us.`}
                    </p>
                  </>
                ) : (
                  <Link
                    href="/pricing"
                    onClick={() => trackFunnel("paywall_pricing_click", { variant, tool, pagesTotal })}
                    className="rounded-xl bg-blue-600 px-4 py-3 text-center text-sm font-semibold text-white transition-colors hover:bg-blue-700"
                  >
                    Get {PLANS.weekPass.pages} pages for 7 days — ${PLANS.weekPass.price}
                  </Link>
                )}
                <Link
                  href="/pricing"
                  onClick={() => trackFunnel("paywall_pricing_click", { variant, tool, pagesTotal })}
                  className="text-center text-sm font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
                >
                  Doing this every month? Pro is ${PLANS.pro.price}/mo →
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={dismiss}
              className="rounded-xl px-4 py-3 text-sm font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          {!isGuest && (
            <p className="mt-3 text-xs text-slate-400">
              7-day money-back guarantee · Secure checkout by Paddle
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
