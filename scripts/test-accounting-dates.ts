/**
 * Checks for the date reader behind the accounting exports.
 *
 * Why this file exists: until 2026-12-20 `toTransactions` required strict
 * yyyy-mm-dd and dropped every other shape. BANK_SYSTEM_PROMPT does ask for
 * ISO, but it also tells the model to copy the date as printed when the year
 * cannot be determined, so non-ISO columns reach this code. The result was
 * two silent failures: a whole statement whose dates were DD/MM/YYYY produced
 * countTransactions() === 0, which hides the format buttons with no message,
 * and a mixed column produced a file missing the non-ISO rows. Neither is
 * visible to the reader, and the running-balance check cannot catch the
 * second because QIF, IIF and Tally carry no balance.
 *
 * The day-first/month-first inference is the part worth guarding: reading
 * 03/11/2026 as 11 March instead of 3 November puts entries in the wrong
 * month inside someone's ledger, which is worse than the dropped rows this
 * replaced. The order is taken from the whole column, never one row.
 *
 * The project has no test runner, so this follows the convention of the other
 * checks here and runs standalone.
 *
 * Usage: npx tsx scripts/test-accounting-dates.ts
 */

import { countTransactions, renderFormat, readDates } from "../lib/accountingFormats";
import { BANK_HEADER } from "../lib/bankStatement";

const H = [...BANK_HEADER];
let failures = 0;

function check(name: string, got: unknown, want: unknown): void {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"}  ${name.padEnd(46)} ${JSON.stringify(got)}${ok ? "" : `   want ${JSON.stringify(want)}`}`
  );
}

/** A grid of alternating debit/credit rows with the given date cells. */
const grid = (dates: string[]) =>
  [H, ...dates.map((d, i) => [d, `TXN ${i}`, i % 2 ? "100.00" : null, i % 2 ? null : "50.00", "1000.00"])] as never;

console.log("— shapes that must be read —");
check("ISO yyyy-mm-dd", countTransactions(grid(["2026-11-03", "2026-11-15"])), 2);
check("DD/MM/YYYY", countTransactions(grid(["03/11/2026", "15/11/2026"])), 2);
check("MM/DD/YYYY", countTransactions(grid(["11/03/2026", "11/15/2026"])), 2);
check("DD-MM-YY (two-digit year)", countTransactions(grid(["03-11-26", "15-11-26"])), 2);
check("DD Mon YYYY", countTransactions(grid(["03 Nov 2026", "15 Nov 2026"])), 2);
check("Mon DD, YYYY", countTransactions(grid(["Nov 3, 2026", "Nov 15, 2026"])), 2);
check("D-Mon-YY", countTransactions(grid(["3-Nov-26"])), 1);
check("mixed ISO and DD/MM in one column", countTransactions(grid(["2026-11-03", "15/11/2026"])), 2);

console.log("\n— rows that must still be dropped —");
check("summary lines", countTransactions(grid(["Opening Balance", "-"])), 0);
check("header only", countTransactions(grid([])), 0);

console.log("\n— day-first vs month-first, decided by the column —");
check(
  "a 15 in position 1 means day-first",
  renderFormat("qif", grid(["03/11/2026", "15/11/2026"]), null).includes("D11/03/2026"),
  true
);
check(
  "a 15 in position 2 means month-first",
  renderFormat("qif", grid(["11/03/2026", "11/15/2026"]), null).includes("D11/03/2026"),
  true
);
check("one 31 settles the whole column", readDates(grid(["31/01/2026", "05/02/2026"])).dayFirst, true);

console.log("\n— what the interface is told —");
check("undecidable column is flagged", readDates(grid(["03/11/2026", "05/12/2026"])).guessed, true);
check("decidable column is not flagged", readDates(grid(["03/11/2026", "15/11/2026"])).guessed, false);
check("ISO column is not flagged", readDates(grid(["2026-11-03"])).guessed, false);
check("ISO column reports nonIso false", readDates(grid(["2026-11-03"])).nonIso, false);

console.log(failures ? `\n${failures} FAILING` : "\nall passing");
process.exit(failures ? 1 : 0);
