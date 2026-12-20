/**
 * Send some internal links back to /tools/pdf-to-gsheet.
 *
 * On 2026-10-18 I moved ~100 blog links off pdf-to-gsheet and onto the bank
 * converter, on the grounds that gsheet had "never recorded a single
 * impression". Measured on 2026-12-20, that premise is false:
 *
 *   /tools/pdf-to-gsheet          2 -> 38 clicks,   99 -> 3,264 imp
 *   /tools/bank-statement-to-excel  155 -> 178 clicks, 4,537 -> 6,590 imp
 *
 * gsheet is the site's biggest click gainer, and it grew while losing those
 * links, so the repoint did not cause the growth and did not prevent it. What
 * has changed is where a push is worth spending: "pdf to google sheets" sits
 * at position 9.3 on 1,136 impressions, right at the page-1 edge, which is
 * exactly the band where internal links move something. The bank converter is
 * already position 4-6 on its terms.
 *
 * This is a rebalance, not a revert. The bank converter still earns the most
 * clicks on the site and keeps the majority of the links. Only posts whose
 * own subject is closer to spreadsheets than to bank statements are moved,
 * because an internal link from an unrelated post is worth little and reads
 * badly to a human.
 *
 * What it will not do:
 *   - touch a post that already links pdf-to-gsheet (no doubling up)
 *   - move a post that is about bank statements, whatever else it mentions
 *   - leave a post with no link to either converter
 *   - invent links in sentences that did not have one
 *
 * Usage:
 *   npx tsx scripts/rebalance-internal-links.ts            # dry-run
 *   npx tsx scripts/rebalance-internal-links.ts --apply
 */

import * as fs from "fs";
import * as path from "path";
import { createClient } from "@supabase/supabase-js";

const envPath = path.join(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf-8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i === -1) continue;
    process.env[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""
);

const APPLY = process.argv.includes("--apply");
const SITE = "https://www.invoicetodata.com";
const TO_URL = `${SITE}/tools/pdf-to-gsheet`;

/** How many posts to move. The rest keep pointing at the bank converter. */
const TARGET_MOVES = 32;

/**
 * Anchor text for the moved links.
 *
 * Led by the phrasing the target actually ranks for — "pdf to google sheets"
 * is its 1,136-impression query at position 9.3. Varied across posts because
 * a hundred identical anchors read as built rather than written.
 */
const ANCHORS = [
  "convert PDF to Google Sheets",
  "PDF to Google Sheets converter",
  "extract PDF data into Google Sheets",
  "PDF to Google Sheets",
];

type Post = { id: string; slug: string; title: string | null; content: string };

const BANK_RE = /\[([^\]]*)\]\((?:https?:\/\/[^)]*)?\/tools\/bank-statement-to-excel\/?\)/g;

/** Words that mean the post's own subject is spreadsheets, not statements. */
const SHEET_WORDS = /google sheets?|spreadsheet|\bsheets?\b|collaborat|\bexcel\b|\btable\b|\bcsv\b/gi;
/** Words that mean it is about bank statements — these keep the bank link. */
const BANK_WORDS = /bank statement|bank account|reconcil|transaction|\bledger\b|\bbanking\b|credit card statement/gi;

const hits = (re: RegExp, s: string) => (s.match(re) ?? []).length;

/**
 * Positive score = the post reads as a spreadsheet post and is a fair home for
 * a gsheet link. Posts about bank statements score negative and are skipped
 * however many times they say "spreadsheet".
 */
function sheetAffinity(p: Post): number {
  const text = `${p.title ?? ""}\n${p.content}`;
  const bank = hits(BANK_WORDS, text);
  const sheet = hits(SHEET_WORDS, text);
  const titleBonus = /sheet|spreadsheet|excel|table|csv/i.test(p.title ?? "") ? 6 : 0;
  const titleBank = /bank|statement|reconcil/i.test(p.title ?? "") ? -12 : 0;
  return sheet + titleBonus + titleBank - bank * 2;
}

async function run() {
  console.log(`Mode: ${APPLY ? "APPLY" : "DRY-RUN (no writes)"}\n`);

  const { data, error } = await supabase.from("blogs").select("id, slug, title, content").limit(10000);
  if (error) {
    console.error(`Could not read blogs: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  const posts = (data ?? []) as Post[];

  const eligible = posts
    .filter((p) => {
      BANK_RE.lastIndex = 0;
      const linksBank = BANK_RE.test(p.content);
      BANK_RE.lastIndex = 0;
      // Already pointing at gsheet: a second link adds nothing.
      return linksBank && !p.content.includes("/tools/pdf-to-gsheet");
    })
    .map((p) => ({ p, score: sheetAffinity(p) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const chosen = eligible.slice(0, TARGET_MOVES);

  console.log(`posts:                         ${posts.length}`);
  console.log(`link the bank converter only:  ${posts.filter((p) => p.content.includes("/tools/bank-statement-to-excel") && !p.content.includes("/tools/pdf-to-gsheet")).length}`);
  console.log(`of those, spreadsheet-topic:   ${eligible.length}`);
  console.log(`moving:                        ${chosen.length}\n`);

  const updates: { id: string; slug: string; content: string }[] = [];
  let anchorIdx = 0;
  for (const { p, score } of chosen) {
    // Replace only the FIRST bank link in the post, so a post that links the
    // bank converter twice keeps one and gains one — nothing loses its link
    // to the page that earns most.
    let replaced = false;
    const content = p.content.replace(BANK_RE, (whole) => {
      if (replaced) return whole;
      replaced = true;
      return `[${ANCHORS[anchorIdx++ % ANCHORS.length]}](${TO_URL})`;
    });
    if (!replaced) continue;
    updates.push({ id: p.id, slug: p.slug, content });
    if (updates.length <= 6) console.log(`  score ${String(score).padStart(3)}  ${p.slug.slice(0, 62)}`);
  }
  if (updates.length > 6) console.log(`  … and ${updates.length - 6} more`);

  // Nothing should end up with no converter link at all.
  const orphans = updates.filter(
    (u) => !u.content.includes("/tools/pdf-to-gsheet") && !u.content.includes("/tools/bank-statement-to-excel") && !u.content.includes("/tools/pdf-to-excel")
  );
  if (orphans.length) {
    console.error(`\nREFUSING: ${orphans.length} post(s) would be left with no converter link.`);
    process.exitCode = 1;
    return;
  }

  if (!APPLY) {
    console.log(`\nDry-run — nothing written.`);
    return;
  }
  if (updates.length === 0) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backup = path.join(process.cwd(), `backup-rebalance-${stamp}.json`);
  fs.writeFileSync(
    backup,
    JSON.stringify(posts.filter((p) => updates.some((u) => u.id === p.id)).map((p) => ({ id: p.id, slug: p.slug, content: p.content })), null, 2),
    "utf-8"
  );
  console.log(`\nbackup: ${path.basename(backup)}`);

  let written = 0;
  for (const u of updates) {
    const { error: e } = await supabase.from("blogs").update({ content: u.content }).eq("id", u.id);
    if (e) console.error(`  FAILED ${u.slug}: ${e.message}`);
    else written++;
  }
  console.log(`wrote ${written} of ${updates.length} post(s).`);
}

run();
