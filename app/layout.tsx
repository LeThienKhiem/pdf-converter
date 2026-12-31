import { PLANS } from "@/lib/plans";
import type { Metadata } from "next";
import { GoogleAnalytics } from "@next/third-parties/google";
import { Geist, Geist_Mono } from "next/font/google";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import FirebaseProvider from "@/app/components/FirebaseProvider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.invoicetodata.com";

export const metadata: Metadata = {
  title: {
    default: "PDF to Excel Free: AI Invoice OCR | Invoice To Data",
    // Spaced form on purpose — it matches how the brand is actually searched
    // ("invoice to data", 65 impressions), and until today no page title
    // carried it at all. Earlier metadata work removed the one title that did,
    // on /tools, without noticing it was the site's only spaced-brand signal.
    // Flagged as a hypothesis to measure, not a certainty: Google tokenises
    // "InvoiceToData" too, so the gain may be small.
    template: "%s | Invoice To Data",
  },
  description:
    "Convert PDF invoices, bank statements, and receipts to Excel or Google Sheets free. See your first result without an account.",
  keywords: [
    "invoice OCR",
    "PDF to Excel",
    "invoice data extraction",
    "convert invoice to Excel",
    "PDF to Google Sheets",
    "invoice parser",
    "invoice scanning",
    "automated invoice processing",
    "bank statement to Excel",
    "AI OCR",
  ],
  metadataBase: new URL(siteUrl),
  /**
   * No `alternates.canonical` here, deliberately.
   *
   * Metadata set in this layout is inherited by every page that does not
   * override it, so `canonical: siteUrl` made /tools, /blog,
   * /tools/bank-statement-to-excel, /tools/pdf-to-excel and /tools/pdf-to-gsheet
   * all declare the homepage as their canonical URL — telling Google they are
   * duplicates of "/" and that "/" is the one worth indexing. Those five pages
   * carry roughly 4,500 impressions a quarter between them, including the two
   * that earn more clicks than the rest of the site combined.
   *
   * A relative value does not fix it: per the Next.js metadata docs, both "/"
   * and "./" resolve against metadataBase to the site root, not to the current
   * route. There is no inherited self-referencing form, so each page declares
   * its own.
   *
   * Omitting the tag is the safe default — a page with no canonical is
   * self-canonical — which is why the homepage needs nothing here.
   */
  openGraph: {
    title: "PDF to Excel Free: AI Invoice OCR",
    description:
      "Convert PDF invoices, bank statements, and receipts to Excel or Google Sheets free. See your first result without an account.",
    url: siteUrl,
    siteName: "InvoiceToData",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "PDF to Excel Free: AI Invoice OCR",
    description:
      "Convert PDF invoices, bank statements, and receipts to Excel or Google Sheets free. AI OCR extracts tables in seconds.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Organization",
              name: "InvoiceToData",
              // Search Console shows "invoice to data" — the spaced form of our
              // own name — returning this site at position 48.5 on 65
              // impressions. A site should not be buried on page 5 for its own
              // brand. Part of the cause is that nothing told Google the
              // spaced and unspaced forms are one entity, so the queries were
              // never being treated as navigational.
              //
              // Worth being clear-eyed that this is only part of it: "invoice
              // to data" is also a literal description of the product
              // category, so Google has grounds to read it as informational
              // intent rather than as a brand. alternateName helps establish
              // the entity; it cannot make a generic phrase distinctive.
              alternateName: [
                "Invoice To Data",
                "Invoice to Data",
                "invoicetodata",
                "invoicetodata.com",
              ],
              url: siteUrl,
              logo: `${siteUrl}/favicon.ico`,
              description:
                "AI-powered invoice OCR tool that converts PDF invoices, bank statements, and receipts into structured Excel and Google Sheets data.",
              sameAs: [
                "https://x.com/_pdftodata",
              ],
              contactPoint: {
                "@type": "ContactPoint",
                contactType: "customer support",
                email: "support@invoicetodata.com",
              },
            }),
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "WebSite",
              name: "InvoiceToData",
              alternateName: ["Invoice To Data", "invoicetodata.com"],
              url: siteUrl,
              description:
                "Free AI-powered invoice OCR. Convert PDF invoices to Excel and Google Sheets.",
              potentialAction: {
                "@type": "SearchAction",
                target: `${siteUrl}/blog?q={search_term_string}`,
                "query-input": "required name=search_term_string",
              },
            }),
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "SoftwareApplication",
              name: "InvoiceToData",
              applicationCategory: "BusinessApplication",
              operatingSystem: "Web",
              url: siteUrl,
              description:
                "AI-powered invoice OCR tool. Upload PDF invoices and get structured data in Excel or Google Sheets in seconds.",
              offers: {
                "@type": "Offer",
                price: "0",
                priceCurrency: "USD",
                description: `Free tier: 3 pages every month. Week Pass $${PLANS.weekPass.price}, Pro $${PLANS.pro.price}/month.`,
              },
              // No aggregateRating here on purpose. It previously claimed
              // 4.8 from 127 ratings, but no rating or review is displayed
              // anywhere on the site. Google requires review markup to
              // reflect content visible on the page, so unsupported ratings
              // risk a structured-data manual action for no CTR benefit
              // (Search Console reports zero rich results for this site
              // either way). Add it back only alongside real, visible reviews.
            }),
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: [
                {
                  "@type": "Question",
                  name: "What file types are supported?",
                  acceptedAnswer: {
                    "@type": "Answer",
                    text: "InvoiceToData accepts PDF files and images (JPEG, PNG, WebP, GIF). Free files can be up to 5MB. Paid plans accept files up to 23MB.",
                  },
                },
                {
                  "@type": "Question",
                  name: "Is the PDF to Excel converter free?",
                  acceptedAnswer: {
                    "@type": "Answer",
                    text: `Yes. You can convert 1 document and see the result without an account. A free account lets you download it and gives you 3 pages every month. Need more? Get a $${PLANS.weekPass.price} Week Pass (${PLANS.weekPass.pages} pages in 7 days) or Pro at $${PLANS.pro.price}/month.`,
                  },
                },
                {
                  "@type": "Question",
                  name: "How accurate is the invoice OCR extraction?",
                  acceptedAnswer: {
                    "@type": "Answer",
                    text: "InvoiceToData uses Anthropic Claude AI for layout-aware extraction. Rows, columns, tables, line items, and financial data are preserved with high accuracy in the Excel output.",
                  },
                },
                {
                  "@type": "Question",
                  name: "Do you store my documents?",
                  acceptedAnswer: {
                    "@type": "Answer",
                    text: "We don't keep your uploaded file or Excel output after the conversion. Files are sent to Anthropic, which makes the Claude AI model; by default it deletes them within 30 days and does not train on them. Google Sheets exports are created in our Google Drive and shared with you by link.",
                  },
                },
                {
                  "@type": "Question",
                  name: "Does it support multiple languages and international currencies?",
                  acceptedAnswer: {
                    "@type": "Answer",
                    text: "Yes. The AI recognizes international currency symbols (EUR, GBP, JPY, AUD) and distinguishes between regional date formats (DD/MM/YYYY vs MM/DD/YYYY).",
                  },
                },
                {
                  "@type": "Question",
                  name: "Will the Excel file work with QuickBooks or Xero?",
                  acceptedAnswer: {
                    "@type": "Answer",
                    text: "Yes. Data is exported in clean tabular format (.xlsx or .csv) with standard columns (Date, Description, Amount, Balance) ready for direct import into QuickBooks, Xero, or Sage.",
                  },
                },
              ],
            }),
          }}
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased overflow-x-hidden`}
      >
        <GoogleAnalytics gaId="G-3QTWRVS4TF" />
        <FirebaseProvider />
        <Header />
        {children}
        <Footer />
      </body>
    </html>
  );
}
