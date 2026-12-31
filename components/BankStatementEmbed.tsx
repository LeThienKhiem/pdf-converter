"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, FileDown, FileSpreadsheet, FileUp, Loader2 } from "lucide-react";
import * as XLSX from "xlsx-js-style";
import { PLANS } from "@/lib/plans";
import { canGuestConvert, incrementGuestUsage } from "@/lib/pdfUsage";
import QuotaLimitModal, { type QuotaLimitVariant } from "@/components/QuotaLimitModal";
import { createClient } from "@/lib/supabase/client";
import { extractFileClient, PAID_MAX_BYTES, type GridData, type SignedPart } from "@/lib/clientExtract";
import PdfPasswordPrompt from "@/components/PdfPasswordPrompt";
import { FORMAT_LABELS, renderFormat, countTransactions, readDates, type AccountingFormat } from "@/lib/accountingFormats";
import { prepareFile } from "@/lib/pdfPassword";
import { downloadQuickBooksCsv } from "@/lib/quickbooks";
import { savePendingResult, takePendingResult } from "@/lib/pendingResult";
import { peekPendingIntent, takePendingFile } from "@/lib/pendingFile";
import { trackFunnel } from "@/lib/funnel";
import { extractDocumentClient } from "@/lib/clientExtract";
import { isBankGrid, reconcileStatement, type StatementMeta } from "@/lib/bankStatement";
import { bankWorksheet, checksWorksheet } from "@/lib/bankWorkbook";
import ReconciliationBadge from "@/components/ReconciliationBadge";

/** Rows shown in the inline preview — enough to judge the result at a glance. */
const PREVIEW_ROWS = 8;

const WATERMARK_TEXT = "Converted free at invoicetodata.com — upgrade to remove this line";

type ConverterEmbedProps = {
  /** Bank SEO pages: personalises the copy ("Drop your Chase statement here"). */
  bankName?: string;
  /** Extraction tool id — drives server-side logging and bank-only categorisation. */
  tool?: string;
  /** What the upload is called in status copy: "statement", "document". */
  noun?: string;
  dropLabel?: string;
  footnote?: string;
  /**
   * What the result becomes. "gsheet" makes Open in Google Sheets the main
   * action (Excel stays available); the extraction, page gate and unlock flow
   * are the same either way.
   */
  output?: "excel" | "gsheet";
};

/**
 * Compact converter — upload → extract → preview → download, with the full
 * paywall flow (10-page gate, in-place purchase, download wall) built in.
 *
 * Used on the homepage hero and on the bank SEO pages (/tools/bank/[bank]),
 * so visitors convert on the page they landed on instead of being sent away.
 */
export default function BankStatementEmbed({
  bankName,
  tool = "bank-statement-to-excel",
  noun = "statement",
  dropLabel,
  footnote,
  output = "excel",
}: ConverterEmbedProps) {
  const toSheet = output === "gsheet";
  // Per-tool so a result stashed on one page is never restored on another.
  const pendingKey = `itd_pending_embed:${tool}`;
  const [file, setFile] = useState<File | null>(null);
  /** Encrypted PDF waiting on its password — never reaches setFile. */
  const [lockedFile, setLockedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [grid, setGrid] = useState<GridData>([]);
  /** Signed server grids behind `grid` — what /api/gsheet accepts. */
  const [parts, setParts] = useState<SignedPart[]>([]);
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const [creatingSheet, setCreatingSheet] = useState(false);
  const [statement, setStatement] = useState<StatementMeta | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [isPaidExtract, setIsPaidExtract] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The statement extractor found no transactions; the grid is a copy of the page layout. */
  const [layoutFallback, setLayoutFallback] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [modalVariant, setModalVariant] = useState<QuotaLimitVariant>("guest");
  const [pageNotice, setPageNotice] = useState<{ extracted: number; total: number } | null>(null);
  const [unlockFile, setUnlockFile] = useState<File | null>(null);
  const [unlockProgress, setUnlockProgress] = useState<{ done: number; total: number } | null>(null);
  const supabase = useMemo(() => createClient(), []);
  const [resumeDownload, setResumeDownload] = useState(false);
  const resumedDownloadRef = useRef(false);
  const [resumeConvert, setResumeConvert] = useState(false);
  const resumedConvertRef = useRef(false);
  const bank = isBankGrid(grid);
  const check = useMemo(
    () => reconcileStatement(grid, statement, { partial: Boolean(pageNotice) || truncated }),
    [grid, statement, pageNotice, truncated]
  );

  // Restore a result stashed before the sign-in redirect (download wall).
  useEffect(() => {
    const grids = takePendingResult(pendingKey);
    if (grids && grids[0]) {
      queueMicrotask(() => {
        setGrid(grids[0]!.grid);
        setParts(grids[0]!.parts ?? []);
        setStatement(grids[0]!.statement ?? null);
        setTruncated(Boolean(grids[0]!.partial));
      });
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (!session) return;
        trackFunnel("download_resumed", { tool });
        setResumeDownload(true);
      });
    }
  }, [pendingKey, supabase, tool]);

  /** Finish the paid job in place: full extraction, chunked, no re-upload. */
  const runFullUnlock = useCallback(
    async (f: File) => {
      setShowModal(false);
      setError(null);
      setIsExtracting(true);
      setUnlockProgress({ done: 0, total: 1 });
      const outcome = await extractDocumentClient(f, tool, supabase, {
        onProgress: (done, total) => setUnlockProgress({ done, total }),
      });
      if (outcome.ok) {
        setGrid(outcome.grid);
        setParts(outcome.parts ?? []);
        setSheetUrl(null);
        setStatement(outcome.statement ?? null);
        setLayoutFallback(Boolean(outcome.layoutFallback));
        setTruncated(false);
        setIsPaidExtract(outcome.source === "plan" || outcome.source === "credits");
        setPageNotice(null);
        setUnlockFile(null);
      } else {
        setError(outcome.error);
      }
      setUnlockProgress(null);
      setIsExtracting(false);
    },
    [supabase, tool]
  );

  // Back from the Google redirect mid-purchase — resume at the pay step.
  useEffect(() => {
    void (async () => {
      // Peek before taking: a visitor who backs out of the Google prompt and
      // returns must still have their document waiting, not silently dropped.
      const intent = peekPendingIntent();
      if (!intent || intent.tool !== tool) return;
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const pending = await takePendingFile();
      if (!pending) return;
      if (pending.intent.kind === "convert") {
        trackFunnel("convert_resumed", { tool: tool });
        setFile(pending.file);
        setResumeConvert(true);
        return;
      }
      trackFunnel("unlock_resumed", { tool, pagesTotal: pending.intent.pagesTotal });
      setFile(pending.file);
      setUnlockFile(pending.file);
      setPageNotice({ extracted: 10, total: pending.intent.pagesTotal });
      setModalVariant("pages_limit");
      setShowModal(true);
    })();
  }, [supabase, tool]);

  const acceptFile = useCallback(async (f: File | undefined | null) => {
    if (!f) return;
    const okType = f.type === "application/pdf" || f.type.startsWith("image/");
    if (!okType) {
      setError("Only PDF and images are supported.");
      return;
    }
    if (f.size > PAID_MAX_BYTES) {
      setError("File too large. Maximum size is 23MB.");
      return;
    }
    setError(null);
    const prepared = await prepareFile(f);
    if (prepared.state === "locked") {
      setLockedFile(prepared.file);
      return;
    }
    setFile(prepared.file);
  }, []);

  const handleExtract = useCallback(async () => {
    if (!file || isExtracting) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session && !canGuestConvert()) {
      setModalVariant("guest");
      setShowModal(true);
      return;
    }
    if (typeof window !== "undefined" && window.gtag) {
      window.gtag("event", "click_convert", { target_format: toSheet ? "gsheet" : "excel", source: "bank_embed" });
    }
    setIsExtracting(true);
    setError(null);
    setGrid([]);
    setParts([]);
    setSheetUrl(null);
    setStatement(null);

    const outcome = await extractFileClient(file, tool, supabase);
    if (outcome.ok) {
      if (!session) incrementGuestUsage();
      setIsPaidExtract(outcome.source === "plan" || outcome.source === "credits");
      setGrid(outcome.grid);
      setParts(outcome.parts ?? []);
      setStatement(outcome.statement ?? null);
      setLayoutFallback(Boolean(outcome.layoutFallback));
      setTruncated(Boolean(outcome.truncated));
      if (
        outcome.pagesTotal != null &&
        outcome.pagesExtracted != null &&
        outcome.pagesExtracted < outcome.pagesTotal
      ) {
        setPageNotice({ extracted: outcome.pagesExtracted, total: outcome.pagesTotal });
        setUnlockFile(file);
        // Make the offer, as the tool pages do — the amber line alone went
        // unnoticed: 46- and 104-page visitors left without ever seeing it.
        setModalVariant("pages_limit");
        setShowModal(true);
      } else {
        setPageNotice(null);
      }
      if (outcome.truncated) {
        setError(
          `Very long document — extracted the first ${outcome.grid.length} rows. Split the PDF to convert the rest.`
        );
      }
    } else if (outcome.status === 402 || outcome.status === 413 || outcome.status === 401) {
      setModalVariant(
        outcome.reason === "guest_limit"
          ? "guest"
          : outcome.reason === "file_too_large"
            ? "file_too_large"
            : "out_of_credits"
      );
      setShowModal(true);
    } else {
      setError(outcome.error);
    }
    setIsExtracting(false);
  }, [file, isExtracting, supabase, tool, toSheet]);

  // Back from sign-in after the guest limit: run the conversion they asked
  // for, on the stashed file, without a re-upload or a second click.
  useEffect(() => {
    if (!resumeConvert || resumedConvertRef.current || !file) return;
    resumedConvertRef.current = true;
    queueMicrotask(() => void handleExtract());
  }, [resumeConvert, file, handleExtract]);

  const handleDownload = useCallback(async () => {
    if (grid.length === 0) return;
    // Download wall: viewing is free, downloading needs a (free) account.
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      savePendingResult(pendingKey, [{ name: file?.name ?? "bank-statement", grid, statement, partial: truncated, parts }]);
      setModalVariant("download_signin");
      setShowModal(true);
      return;
    }
    const wb = XLSX.utils.book_new();
    if (bank) {
      XLSX.utils.book_append_sheet(wb, bankWorksheet(grid, check, isPaidExtract ? null : WATERMARK_TEXT), "Transactions");
      if (check) XLSX.utils.book_append_sheet(wb, checksWorksheet([{ name: file?.name ?? "Statement", check }]), "Checks");
    } else {
      const rows = isPaidExtract ? grid : [...grid, [], [WATERMARK_TEXT]];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Statement");
    }
    XLSX.writeFile(wb, "bank-statement.xlsx");
    trackFunnel("excel_downloaded", { tool, variant: isPaidExtract ? "paid" : "free" });
  }, [grid, isPaidExtract, supabase, pendingKey, tool, bank, check, file, statement, truncated, parts]);

  /** Put the result in a Google Sheet (signed-in only, like the Excel download). */
  const handleOpenSheet = useCallback(async () => {
    if (parts.length === 0 || creatingSheet) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      savePendingResult(pendingKey, [{ name: file?.name ?? "document", grid, statement, partial: truncated, parts }]);
      setModalVariant("sheet_signin");
      setShowModal(true);
      return;
    }
    setCreatingSheet(true);
    setError(null);
    try {
      const res = await fetch("/api/gsheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parts, fileName: file?.name }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && typeof json.copyUrl === "string") {
        setSheetUrl(json.copyUrl);
      } else {
        setError(json?.error ?? "Couldn't create the Google Sheet. Download the Excel file instead.");
      }
    } catch {
      setError("Network error. Please try again.");
    }
    setCreatingSheet(false);
  }, [parts, creatingSheet, supabase, pendingKey, file, grid, statement, truncated]);

  // Back from sign-in with a restored result: they had already clicked
  // Download (or Open in Google Sheets), so finish it rather than asking for
  // a second click.
  useEffect(() => {
    if (!resumeDownload || resumedDownloadRef.current || grid.length === 0) return;
    resumedDownloadRef.current = true;
    queueMicrotask(() => void (toSheet && parts.length > 0 ? handleOpenSheet() : handleDownload()));
  }, [resumeDownload, grid.length, handleDownload, handleOpenSheet, toSheet, parts.length]);

  const handleQuickBooks = useCallback(() => {
    if (grid.length === 0) return;
    if (!isPaidExtract) {
      setModalVariant("pro_feature");
      setShowModal(true);
      return;
    }
    downloadQuickBooksCsv(grid);
  }, [grid, isPaidExtract]);

  /**
   * Download the statement in an accounting import format.
   *
   * Gated like the spreadsheet rather than like the QuickBooks CSV: these are
   * the formats that make the extraction usable at all for someone importing
   * into Quicken, QuickBooks Desktop or Tally, so putting them behind the
   * paid tier would hold back the point of the tool. The download wall still
   * applies — viewing is free, taking a file needs an account.
   */
  const handleFormat = useCallback(
    async (format: AccountingFormat) => {
      if (grid.length === 0 || countTransactions(grid) === 0) return;
      // Mirrors the render gate above: never write an accounting file from a
      // page-layout extraction.
      if (!isBankGrid(grid) || layoutFallback) return;

      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        savePendingResult(pendingKey, [{ name: file?.name ?? "bank-statement", grid, statement, partial: truncated, parts }]);
        setModalVariant("download_signin");
        setShowModal(true);
        return;
      }

      const { ext, mime } = FORMAT_LABELS[format];
      const blob = new Blob([renderFormat(format, grid, statement)], { type: `${mime};charset=utf-8` });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `bank-statement.${ext}`;
      a.click();
      URL.revokeObjectURL(url);

      trackFunnel("format_downloaded", { tool, variant: format });
    },
    [grid, supabase, pendingKey, statement, truncated, tool, parts, file, layoutFallback]
  );

  return (
    <div className="rounded-2xl border-2 border-[#217346]/30 bg-white p-6 shadow-md sm:p-8">
    {lockedFile && (
      <PdfPasswordPrompt
        file={lockedFile}
        onCancel={() => setLockedFile(null)}
        onUnlocked={(unlocked) => { setLockedFile(null); setError(null); setFile(unlocked); }}
      />
    )}
      <label
        onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={(e) => { e.preventDefault(); setIsDragging(false); }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void acceptFile(e.dataTransfer.files?.[0]);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
          isDragging ? "border-blue-500 bg-blue-50/50" : "border-slate-300 hover:border-slate-400 hover:bg-slate-50/50"
        }`}
      >
        <input
          type="file"
          accept=".pdf,image/*"
          className="sr-only"
          onChange={(e) => { void acceptFile(e.target.files?.[0]); e.target.value = ""; }}
          aria-label={bankName ? `Upload ${bankName} statement` : `Upload ${noun}`}
        />
        <FileUp className="h-9 w-9 text-slate-400" aria-hidden />
        <span className="mt-3 font-medium text-slate-700">
          {file ? file.name : dropLabel ?? (bankName ? `Drop your ${bankName} statement here` : "Drop your PDF here or click to browse")}
        </span>
        <span className="mt-1 text-sm text-slate-500">
          PDF or photo. See the result free, sign in free to download.
        </span>
      </label>

      {error && (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}

      {grid.length === 0 ? (
        <button
          type="button"
          onClick={handleExtract}
          disabled={!file || isExtracting}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#217346] px-4 py-3.5 font-semibold text-white shadow-sm transition-colors hover:bg-[#1d603d] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isExtracting ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              {unlockProgress && unlockProgress.total > 1
                ? `Extracting batch ${unlockProgress.done + 1} of ${unlockProgress.total}…`
                : `Extracting your ${noun}…`}
            </>
          ) : toSheet ? (
            "Convert to Google Sheets — Free"
          ) : (
            "Convert to Excel — Free"
          )}
        </button>
      ) : (
        <div className="mt-4 space-y-3">
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
            ✓ Extracted {bank ? `${grid.length - 1} transactions` : `${grid.length} rows`} from your {noun}
          </p>
          {layoutFallback && (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700" role="status">
              {"We couldn't find a transaction table in this document, so here it is exactly as laid out on the page."}
            </p>
          )}
          {check && (
            <ReconciliationBadge
              check={check}
              pages={pageNotice}
              onUnlock={pageNotice ? () => { setModalVariant("pages_limit"); setShowModal(true); } : undefined}
            />
          )}
          {/* Preview before the wall: seeing their own data in rows and
              columns is what makes the sign-in-to-download ask worth it. */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 text-left">
            <table className="min-w-full text-xs">
              <tbody className="divide-y divide-slate-100">
                {grid.slice(0, PREVIEW_ROWS).map((row, i) => (
                  <tr key={i} className={i === 0 ? "bg-slate-50 font-semibold text-slate-700" : "text-slate-600"}>
                    {row.map((cell, j) => (
                      <td key={j} className="whitespace-nowrap px-2.5 py-1.5">
                        {cell ?? ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {grid.length > PREVIEW_ROWS && (
            <p className="text-xs text-slate-500">
              Showing {PREVIEW_ROWS} of {grid.length} rows — the {toSheet ? "sheet" : "download"} has all of them.
            </p>
          )}
          {pageNotice && (
            <button
              type="button"
              onClick={() => { setModalVariant("pages_limit"); setShowModal(true); }}
              className="block w-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left text-sm text-amber-900 transition-colors hover:bg-amber-100"
            >
              <strong>First {pageNotice.extracted} of {pageNotice.total} pages extracted.</strong>{" "}
              Unlock the rest of this {noun} — ${PLANS.weekPass.price} →
            </button>
          )}
          {toSheet && sheetUrl && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3" role="status">
              <a
                href={sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-[#0F9D58] px-4 py-3 font-semibold text-white shadow-sm transition-colors hover:bg-[#0b8043]"
              >
                <FileSpreadsheet className="h-5 w-5" aria-hidden />
                Open your Google Sheet
                <ExternalLink className="h-4 w-4" aria-hidden />
              </a>
              <p className="mt-2 text-xs text-emerald-900">
                Google asks you to make a copy, which saves the sheet to your own Drive. Do it today: we delete our copy within 2 days.
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            {toSheet && !sheetUrl && (
              <button
                type="button"
                onClick={() => void handleOpenSheet()}
                disabled={creatingSheet || parts.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0F9D58] px-4 py-3 font-semibold text-white shadow-sm transition-colors hover:bg-[#0b8043] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {creatingSheet ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                ) : (
                  <FileSpreadsheet className="h-5 w-5" aria-hidden />
                )}
                {creatingSheet ? "Creating your sheet…" : "Open in Google Sheets"}
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              className={
                toSheet
                  ? "inline-flex items-center gap-2 rounded-xl border border-blue-600 bg-white px-4 py-3 font-semibold text-blue-700 transition-colors hover:bg-blue-50"
                  : "inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white shadow-sm transition-colors hover:bg-blue-700"
              }
            >
              <FileDown className="h-5 w-5" aria-hidden />
              Download Excel
            </button>
            <button
              type="button"
              onClick={handleQuickBooks}
              className="inline-flex items-center gap-2 rounded-xl border border-[#217346] bg-white px-4 py-3 font-semibold text-[#217346] transition-colors hover:bg-emerald-50"
            >
              Export for QuickBooks
              {!isPaidExtract && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">Pro</span>
              )}
            </button>
          </div>
          {/*
            `bank && !layoutFallback`: the accounting formats only make sense
            for a real transaction table. When the statement extractor finds
            nothing and the layout prompt answers instead (layoutFallback),
            the grid is a copy of the page, and a QIF built from whatever
            happens to sit in its first columns would be a garbage import.
            Strict-ISO date matching used to hide these by accident; now that
            the date reader accepts the shapes statements really print, the
            guard has to be explicit.
          */}
          {bank && !layoutFallback && countTransactions(grid) > 0 && (
            <div className="mt-4">
              <p className="text-sm text-slate-600">
                Or download for your accounting software:
              </p>
              {/*
                Shown only when the statement's dates were not ISO and nothing
                in the column settled day-first against month-first — then the
                export assumed day-first. One line here is cheap; a silent
                month/day swap reaches the reader's ledger as entries in the
                wrong month, and QIF, IIF and Tally carry no balance for the
                closing-figure check to catch it.
              */}
              {readDates(grid).guessed && (
                <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  This statement prints dates as numbers only, and every one falls in the
                  first 12 days of its month — so <strong>day/month order could not be
                  determined</strong>. The export reads them as day first
                  (01/02 = 1 February). Check the first row against your statement before
                  importing.
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {(Object.keys(FORMAT_LABELS) as AccountingFormat[]).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => void handleFormat(fmt)}
                    title={FORMAT_LABELS[fmt].note}
                    className="inline-flex flex-col items-start rounded-lg border border-slate-300 bg-white px-3 py-2 text-left transition-colors hover:border-blue-400 hover:bg-blue-50"
                  >
                    <span className="text-sm font-semibold text-slate-800">{FORMAT_LABELS[fmt].label}</span>
                    <span className="text-xs text-slate-500">{FORMAT_LABELS[fmt].note}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <p className="text-xs text-slate-500">
            {footnote ??
              (bankName
                ? `Converting a whole year of ${bankName} statements? Paid plans unlock batch upload and 23MB files.`
                : `Long documents or a stack of files? Paid plans start at $${PLANS.weekPass.price} — full documents, 23MB files, no watermark.`)}
          </p>
        </div>
      )}

      <QuotaLimitModal
        open={showModal}
        onClose={() => setShowModal(false)}
        variant={modalVariant}
        unlockContext={
          unlockFile && pageNotice
            ? { file: unlockFile, tool, pagesTotal: pageNotice.total }
            : null
        }
        retryContext={modalVariant === "guest" && file ? { file, tool } : null}
        onPurchased={unlockFile ? () => void runFullUnlock(unlockFile) : undefined}
      />
    </div>
  );
}
