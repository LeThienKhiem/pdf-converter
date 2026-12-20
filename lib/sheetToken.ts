import { createHash, createHmac, timingSafeEqual } from "crypto";

/**
 * Proof that a grid came out of /api/extract.
 *
 * /api/gsheet writes rows into a spreadsheet in our own Google Drive and
 * shares it by link. Accepting arbitrary rows there would turn the account
 * into free public hosting for whatever anyone posts — the fastest way to get
 * it suspended. So every extraction result is signed, and /api/gsheet only
 * writes grids whose signature checks out. Server-only.
 */

function key(): Buffer {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!secret) throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY for sheet tokens");
  return createHash("sha256").update(`itd-sheet-token:${secret}`).digest();
}

export function signGrid(grid: unknown): string {
  return createHmac("sha256", key()).update(JSON.stringify(grid)).digest("base64url");
}

export function verifyGrid(grid: unknown, token: unknown): boolean {
  if (typeof token !== "string" || token.length > 100) return false;
  const expected = Buffer.from(signGrid(grid));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
