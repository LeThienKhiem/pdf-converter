"use client";

import { BANK_HEADER, parseAmount, type BankGrid, type StatementMeta } from "@/lib/bankStatement";

/**
 * Export the extracted statement in the formats accounting software imports
 * directly, rather than only as a spreadsheet somebody has to map by hand.
 *
 * Why these four and not the obvious two
 * --------------------------------------
 * QBO and QFX are the formats people ask for most, and both are deliberately
 * left out. Intuit's own OFX partner documentation states that "Web Connect
 * and Direct Connect are directly associated with a contracted Intuit
 * Branding ID (BID)" — the identifier is part of a contract between Intuit and
 * a financial institution, not a value a third party can issue itself. The
 * workaround circulating among converter tools is to put some bank's BID in
 * the file anyway, which makes it claim to have come from an institution's
 * Web Connect service when it did not. Intuit points developers at its
 * Accounting API for writing data instead.
 *
 * QFX is the same shape of gate on Quicken's side (a separate company since
 * 2016, with its own branding identifier).
 *
 * This is a narrower loss than it first appears — see OFX below.
 *
 * What is here are open formats that need no vendor's permission:
 *
 *   QIF    Quicken Interchange Format. Plain text, no identifiers, read by
 *          Quicken, GnuCash, Banktivity, YNAB imports and many others.
 *   OFX    Open Financial Exchange 1.0.2, SGML form. An open spec, and the
 *          reason the missing QBO matters less than it looks: Intuit's own
 *          help pages list .ofx among the file types QuickBooks Online
 *          accepts for a manual bank upload, alongside .csv, .qbo and .qfx.
 *          So Online users are served by this file; it is QuickBooks Desktop
 *          Web Connect that strictly wants a .qbo, and IIF covers Desktop.
 *          The <INTU.BID> that would turn this into a QBO is omitted.
 *   IIF    Intuit Interchange Format for QuickBooks Desktop. Tab-delimited
 *          and documented by Intuit as an import path; no identifier gate.
 *   Tally  Tally's XML import envelope. Tally is the dominant SMB accounting
 *          package in India, which is 41% of this site's search clicks.
 *
 * Every writer takes the same BankGrid the spreadsheet export uses, so what
 * the reader downloads is the same extraction in a different envelope.
 */

export type AccountingFormat = "qif" | "ofx" | "iif" | "tally";

export const FORMAT_LABELS: Record<AccountingFormat, { label: string; ext: string; mime: string; note: string }> = {
  qif: { label: "QIF", ext: "qif", mime: "application/qif", note: "Quicken, GnuCash, YNAB, Banktivity" },
  ofx: { label: "OFX", ext: "ofx", mime: "application/x-ofx", note: "QuickBooks Online, Quicken, Xero" },
  iif: { label: "IIF", ext: "iif", mime: "text/plain", note: "QuickBooks Desktop" },
  tally: { label: "Tally XML", ext: "xml", mime: "application/xml", note: "Tally ERP / TallyPrime" },
};

/** One transaction, normalised out of the grid. */
type Txn = {
  /** ISO yyyy-mm-dd, or null when the row had no parseable date. */
  date: string | null;
  description: string;
  /** Signed: negative for money out, positive for money in. */
  amount: number;
};

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** Four-digit year from a 2- or 4-digit field. 26 -> 2026, 98 -> 1998. */
function fullYear(y: number): number {
  if (y >= 1000) return y;
  return y < 70 ? 2000 + y : 1900 + y;
}

const isoDate = (y: number, m: number, d: number): string | null =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31
    ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
    : null;

/** Two numbers and a year, in the order the column was found to use. */
type NumericDate = { a: number; b: number; year: number };

/**
 * Split a date cell into its parts without deciding what they mean.
 *
 * Returns an ISO string directly for the unambiguous forms — the ISO the
 * extractor is asked for, and the ones naming the month ("03 Nov 2026",
 * "Nov 3, 2026"). Returns a NumericDate for the ambiguous all-digit forms,
 * where 03/11/2026 could be 3 November or 11 March and only the rest of the
 * column can say which.
 */
function splitDate(raw: unknown): { date: string } | { parts: NumericDate } | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;

  // yyyy-mm-dd (and yyyy/mm/dd) — what BANK_SYSTEM_PROMPT asks for.
  const isoM = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoM) {
    const d = isoDate(Number(isoM[1]), Number(isoM[2]), Number(isoM[3]));
    return d ? { date: d } : null;
  }

  // 03 Nov 2026 / 3-Nov-26 / 03 November 2026
  const dMonY = s.match(/^(\d{1,2})[\s\-/.]*([A-Za-z]{3,9})[\s\-/.,]*(\d{2,4})$/);
  if (dMonY) {
    const m = MONTHS[dMonY[2].toLowerCase().slice(0, 4)] ?? MONTHS[dMonY[2].toLowerCase().slice(0, 3)];
    const d = m ? isoDate(fullYear(Number(dMonY[3])), m, Number(dMonY[1])) : null;
    if (d) return { date: d };
  }

  // Nov 3, 2026 / November 03 2026
  const monDY = s.match(/^([A-Za-z]{3,9})[\s\-/.]*(\d{1,2})[\s\-/.,]+(\d{2,4})$/);
  if (monDY) {
    const m = MONTHS[monDY[1].toLowerCase().slice(0, 4)] ?? MONTHS[monDY[1].toLowerCase().slice(0, 3)];
    const d = m ? isoDate(fullYear(Number(monDY[3])), m, Number(monDY[2])) : null;
    if (d) return { date: d };
  }

  // dd/mm/yyyy or mm/dd/yyyy — order unknown until the column is seen.
  const num = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (num) {
    const a = Number(num[1]), b = Number(num[2]), year = fullYear(Number(num[3]));
    if (a >= 1 && a <= 31 && b >= 1 && b <= 31) return { parts: { a, b, year } };
  }

  return null;
}

/**
 * Decide whether an all-digit date column is day-first or month-first.
 *
 * Read from the whole column rather than row by row: a value above 12 in one
 * position rules that position out as the month, and one such row settles the
 * question for every other row. A statement usually has dozens of dates, so
 * this resolves in nearly every real file.
 *
 * When nothing in the column disambiguates — a short statement whose every
 * date falls in the first twelve days — it returns "dmy". That is the
 * convention in India, Pakistan, the UK and South Africa, which is where this
 * site's converting traffic is, and it is also the ISO-adjacent reading. The
 * caller is told the choice was a guess so the interface can say so, because
 * silently posting March entries into November would be worse than the
 * dropped rows this replaces.
 */
function inferDayFirst(parts: NumericDate[]): { dayFirst: boolean; guessed: boolean } {
  const aOver12 = parts.some((p) => p.a > 12);
  const bOver12 = parts.some((p) => p.b > 12);
  if (aOver12 && !bOver12) return { dayFirst: true, guessed: false };
  if (bOver12 && !aOver12) return { dayFirst: false, guessed: false };
  // Both over 12 means the column is not a consistent date column at all;
  // treat it like the undecidable case rather than picking a side.
  return { dayFirst: true, guessed: true };
}

/** What a conversion had to assume about the dates, for the interface to report. */
export type DateReading = { nonIso: boolean; dayFirst: boolean; guessed: boolean };

/**
 * Pull transactions out of the grid.
 *
 * Rows without a date or without any amount are dropped rather than written
 * as zero-value entries — an accounting import treats those as real
 * transactions, and a statement's header or summary lines are not.
 *
 * Dates: BANK_SYSTEM_PROMPT asks for yyyy-mm-dd, but it also tells the model
 * to copy the date as printed when the year cannot be determined, and models
 * do not comply perfectly. This used to require strict ISO and drop every
 * other shape, which silently hid the accounting-format buttons on a whole
 * statement (countTransactions returned 0) or, on a mixed column, silently
 * left transactions out of a file that did download. Both failures were
 * invisible to the reader, and the running-balance check cannot catch them
 * because QIF, IIF and Tally carry no balance.
 */
function toTransactions(grid: BankGrid, reading?: { out: DateReading }): Txn[] {
  const out: Txn[] = [];
  const hasHeader = grid[0]?.[0]?.toLowerCase?.() === BANK_HEADER[0].toLowerCase();
  const rows = grid.slice(hasHeader ? 1 : 0);

  // First pass: split every date cell, so the column decides its own order.
  const split = rows.map((r) => splitDate(r[0]));
  const ambiguous = split.filter((s): s is { parts: NumericDate } => !!s && "parts" in s).map((s) => s.parts);
  const { dayFirst, guessed } = inferDayFirst(ambiguous);
  if (reading) {
    reading.out = { nonIso: ambiguous.length > 0, dayFirst, guessed: guessed && ambiguous.length > 0 };
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const [, rawDesc, rawDebit, rawCredit] = row;
    const s = split[i];
    let date: string | null = null;
    if (s && "date" in s) date = s.date;
    else if (s) {
      const { a, b, year } = s.parts;
      date = dayFirst ? isoDate(year, b, a) : isoDate(year, a, b);
    }
    if (!date) continue;

    const debit = parseAmount(rawDebit);
    const credit = parseAmount(rawCredit);
    if (debit === null && credit === null) continue;

    // Debit is money leaving the account, so it is negative in every one of
    // these formats; a statement that prints it unsigned still means out.
    const amount = credit !== null && credit !== 0 ? Math.abs(credit) : -Math.abs(debit ?? 0);
    if (amount === 0) continue;

    out.push({ date, description: (rawDesc ?? "").trim() || "Transaction", amount });
  }
  return out;
}

const two = (n: number) => String(n).padStart(2, "0");

/** yyyymmdd, the date form OFX and Tally both use. */
function compactDate(iso: string): string {
  return iso.replace(/-/g, "");
}

/** mm/dd/yyyy, the date form QIF and IIF use. */
function usDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${two(Number(m))}/${two(Number(d))}/${y}`;
}

function xmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * QIF — Quicken Interchange Format.
 *
 * Record per transaction, fields keyed by a leading letter, terminated by a
 * lone "^". !Type:Bank is the account type; amounts are signed decimal.
 */
export function toQIF(grid: BankGrid): string {
  const lines = ["!Type:Bank"];
  for (const t of toTransactions(grid)) {
    lines.push(`D${usDate(t.date!)}`);
    lines.push(`T${t.amount.toFixed(2)}`);
    lines.push(`P${t.description}`);
    lines.push("^");
  }
  return lines.join("\r\n") + "\r\n";
}

/**
 * OFX 1.0.2 in its SGML form — the one with the header block and unclosed
 * tags, which is what importers of this version expect.
 *
 * No <INTU.BID>: including one is what would make this a QBO, and we have no
 * right to any institution's value. FITID has to be unique per transaction
 * within the account or importers deduplicate wrongly, so it is built from
 * the date, the index and the amount.
 */
export function toOFX(grid: BankGrid, meta: StatementMeta | null): string {
  const txns = toTransactions(grid);
  const currency = (meta?.currency || "USD").toUpperCase().slice(0, 3);
  const now = new Date();
  const stamp =
    `${now.getUTCFullYear()}${two(now.getUTCMonth() + 1)}${two(now.getUTCDate())}` +
    `${two(now.getUTCHours())}${two(now.getUTCMinutes())}${two(now.getUTCSeconds())}`;

  const start = meta?.periodStart ?? txns[0]?.date ?? null;
  const end = meta?.periodEnd ?? txns[txns.length - 1]?.date ?? null;

  const body = txns
    .map((t, i) => {
      const kind = t.amount < 0 ? "DEBIT" : "CREDIT";
      const fitid = `${compactDate(t.date!)}${String(i).padStart(4, "0")}${Math.round(Math.abs(t.amount) * 100)}`;
      return [
        "<STMTTRN>",
        `<TRNTYPE>${kind}`,
        `<DTPOSTED>${compactDate(t.date!)}`,
        `<TRNAMT>${t.amount.toFixed(2)}`,
        `<FITID>${fitid}`,
        `<NAME>${t.description.slice(0, 32)}`,
        "</STMTTRN>",
      ].join("\n");
    })
    .join("\n");

  return [
    "OFXHEADER:100",
    "DATA:OFXSGML",
    "VERSION:102",
    "SECURITY:NONE",
    "ENCODING:USASCII",
    "CHARSET:1252",
    "COMPRESSION:NONE",
    "OLDFILEUID:NONE",
    "NEWFILEUID:NONE",
    "",
    "<OFX>",
    "<SIGNONMSGSRSV1><SONRS>",
    "<STATUS><CODE>0<SEVERITY>INFO</STATUS>",
    `<DTSERVER>${stamp}`,
    "<LANGUAGE>ENG",
    "</SONRS></SIGNONMSGSRSV1>",
    "<BANKMSGSRSV1><STMTTRNRS>",
    "<TRNUID>1",
    "<STATUS><CODE>0<SEVERITY>INFO</STATUS>",
    "<STMTRS>",
    `<CURDEF>${currency}`,
    "<BANKACCTFROM><BANKID>000000000<ACCTID>STATEMENT<ACCTTYPE>CHECKING</BANKACCTFROM>",
    "<BANKTRANLIST>",
    start ? `<DTSTART>${compactDate(start)}` : "",
    end ? `<DTEND>${compactDate(end)}` : "",
    body,
    "</BANKTRANLIST>",
    meta?.closing !== null && meta?.closing !== undefined
      ? `<LEDGERBAL><BALAMT>${meta.closing.toFixed(2)}<DTASOF>${end ? compactDate(end) : stamp.slice(0, 8)}</LEDGERBAL>`
      : "",
    "</STMTRS>",
    "</STMTTRNRS></BANKMSGSRSV1>",
    "</OFX>",
  ]
    .filter((l) => l !== "")
    .join("\n");
}

/**
 * IIF — tab-delimited, for QuickBooks Desktop.
 *
 * Each transaction is a TRNS line, one or more SPL lines, then ENDTRNS. The
 * split mirrors the transaction with the opposite sign, which is what makes
 * the entry balance; it is posted to Uncategorized so the reader codes it in
 * QuickBooks rather than having a guess imposed.
 */
export function toIIF(grid: BankGrid): string {
  const lines = [
    ["!TRNS", "TRNSID", "TRNSTYPE", "DATE", "ACCNT", "NAME", "AMOUNT", "MEMO"].join("\t"),
    ["!SPL", "SPLID", "TRNSTYPE", "DATE", "ACCNT", "NAME", "AMOUNT", "MEMO"].join("\t"),
    ["!ENDTRNS"].join("\t"),
  ];
  toTransactions(grid).forEach((t, i) => {
    const type = t.amount < 0 ? "CHECK" : "DEPOSIT";
    const date = usDate(t.date!);
    const memo = t.description.replace(/\t/g, " ");
    lines.push(["TRNS", String(i + 1), type, date, "Bank Account", "", t.amount.toFixed(2), memo].join("\t"));
    lines.push(["SPL", String(i + 1), type, date, "Uncategorized Expense", "", (-t.amount).toFixed(2), memo].join("\t"));
    lines.push("ENDTRNS");
  });
  return lines.join("\r\n") + "\r\n";
}

/**
 * Tally XML import envelope.
 *
 * Vouchers are Receipt for money in and Payment for money out, each with the
 * pair of ledger entries Tally requires. The bank ledger is named generically
 * because we do not know the reader's chart of accounts; Tally prompts for an
 * unknown ledger on import rather than failing, so a name they recognise and
 * can remap is better than a guess that looks authoritative.
 */
export function toTallyXML(grid: BankGrid): string {
  const vouchers = toTransactions(grid)
    .map((t) => {
      const isIn = t.amount > 0;
      const abs = Math.abs(t.amount).toFixed(2);
      const type = isIn ? "Receipt" : "Payment";
      const party = xmlEscape(t.description.slice(0, 64));
      // Tally signs ledger amounts: negative is a debit, positive a credit.
      const bankAmt = isIn ? `-${abs}` : abs;
      const otherAmt = isIn ? abs : `-${abs}`;
      return `   <TALLYMESSAGE xmlns:UDF="TallyUDF">
    <VOUCHER VCHTYPE="${type}" ACTION="Create">
     <DATE>${compactDate(t.date!)}</DATE>
     <VOUCHERTYPENAME>${type}</VOUCHERTYPENAME>
     <NARRATION>${party}</NARRATION>
     <ALLLEDGERENTRIES.LIST>
      <LEDGERNAME>Bank Account</LEDGERNAME>
      <ISDEEMEDPOSITIVE>${isIn ? "Yes" : "No"}</ISDEEMEDPOSITIVE>
      <AMOUNT>${bankAmt}</AMOUNT>
     </ALLLEDGERENTRIES.LIST>
     <ALLLEDGERENTRIES.LIST>
      <LEDGERNAME>Suspense</LEDGERNAME>
      <ISDEEMEDPOSITIVE>${isIn ? "No" : "Yes"}</ISDEEMEDPOSITIVE>
      <AMOUNT>${otherAmt}</AMOUNT>
     </ALLLEDGERENTRIES.LIST>
    </VOUCHER>
   </TALLYMESSAGE>`;
    })
    .join("\n");

  return `<ENVELOPE>
 <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
 <BODY>
  <IMPORTDATA>
   <REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC>
   <REQUESTDATA>
${vouchers}
   </REQUESTDATA>
  </IMPORTDATA>
 </BODY>
</ENVELOPE>
`;
}

/** Render the grid in one of the supported formats. */
export function renderFormat(
  format: AccountingFormat,
  grid: BankGrid,
  meta: StatementMeta | null
): string {
  switch (format) {
    case "qif":
      return toQIF(grid);
    case "ofx":
      return toOFX(grid, meta);
    case "iif":
      return toIIF(grid);
    case "tally":
      return toTallyXML(grid);
  }
}

/** How many transactions a given grid would export — for an empty-state check. */
export function countTransactions(grid: BankGrid): number {
  return toTransactions(grid).length;
}

/**
 * What the date column turned out to be, for the interface to report.
 *
 * Only worth showing when `guessed` is true: the statement's dates were not
 * ISO and nothing in the column settled day-first against month-first, so the
 * export assumed day-first. Saying so costs one line and lets the reader
 * catch a month/day swap before it reaches their ledger; staying quiet would
 * put the wrong month in their books with no sign anything was assumed.
 */
export function readDates(grid: BankGrid): DateReading {
  const box = { out: { nonIso: false, dayFirst: true, guessed: false } as DateReading };
  toTransactions(grid, box);
  return box.out;
}
