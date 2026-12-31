import { google } from "googleapis";

/**
 * Google Sheets exports live in our own Drive, open to anyone with the link,
 * until the customer copies them. They hold customers' financial data, so they
 * must not stay there: each one is tagged on creation and deleted about a day
 * later. The site promises "within 2 days".
 */

const TAG = { key: "itd", value: "export" } as const;
// The cron runs once a day and can start up to an hour late. 22 h + 25 h still
// keeps the 2-day promise; 24 h would not.
const KEEP_MS = 22 * 3600_000;

export function sheetsAuth() {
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
  return auth;
}

type Drive = ReturnType<typeof google.drive>;

/** Mark a sheet as ours to delete. Call before any customer data goes in. */
export async function tagExport(drive: Drive, fileId: string): Promise<void> {
  await drive.files.update({ fileId, requestBody: { appProperties: { [TAG.key]: TAG.value } } });
}

/**
 * Permanently delete exports older than a day. Only files carrying our tag are
 * ever listed, so nothing else in the Drive can be removed.
 */
export async function deleteExpiredSheets(
  drive: Drive = google.drive({ version: "v3", auth: sheetsAuth() }),
  now = Date.now()
): Promise<{ deleted: number; failed: number }> {
  const cutoff = now - KEEP_MS;
  const q =
    `appProperties has { key='${TAG.key}' and value='${TAG.value}' }` +
    ` and mimeType='application/vnd.google-apps.spreadsheet'` +
    ` and createdTime < '${new Date(cutoff).toISOString()}'`;

  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const res = await drive.files.list({
      q,
      fields: "nextPageToken, files(id, createdTime, appProperties)",
      pageSize: 200,
      pageToken,
    });
    for (const f of res.data.files ?? []) {
      // The query already says this; a permanent delete deserves a second look.
      const ours = f.appProperties?.[TAG.key] === TAG.value;
      const expired = f.createdTime != null && Date.parse(f.createdTime) < cutoff;
      if (f.id && ours && expired) ids.push(f.id);
    }
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);

  let deleted = 0;
  let failed = 0;
  for (const fileId of ids) {
    try {
      await drive.files.delete({ fileId });
      deleted++;
    } catch (err) {
      failed++;
      console.error("[Sheets] delete failed:", err instanceof Error ? err.message : err);
    }
  }
  return { deleted, failed };
}
