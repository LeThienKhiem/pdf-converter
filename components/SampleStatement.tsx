"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import ReconciliationBadge from "@/components/ReconciliationBadge";
import { reconcileStatement } from "@/lib/bankStatement";
import { trackFunnel } from "@/lib/funnel";
import { SAMPLE_GRID, SAMPLE_META } from "@/lib/sampleStatement";

const check = reconcileStatement(SAMPLE_GRID, SAMPLE_META)!;

/** Lets a visitor see the output, balance check included, before uploading anything. */
export default function SampleStatement({ linkToTool = false }: { linkToTool?: boolean }) {
  const [open, setOpen] = useState(false);
  const [header, ...rows] = SAMPLE_GRID;

  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-white text-left">
      <button
        type="button"
        onClick={() => {
          if (!open) trackFunnel("sample_opened");
          setOpen(!open);
        }}
        aria-expanded={open}
        aria-controls="sample-statement"
        className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-50/50"
      >
        No file handy? See a sample bank statement result
        <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>

      {open && (
        <div id="sample-statement" className="space-y-3 border-t border-slate-200 p-4">
          <p className="text-sm text-slate-600">
            This statement is made up, and we put one wrong amount in it. The balance check compares every
            line with the statement&apos;s own running balance and points to the row to look at.
          </p>
          <ReconciliationBadge check={check} />
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-left text-slate-700">
                  <th scope="col" className="px-2.5 py-1.5 font-semibold">Row</th>
                  {header!.map((h) => (
                    <th key={h} scope="col" className="whitespace-nowrap px-2.5 py-1.5 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row, i) => {
                  const rowNumber = i + 2;
                  const flagged = check.rowsToCheck.includes(rowNumber);
                  return (
                    <tr key={rowNumber} className={flagged ? "bg-yellow-100 font-medium text-slate-900" : "text-slate-600"}>
                      <td className="px-2.5 py-1.5">{rowNumber}</td>
                      {row.map((cell, j) => (
                        <td key={j} className="whitespace-nowrap px-2.5 py-1.5">{cell ?? ""}</td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {linkToTool && (
            <Link
              href="/tools/bank-statement-to-excel"
              className="inline-block text-sm font-semibold text-blue-700 hover:underline"
            >
              Check your own statement →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
