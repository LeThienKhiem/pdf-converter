/**
 * Central mapping of Paddle price IDs → product plans.
 * All values come from env so sandbox/production can differ per deploy.
 * NEXT_PUBLIC_ prefix because the same IDs are needed client-side to open checkouts.
 */

export const PADDLE_PRICES = {
  /** Legacy one-time 50-credit pack ($9.99). */
  credits50: process.env.NEXT_PUBLIC_PADDLE_PRICE_ID ?? "",
  /** One-time Week Pass. Amounts live in lib/plans.ts. */
  weekPass: process.env.NEXT_PUBLIC_PADDLE_PRICE_ID_WEEK_PASS ?? "",
  /** Pro monthly subscription. */
  proMonthly: process.env.NEXT_PUBLIC_PADDLE_PRICE_ID_PRO_MONTHLY ?? "",
  /** Firm monthly subscription. */
  firmMonthly: process.env.NEXT_PUBLIC_PADDLE_PRICE_ID_FIRM_MONTHLY ?? "",
  /** Pro yearly ($39/yr): no longer sold, kept so webhooks recognise it. */
  proYearly: process.env.NEXT_PUBLIC_PADDLE_PRICE_ID_PRO_YEARLY ?? "",
  /** Founding member subscription ($3/mo forever, first 50 subscribers). */
  proFounding: process.env.NEXT_PUBLIC_PADDLE_PRICE_ID_PRO_FOUNDING ?? "",
} as const;

export type PurchaseKind =
  | "credits50"
  | "week_pass"
  | "pro"
  | "pro_yearly"
  | "firm"
  | "pro_founding"
  | "unknown";

export function classifyPriceId(priceId: string | null | undefined): PurchaseKind {
  if (!priceId) return "unknown";
  if (priceId === PADDLE_PRICES.credits50) return "credits50";
  if (priceId === PADDLE_PRICES.weekPass) return "week_pass";
  if (priceId === PADDLE_PRICES.proMonthly) return "pro";
  if (priceId === PADDLE_PRICES.proYearly) return "pro_yearly";
  if (priceId === PADDLE_PRICES.firmMonthly) return "firm";
  if (priceId === PADDLE_PRICES.proFounding) return "pro_founding";
  return "unknown";
}

export const FOUNDING_MEMBER_CAP = 50;
