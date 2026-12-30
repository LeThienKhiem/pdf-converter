"use client";

import { PLANS } from "@/lib/plans";
import Link from "next/link";
import BankStatementEmbed from "@/components/BankStatementEmbed";

type PdfToGsheetToolProps = {
  title?: string;
  subtitle?: string;
  /**
   * Heading level for `title`. Defaults to h2 because the tool is usually
   * embedded under a page that owns the h1; the page whose whole subject is
   * this tool passes "h1" so the document is not left without one.
   */
  titleAs?: "h1" | "h2";
  showExcelLink?: boolean;
  className?: string;
};

/**
 * PDF → Google Sheets.
 *
 * The same converter as the homepage and the Excel tools, with Open in Google
 * Sheets as the main action: it used to run its own extraction, which had no
 * page limit, no preview, no unlock offer and no telemetry — while its search
 * traffic grew past the bank tool's.
 */
export default function PdfToGsheetTool({
  title,
  subtitle,
  titleAs = "h2",
  showExcelLink = true,
  className = "",
}: PdfToGsheetToolProps) {
  const Heading = titleAs;

  return (
    <div className={className}>
      {title && (
        <Heading className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{title}</Heading>
      )}
      {subtitle && <p className="mt-2 text-slate-600">{subtitle}</p>}

      <div className={title || subtitle ? "mt-8" : ""}>
        <BankStatementEmbed
          tool="pdf-to-gsheet"
          output="gsheet"
          noun="document"
          dropLabel="Drop a PDF or photo here, or click to browse"
          footnote={`Long documents or a stack of files? Paid plans start at $${PLANS.weekPass.price} — full documents, 23MB files, no watermark.`}
        />
      </div>

      {showExcelLink && (
        <p className="mt-6 text-sm text-slate-500">
          <Link href="/tools/pdf-to-excel" className="text-blue-600 hover:underline">
            Prefer to download as Excel instead?
          </Link>
        </p>
      )}
    </div>
  );
}
