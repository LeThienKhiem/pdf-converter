import type { Metadata } from "next";

export const metadata: Metadata = {
  alternates: { canonical: "/tools/pdf-to-gsheet" },
  title: "PDF to Google Sheets Free: AI Extraction in 1 Click",
  description:
    "Convert PDFs and invoices to Google Sheets free with AI. Paste your Sheet URL and sync in one click — no downloads, no reformatting, ready in seconds.",
  openGraph: {
    title: "PDF to Google Sheets Free: AI Extraction in 1 Click",
    description:
      "Convert PDFs and invoices to Google Sheets free with AI. Paste your Sheet URL and sync in one click — no downloads, no reformatting.",
  },
};

const SITE = "https://www.invoicetodata.com";

/**
 * Structured data lives in the layout because page.tsx is a client component,
 * where a ld+json tag would only be injected after hydration.
 *
 * HowTo and BreadcrumbList only — Google removed FAQ rich results in May 2026,
 * so FAQPage markup would be weight without effect.
 */
const howToSchema = {
  "@context": "https://schema.org",
  "@type": "HowTo",
  name: "Convert a PDF to Google Sheets",
  description: "Turn a PDF's tables into a Google Sheet without downloading or reformatting anything.",
  step: [
    {
      "@type": "HowToStep",
      position: 1,
      name: "Upload the PDF",
      text: "Pick the invoice, statement or report. Scans and photographs work the same as digital files.",
    },
    {
      "@type": "HowToStep",
      position: 2,
      name: "The AI reads the tables",
      text: "Rows, columns and merged cells are read from the page layout — no template to configure.",
    },
    {
      "@type": "HowToStep",
      position: 3,
      name: "Open it in Google Sheets",
      text: "The data goes straight into a Sheet in your Drive, ready to share with your team.",
    },
  ],
};

const breadcrumbSchema = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: SITE },
    { "@type": "ListItem", position: 2, name: "Tools", item: `${SITE}/tools` },
    { "@type": "ListItem", position: 3, name: "PDF to Google Sheets", item: `${SITE}/tools/pdf-to-gsheet` },
  ],
};

export default function PdfToGsheetLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(howToSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }} />
      {children}
    </>
  );
}
