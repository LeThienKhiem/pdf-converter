import { BANK_HEADER, type BankGrid, type StatementMeta } from "@/lib/bankStatement";

/**
 * A made-up statement for the "see a sample" preview. The fuel payment is
 * wrong on purpose: the statement's own balance says 63.54, the amount column
 * says 63.45. The balance check finds it the same way it would on a real file.
 */
export const SAMPLE_GRID: BankGrid = [
  [...BANK_HEADER],
  ["2026-11-02", "Office supplies", "84.20", null, "4915.80"],
  ["2026-11-05", "Transfer from client A", null, "1250.00", "6165.80"],
  ["2026-11-09", "Rent, Unit 4", "1800.00", null, "4365.80"],
  ["2026-11-14", "Card payment, fuel", "63.45", null, "4302.26"],
  ["2026-11-20", "Transfer from client B", null, "640.00", "4942.26"],
  ["2026-11-28", "Bank fee", "12.00", null, "4930.26"],
];

export const SAMPLE_META: StatementMeta = {
  opening: 5000,
  closing: 4930.26,
  currency: "USD",
  periodStart: "2026-11-01",
  periodEnd: "2026-11-30",
};
