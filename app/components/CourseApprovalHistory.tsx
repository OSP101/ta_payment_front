"use client";
import { useState, type ReactNode } from "react";
import useSWR from "swr";
import { Check, X, ChevronDown, History } from "lucide-react";
import { Panel, Button } from "./ui";
import { SkelValue } from "./Skeletons";
import { msg, useI18n } from "../lib/i18n/client";

export interface ApprovalHistoryEntry {
  id: number;
  at: string;                     // ISO timestamp
  action: "worklog.approve" | "worklog.reject";
  assignment_id: string;
  ta_name: string;
  sec_no: string;
  track: string;
  reason?: string;
  note?: string;                  // reject reason, or YYYY-MM for single-month approvals
  actor_name: string;
  actor_role: string;             // "lecturer" | "staff" | "admin" | ""
  // Snapshot of the work_log rows this action moved, frozen at the moment it
  // happened — what "ดูรายละเอียด" expands into. Shaped like WorkLog (minus
  // id/status) so it can feed straight into MonthTable, the SAME detail view
  // the pending queue uses (decided 11/09/2026, not a second custom design).
  // Empty for entries written before this snapshot was captured.
  rows: {
    work_date: string; start_time: string; end_time: string; hours: number;
    activity: string; parent_kind?: "lecture" | "lab" | null; note?: string;
  }[];
}

const ACTIVITY_LABEL: Record<string, string> = { lecture: msg("บรรยาย"), lab: msg("ปฏิบัติการ"), review: msg("ตรวจงาน"), makeup: msg("ชดเชย"), other: msg("อื่น ๆ"), prep: msg("เตรียมการสอน") };
const ACTOR_ROLE_TH: Record<string, string> = { staff: msg("เจ้าหน้าที่"), admin: msg("ผู้ดูแลระบบ") };
function formatHistoryMonth(month: string, intl: string) {
  return new Date(`${month}-01T00:00:00+07:00`).toLocaleDateString(intl, { month: "long", year: "numeric", timeZone: "Asia/Bangkok" });
}

export function CourseApprovalHistory({ tcId }: { tcId: string }) {
  const { data, error, isLoading, mutate } = useSWR<ApprovalHistoryEntry[]>(`/teaching-courses/${tcId}/approval-history`);
  return <ApprovalHistoryPanel history={data} loading={isLoading && !data} error={error} onRetry={() => { void mutate(); }} />;
}

function HistorySnapshot({ entry }: { entry: ApprovalHistoryEntry }) {
  const { t, intl } = useI18n();
  const months = [...new Set(entry.rows.map(r => r.work_date.slice(0, 7)))].sort();
  return <div className="divide-y divide-(--hairline)">{months.map(month => <div key={month}>
    <h3 className="bg-surface-secondary px-4 py-2 text-xs font-semibold">{formatHistoryMonth(month, intl)}</h3>
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">{t("รายการ ณ เวลาที่ดำเนินการ")}</caption>
        <thead><tr>{[t("วันที่"), t("เวลา"), t("ชั่วโมง"), t("กิจกรรม"), t("หมายเหตุ")].map(label => <th key={label} scope="col" className="px-4 py-2 font-medium">{label}</th>)}</tr></thead>
        <tbody>{entry.rows.filter(r => r.work_date.startsWith(month)).map((r, index) => <tr key={index} className="border-t border-(--hairline)">
          <td className="whitespace-nowrap px-4 py-2">{new Date(`${r.work_date}T00:00:00+07:00`).toLocaleDateString(intl, { timeZone: "Asia/Bangkok" })}</td>
          <td className="whitespace-nowrap px-4 py-2 tabular-nums">{r.start_time.slice(0, 5)}–{r.end_time.slice(0, 5)}</td>
          <td className="px-4 py-2 tabular-nums">{r.hours.toFixed(1)}</td>
          <td className="px-4 py-2">{t(ACTIVITY_LABEL[r.activity] ?? r.activity)}{r.parent_kind && <> ({r.parent_kind === "lab" ? t("คู่กับปฏิบัติการ") : t("คู่กับบรรยาย")})</>}</td><td className="px-4 py-2">{r.note || "—"}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </div>)}</div>;
}

export function ApprovalHistoryPanel({
  history, loading, error, onRetry, renderRows,
}: {
  history: ApprovalHistoryEntry[] | undefined;
  loading: boolean;
  error?: unknown;
  onRetry?: () => void;
  renderRows?: (entry: ApprovalHistoryEntry) => ReactNode;
}) {
  const { t, intl } = useI18n();
  const count = history?.length ?? 0;
  // Folded away when there is nothing in it — an empty history used to occupy
  // half the screen underneath the queue that is the reason for the visit. Once
  // there IS history it opens, because "what did I already decide" is the
  // question this panel exists to answer.
  //
  // null means "nobody has said" — the default then follows the data, and a
  // click pins it either way. A plain boolean could not express that, and would
  // have to guess before the fetch lands.
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const show = userOpen ?? (count > 0 || !!error);
  // Which single entry's row snapshot is expanded, if any.
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <Panel padded={false} data-tour="rep-history">
      <p className="px-4 pt-3 text-xs text-muted">{t("ประวัติของผู้สอนทุกคนและเจ้าหน้าที่ · เวลาไทย")}</p>
      <div className="flex items-center gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => setUserOpen(!show)}
          aria-expanded={show}
          className="-mx-1 flex flex-1 items-center gap-2 rounded-md px-1 py-0.5 text-left hover:bg-surface-secondary"
        >
          <ChevronDown
            size={14}
            className={`shrink-0 text-muted transition-transform ${show ? "" : "-rotate-90"}`}
          />
          <History size={15} className="text-muted" />
          <span className="text-sm font-medium">{t("ประวัติการอนุมัติ")}</span>
          <span className="text-xs text-muted">
            {loading ? <SkelValue className="h-3 w-20" /> : error ? t("โหลดไม่สำเร็จ") : count > 0 ? t("{n} รายการล่าสุด", { n: count }) : t("ยังไม่มี")}
          </span>
        </button>
      </div>
      {show && !!error && (
        <div role="alert" className="border-t border-(--hairline) px-4 py-3 text-sm">
          <p>{t("โหลดประวัติการอนุมัติไม่สำเร็จ")}</p>
          {onRetry && <Button variant="secondary" size="sm" onPress={onRetry}>{t("ลองใหม่")}</Button>}
        </div>
      )}
      {show && !loading && count > 0 && (
        <ul className="divide-y divide-(--hairline) border-t border-(--hairline)">
          {history!.map(h => {
            const approved = h.action === "worklog.approve";
            const trackTH = h.track === "special" ? t("พิเศษ") : t("ปกติ");
            const hasRows = h.rows.length > 0;
            const rowsOpen = openId === h.id;
            const months = [...new Set(h.rows.map(r => r.work_date.slice(0, 7)))].sort();
            if (months.length === 0 && approved && /^\d{4}-\d{2}$/.test(h.note ?? "")) months.push(h.note!);
            const rowsHours = h.rows.reduce((s, r) => s + (r.hours || 0), 0);
            return (
              <li key={h.id}>
                <div
                  role={hasRows ? "button" : undefined}
                  tabIndex={hasRows ? 0 : undefined}
                  onClick={hasRows ? () => setOpenId(rowsOpen ? null : h.id) : undefined}
                  onKeyDown={hasRows ? e => {
                    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpenId(rowsOpen ? null : h.id); }
                  } : undefined}
                  aria-expanded={hasRows ? rowsOpen : undefined}
                  className={`flex items-start gap-3 px-4 py-3 ${hasRows ? "cursor-pointer hover:bg-surface-secondary" : ""}`}
                >
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ${
                      approved
                        ? "bg-success-soft text-success-soft-foreground border border-success-soft-border"
                        : "bg-danger-soft text-danger-soft-foreground border border-danger-soft-border"
                    }`}
                  >
                    {approved ? <Check size={12} /> : <X size={12} />}
                    {approved ? t("อนุมัติ@status") : t("ส่งกลับ@status")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm">
                      <span className="font-medium">{h.ta_name}</span>
                      <span className="text-muted"> · sec {h.sec_no} ({trackTH})</span>
                      {hasRows && (
                        <span className="text-muted"> · {t("{n} รายการ ({h} ชม.)", { n: h.rows.length, h: rowsHours.toFixed(1) })}</span>
                      )}
                    </div>
                    {months.length > 0 && (
                      <p className="mt-1 text-xs text-muted">{months.map(m => formatHistoryMonth(m, intl)).join(", ")}</p>
                    )}
                    {/* Who did it — not necessarily the viewer. Staff/admin can
                        act on a course they don't teach, so this is the only
                        place the lecturer learns it happened at all. */}
                    <div className="mt-0.5 text-xs text-muted">
                        {t("โดย {name}", { name: h.actor_name || t("ไม่ทราบผู้ดำเนินการ") })}
                        {h.actor_role && h.actor_role !== "lecturer" && (
                          <span className="ml-1 rounded bg-surface-secondary px-1.5 py-0.5 text-[11px] font-medium">
                            {ACTOR_ROLE_TH[h.actor_role] ? t(ACTOR_ROLE_TH[h.actor_role]) : h.actor_role}
                          </span>
                        )}
                    </div>
                    {approved && h.reason && <p className="mt-1 text-xs text-muted">{t("เหตุผล: {note}", { note: h.reason })}</p>}
                    {!approved && h.note && (
                      <div className="mt-1 whitespace-pre-wrap rounded border border-warning-soft-border bg-warning-soft px-2 py-1 text-xs text-warning-soft-foreground">
                        {t("เหตุผล: {note}", { note: h.note })}
                      </div>
                    )}
                    {!hasRows && <p className="mt-1 text-xs text-muted">{t("ไม่มีรายละเอียดรายวันในประวัติรายการนี้")}</p>}
                    {hasRows && (
                      <div className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary">
                        <ChevronDown size={12} className={`transition-transform ${rowsOpen ? "" : "-rotate-90"}`} />
                        {t("ดูรายละเอียด")}
                      </div>
                    )}
                  </div>
                  <time dateTime={h.at} className="shrink-0 text-xs text-muted tabular-nums">
                    {new Date(h.at).toLocaleDateString(intl, { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" })}
                    <br />
                    {new Date(h.at).toLocaleTimeString(intl, { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Bangkok" })}
                  </time>
                </div>
                {/* The frozen snapshot from the moment of the action — not a
                    live re-query, so it stays correct even if these work_log
                    rows are later edited or deleted. Same MonthTable the
                    pending queue uses, not a second detail design. */}
                {rowsOpen && hasRows && (renderRows ? renderRows(h) : <HistorySnapshot entry={h} />)}
              </li>
            );
          })}
        </ul>
      )}
      {show && !loading && !error && count === 0 && (
        <div className="border-t border-(--hairline) px-4 py-6 text-center text-xs text-muted">
          {t("เมื่อผู้สอนหรือเจ้าหน้าที่อนุมัติหรือส่งกลับให้ TA แก้ไข รายการของทุกคนจะปรากฏที่นี่")}
        </div>
      )}
    </Panel>
  );
}
