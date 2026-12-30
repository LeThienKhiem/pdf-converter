/**
 * Prices and page allowances, in one place so no page can disagree.
 *
 * The allowances are enforced in Postgres (consume_page, migration 0008) and
 * the prices are charged by Paddle. Changing a number here changes only what
 * the site says: update those two as well.
 */
export const PLANS = {
  weekPass: { price: 7, pages: 200, days: 7 },
  pro: { price: 15, pages: 300 },
  firm: { price: 39, pages: 1000 },
  /** Offered by email in 2026; still honoured for the people who received it. */
  founding: { price: 3, pages: 200 },
} as const;

/** Last moment a founding price emailed in 2026 can be claimed. */
export const FOUNDING_OFFER_ENDS = "2027-02-01T00:00:00Z";
export const FOUNDING_OFFER_ENDS_LABEL = "January 31, 2027";

export const PAID_PLANS = ["week_pass", "pro", "pro_yearly", "firm"] as const;
export const SUBSCRIPTION_PLANS = ["pro", "pro_yearly", "firm"] as const;

export const isPaidPlan = (plan: string) => (PAID_PLANS as readonly string[]).includes(plan);
export const isSubscriptionPlan = (plan: string) => (SUBSCRIPTION_PLANS as readonly string[]).includes(plan);
