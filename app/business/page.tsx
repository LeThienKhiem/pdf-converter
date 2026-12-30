import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

// Every claim on this page must match the product. An earlier version promised
// API access, no file size limits and uncapped usage; none of those existed.

export const metadata: Metadata = {
  title: "Bank Statement Conversion for Bookkeepers and Accountants",
  description:
    "Convert client bank statement PDFs to Excel, up to 20 files at a time, with a balance check on each statement. Export to QuickBooks CSV, OFX, QIF or Tally.",
  alternates: { canonical: "/business" },
};

const FEATURES = [
  {
    title: "Convert a client's year in one go",
    body: "Add up to 20 statements at once on a paid plan. They come back as one workbook with a sheet for each file.",
  },
  {
    title: "See which rows to check",
    body: "When a statement prints its balances, we compare them with the extracted rows. Anything that doesn't add up is highlighted in the Excel file.",
  },
  {
    title: "Work from scans and photos",
    body: "Digital PDFs, scanned pages and phone photos all work. Password-protected PDFs open once you enter the password.",
  },
  {
    title: "Import into your ledger",
    body: "Download Excel or a QuickBooks CSV. Single statements also export to OFX, QIF, IIF and Tally.",
  },
];

const LIMITS = [
  "Files can be up to 23 MB each on paid plans.",
  "AI can misread a digit, especially on scans. Review flagged rows before you import.",
  "The balance check can't detect a wrong date or description.",
  "There is no public API yet. Tell us if you need one.",
];

export default function BusinessPage() {
  return (
    <main className="min-h-screen bg-white text-slate-900">
      <section className="border-b border-slate-200 bg-slate-50">
        <div className="mx-auto max-w-4xl px-4 py-20 text-center sm:px-6 lg:px-8">
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
            Client bank statements to Excel, with the balances checked
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-600">
            For bookkeepers and accountants who receive PDFs instead of a bank feed.
          </p>
          <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/tools/bank-statement-to-excel"
              className="inline-flex items-center gap-2 rounded-lg bg-green-700 px-6 py-3.5 text-base font-semibold text-white hover:bg-green-800"
            >
              Try one statement free
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link
              href="/contact"
              className="rounded-lg border-2 border-slate-300 bg-white px-6 py-3 text-base font-semibold text-slate-700 hover:border-slate-400"
            >
              Ask about your firm
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8" aria-labelledby="features-heading">
        <h2 id="features-heading" className="text-2xl font-bold tracking-tight">
          What you get
        </h2>
        <dl className="mt-8 grid gap-x-12 gap-y-10 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <div key={f.title}>
              <dt className="text-lg font-semibold">{f.title}</dt>
              <dd className="mt-2 text-slate-600">{f.body}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="border-t border-slate-200 bg-slate-50" aria-labelledby="limits-heading">
        <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8">
          <h2 id="limits-heading" className="text-2xl font-bold tracking-tight">
            Know the limits first
          </h2>
          <ul className="mt-6 list-disc space-y-3 pl-5 text-slate-700">
            {LIMITS.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <p className="mt-8 text-slate-700">
            See{" "}
            <Link href="/pricing" className="font-semibold text-green-800 underline">
              plans and prices
            </Link>
            , or{" "}
            <Link href="/contact" className="font-semibold text-green-800 underline">
              send us a message
            </Link>{" "}
            if your firm needs more.
          </p>
        </div>
      </section>
    </main>
  );
}
