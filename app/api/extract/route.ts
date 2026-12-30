import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import {
  PDF_MODEL,
  PDF_MODEL_PREMIUM,
  extractText,
  getAnthropic,
  parseJsonArrayLoose,
} from "@/lib/anthropic";
import {
  checkAndConsume,
  getPaidStatus,
  recordExtraction,
  refundExtraction,
} from "@/lib/entitlements";
import { createClient } from "@/lib/supabase/server";
import { getSupabase } from "@/lib/supabase";
import { analyzePdfPages, countPages, splitPdfBase64 } from "@/lib/pdfPages";
import { alertExtractionFailure } from "@/lib/salesAlerts";
import { PLANS } from "@/lib/plans";
import { signGrid } from "@/lib/sheetToken";
import {
  BANK_CATEGORIZE_APPENDIX,
  BANK_SYSTEM_PROMPT,
  mergeStatementMeta,
  structureBankResponse,
  type StatementMeta,
} from "@/lib/bankStatement";

const BASE_SYSTEM_PROMPT = `You are a Visual-to-Excel copier. Analyze the document as a visual grid and reproduce its exact layout.

**Vision-to-Grid Mapping**
- Treat the document as a grid. Every visual line (row) in the PDF must become exactly one row in the output.
- Do not merge cells, skip rows, or rearrange data. Preserve the exact visual order.

**Row Preservation**
- Every visual line in the PDF must correspond to one row in the output array.
- Empty visual rows become a row with nulls or empty strings as needed.

**Column Preservation**
- If multiple elements (labels, checkboxes, values) appear on the same horizontal line, put each in a separate adjacent cell.
- For multi-column sections (e.g. "Child 1", "Child 2", "Child 3"), keep values under their respective visual columns. Use null for empty cells.

**Output Format (CRITICAL)**
- Output ONLY a 2D JSON array: Array<Array<string | null>>.
- Your entire response MUST start with the character \`[\` and end with the character \`]\`.
- Example: [ ["Part I", "All Filers", null], ["1", "Tax Year", "2024"], ["2", "Name", "John Doe"] ]
- Each inner array is one row; each element is one cell (string or null).
- No markdown backticks, no 'json' prefix, no preamble like "Here is the data".
- No commentary, summary, or trailing explanation after the array.
- Do not merge or summarize. Act only as a Visual-to-Excel copier.`;

// Paid feature: bank-statement extractions get an extra AI-assigned category
// column — costs nothing extra since it rides the same extraction call.
const CATEGORIZE_APPENDIX = `

**Transaction Categorization (this document only)**
- This document is a bank statement. Append one extra column named "Category" to the header row of the transaction table, and to every transaction row.
- Assign each transaction one of: Income, Transfer, Rent/Mortgage, Utilities, Payroll, Insurance, Software/Subscriptions, Office/Supplies, Travel, Meals, Fuel, Bank Fees, Taxes, Loan Payment, Shopping, Healthcare, Other.
- Base the category on the transaction description. Non-transaction rows (headers, balances, summaries) get null in the Category cell.
- All other rules above still apply — do not change any other column.`;

const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
];

// Long multi-page statements stream for minutes — give the function room.
export const maxDuration = 300;

const FREE_MAX_BYTES = 5 * 1024 * 1024; // 5MB — also the practical serverless body limit
/**
 * 23MB, not 25MB.
 *
 * The PDF goes to Claude as base64 inside the request body, and base64 inflates
 * by 4/3. Anthropic caps a request at 32MB, so the real ceiling on the original
 * file is 32 / 1.333 = 24MB — and that is before the JSON envelope and system
 * prompt. A 25MB upload became 33.3MB on the wire and was rejected by Anthropic,
 * after our own check had passed it and after the error message had promised
 * "files up to 25MB".
 *
 * 23MB leaves room for the envelope. Raising this means moving off base64 to the
 * Files API, not editing the number.
 */
const PAID_MAX_BYTES = 23 * 1024 * 1024;
const FREE_MAX_PAGES = 10; // free tier extracts the first 10 pages, then upsells the rest
const STORAGE_BUCKET = "uploads";
// Parallel extraction: slices of ~5 pages, at most 3 model calls per request.
const PART_PAGES = 5;
const MAX_PARALLEL_PARTS = 3;

function toCell(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") return value.trim() || null;
  return String(value);
}

function normalizeTo2DArray(parsed: unknown): (string | null)[][] {
  if (!Array.isArray(parsed) || parsed.length === 0) return [];
  return parsed.map((row) => {
    if (!Array.isArray(row)) return [toCell(row)];
    return row.map(toCell);
  });
}

type ImageMediaType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

function buildContent(
  mimeType: string,
  base64: string
): Anthropic.ContentBlockParam[] {
  if (mimeType === "application/pdf") {
    return [
      {
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: base64 },
      },
    ];
  }
  return [
    {
      type: "image",
      source: { type: "base64", media_type: mimeType as ImageMediaType, data: base64 },
    },
  ];
}

/** Stitch per-slice layout grids, dropping a header row repeated at the top of later slices. */
function mergeLayoutParts(parsedParts: unknown[]): (string | null)[][] {
  const grids = parsedParts.map((p) => normalizeTo2DArray(p));
  const header = grids[0]?.[0];
  const sameAsHeader = (row: (string | null)[] | undefined) =>
    Boolean(row && header && row.length === header.length && row.every((c, i) => (c ?? "") === (header[i] ?? "")));
  return [...(grids[0] ?? []), ...grids.slice(1).flatMap((g) => (sameAsHeader(g[0]) ? g.slice(1) : g))];
}

/**
 * Re-read the same slices with the visual-layout prompt. Used when the
 * statement extractor finds no transactions; null when that fails too.
 */
async function extractLayout(
  client: ReturnType<typeof getAnthropic>,
  model: string,
  mimeType: string,
  parts: string[],
  isPaidExtract: boolean
): Promise<{ data: (string | null)[][]; inputTokens: number; outputTokens: number } | null> {
  try {
    const responses = await Promise.all(
      parts.map((part) =>
        client.messages
          .stream({
            model,
            max_tokens: isPaidExtract ? 128000 : 64000,
            system: BASE_SYSTEM_PROMPT,
            messages: [{ role: "user", content: buildContent(mimeType, part) }],
          })
          .finalMessage()
      )
    );
    const parsed = responses.map((r) => parseJsonArrayLoose(extractText(r)));
    if (parsed.some((p) => p == null)) return null;
    const data = mergeLayoutParts(parsed);
    if (data.length === 0) return null;
    return {
      data,
      inputTokens: responses.reduce((a, r) => a + (r.usage?.input_tokens ?? 0), 0),
      outputTokens: responses.reduce((a, r) => a + (r.usage?.output_tokens ?? 0), 0),
    };
  } catch (err) {
    console.warn("[Extract] layout fallback failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function POST(request: Request) {
  console.log("[Extract API] POST /api/extract called");
  try {
    if (!process.env.ANTHROPIC_API_KEY) {
      console.error("[Extract] ANTHROPIC_API_KEY is not set");
      return NextResponse.json(
        { error: "Server is missing ANTHROPIC_API_KEY configuration." },
        { status: 500 }
      );
    }

    let base64: string;
    let mimeType: string;
    let tool = "pdf-to-excel";
    /** One slice of a longer document (client-side chunking) — see the no-transactions fallback. */
    let isChunk = false;
    let byteSize = 0;

    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const body = (await request.json()) as {
        base64?: string;
        mimeType?: string;
        storagePath?: string;
        tool?: string;
        chunk?: boolean;
      };
      if (typeof body.tool === "string") tool = body.tool.slice(0, 40);
      isChunk = body.chunk === true;

      if (body.storagePath && typeof body.storagePath === "string") {
        // Large-file path: the file was uploaded to Supabase Storage via a
        // signed URL from /api/upload-url (paid users only). Verify ownership
        // by path prefix, download, and delete immediately after reading.
        const supabase = await createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || !body.storagePath.startsWith(`${user.id}/`)) {
          return NextResponse.json(
            { error: "Invalid storage path." },
            { status: 403 }
          );
        }
        const admin = getSupabase();
        const { data: blob, error: dlError } = await admin.storage
          .from(STORAGE_BUCKET)
          .download(body.storagePath);
        if (dlError || !blob) {
          return NextResponse.json(
            { error: "Uploaded file not found. Please upload again." },
            { status: 404 }
          );
        }
        const buffer = Buffer.from(await blob.arrayBuffer());
        await admin.storage.from(STORAGE_BUCKET).remove([body.storagePath]);
        byteSize = buffer.length;
        base64 = buffer.toString("base64");
        mimeType = blob.type && ALLOWED_TYPES.includes(blob.type) ? blob.type : "application/pdf";
      } else {
        if (!body.base64 || typeof body.base64 !== "string") {
          return NextResponse.json(
            { error: "Missing or invalid 'base64' in JSON body." },
            { status: 400 }
          );
        }
        base64 = body.base64;
        mimeType = (body.mimeType as string) || "application/pdf";
        byteSize = Math.floor((base64.length * 3) / 4);
      }
    } else {
      const formData = await request.formData();
      const file = formData.get("file") ?? formData.get("pdf");
      const toolField = formData.get("tool");
      isChunk = formData.get("chunk") === "1";
      if (typeof toolField === "string") tool = toolField.slice(0, 40);
      if (!file || !(file instanceof File)) {
        return NextResponse.json(
          { error: "Missing file. Send a PDF or image in FormData under 'file' or 'pdf'." },
          { status: 400 }
        );
      }
      mimeType = file.type || "application/pdf";
      if (!ALLOWED_TYPES.includes(mimeType)) {
        return NextResponse.json(
          { error: "Invalid file type. Only PDF and images (JPEG, PNG, WebP, GIF) are supported." },
          { status: 400 }
        );
      }
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (buffer.length === 0) {
        return NextResponse.json(
          { error: "Uploaded file is empty." },
          { status: 400 }
        );
      }
      byteSize = buffer.length;
      base64 = buffer.toString("base64");
    }

    if (!ALLOWED_TYPES.includes(mimeType)) {
      return NextResponse.json(
        { error: "Invalid file type. Only PDF and images (JPEG, PNG, WebP, GIF) are supported." },
        { status: 400 }
      );
    }

    // Size gate BEFORE consuming quota: free cap 5MB, paid cap 23MB.
    if (byteSize > FREE_MAX_BYTES) {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const paid = user ? await getPaidStatus(user.id) : { isPaid: false };
      if (!paid.isPaid) {
        return NextResponse.json(
          {
            error:
              `Files over 5MB need a paid plan. Get a $${PLANS.weekPass.price} Week Pass for files up to 23MB.`,
            reason: "file_too_large",
          },
          { status: 413 }
        );
      }
      if (byteSize > PAID_MAX_BYTES) {
        return NextResponse.json(
          { error: "File too large. Maximum size is 23MB." },
          { status: 413 }
        );
      }
    }

    // Server-side paywall: the ONLY authoritative quota/credit check.
    // Charges a paid plan per page up front; refunded below if the AI call fails.
    const pageCount = await countPages(mimeType, base64);
    const entitlement = await checkAndConsume(pageCount);
    if (!entitlement.allowed) {
      return NextResponse.json(
        { error: entitlement.message, reason: entitlement.reason },
        { status: entitlement.status }
      );
    }

    const startedAt = Date.now();
    const isPaidExtract =
      entitlement.source === "plan" || entitlement.source === "credits";
    const model = isPaidExtract ? PDF_MODEL_PREMIUM : PDF_MODEL;
    // Statements get their own extractor: one clean transaction table instead
    // of a copy of every page's layout (see lib/bankStatement.ts). The prompt
    // there covers "bank, credit card or account statement", so the credit
    // card tool matches on "statement" rather than being forced to carry
    // "bank" in its id just to reach the right branch.
    const isStatement = tool.includes("bank") || tool.includes("statement");
    const categorize = isPaidExtract && isStatement;
    const systemPrompt = isStatement
      ? BANK_SYSTEM_PROMPT + (categorize ? BANK_CATEGORIZE_APPENDIX : "")
      : categorize
        ? BASE_SYSTEM_PROMPT + CATEGORIZE_APPENDIX
        : BASE_SYSTEM_PROMPT;

    // Free-tier page gating: extract the first 10 pages of longer PDFs and
    // tell the client how much is left — value first, then the upsell.
    let pagesTotal: number | null = null;
    let pagesExtracted: number | null = null;
    if (isPaidExtract) {
      pagesTotal = pageCount;
      pagesExtracted = pageCount;
    } else if (mimeType === "application/pdf") {
      const analysis = await analyzePdfPages(Buffer.from(base64, "base64"), FREE_MAX_PAGES);
      if (analysis) {
        pagesTotal = analysis.pageCount;
        if (analysis.slicedBase64) {
          base64 = analysis.slicedBase64;
          pagesExtracted = FREE_MAX_PAGES;
        } else {
          pagesExtracted = analysis.pageCount;
        }
      }
    }

    const client = getAnthropic();
    // Extract slices of the document side by side (see splitPdfBase64): a
    // free 10-page statement took 80-140s as one call.
    const parts =
      mimeType === "application/pdf" ? await splitPdfBase64(base64, PART_PAGES, MAX_PARALLEL_PARTS) : [base64];
    console.log("[Extract API] Using model:", model, "tool:", tool, "paid:", isPaidExtract, "parts:", parts.length);

    let responses: Anthropic.Message[];
    try {
      // Streaming with a 64K output cap: real bank statements run 5-10 pages
      // and were blowing past the old 16K cap, truncating the JSON mid-array —
      // the #1 cause of failed extractions in production.
      responses = await Promise.all(
        parts.map((part) =>
          client.messages
            .stream({
              model,
              // Highest cap each model supports — long documents must not truncate.
              max_tokens: isPaidExtract ? 128000 : 64000,
              system: systemPrompt,
              messages: [{ role: "user", content: buildContent(mimeType, part) }],
            })
            .finalMessage()
        )
      );
    } catch (err) {
      await refundExtraction(entitlement);
      await recordExtraction(entitlement, tool, "failed", {
        errorCode: "ai_error",
        durationMs: Date.now() - startedAt,
        pagesTotal,
        pagesExtracted,
        model,
      });
      await alertExtractionFailure(
        err instanceof Anthropic.APIError ? (err.status ?? null) : null,
        err instanceof Error ? err.message : String(err)
      );
      if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError) {
        console.warn("[Extract API] Anthropic transient error after retries:", err.status, err.message);
        return NextResponse.json(
          { error: "Our AI is currently processing a high volume of documents. Please try again in a few seconds." },
          { status: 503 }
        );
      }
      throw err;
    }

    let inputTokens = responses.reduce((a, r) => a + (r.usage?.input_tokens ?? 0), 0);
    let outputTokens = responses.reduce((a, r) => a + (r.usage?.output_tokens ?? 0), 0);
    const truncated = responses.some((r) => r.stop_reason === "max_tokens");
    const texts = responses.map(extractText);
    if (texts.every((t) => !t.trim())) {
      console.error("[Extract] Empty response. Stop reasons:", responses.map((r) => r.stop_reason));
      await refundExtraction(entitlement);
      await recordExtraction(entitlement, tool, "failed", {
        errorCode: "empty_response",
        durationMs: Date.now() - startedAt,
        pagesTotal,
        pagesExtracted,
        model,
        inputTokens,
        outputTokens,
      });
      return NextResponse.json(
        { error: "Extraction failed. No content returned." },
        { status: 500 }
      );
    }

    const parsedParts = texts.map((t) => parseJsonArrayLoose(t));
    const failedPart = parsedParts.findIndex((p) => p == null);
    if (failedPart !== -1) {
      const bad = responses[failedPart]!;
      console.error(
        "[Extract] JSON parse failed in part", failedPart + 1, "of", parts.length,
        "Stop reason:", bad.stop_reason,
        "Raw (first 500 chars):", texts[failedPart]!.slice(0, 500)
      );
      await refundExtraction(entitlement);
      await recordExtraction(entitlement, tool, "failed", {
        errorCode: bad.stop_reason === "max_tokens" ? "truncated" : "parse_failed",
        durationMs: Date.now() - startedAt,
        pagesTotal,
        pagesExtracted,
        model,
        inputTokens,
        outputTokens,
      });
      return NextResponse.json(
        { error: "Extraction failed. Invalid JSON from model." },
        { status: 500 }
      );
    }

    let data: (string | null)[][];
    let statement: StatementMeta | null = null;
    let layoutFallback = false;
    if (isStatement) {
      const structured = parsedParts.map((p) => structureBankResponse(p, categorize));
      const statements = structured.filter((s) => s.mode === "statement");
      if (statements.length === 0) {
        data = structured.flatMap((s) => s.grid);
      } else {
        data = [statements[0]!.grid[0]!, ...statements.flatMap((s) => s.grid.slice(1))];
        statement = mergeStatementMeta(statements.map((s) => s.statement));
      }
      // Nothing that reads as a transaction. Inside a long document that is
      // normal (closing pages are often disclosures) and the client skips the
      // chunk. For a whole document, hand back the page as laid out instead of
      // an error: a visitor who uploads a summary page or a non-statement
      // still leaves with a spreadsheet rather than a dead end.
      const fallback =
        statements.length > 0 && data.length <= 1 && !isChunk
          ? await extractLayout(client, model, mimeType, parts, isPaidExtract)
          : null;
      if (fallback) {
        data = fallback.data;
        statement = null;
        layoutFallback = true;
        inputTokens += fallback.inputTokens;
        outputTokens += fallback.outputTokens;
      } else if (statements.length > 0 && data.length <= 1) {
        await refundExtraction(entitlement);
        await recordExtraction(entitlement, tool, "failed", {
          errorCode: "no_transactions",
          durationMs: Date.now() - startedAt,
          pagesTotal,
          pagesExtracted,
          model,
          inputTokens,
          outputTokens,
        });
        return NextResponse.json(
          { error: "No transactions were found in this document. Is it a bank or card statement?" },
          { status: 422 }
        );
      }
    } else {
      data = mergeLayoutParts(parsedParts);
    }
    await recordExtraction(entitlement, tool, "success", {
      errorCode: truncated ? "truncated_salvaged" : layoutFallback ? "no_transactions_layout" : null,
      durationMs: Date.now() - startedAt,
      pagesTotal,
      pagesExtracted,
      model,
      inputTokens,
      outputTokens,
      rowsOut: data.length,
    });
    console.log(
      "[Extract API] Success, rows:", data.length,
      "cols:", data[0]?.length ?? 0,
      "parts:", parts.length,
      truncated ? "(TRUNCATED at max_tokens — salvaged partial)" : ""
    );
    return NextResponse.json({
      data,
      plan: entitlement.plan,
      source: entitlement.source,
      remaining: entitlement.remaining,
      categorized: categorize && !layoutFallback,
      statement,
      layoutFallback,
      // Lets /api/gsheet put exactly this grid into a Google Sheet, and nothing else.
      sheetToken: signGrid(data),
      truncated,
      pagesTotal,
      pagesExtracted,
    });
  } catch (err) {
    console.error("[Extract] Unexpected error:", err);
    return NextResponse.json(
      { error: "Extraction failed. An error occurred while processing the document." },
      { status: 500 }
    );
  }
}
