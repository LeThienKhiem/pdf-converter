/** Print the weekly KPI report from live data. Add --send to post it to Telegram. */
import { buildWeeklyReport } from "../lib/weeklyReport";
import { sendTelegramMessage } from "../lib/telegram";

async function main() {
  const text = await buildWeeklyReport();
  console.log(text);
  if (process.argv.includes("--send")) console.log("sent:", await sendTelegramMessage(text));
}
main();
