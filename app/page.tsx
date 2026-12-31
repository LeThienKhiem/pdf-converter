import Link from "next/link";
import BankStatementEmbed from "@/components/BankStatementEmbed";
import SampleStatement from "@/components/SampleStatement";
import { PLANS } from "@/lib/plans";
import {
  ArrowRight,
  Calculator,
  FileBarChart,
  FileDown,
  FileSpreadsheet,
  ScanLine,
  Scale,
  ShieldCheck,
  Sparkles,
  Upload,
} from "lucide-react";

const TOOLS = [
  {
    icon: FileBarChart,
    title: "AI PDF to Excel Converter",
    body: "Extract line items, totals, vendor details, and due dates from invoices and receipts. Works with native PDFs and scanned images.",
    href: "/tools/pdf-to-excel",
  },
  {
    icon: Calculator,
    title: "Bank Statement Extractor",
    body: "Turn PDF bank statements into Excel or CSV with dates, descriptions, debits, credits, and running balances, ready for Xero, QuickBooks, or your own spreadsheet.",
    href: "/tools/bank-statement-to-excel",
  },
  {
    icon: FileSpreadsheet,
    title: "PDF to Google Sheets",
    body: "Open the extracted table as a Google Sheet and save a copy to your own Drive, so your team can work on it together.",
    href: "/tools/pdf-to-gsheet",
  },
];

const FEATURES = [
  {
    icon: Scale,
    title: "Balance check on bank statements",
    body: "When a statement prints its balances, the bank statement converter checks that every line adds up and marks the rows that don't, so you know where to look before you import.",
  },
  {
    icon: ScanLine,
    title: "Layout-aware extraction",
    body: "Anthropic's Claude reads your document as a visual page, so rows, columns, and section headers stay in place, including on scans and photos.",
  },
  {
    icon: FileSpreadsheet,
    title: "Excel & Google Sheets",
    body: "Download a styled Excel file or open the table in Google Sheets. Bank statements can also be exported for accounting software.",
  },
];

const STEPS = [
  { icon: Upload, title: "Upload", body: "Drop a PDF or image. Free files can be up to 5MB." },
  { icon: Sparkles, title: "Extract", body: "AI turns the page into a table. You see the result on screen, no account needed." },
  { icon: FileDown, title: "Download or Copy", body: "Sign in free to download the Excel file or open it in Google Sheets." },
];

const AUDIENCES = [
  {
    title: "Accountants & Bookkeepers",
    body: "Convert client invoices, bank statements, and receipts into structured data, and spend the time on review instead of typing.",
  },
  {
    title: "Small Business Owners",
    body: "Turn vendor bills and receipts into clean spreadsheets for your bookkeeper or tax preparer.",
  },
  {
    title: "Auditors & Financial Analysts",
    body: "Pull tables out of annual reports, filings, and tax documents without re-typing them.",
  },
];

const FAQS = [
  {
    q: "What file types are supported?",
    a: "PDF files and images (JPEG, PNG, WebP, GIF).",
  },
  {
    q: "Is the PDF to Excel converter free?",
    a: `Yes. Your first conversion needs no account, and you can see the result on screen. Downloading the file needs a free account, which also gives you 3 pages every month. If you need more, a Week Pass is $${PLANS.weekPass.price} for ${PLANS.weekPass.pages} pages, and Pro is $${PLANS.pro.price} a month for ${PLANS.pro.pages} pages.`,
  },
  {
    q: "How accurate is the extraction?",
    a: "Clean digital PDFs convert best. Skewed, blurry, or low-resolution scans can produce mistakes, so aim for 300 DPI or a sharp photo. The bank statement converter checks the running balance and marks rows that don't add up. Always review the numbers before you import them.",
  },
  {
    q: "Do you store my documents?",
    a: "We don't keep your uploaded file or your Excel output after the conversion. To read the document we send it to Anthropic, which makes the Claude AI model. Anthropic says it deletes this data within 30 days by default and does not train its models on it. If you choose Google Sheets, we create the sheet in our own Google Drive and share it by link so that you can copy it.",
  },
  {
    q: "Can the AI extract data from password-protected bank statements?",
    a: "Yes. Drop the file and enter its password. The PDF is unlocked inside your browser, and the password is never sent to us.",
  },
  {
    q: "Does the converter support multiple languages and international currencies?",
    a: "Yes. It reads currency symbols such as EUR, GBP, JPY, and AUD, and both DD/MM/YYYY and MM/DD/YYYY dates. When a date could be read either way, check the first rows against your document.",
  },
  {
    q: "What is the maximum file size and page limit for uploads?",
    a: "Free conversions accept files up to 5MB and extract the first 10 pages. Paid plans accept files up to 23MB and extract every page, within your plan's page allowance.",
  },
  {
    q: "Will the downloaded Excel file be ready to import into Xero or QuickBooks?",
    a: "The bank statement converter gives you Date, Description, Debit, Credit, and Balance columns that you can map in Xero, QuickBooks Online, or Sage.",
  },
  {
    q: "Can I process multiple PDF files at the same time?",
    a: "Yes, on paid plans. You can convert up to 20 files at once.",
  },
];

const h2 = "text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl";
const iconBox = "flex h-12 w-12 items-center justify-center rounded-lg bg-blue-50 text-blue-600";
const card = "flex flex-col rounded-xl border border-slate-200 bg-white p-6 shadow-sm";

export default function Home() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <main>
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-slate-200/80 bg-gradient-to-b from-slate-50 to-white px-4 py-16 sm:px-6 sm:py-20 lg:px-8" aria-labelledby="hero-heading">
          <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_80%_50%_at_50%_-20%,rgba(37,99,235,0.08),transparent)]" />
          <div className="mx-auto max-w-4xl text-center">
            <h1 id="hero-heading" className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-5xl">
              Automate Financial Data Entry with AI
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-600 sm:text-xl">
              Drop an invoice, receipt or bank statement and get a clean Excel file. For statements, our{" "}
              <Link href="/tools/bank-statement-to-excel" className="font-medium text-blue-600 hover:underline">
                bank statement converter
              </Link>{" "}
              also checks that the balances add up.
            </p>
          </div>

          {/* The converter itself, above the fold. Every click between landing
              and uploading is a place to lose the visitor, so the homepage
              no longer routes them to a tool page first. */}
          <div className="mx-auto mt-8 max-w-2xl">
            <BankStatementEmbed
              tool="pdf-to-excel"
              noun="document"
              dropLabel="Drop your PDF, invoice or bank statement here"
            />
            <SampleStatement linkToTool />
            <p className="mt-4 text-center text-sm text-slate-500">
              Prefer Google Sheets?{" "}
              <Link href="/tools/pdf-to-gsheet" className="font-medium text-blue-600 hover:underline">
                Convert straight into a sheet →
              </Link>
            </p>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="px-4 py-14 sm:px-6 lg:px-8" aria-labelledby="features-heading">
          <div className="mx-auto max-w-6xl">
            <h2 id="features-heading" className={h2}>Why Choose Our AI Converter?</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <div key={title} className={card}>
                  <div className={iconBox}><Icon className="h-6 w-6" aria-hidden /></div>
                  <h3 className="mt-4 text-lg font-semibold text-slate-900">{title}</h3>
                  <p className="mt-2 text-slate-600">{body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-y border-slate-200/80 bg-slate-50/50 px-4 py-14 sm:px-6 lg:px-8" aria-labelledby="how-heading">
          <div className="mx-auto max-w-6xl">
            <h2 id="how-heading" className={h2}>How it works</h2>
            <ol className="mt-8 grid gap-6 sm:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className="flex gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-blue-600 bg-white text-blue-600">
                    <Icon className="h-6 w-6" aria-hidden />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-slate-900">{i + 1}. {title}</h3>
                    <p className="mt-1 text-slate-600">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Tools */}
        <section className="px-4 py-14 sm:px-6 lg:px-8" aria-labelledby="tools-heading">
          <div className="mx-auto max-w-6xl">
            <h2 id="tools-heading" className={h2}>Our Suite of AI Data Extraction Tools</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {TOOLS.map(({ icon: Icon, title, body, href }) => (
                <div key={href} className={card}>
                  <div className={iconBox}><Icon className="h-6 w-6" aria-hidden /></div>
                  <h3 className="mt-4 text-lg font-semibold text-slate-900">{title}</h3>
                  <p className="mt-2 flex-1 text-slate-600">{body}</p>
                  <Link
                    href={href}
                    aria-label={`Try it now: ${title}`}
                    className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#217346] px-5 py-3 text-base font-semibold text-white shadow-sm transition-all hover:bg-[#1d603d] hover:shadow-md sm:w-auto"
                  >
                    Try it now
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Who it is for */}
        <section className="px-4 pb-14 sm:px-6 lg:px-8" aria-labelledby="audience-heading">
          <div className="mx-auto max-w-6xl">
            <h2 id="audience-heading" className={h2}>Who Is This Platform For?</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {AUDIENCES.map(({ title, body }) => (
                <div key={title}>
                  <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
                  <p className="mt-2 text-slate-600">{body}</p>
                </div>
              ))}
            </div>

            {/* Privacy, said once and exactly */}
            <div className="mt-12 flex flex-col gap-6 rounded-2xl border border-green-100 bg-green-50 p-6 sm:flex-row sm:p-8">
              <ShieldCheck className="h-12 w-12 shrink-0 text-green-600" aria-hidden />
              <div>
                <h2 className="text-xl font-bold text-slate-900">Security &amp; Privacy</h2>
                <p className="mt-2 text-slate-700">
                  We don&apos;t keep your uploaded file or your Excel output after the conversion. To read the
                  document we send it over an encrypted connection to Anthropic, which makes the Claude AI
                  model. By default, Anthropic{" "}
                  <a
                    href="https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data"
                    className="font-medium text-blue-700 underline"
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    deletes this data within 30 days
                  </a>{" "}
                  and doesn&apos;t train its models on it. Statement passwords never leave your browser.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="border-t border-slate-200/80 px-4 py-14 sm:px-6 lg:px-8" aria-labelledby="faq-heading">
          <div className="mx-auto max-w-4xl">
            <h2 id="faq-heading" className={h2}>Frequently Asked Questions</h2>
            <div className="mt-8 space-y-2">
              {FAQS.map(({ q, a }) => (
                <details key={q} className="group rounded-lg border border-slate-200 bg-white px-4">
                  <summary className="cursor-pointer list-none py-3 font-medium text-slate-900 marker:contents [&::-webkit-details-marker]:hidden">
                    {q}
                  </summary>
                  <p className="pb-3 text-slate-600">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
