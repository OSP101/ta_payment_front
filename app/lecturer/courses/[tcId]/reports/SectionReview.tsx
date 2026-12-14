"use client";
import { fmtHours } from "@/app/lib/dates";
import useSWR from "swr";
import { useEffect, useMemo, useState } from "react";
import {
  Check, X, ChevronDown, Link2, Pencil, Scissors, AlertTriangle, History,
} from "lucide-react";
import { HoursSplit } from "../../../../lib/trackSplit";
import { api } from "../../../../lib/api";
import { notify } from "../../../../lib/notify";
import {
  Button, IconButton, TextArea, FieldGroup, Chip, StatusChip, Modal, TimePicker, Alert, Tip,
} from "../../../../components/ui";
import { Skel } from "../../../../components/Skeletons";
import { msg, useI18n, type I18n, type TFn } from "../../../../lib/i18n/client";

/**
 * The review of one TA, laid out section by section (09/2026).
 *
 * The old view merged every section into one list per month, so a lecturer
 * with sec 1–3 in front of them could not tell which section a day belonged
 * to, approve one section and not another, or fix a wrong row without sending
 * the whole month back. Here:
 *
 *   • each SECTION GROUP is its own block — a co-taught set (sec 1+2+3 in one
 *     room at one hour) is one block, because it is one set of sittings paid
 *     once; a section taught alone is its own block;
 *   • each month of a block is approved or sent back on its own;
 *   • a row still awaiting review can be corrected (clock/hours) or cut, with a
 *     reason the TA sees and the record keeps;
 *   • rows that look wrong are flagged — outside the timetable, overlapping
 *     another sitting, or dated in the future — so a mistake stands out
 *     without reading every line.
 */

export interface ReviewSection {
  id: string;                  // assignment id
  sec_no: string;
  track: string;               // "regular" | "special"
  cotaught_group?: number | null;
}

interface WorkLog {
  id: string;
  assignment_id: string;
  work_date: string;
  start_time: string;
  end_time: string;
  hours: number;
  activity: string;
  parent_kind?: "lecture" | "lab" | null;
  note?: string;
  status: string;
}

interface ChangeSnapshot {
  work_date: string;
  start_time: string;
  end_time: string;
  hours: number;
  activity: string;
  parent_kind?: string | null;
  note?: string | null;
  sec_no: string;
}
interface WorkLogChange {
  id: number;
  assignment_id: string;
  work_log_id: string;
  action: "edit" | "cut";
  work_date: string;
  before: ChangeSnapshot;
  after?: ChangeSnapshot;
  reason: string;
  actor_name: string;
  actor_role: string;
  at: string;
}

interface ScheduleSlot { kind: string; day_of_week: number; start_time: string; end_time: string }
interface CourseWithSchedules {
  sections?: { id: string; sec_no: string; schedules?: ScheduleSlot[] }[];
}
interface HolidayImpactsResponse {
  impacts?: {
    affected_sections?: { sec_no: string; kind: string; makeup: { makeup_date: string; start_time?: string; end_time?: string } | null }[];
  }[];
}

const ACTIVITY_LABEL: Record<string, string> = {
  lecture: msg("บรรยาย"), lab: msg("ปฏิบัติการ"), review: msg("ตรวจงาน"), makeup: msg("ชดเชย"), other: msg("อื่น ๆ"),
  prep: msg("เตรียมการสอน"),
};
const PARENT_KIND_LABEL: Record<string, string> = { lecture: msg("คู่กับบรรยาย"), lab: msg("คู่กับปฏิบัติการ") };
const TRACK_LABEL: Record<string, string> = { regular: msg("ภาคปกติ"), special: msg("ภาคพิเศษ") };
const DOW_ABBR_TH = [msg("อา"), msg("จ"), msg("อ"), msg("พ"), msg("พฤ"), msg("ศ"), msg("ส")];
const REASON_MIN = 10; // editReasonMinLen on the server

function hhmm(t?: string): string { return (t ?? "").slice(0, 5); }
function toMin(t?: string): number {
  const [h, m] = (t ?? "").split(":").map(Number);
  return Number.isNaN(h) || Number.isNaN(m) ? NaN : h * 60 + m;
}
function spanHours(start: string, end: string): number | null {
  const s = toMin(start), e = toMin(end);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return null;
  return Math.round(((e - s) / 60) * 100) / 100;
}
function dateTH(iso: string, i: Pick<I18n, "t" | "fmtDate">): string {
  const [y, m, d] = (iso ?? "").split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(y, m - 1, d);
  return `${i.t(DOW_ABBR_TH[dt.getDay()])} ${i.fmtDate(iso)}`;
}
function monthTH(key: string, i: Pick<I18n, "monthName" | "year">): string {
  const [y, m] = key.split("-").map(Number);
  return y && m ? `${i.monthName(m, false)} ${i.year(y)}` : key;
}
function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function activityText(r: { activity: string; parent_kind?: string | null }, t: TFn): string {
  const base = ACTIVITY_LABEL[r.activity] ? t(ACTIVITY_LABEL[r.activity]) : r.activity;
  return r.activity === "other" && r.parent_kind && PARENT_KIND_LABEL[r.parent_kind]
    ? `${base} (${t(PARENT_KIND_LABEL[r.parent_kind])})` : base;
}

/* ------------------------------------------------------------------ */
/* Section groups and sittings                                         */
/* ------------------------------------------------------------------ */

interface SectionBlock {
  key: string;
  sections: ReviewSection[];   // sorted by sec_no
  coTaught: boolean;
}

function blocksOf(sections: ReviewSection[]): SectionBlock[] {
  const byKey = new Map<string, ReviewSection[]>();
  for (const s of sections) {
    const k = s.cotaught_group == null ? `solo:${s.id}` : `g${s.cotaught_group}`;
    byKey.set(k, [...(byKey.get(k) ?? []), s]);
  }
  const num = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  return [...byKey.entries()]
    .map(([key, secs]) => {
      const sorted = [...secs].sort((a, b) => num(a.sec_no, b.sec_no));
      return { key, sections: sorted, coTaught: sorted.length > 1 };
    })
    .sort((a, b) => num(a.sections[0].sec_no, b.sections[0].sec_no));
}

/** One real session: the co-taught copies of it folded together. */
interface Sitting {
  id: string;                  // first copy — what the edit/cut endpoints take
  work_date: string;
  start_time: string;
  end_time: string;
  hours: number;
  activity: string;
  parent_kind?: "lecture" | "lab" | null;
  note?: string;
  status: string;
  assignmentIds: string[];
  logIds: string[];
  regular: boolean;            // billed on the regular side (rule B2)
}

function sittingsOf(rows: WorkLog[], block: SectionBlock): Sitting[] {
  const trackOf = new Map(block.sections.map(s => [s.id, s.track]));
  const out = new Map<string, Sitting>();
  for (const r of rows) {
    const k = block.coTaught ? `${r.work_date}|${hhmm(r.start_time)}|${hhmm(r.end_time)}|${r.status}` : r.id;
    const found = out.get(k);
    const regular = trackOf.get(r.assignment_id) === "regular";
    if (found) {
      found.assignmentIds.push(r.assignment_id);
      found.logIds.push(r.id);
      found.regular ||= regular;
      continue;
    }
    out.set(k, {
      id: r.id, work_date: r.work_date, start_time: hhmm(r.start_time), end_time: hhmm(r.end_time),
      hours: r.hours, activity: r.activity, parent_kind: r.parent_kind, note: r.note, status: r.status,
      assignmentIds: [r.assignment_id], logIds: [r.id], regular,
    });
  }
  return [...out.values()].sort((a, b) =>
    a.work_date !== b.work_date ? a.work_date.localeCompare(b.work_date) : a.start_time.localeCompare(b.start_time));
}

/* ------------------------------------------------------------------ */
/* Flags — what a reviewer should look at twice                        */
/* ------------------------------------------------------------------ */

interface FlagContext {
  slots: ScheduleSlot[];                          // the block's weekly class periods
  makeups: { date: string; start?: string; end?: string }[];
  today: string;
}

function flagsFor(s: Sitting, all: Sitting[], ctx: FlagContext): string[] {
  const out: string[] = [];
  const st = toMin(s.start_time), en = toMin(s.end_time);
  // A class activity (or its "อื่น ๆ" companion) belongs inside a class period
  // of that kind — or on a makeup day the lecturer set.
  const kind = s.activity === "lecture" || s.activity === "lab" ? s.activity
    : s.activity === "other" && s.parent_kind ? s.parent_kind : null;
  if (kind && ctx.slots.some(x => x.kind === kind)) {
    const [y, m, d] = s.work_date.split("-").map(Number);
    const dow = new Date(y, m - 1, d).getDay();
    const inSlot = ctx.slots.some(x => x.kind === kind && x.day_of_week === dow &&
      toMin(x.start_time) <= st && en <= toMin(x.end_time));
    const onMakeup = ctx.makeups.some(mk => mk.date === s.work_date &&
      (!mk.start || !mk.end || (toMin(mk.start) <= st && en <= toMin(mk.end))));
    if (!inSlot && !onMakeup && s.activity !== "makeup") out.push(msg("นอกเวลาตารางสอน"));
  }
  if (all.some(o => o !== s && o.work_date === s.work_date &&
      toMin(o.start_time) < en && st < toMin(o.end_time))) {
    out.push(msg("เวลาซ้อนกับรายการอื่น"));
  }
  if (s.work_date > ctx.today) out.push(msg("ยังไม่ถึงวันที่ปฏิบัติงาน"));
  return out;
}

/* ------------------------------------------------------------------ */

export function SectionReview({
  taId, taName, sections, tcId, readOnly = false, onDecide, onChanged, onRejectingChange,
}: {
  taId: string;
  taName: string;
  sections: ReviewSection[];
  tcId: string;
  readOnly?: boolean;
  /** Approve or send back one block's month. Resolves when the queue is refreshed. */
  onDecide: (ym: string, assignmentIds: string[], kind: "approve" | "reject", reason?: string) => Promise<void>;
  /** After a correction: refresh the queue, totals and budget panels. */
  onChanged: () => Promise<void>;
  onRejectingChange?: (rejecting: boolean) => void;
}) {
  const { t } = useI18n();
  // Same composite key the page has always used, so its invalidation after a
  // decision (k[0] === "worklogs") still reaches this view.
  const paths = sections.map(s => `/assignments/${s.id}/worklog`);
  const { data: review, isLoading, mutate: reloadLogs } = useSWR<{
    assignment_id: string; entries: WorkLog[] | null; changes: WorkLogChange[] | null;
  }[]>(
    paths.length ? ["worklogs", ...paths] : null,
    async () => {
      const result = [];
      // Bounded API batches keep query strings and per-request work finite.
      for (let i = 0; i < sections.length; i += 100) {
        const ids = sections.slice(i, i + 100).map(s => s.id).join(",");
        result.push(...await api.get<{
          assignment_id: string; entries: WorkLog[] | null; changes: WorkLogChange[] | null;
        }[]>(`/worklog/read-batch?assignment_ids=${encodeURIComponent(ids)}`));
      }
      return result;
    },
  );
  const { data: course } = useSWR<CourseWithSchedules>(`/teaching-courses/${tcId}`);
  const { data: impacts } = useSWR<HolidayImpactsResponse>(`/teaching-courses/${tcId}/holiday-impacts`);

  const blocks = useMemo(() => blocksOf(sections), [sections]);
  const [editing, setEditing] = useState<Sitting | null>(null);
  const [cutting, setCutting] = useState<Sitting | null>(null);
  const [rejectingKey, setRejectingKey] = useState<string | null>(null);
  useEffect(() => { onRejectingChange?.(rejectingKey !== null); }, [rejectingKey, onRejectingChange]);

  async function afterChange() {
    await Promise.all([reloadLogs(), onChanged()]);
  }

  if (isLoading && !review) {
    return (
      <div className="border-t border-(--hairline) px-4 py-3" role="status" aria-busy="true">
        <span className="sr-only">{t("กำลังโหลด")}</span>
        <Skel className="h-4 w-40" />
        <Skel className="mt-3 h-8 w-full rounded-lg" />
      </div>
    );
  }
  const logs = (review ?? []).flatMap(r => r.entries ?? []).filter(r => r.status !== "draft");
  const changes = (review ?? []).flatMap(r => r.changes ?? []);

  return (
    <div className="border-t border-(--hairline)">
      {blocks.map(block => (
        <BlockView
          key={block.key}
          block={block}
          readOnly={readOnly}
          taId={taId}
          logs={logs.filter(r => block.sections.some(s => s.id === r.assignment_id))}
          changes={changes.filter(c => block.sections.some(s => s.id === c.assignment_id))}
          course={course}
          impacts={impacts}
          onDecide={onDecide}
          onEdit={setEditing}
          onCut={setCutting}
          rejectingKey={rejectingKey}
          setRejectingKey={setRejectingKey}
        />
      ))}

      <EditSittingModal
        sitting={editing}
        taName={taName}
        onClose={() => setEditing(null)}
        onDone={async () => { setEditing(null); await afterChange(); }}
      />
      <CutSittingModal
        sitting={cutting}
        taName={taName}
        onClose={() => setCutting(null)}
        onDone={async () => { setCutting(null); await afterChange(); }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* One section block                                                   */
/* ------------------------------------------------------------------ */

function BlockView({
  block, taId, logs, changes, course, impacts, readOnly, onDecide, onEdit, onCut, rejectingKey, setRejectingKey,
}: {
  block: SectionBlock;
  readOnly: boolean;
  taId: string;
  logs: WorkLog[];
  changes: WorkLogChange[];
  course?: CourseWithSchedules;
  impacts?: HolidayImpactsResponse;
  onDecide: (ym: string, assignmentIds: string[], kind: "approve" | "reject", reason?: string) => Promise<void>;
  onEdit: (s: Sitting) => void;
  onCut: (s: Sitting) => void;
  rejectingKey: string | null;
  setRejectingKey: (k: string | null) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const sittings = useMemo(() => sittingsOf(logs, block), [logs, block]);
  const secNos = block.sections.map(s => s.sec_no);
  const flagCtx = useMemo<FlagContext>(() => {
    const secIds = new Set(block.sections.map(s => s.sec_no));
    const slots = (course?.sections ?? [])
      .filter(s => secIds.has(s.sec_no))
      .flatMap(s => s.schedules ?? []);
    const makeups = (impacts?.impacts ?? []).flatMap(i => (i.affected_sections ?? [])
      .filter(a => secIds.has(a.sec_no) && a.makeup)
      .map(a => ({ date: a.makeup!.makeup_date, start: a.makeup!.start_time, end: a.makeup!.end_time })));
    return { slots, makeups, today: todayISO() };
  }, [course, impacts, block]);

  // Cut sittings, folded like live ones (one record per co-taught copy).
  const cuts = useMemo(() => {
    const seen = new Map<string, WorkLogChange>();
    for (const c of changes.filter(c => c.action === "cut")) {
      const k = `${c.at.slice(0, 19)}|${c.work_date}|${c.before.start_time}|${c.before.end_time}`;
      if (!seen.has(k)) seen.set(k, c);
    }
    return [...seen.values()];
  }, [changes]);
  // Latest edit per work_log, to mark corrected rows.
  const editOf = useMemo(() => {
    const m = new Map<string, WorkLogChange>();
    for (const c of changes) {
      if (c.action !== "edit") continue;
      const cur = m.get(c.work_log_id);
      if (!cur || cur.at < c.at) m.set(c.work_log_id, c);
    }
    return m;
  }, [changes]);

  const months = useMemo(() => {
    const keys = new Set([...sittings.map(s => s.work_date.slice(0, 7)), ...cuts.map(c => c.work_date.slice(0, 7))]);
    return [...keys].sort().map(ym => {
      const items = sittings.filter(s => s.work_date.startsWith(ym));
      const submitted = items.filter(s => s.status === "submitted");
      const flagged = submitted.filter(s => flagsFor(s, items, flagCtx).length > 0).length;
      return {
        ym,
        items,
        cuts: cuts.filter(c => c.work_date.startsWith(ym)),
        submittedRegular: submitted.filter(s => s.regular).reduce((a, s) => a + s.hours, 0),
        submittedSpecial: submitted.filter(s => !s.regular).reduce((a, s) => a + s.hours, 0),
        submittedCount: submitted.length,
        approvedCount: items.filter(s => s.status === "approved").length,
        rejectedCount: items.filter(s => s.status === "rejected").length,
        flagged,
        ids: [...new Set(submitted.flatMap(s => s.assignmentIds))],
      };
    });
  }, [sittings, cuts, flagCtx]);

  const [openMonth, setOpenMonth] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const pendingTotal = months.reduce((a, m) => a + m.submittedCount, 0);

  async function decide(ym: string, ids: string[], kind: "approve" | "reject", why?: string) {
    setBusy(`${ym}|${kind}`);
    try { await onDecide(ym, ids, kind, why); } finally { setBusy(null); }
  }

  return (
    <section className="border-b border-(--hairline) last:border-b-0">
      {/* Block header: which sections this is, and whether they are one set of sittings. */}
      <div className="flex flex-wrap items-center gap-2 bg-surface-secondary/60 px-4 py-2">
        {block.sections.map(s => (
          <Chip key={s.id} tone={s.track === "special" ? "brand" : "neutral"}>
            sec {s.sec_no} · {TRACK_LABEL[s.track] ? t(TRACK_LABEL[s.track]) : s.track}
          </Chip>
        ))}
        {block.coTaught && (
          <Tip content={t("คาบเดียวกันบันทึกไว้ทุกเซคชันที่สอนพร้อมกัน ระบบนับและจ่ายครั้งเดียว อนุมัติ/แก้ไขพร้อมกันทุกเซคชัน")}><span className="inline-flex items-center gap-1 text-xs text-muted">
            <Link2 size={12} /> {t("สอนพร้อมกัน นับชั่วโมงครั้งเดียว")}
          </span></Tip>
        )}
        <span className="ms-auto text-xs text-muted">
          {pendingTotal > 0 ? t("รอพิจารณา {n} คาบ", { n: pendingTotal }) : t("ไม่มีรายการรอพิจารณา")}
        </span>
      </div>

      {months.length === 0 && (
        <div className="px-4 py-4 text-center text-xs text-muted">{t("ยังไม่มีบันทึกเวลาที่ส่งมาในเซคชันนี้")}</div>
      )}

      {months.map(mo => {
        const key = `${taId}|${block.key}|${mo.ym}`;
        const open = openMonth === mo.ym;
        const actionable = mo.submittedCount > 0;
        const rejectingThis = rejectingKey === key;
        return (
          <div key={mo.ym} className="border-t border-(--hairline) first:border-t-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setOpenMonth(open ? null : mo.ym)}
                aria-expanded={open}
                className="-mx-1 flex min-w-0 basis-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-md px-1 py-0.5 text-left hover:bg-surface-secondary sm:flex-1 sm:basis-auto"
              >
                <ChevronDown size={14} className={`shrink-0 text-muted transition-transform ${open ? "" : "-rotate-90"}`} />
                <span className="text-sm font-medium">{monthTH(mo.ym, i18n)}</span>
                <span className="whitespace-nowrap text-xs text-muted">
                  {actionable
                    ? t.rich("รอพิจารณา {hours} · {n} คาบ", { hours: <HoursSplit regular={mo.submittedRegular} special={mo.submittedSpecial} />, n: mo.submittedCount })
                    : mo.rejectedCount > 0
                      ? t("ส่งกลับให้ TA แก้ไข {n} คาบ", { n: mo.rejectedCount })
                      : mo.approvedCount > 0 ? t("{n} คาบ · ตรวจครบแล้ว", { n: mo.approvedCount }) : t("ไม่มีรายการ")}
                </span>
                {mo.flagged > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                    <AlertTriangle size={11} /> {t("ควรตรวจ {n}", { n: mo.flagged })}
                  </span>
                )}
                {mo.cuts.length > 0 && (
                  <span className="rounded-full border border-border bg-surface-secondary px-2 py-0.5 text-xs text-muted">
                    {t("ตัดออก {n}", { n: mo.cuts.length })}
                  </span>
                )}
              </button>

              {actionable && !readOnly ? (
                <div className={"ms-auto flex shrink-0 items-center gap-2 transition-opacity " +
                  (rejectingThis ? "pointer-events-none opacity-40" : "")}>
                  <Button variant="danger-soft" size="sm" disabled={!!busy || rejectingThis}
                          onClick={() => { setRejectingKey(key); setReason(""); }}>
                    <X size={14} /> {t("ส่งกลับ")}
                  </Button>
                  <Button variant="primary" size="sm" disabled={!!busy || rejectingThis}
                          isPending={busy === `${mo.ym}|approve`}
                          onClick={() => decide(mo.ym, mo.ids, "approve")}>
                    <Check size={14} /> {block.sections.length > 1 ? t("อนุมัติ sec {secs}", { secs: secNos.join(", ") }) : t("อนุมัติ")}
                  </Button>
                </div>
              ) : mo.rejectedCount > 0 ? (
                <span className="ms-auto shrink-0"><Chip tone="warn"><X size={12} /> {t("รอ TA แก้ไข")}</Chip></span>
              ) : mo.approvedCount > 0 ? (
                <span className="ms-auto shrink-0"><Chip tone="success"><Check size={12} /> {t("อนุมัติแล้ว")}</Chip></span>
              ) : null}
            </div>

            {rejectingThis && (
              <div className="border-t border-(--hairline) bg-surface-secondary px-4 py-3">
                <FieldGroup label={t("เหตุผลที่ส่งกลับ {month} (sec {secs})", { month: monthTH(mo.ym, i18n), secs: secNos.join(", ") })}>
                  <TextArea rows={2} value={reason} onChange={e => setReason(e.target.value)}
                            placeholder={t("เช่น ชั่วโมงวันที่ 5 ไม่ตรงกับตารางสอน")} />
                </FieldGroup>
                <div className="mt-2 flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setRejectingKey(null)}>{t("ยกเลิก")}</Button>
                  <Button variant="danger" size="sm" disabled={!reason.trim() || !!busy}
                          isPending={busy === `${mo.ym}|reject`}
                          onClick={async () => { setRejectingKey(null); await decide(mo.ym, mo.ids, "reject", reason.trim()); }}>
                    {t("ส่งกลับให้แก้ไข")}
                  </Button>
                </div>
              </div>
            )}

            {open && (
              <SittingTable
                items={mo.items}
                readOnly={readOnly}
                cuts={mo.cuts}
                editOf={editOf}
                flagCtx={flagCtx}
                onEdit={onEdit}
                onCut={onCut}
              />
            )}
          </div>
        );
      })}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* The rows of one month                                               */
/* ------------------------------------------------------------------ */

function SittingTable({
  items, cuts, editOf, flagCtx, readOnly, onEdit, onCut,
}: {
  items: Sitting[];
  readOnly: boolean;
  cuts: WorkLogChange[];
  editOf: Map<string, WorkLogChange>;
  flagCtx: FlagContext;
  onEdit: (s: Sitting) => void;
  onCut: (s: Sitting) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  // Live rows and cut rows in one date order, so a cut day sits where it was.
  type Line = { kind: "row"; s: Sitting } | { kind: "cut"; c: WorkLogChange };
  const lines: Line[] = [
    ...items.map(s => ({ kind: "row" as const, s })),
    ...cuts.map(c => ({ kind: "cut" as const, c })),
  ].sort((a, b) => {
    const da = a.kind === "row" ? a.s.work_date + a.s.start_time : a.c.work_date + a.c.before.start_time;
    const db = b.kind === "row" ? b.s.work_date + b.s.start_time : b.c.work_date + b.c.before.start_time;
    return da.localeCompare(db);
  });
  const total = items.filter(s => s.status !== "rejected").reduce((a, s) => a + s.hours, 0);

  return (
    <div className="overflow-x-auto border-t border-(--hairline)">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="border-b border-(--hairline) text-xs text-muted">
          <tr>
            <th className="whitespace-nowrap px-4 py-2 text-left font-medium">{t("วันที่")}</th>
            <th className="whitespace-nowrap px-3 py-2 text-left font-medium">{t("เวลา")}</th>
            <th className="whitespace-nowrap px-3 py-2 text-right font-medium">{t("ชม.")}</th>
            <th className="whitespace-nowrap px-3 py-2 text-left font-medium">{t("กิจกรรม")}</th>
            <th className="px-3 py-2 text-left font-medium">{t("หมายเหตุ / ข้อสังเกต")}</th>
            <th className="whitespace-nowrap px-3 py-2 text-left font-medium">{t("สถานะ")}</th>
            <th className="whitespace-nowrap px-4 py-2 text-right font-medium">
              <span className="sr-only">{t("จัดการ")}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-(--hairline)">
          {lines.map(line => {
            if (line.kind === "cut") {
              const c = line.c;
              return (
                <tr key={`cut-${c.id}`} className="bg-surface-secondary/50 text-muted">
                  <td className="whitespace-nowrap px-4 py-2 line-through">{dateTH(c.work_date, i18n)}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular line-through">{c.before.start_time}–{c.before.end_time}</td>
                  <td className="px-3 py-2 text-right tabular line-through">{c.before.hours.toFixed(1)}</td>
                  <td className="whitespace-nowrap px-3 py-2 line-through">{activityText(c.before, t)}</td>
                  <td className="px-3 py-2 text-xs">
                    <span className="inline-flex items-start gap-1">
                      <Scissors size={12} className="mt-0.5 shrink-0" />
                      <span>{t("ตัดออกโดย {name}", { name: c.actor_name || t("อาจารย์") })} · {c.reason}</span>
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2"><Chip tone="neutral">{t("ตัดออก")}</Chip></td>
                  <td />
                </tr>
              );
            }
            const s = line.s;
            const flags = s.status === "submitted" ? flagsFor(s, items, flagCtx) : [];
            const edit = s.logIds.map(id => editOf.get(id)).find(Boolean);
            const canTouch = !readOnly && s.status === "submitted";
            return (
              <tr key={s.id} className={s.status === "submitted" ? "" : "text-muted"}>
                <td className="whitespace-nowrap px-4 py-2">{dateTH(s.work_date, i18n)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular">{s.start_time}–{s.end_time}</td>
                <td className="px-3 py-2 text-right tabular">{s.hours.toFixed(s.hours % 0.5 ? 2 : 1)}</td>
                <td className="whitespace-nowrap px-3 py-2">{activityText(s, t)}</td>
                <td className="px-3 py-2">
                  {s.note && <div>{s.note}</div>}
                  {flags.map(f => (
                    <div key={f} className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800 me-1">
                      <AlertTriangle size={11} /> {t(f)}
                    </div>
                  ))}
                  {edit && (
                    <div className="mt-0.5 flex items-start gap-1 text-xs text-muted">
                      <History size={12} className="mt-0.5 shrink-0" />
                      <span>
                        {t("แก้จาก {start}–{end} ({h} ชม.) โดย {name}", {
                          start: edit.before.start_time, end: edit.before.end_time,
                          h: fmtHours(edit.before.hours), name: edit.actor_name || t("อาจารย์"),
                        })} · {edit.reason}
                      </span>
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2"><StatusChip status={s.status} /></td>
                <td className="whitespace-nowrap px-4 py-1.5 text-right">
                  {canTouch && (
                    <div className="inline-flex gap-1">
                      <IconButton variant="ghost" size="sm" label={t("แก้ไขเวลา")} onClick={() => onEdit(s)}>
                        <Pencil size={14} />
                      </IconButton>
                      <IconButton variant="ghost" size="sm" label={t("ตัดรายการนี้ออก")} onClick={() => onCut(s)}>
                        <Scissors size={14} />
                      </IconButton>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-(--hairline) text-xs text-muted">
          <tr>
            <td className="px-4 py-2" colSpan={2}>{t("รวมเดือนนี้ (ไม่นับที่ตัดออกและที่ส่งกลับ)")}</td>
            <td className="px-3 py-2 text-right tabular font-medium text-foreground">{total.toFixed(1)}</td>
            <td colSpan={4} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Correct / cut dialogs                                               */
/* ------------------------------------------------------------------ */

function SittingSummary({ s }: { s: Sitting }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <div className="rounded-lg border border-border bg-surface-secondary px-3 py-2 text-sm">
      <b>{dateTH(s.work_date, i18n)}</b> · {s.start_time}–{s.end_time} · {t("{h} ชม.", { h: fmtHours(s.hours) })} · {activityText(s, t)}
      {s.assignmentIds.length > 1 && (
        <div className="mt-1 text-xs text-muted">{t("คาบนี้สอนพร้อมกันหลายเซคชัน จะแก้ทุกเซคชันพร้อมกัน")}</div>
      )}
    </div>
  );
}

function EditSittingModal({
  sitting, taName, onClose, onDone,
}: { sitting: Sitting | null; taName: string; onClose: () => void; onDone: () => Promise<void> }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!sitting) return;
    setStart(sitting.start_time); setEnd(sitting.end_time); setReason(""); setError(null);
  }, [sitting]);
  const hours = spanHours(start, end);
  const unchanged = sitting && start === sitting.start_time && end === sitting.end_time;
  const reasonOK = reason.trim().length >= REASON_MIN;

  async function save() {
    if (!sitting || hours === null) return;
    setSaving(true); setError(null);
    try {
      await api.post(`/worklogs/${sitting.id}/review-edit`, { start_time: start, end_time: end, hours, reason: reason.trim() });
      notify.success(t("แก้ไขเวลาวันที่ {date} ของ {name} แล้ว", { date: dateTH(sitting.work_date, i18n), name: taName }));
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("บันทึกไม่สำเร็จ"));
    } finally { setSaving(false); }
  }

  return (
    <Modal
      open={sitting !== null}
      onClose={() => { if (!saving) onClose(); }}
      title={t("แก้ไขเวลาที่ TA บันทึก")}
      icon={<Pencil size={18} />}
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>{t("ยกเลิก")}</Button>
          <Button variant="primary" onClick={save} isPending={saving}
                  disabled={saving || hours === null || !!unchanged || !reasonOK}>
            {t("บันทึกการแก้ไข")}
          </Button>
        </div>
      }
    >
      {sitting && (
        <div className="flex flex-col gap-3">
          <SittingSummary s={sitting} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <FieldGroup label={t("เวลาเริ่ม")}><TimePicker value={start} onChange={setStart} label={t("เวลาเริ่ม")} /></FieldGroup>
            <FieldGroup label={t("เวลาสิ้นสุด")}><TimePicker value={end} onChange={setEnd} label={t("เวลาสิ้นสุด")} /></FieldGroup>
            <FieldGroup label={t("จำนวนชั่วโมง")}>
              <div className="flex h-9 items-center rounded-lg border border-border bg-surface-secondary px-3 tabular">
                {fmtHours(hours)}
              </div>
            </FieldGroup>
          </div>
          <FieldGroup label={t("เหตุผล (TA จะเห็นข้อความนี้)")}
                      hint={t("อย่างน้อย {n} ตัวอักษร เก็บไว้ตรวจสอบย้อนหลัง", { n: REASON_MIN })}>
            <TextArea rows={2} value={reason} onChange={e => setReason(e.target.value)}
                      placeholder={t("เช่น ปฏิบัติการวันนี้เลิก 15.00 น. ตามตารางจริง")} />
          </FieldGroup>
          {error && <Alert status="danger" icon={<AlertTriangle size={14} />} title={error} />}
        </div>
      )}
    </Modal>
  );
}

function CutSittingModal({
  sitting, taName, onClose, onDone,
}: { sitting: Sitting | null; taName: string; onClose: () => void; onDone: () => Promise<void> }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (sitting) { setReason(""); setError(null); } }, [sitting]);
  const reasonOK = reason.trim().length >= REASON_MIN;

  async function cut() {
    if (!sitting) return;
    setSaving(true); setError(null);
    try {
      await api.post(`/worklogs/${sitting.id}/review-cut`, { reason: reason.trim() });
      notify.success(t("ตัดรายการวันที่ {date} ของ {name} ออกแล้ว", { date: dateTH(sitting.work_date, i18n), name: taName }));
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("ดำเนินการไม่สำเร็จ"));
    } finally { setSaving(false); }
  }

  return (
    <Modal
      open={sitting !== null}
      onClose={() => { if (!saving) onClose(); }}
      title={t("ตัดรายการนี้ออกจากการเบิก")}
      icon={<Scissors size={18} />}
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>{t("ยกเลิก")}</Button>
          <Button variant="danger" onClick={cut} isPending={saving} disabled={saving || !reasonOK}>
            <Scissors size={14} /> {t("ตัดออก")}
          </Button>
        </div>
      }
    >
      {sitting && (
        <div className="flex flex-col gap-3">
          <SittingSummary s={sitting} />
          <p className="text-sm text-muted">
            {t("รายการจะไม่ถูกนับชั่วโมงและค่าตอบแทน TA แก้กลับไม่ได้ ระบบเก็บรายการเดิมพร้อมเหตุผลไว้ให้ตรวจสอบย้อนหลัง และแจ้งให้ TA ทราบ")}
          </p>
          <FieldGroup label={t("เหตุผล (TA จะเห็นข้อความนี้)")} hint={t("อย่างน้อย {n} ตัวอักษร", { n: REASON_MIN })}>
            <TextArea rows={2} value={reason} onChange={e => setReason(e.target.value)}
                      placeholder={t("เช่น วันนี้งดการเรียนการสอน ไม่มีการปฏิบัติงาน")} />
          </FieldGroup>
          {error && <Alert status="danger" icon={<AlertTriangle size={14} />} title={error} />}
        </div>
      )}
    </Modal>
  );
}
