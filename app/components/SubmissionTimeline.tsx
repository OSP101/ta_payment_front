"use client";
import { Check, Clock } from "lucide-react";
import type { ReactNode } from "react";
import { Tip } from "./ui";
import { WorklogStatusSummary, type WorklogCounts } from "./WorklogStatusSummary";
import { useI18n } from "../lib/i18n/client";

// Timeline shape returned by GET /submission-periods/:id/courses/:tcId/tas/:taId/timeline
// (kept lax on unused fields so callers can hand in any superset).
export interface SubmissionTimelineData {
  period_id: string;
  period_label: string;
  year_month?: string;
  due_date: string;
  is_closed?: boolean;
  ta_id?: string;
  ta_name?: string;
  teaching_course_id?: string;
  course_code?: string;
  course_name_th?: string;
  status: "pending" | "staff_reviewed" | "exported" | "finance_sent" | "skipped";
  worklog_counts?: WorklogCounts;
  worklog_total?: number;
  worklog_unapproved?: number;
  exported_at?: string | null;
  exported_name?: string | null;
  finance_sent_at?: string | null;
  finance_sent_name?: string | null;
  finance_note?: string | null;
  // Latest "ตีกลับ" (send-back) event, if any.
  sent_back_at?: string | null;
  sent_back_name?: string | null;
  sent_back_reason?: string | null;
}

// Rank the monthly progress 0..3. The first step ("อาจารย์อนุมัติงานครบ") is
// derived from worklog readiness — there are no digital signatures; the daily
// approval IS the review.
function rankOf(d: SubmissionTimelineData): number {
  if (d.status === "finance_sent") return 3;
  if (d.status === "exported") return 2;
  const c = d.worklog_counts;
  const ready = c ? c.approved > 0 && c.draft + c.submitted + c.rejected === 0
    : (d.worklog_total ?? 0) > 0 && (d.worklog_unapproved ?? 0) === 0;
  return ready ? 1 : 0;
}

interface Step {
  key: string;
  label: string;
  signer?: string | null;
  at?: string | null;
  comment?: string | null;
}

function fmt(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  // dd/mm/yyyy HH:MM:SS to match the mockup (Buddhist year like the rest of
  // the app is applied elsewhere; here we keep the raw calendar year).
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function SubmissionTimeline({
  data,
  title,
}: {
  data: SubmissionTimelineData;
  title?: ReactNode;
}) {
  const { t } = useI18n();
  const rank = rankOf(data);
  const steps: Step[] = [
    {
      key: "approved",
      label: rank >= 1 ? t("อาจารย์อนุมัติรายการที่ส่งแล้วครบ") : t("ส่งและตรวจบันทึกเวลา"),
    },
    {
      key: "exported",
      label: t("เจ้าหน้าที่ตรวจสอบและส่งออกไฟล์เบิกจ่าย"),
      signer: data.exported_name,
      at: data.exported_at,
    },
    {
      key: "finance_sent",
      label: t("ส่งเอกสารให้การเงิน"),
      signer: data.finance_sent_name,
      at: data.finance_sent_at,
      comment: data.finance_note,
    },
  ];

  return (
    <section className="rounded-xl border border-hairline bg-surface/60">
      {title != null && (
        <header className="px-4 pt-3 pb-1 text-sm font-medium text-ink-1">
          {title}
        </header>
      )}
      {data.sent_back_at && (
        <div className="mx-4 mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <div className="font-medium">
            {t("ตีกลับโดย {name}", { name: data.sent_back_name ?? "-" })}
            {data.sent_back_at && (
              <span className="ml-2 font-normal tabular">{fmt(data.sent_back_at)}</span>
            )}
          </div>
          {data.sent_back_reason && (
            <div className="mt-1 whitespace-pre-wrap">{t("เหตุผล: {reason}", { reason: data.sent_back_reason })}</div>
          )}
        </div>
      )}
      {data.worklog_counts && <div className="px-4 pt-3">
        <WorklogStatusSummary counts={data.worklog_counts} />
        {data.worklog_counts.draft > 0 && <p className="mt-2 text-xs text-ink-2">{t("รายการที่ TA ยังไม่ส่งจะยังไม่ปรากฏในคิวอนุมัติของอาจารย์")}</p>}
        {data.worklog_counts.rejected > 0 && <p className="mt-2 text-xs text-ink-2">{t("TA ต้องแก้ไขและส่งอนุมัติอีกครั้ง รายการจึงจะกลับเข้าคิวอาจารย์")}</p>}
      </div>}
      <ol className="relative px-4 py-3 space-y-4">
        {steps.map((step, idx) => {
          const done = idx + 1 <= rank;
          const active = idx + 1 === rank + 1;
          const upcoming = !done && !active;
          const isLast = idx === steps.length - 1;
          return (
            <li key={step.key} className="relative pl-9">
              {!isLast && (
                <span
                  aria-hidden
                  className={
                    "absolute left-3 top-6 -bottom-4 w-px " +
                    (done ? "bg-emerald-500" : "bg-hairline")
                  }
                />
              )}
              <Tip content={done ? t("เสร็จแล้ว") : active ? t("รอดำเนินการ") : t("ยังไม่ถึงขั้นนี้")}>
              <span
                role="img"
                aria-label={done ? t("เสร็จแล้ว") : active ? t("รอดำเนินการ") : t("ยังไม่ถึงขั้นนี้")}
                className={
                  "absolute left-0 top-0 grid place-items-center w-6 h-6 rounded-full " +
                  (done
                    ? "bg-success text-success-foreground"
                    : active
                    ? "bg-brand text-white"
                    : "bg-slate-200 text-slate-500")
                }
              >
                {done ? (
                  <Check size={14} strokeWidth={3} />
                ) : active ? (
                  <Clock size={12} />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-current" />
                )}
              </span>
              </Tip>
              <div className={upcoming ? "opacity-60" : ""}>
                <div className="text-sm text-ink-1">{step.label}</div>
                {done && step.signer && (
                  <div className="mt-1 text-xs text-ink-2">
                    <span className="text-muted">{t("โดย")} </span>
                    <span className="font-medium text-ink-1">{step.signer}</span>
                    {step.at && (
                      <>
                        <span className="mx-2 text-muted">·</span>
                        <span className="tabular text-muted">{fmt(step.at)}</span>
                      </>
                    )}
                  </div>
                )}
                {done && step.comment && (
                  <div className="mt-2 rounded-md border border-hairline bg-slate-50/70 px-3 py-2 text-xs text-ink-2">
                    <div className="text-[10px] uppercase tracking-wide text-muted mb-0.5">
                      {t("ความคิดเห็น")}
                    </div>
                    <div className="whitespace-pre-wrap">{step.comment}</div>
                  </div>
                )}
                {active && !done && (
                  <div className="mt-1 text-xs text-muted">{t("รอดำเนินการ")}</div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
