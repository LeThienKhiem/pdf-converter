import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { google } from "googleapis";
import { createClient } from "@/lib/supabase/server";
import { getSupabase } from "@/lib/supabase";
import { getPaidStatus } from "@/lib/entitlements";
import { mergeGrids, type Grid } from "@/lib/gridMerge";
import { verifyGrid } from "@/lib/sheetToken";
import { sendTelegramMessage } from "@/lib/telegram";

/**
 * Put an extraction into a Google Sheet.
 *
 * This route no longer runs the AI. The PDF goes through /api/extract like
 * every other tool — page gating, parallel slices, the unlock flow, telemetry —
 * and the browser sends the signed result here. Only grids signed by
 * /api/extract are accepted (see lib/sheetToken.ts): the sheet is created in
 * our own Drive and shared by link, so it must never hold arbitrary content.
 *
 * Signed-in users only — the same wall as downloading the Excel file.
 */

const WATERMARK_TEXT = "Converted free at invoicetodata.com — upgrade to remove this line";
const MAX_PARTS = 200;
const MAX_ROWS = 50_000;
const MAX_COLS = 60;
const SHEETS_PER_HOUR = 30;

type Part = { grid: Grid; token: string };

function isGrid(v: unknown): v is Grid {
  return (
    Array.isArray(v) &&
    v.every((row) => Array.isArray(row) && row.length <= MAX_COLS && row.every((c) => c === null || typeof c === "string"))
  );
}

function sheetTitle(fileName: unknown): string {
  const base =
    typeof fileName === "string"
      ? fileName.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80)
      : "";
  return `${base || "Extracted data"} — InvoiceToData`;
}

async function createSheet(values: string[][], title: string): Promise<string> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) throw new Error("Google credentials are not configured");

  const auth = new google.auth.OAuth2(
    clientId,
    clientSecret,
    process.env.GOOGLE_REDIRECT_URI ?? "https://developers.google.com/oauthplayground"
  );
  auth.setCredentials({ refresh_token: refreshToken });
  const sheets = google.sheets({ version: "v4", auth });
  const drive = google.drive({ version: "v3", auth });

  const created = await sheets.spreadsheets.create({ requestBody: { properties: { title } } });
  const spreadsheetId = created.data.spreadsheetId;
  const sheetId = created.data.sheets?.[0]?.properties?.sheetId ?? 0;
  if (!spreadsheetId) throw new Error("Failed to create spreadsheet");

  // USER_ENTERED so amounts land as numbers and ISO dates as dates — SUM()
  // works the moment the sheet opens.
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: "A1",
    valueInputOption: "USER_ENTERED",
    requestBody: { values },
  });

  const cols = Math.max(1, ...values.map((r) => r.length));
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          repeatCell: {
            range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: cols },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 227 / 255, green: 242 / 255, blue: 253 / 255 },
                textFormat: { bold: true },
              },
            },
            fields: "userEnteredFormat.backgroundColor,userEnteredFormat.textFormat",
          },
        },
        { updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: "gridProperties.frozenRowCount" } },
        { autoResizeDimensions: { dimensions: { sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: cols } } },
      ],
    },
  });

  await drive.permissions.create({ fileId: spreadsheetId, requestBody: { role: "reader", type: "anyone" } });
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/copy`;
}

/**
 * The Drive refresh token dies quietly (revoked, expired) and every sheet then
 * fails — the old route hid that by logging "success" before the Google step.
 * Record each failure and alert at most once per 6 hours.
 */
async function alertSheetFailure(admin: ReturnType<typeof getSupabase>, userId: string, detail: string) {
  try {
    const since = new Date(Date.now() - 6 * 3600_000).toISOString();
    const { count } = await admin
      .from("funnel_events")
      .select("id", { count: "exact", head: true })
      .eq("event", "sheet_failed")
      .gte("created_at", since);
    await admin.from("funnel_events").insert({
      event: "sheet_failed",
      tool: "pdf-to-gsheet",
      user_id: userId,
      variant: detail.slice(0, 40),
      path: "/api/gsheet",
    });
    if ((count ?? 0) === 0) {
      await sendTelegramMessage(
        [
          "🚨 <b>Google Sheets export is failing</b>",
          "",
          `Error: ${detail.replace(/[<>&]/g, "").slice(0, 200)}`,
          "",
          "Visitors still get the preview and the Excel download. If this says invalid_grant, GOOGLE_REFRESH_TOKEN needs re-minting.",
        ].join("\n")
      );
    }
  } catch (e) {
    console.error("[GSheet] failure alert failed:", e);
  }
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to open your data in Google Sheets.", reason: "signin" }, { status: 401 });
  }

  let body: { parts?: unknown; fileName?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const parts = body.parts;
  if (!Array.isArray(parts) || parts.length === 0 || parts.length > MAX_PARTS) {
    return NextResponse.json({ error: "Nothing to put in a sheet." }, { status: 400 });
  }
  for (const p of parts as Part[]) {
    if (!p || !isGrid(p.grid) || !verifyGrid(p.grid, p.token)) {
      return NextResponse.json({ error: "This result can't be verified. Please convert the file again." }, { status: 400 });
    }
  }
  const grid = mergeGrids((parts as Part[]).map((p) => p.grid));
  if (grid.length === 0 || grid.length > MAX_ROWS) {
    return NextResponse.json({ error: "Nothing to put in a sheet." }, { status: 400 });
  }

  const admin = getSupabase();
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await admin
    .from("funnel_events")
    .select("id", { count: "exact", head: true })
    .eq("event", "sheet_created")
    .eq("user_id", user.id)
    .gte("created_at", since);
  if ((count ?? 0) >= SHEETS_PER_HOUR) {
    return NextResponse.json({ error: "Too many sheets this hour. Please try again later." }, { status: 429 });
  }

  const { isPaid } = await getPaidStatus(user.id);
  const values: string[][] = grid.map((row) => row.map((c) => c ?? ""));
  if (!isPaid) values.push([], [WATERMARK_TEXT]);

  let copyUrl: string;
  try {
    copyUrl = await createSheet(values, sheetTitle(body.fileName));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error("[GSheet] create failed:", detail);
    await alertSheetFailure(admin, user.id, detail);
    return NextResponse.json(
      { error: "Google Sheets is not responding right now. Download the Excel file instead, or try again in a minute." },
      { status: 502 }
    );
  }

  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  const { error } = await admin.from("funnel_events").insert({
    event: "sheet_created",
    variant: isPaid ? "paid" : "free",
    tool: "pdf-to-gsheet",
    user_id: user.id,
    ip: (fwd ? fwd.split(",")[0]!.trim() : h.get("x-real-ip"))?.slice(0, 64) ?? null,
    path: "/api/gsheet",
  });
  if (error) console.error("[GSheet] funnel insert failed:", error.message);

  return NextResponse.json({ copyUrl, rows: grid.length });
}
