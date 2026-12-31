import { isSubscriptionPlan } from "@/lib/plans";
import { getSupabase } from "@/lib/supabase";
import { sendTelegramMessage } from "@/lib/telegram";

/**
 * Weekly KPI report to Telegram (Vietnamese), sent by the master cron on
 * Mondays. Revenue targets come from KPI_PLAN, not the code, because this
 * repository is public: "2027-01:50,2027-02:120" means $50 in January 2027.
 */

const DAY = 24 * 3600_000;
const VN_OFFSET = 7 * 3600_000;
const SUCCESS_TARGET = 97;

export function parseKpiPlan(raw: string | undefined): Map<string, number> {
  const plan = new Map<string, number>();
  for (const part of (raw ?? "").split(",")) {
    const m = part.trim().match(/^(\d{4}-\d{2}):(\d+(?:\.\d+)?)$/);
    if (m) plan.set(m[1]!, Number(m[2]));
  }
  return plan;
}

export interface WeekStats {
  revenue: number;
  orders: number;
  signups: number;
  conversions: number;
  systemFailures: number;
  paywall: number;
  checkout: number;
  impressions: number | null;
  clicks: number | null;
}

export interface ReportInput {
  now: Date;
  plan: Map<string, number>;
  week: WeekStats;
  prev: WeekStats;
  monthRevenue: number;
  lastMonthRevenue: number;
  subscribers: number;
}

const usd = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

export function successRate(s: WeekStats): number | null {
  const total = s.conversions + s.systemFailures;
  return total === 0 ? null : Math.round((s.conversions / total) * 1000) / 10;
}

/** The first broken step, from the product outwards to traffic. */
export function pickFocus(week: WeekStats): string {
  const rate = successRate(week);
  if (week.systemFailures >= 2 && rate != null && rate < SUCCESS_TARGET)
    return `${week.systemFailures} lượt chuyển đổi lỗi do hệ thống. Sửa lỗi trước khi tìm thêm khách.`;
  if (week.checkout >= 3 && week.orders === 0)
    return "Có người mở thanh toán nhưng không ai trả. Xem lại bước thanh toán.";
  if (week.paywall < 30)
    return "Quá ít người thấy bảng giá. Cần thêm khách ghé: nhắn trực tiếp cho kế toán dịch vụ.";
  if (week.checkout === 0)
    return "Nhiều người thấy bảng giá nhưng không ai mở thanh toán. Xem lại lời mời mua.";
  return "Phễu đang chạy. Tăng số người ghé trang.";
}

export function formatWeeklyReport(input: ReportInput): string {
  const { now, plan, week, prev } = input;
  const vn = new Date(now.getTime() + VN_OFFSET);
  const month = vn.toISOString().slice(0, 7);
  const day = vn.getUTCDate();
  const daysInMonth = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() + 1, 0)).getUTCDate();
  const dm = (d: Date) => `${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
  const versus = (a: number, b: number | null) => `${a} (tuần trước ${b ?? "chưa có"})`;

  const lines = [
    "🎯 <b>InvoiceToData: báo cáo tuần</b>",
    `${dm(new Date(vn.getTime() - 7 * DAY))} đến ${dm(vn)}`,
    "",
    "<b>Mục tiêu</b>",
  ];

  const target = plan.get(month);
  if (target) {
    const onPace = input.monthRevenue >= (target * day) / daysInMonth;
    const percent = Math.round((input.monthRevenue / target) * 100);
    lines.push(
      `${onPace ? "✅" : "🔴"} Tháng ${vn.getUTCMonth() + 1}: <b>${usd(input.monthRevenue)} / ${usd(target)}</b> (${percent}%), đã qua ${day}/${daysInMonth} ngày`
    );
  } else {
    lines.push(`Tháng ${vn.getUTCMonth() + 1}: <b>${usd(input.monthRevenue)}</b> (chưa đặt mục tiêu)`);
  }
  if (day <= 7) {
    const last = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() - 1, 1));
    const lastTarget = plan.get(last.toISOString().slice(0, 7));
    lines.push(
      `Tháng ${last.getUTCMonth() + 1} chốt: ${usd(input.lastMonthRevenue)}${lastTarget ? ` / ${usd(lastTarget)}` : ""}`
    );
  }
  const final = [...plan.entries()].sort(([a], [b]) => a.localeCompare(b)).at(-1);
  if (final && final[0] > month) {
    const [year, m] = final[0].split("-");
    lines.push(`Đích: ${usd(final[1])}/tháng vào ${Number(m)}/${year}`);
  }
  lines.push(`Thuê bao đang chạy: <b>${input.subscribers}</b>`);

  const rate = successRate(week);
  lines.push(
    "",
    "<b>KPI 7 ngày</b>",
    `Doanh thu: <b>${usd(week.revenue)}</b>, ${week.orders} đơn (tuần trước ${usd(prev.revenue)}, ${prev.orders} đơn)`,
    `Đăng ký mới: ${versus(week.signups, prev.signups)}`,
    `File chuyển đổi: ${versus(week.conversions, prev.conversions)}`,
    rate == null
      ? "Tỷ lệ thành công: chưa có file nào"
      : `${rate >= SUCCESS_TARGET ? "✅" : "🔴"} Tỷ lệ thành công: ${rate}% (mục tiêu ${SUCCESS_TARGET}%), lỗi hệ thống ${week.systemFailures}`,
    `Phễu: thấy bảng giá ${week.paywall} → mở thanh toán ${week.checkout} → trả tiền ${week.orders}`,
    week.impressions == null
      ? "Google: chưa có số liệu, Search Console chưa kết nối"
      : `Google: ${versus(week.impressions, prev.impressions)} hiển thị, ${versus(week.clicks ?? 0, prev.clicks)} click`,
    "",
    `<b>Nên ưu tiên:</b> ${pickFocus(week)}`
  );
  return lines.join("\n");
}

type Row = Record<string, unknown>;
type Page = PromiseLike<{ data: unknown; error: { message: string } | null }>;

/** Read every row: PostgREST returns at most 1,000 per request. */
async function allRows(label: string, page: (from: number, to: number) => Page): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    // A failed query must not be reported as a zero.
    if (error) throw new Error(`${label}: ${error.message}`);
    const rows = (data ?? []) as Row[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export async function buildWeeklyReport(now = new Date()): Promise<string> {
  const admin = getSupabase();
  const weekStart = new Date(now.getTime() - 7 * DAY).toISOString();
  const prevStart = new Date(now.getTime() - 14 * DAY).toISOString();
  const vn = new Date(now.getTime() + VN_OFFSET);
  const monthStart = (offset: number) =>
    new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() + offset, 1) - VN_OFFSET).toISOString();
  const txStart = [monthStart(-1), prevStart].sort()[0]!;

  const [ext, tx, funnel, users, gsc] = await Promise.all([
    allRows("extractions", (a, b) =>
      admin
        .from("extractions")
        .select("id, user_id, status, error_code, created_at")
        .gte("created_at", prevStart)
        .order("id")
        .range(a, b)
    ),
    allRows("transactions", (a, b) =>
      admin
        .from("transactions")
        .select("id, amount_usd, created_at")
        .eq("status", "completed")
        .gte("created_at", txStart)
        .order("id")
        .range(a, b)
    ),
    allRows("funnel_events", (a, b) =>
      admin
        .from("funnel_events")
        .select("id, event, guest_key, user_id, ip, created_at")
        .gte("created_at", prevStart)
        .order("id")
        .range(a, b)
    ),
    allRows("users", (a, b) =>
      admin.from("users").select("id, email, plan, created_at").order("id").range(a, b)
    ),
    allRows("gsc_daily", (a, b) =>
      admin
        .from("gsc_daily")
        .select("date, clicks, impressions")
        .gte("date", prevStart.slice(0, 10))
        .order("date")
        .range(a, b)
    ),
  ]);

  // The owner's own test runs are not customers.
  const owners = (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  const ownerIds = new Set(
    users.filter((u) => owners.includes(String(u.email ?? "").toLowerCase())).map((u) => u.id)
  );
  const ownerKeys = new Set(
    funnel.filter((r) => ownerIds.has(r.user_id) && r.guest_key).map((r) => r.guest_key)
  );
  const visitors = funnel.filter((r) => !ownerIds.has(r.user_id) && !ownerKeys.has(r.guest_key));

  const between = (from: string, to?: string) => (r: Row) => {
    const at = Date.parse(String(r.created_at));
    return at >= Date.parse(from) && (!to || at < Date.parse(to));
  };
  const sum = (rows: Row[], key: string) =>
    Math.round(rows.reduce((a, r) => a + (Number(r[key]) || 0), 0) * 100) / 100;

  const stats = (from: string, to?: string): WeekStats => {
    const inRange = between(from, to);
    const e = ext.filter((r) => inRange(r) && !ownerIds.has(r.user_id));
    const t = tx.filter(inRange);
    const f = visitors.filter(inRange);
    const g = gsc.filter(
      (r) => String(r.date) >= from.slice(0, 10) && (!to || String(r.date) < to.slice(0, 10))
    );
    const people = (event: string) =>
      new Set(f.filter((r) => r.event === event).map((r) => r.guest_key ?? r.user_id ?? r.ip)).size;
    return {
      revenue: sum(t, "amount_usd"),
      orders: t.length,
      signups: users.filter(inRange).length,
      conversions: e.filter((r) => r.status === "success").length,
      systemFailures: e.filter((r) => r.status === "failed" && r.error_code !== "no_transactions").length,
      paywall: people("paywall_shown"),
      checkout: people("checkout_open"),
      impressions: g.length ? sum(g, "impressions") : null,
      clicks: g.length ? sum(g, "clicks") : null,
    };
  };

  return formatWeeklyReport({
    now,
    plan: parseKpiPlan(process.env.KPI_PLAN),
    week: stats(weekStart),
    prev: stats(prevStart, weekStart),
    monthRevenue: sum(tx.filter(between(monthStart(0))), "amount_usd"),
    lastMonthRevenue: sum(tx.filter(between(monthStart(-1), monthStart(0))), "amount_usd"),
    subscribers: users.filter((u) => isSubscriptionPlan(String(u.plan))).length,
  });
}

export async function sendWeeklyReport(): Promise<{ sent: boolean }> {
  return { sent: await sendTelegramMessage(await buildWeeklyReport()) };
}
