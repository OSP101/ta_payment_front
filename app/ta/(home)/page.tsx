"use client";
import useSWR from "swr";
import { bahtSplitText, hoursSplitText } from "../../lib/trackSplit";
import Link from "next/link";
import { useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BookOpen, ArrowRight, CalendarClock, CalendarX2, AlertTriangle, RefreshCw,
  FileCheck2, Hourglass, Lock,
} from "lucide-react";
import { api, type Term } from "../../lib/api";
import { requiredDocKinds } from "../../lib/nationality";
import AnnouncementFeed from "../../components/AnnouncementFeed";
import OnboardingChecklistCard from "../OnboardingChecklistCard";
import { useTAOnboarding, type DocState } from "../useTAOnboarding";
import {
  PageHeader, Panel, EmptyState, Chip, SelectField, Button,
  Alert, type SelectOption, type ChipTone, Tip,
} from "../../components/ui";
import { Skel, SkelRegion, SkelValue } from "../../components/Skeletons";
import { CourseCode, courseCodeLabel } from "../../lib/courseCode";
import { msg, useI18n } from "../../lib/i18n/client";
type SubmissionStage =
  | "pending"
  | "exported"
  | "finance_sent"
  | "skipped"
  // Staff have checked the month's approved hours; export is next. Sent by
  // the backend all along but missing here, so the chip rendered empty.
  | "staff_reviewed";

interface SubmissionRow {
  period_id: string;
  label: string;
  year_month: string;        // '2569-06' — Buddhist year + submission month
  starts_on: string;         // 'YYYY-MM-DD' — window opens (Gregorian)
  due_date: string;          // 'YYYY-MM-DD'
  is_closed: boolean;
  teaching_course_id: string;
  course_code: string;
  status: SubmissionStage;
  // Worklog readiness for the period's month — lets the badge reflect the
  // daily-approval track instead of showing a bare "รอ TA ยืนยันเวลา" that
  // contradicts an already-approved (or empty) month.
  worklog_total: number;
  worklog_unapproved: number;
  // Who the unapproved rows are with. The single "unapproved" number could not
  // say, so this page blamed the lecturer for rows the TA had never sent.
  worklog_waiting_ta: number;
  worklog_waiting_lecturer: number;
  // Rows the LECTURER sent back. Part of waiting_ta, but a bounced row and a
  // never-sent row need different words and different urgency.
  worklog_rejected: number;
  worklog_approved_hrs: number;
}

const SUBMISSION_LABEL: Record<SubmissionStage, string> = {
  pending:      msg("รอดำเนินการ"),
  // Final from the TA's side: ส่งการเงิน has no staff button by design, so
  // "รอส่งการเงิน" read as a wait that never ends.
  exported:     msg("เจ้าหน้าที่ส่งเอกสารเบิกจ่ายแล้ว"),
  finance_sent: msg("ส่งการเงินแล้ว"),
  skipped:      msg("ข้ามรอบนี้"),
  staff_reviewed: msg("เจ้าหน้าที่ตรวจแล้ว"),
};

const SUBMISSION_TONE: Record<SubmissionStage, ChipTone> = {
  pending:      "warn",
  exported:     "success",
  finance_sent: "success",
  skipped:      "neutral",
  staff_reviewed: "info",
};

// submissionBadge derives the label+tone actually shown for a period. There is
// no TA "confirm" step anymore — the lecturer's daily worklog approval is the
// review, then staff export (lock) and send to finance. While a month is still
// pending we fold in the worklog-approval state so the TA sees what's happening:
//   pending + window not open yet    → "ยังไม่ถึงรอบ" (neutral — nothing to do)
//   pending + no worklog in month    → "ไม่มีรายการเดือนนี้" (neutral)
//   pending + rows still with the TA → "ยังไม่ได้ส่งอนุมัติ" (warn — the TA's move)
//   pending + rows with the lecturer  → "รออาจารย์อนุมัติงาน" (info)
//   pending + all approved            → "รอเจ้าหน้าที่ส่งออก" (info — staff's turn)
// exported / finance_sent keep their own label so the payout progress shows.
// A period is past due once today passes due_date + the one grace day the
// backend applies (period_lock.go). The is_closed flag alone is not enough —
// most closed periods are closed by time, not by anyone flipping it.
function periodPastDue(r: { is_closed: boolean; due_date: string }, today: string): boolean {
  if (r.is_closed) return true;
  const g = new Date(`${r.due_date}T00:00:00`);
  g.setDate(g.getDate() + 1);
  const iso = `${g.getFullYear()}-${String(g.getMonth() + 1).padStart(2, "0")}-${String(g.getDate()).padStart(2, "0")}`;
  return today > iso;
}

function submissionBadge(r: SubmissionRow, today: string): { label: string; tone: ChipTone } {
  if (r.status === "pending") {
    if (r.starts_on > today)      return { label: msg("ยังไม่ถึงรอบ"), tone: "neutral" };
    if (r.worklog_total === 0)    return { label: msg("ไม่มีรายการเดือนนี้"), tone: "neutral" };
    // Past the deadline the month is settled, whichever way it went: unsent
    // rows are forfeited and there is nothing left to chase. Keeping the
    // "ยังไม่ได้ส่งอนุมัติ" badge here would ask for an action that no longer
    // exists.
    if (periodPastDue(r, today)) {
      // Rows sent before the deadline are still the lecturer's to approve
      // after it passes; saying "รอเจ้าหน้าที่ส่งออก" told the TA the month
      // had reached staff when it had not.
      if (r.worklog_waiting_lecturer > 0) return { label: msg("รออาจารย์อนุมัติงาน"), tone: "info" };
      return r.worklog_waiting_ta > 0
        ? { label: msg("หมดเวลาส่ง"), tone: "neutral" }
        : { label: msg("รอเจ้าหน้าที่ส่งออก"), tone: "info" };
    }
    // Bounced work first: it is the only state where somebody has already
    // looked at the hours and said no, and it was reading as a plain "not sent
    // yet" — indistinguishable from a TA who simply had not got round to it.
    if (r.worklog_rejected > 0)          return { label: msg("อาจารย์ตีกลับ ต้องแก้ไข"), tone: "danger" };
    // The TA's own move outranks the lecturer's: it is the only one they can
    // act on, and it was the one being hidden behind the lecturer's name.
    if (r.worklog_waiting_ta > 0)        return { label: msg("ยังไม่ได้ส่งอนุมัติ"), tone: "warn" };
    if (r.worklog_waiting_lecturer > 0)  return { label: msg("รออาจารย์อนุมัติงาน"), tone: "info" };
    return { label: msg("รอเจ้าหน้าที่ส่งออก"), tone: "info" };
  }
  return { label: SUBMISSION_LABEL[r.status], tone: SUBMISSION_TONE[r.status] };
}

interface TAStatus {
  teaching_course_id: string;
  /** rejected = bounced rows the TA can still fix (outranks every other stage). */
  stage: "draft" | "submitted" | "approved" | "exported" | "rejected";
  hours_approved: number;
  hours_approved_regular: number;
  hours_approved_special: number;
  hours_pending: number;
  hours_pending_regular: number;
  hours_pending_special: number;
  estimated_baht: number;
  /** Graduate-special flat amount for this course; 0 when not applicable. */
  lumpsum_baht?: number;
  estimated_baht_regular: number;
  estimated_baht_special: number;
}

/** GET /me/ta-requests/pending — a course that asked for this TA, not yet decided. */
interface PendingRequest {
  id: string;
  teaching_course_id: string;
  code: string;
  alt_codes: string[];
  name_th: string;
  term_id: string;
  academic_year: number;
  semester: number;
  lecturer_name: string;
  submitted_at?: string;
  sections: string[];
  /** This TA has no timetable for the request's term — the only thing it waits on. */
  waiting_on_me: boolean;
  waiting_on_documents?: boolean;
  requires_resubmission?: boolean;
  /** Other TAs on an older shared request who still owe a timetable. */
  waiting_on_others: number;
}

interface TC {
  id: string; code: string; alt_codes?: string[]; name_th: string;
  num_students: number;
  num_students_regular: number;
  num_students_special: number;
}

const SEMESTER_LABELS: Record<number, string> = {
  1: msg("ภาคต้น"),
  2: msg("ภาคปลาย"),
  3: msg("ภาคฤดูร้อน"),
};


interface DocRow {
  id: string;
  kind: string;
  status: string;
  reject_reason?: string | null;
}

// Due dates render through fmtDate() from useI18n — "28 ก.ค. 2569" in Thai,
// "28 Jul 2026" in English. Raw ISO dates read as machine output.

export default function TAHome() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const yearParam = params.get("year");
  const termParam = params.get("term");

  const { data: terms } = useSWR<Term[]>("/terms");

  const byYear = useMemo(() => {
    const map = new Map<number, Term[]>();
    (terms ?? []).forEach(tm => {
      if (!map.has(tm.academic_year)) map.set(tm.academic_year, []);
      map.get(tm.academic_year)!.push(tm);
    });
    for (const [, list] of map) list.sort((a, b) => a.semester - b.semester);
    return Array.from(map.entries()).sort((a, b) => b[0] - a[0]);
  }, [terms]);

  const yearOptions: SelectOption[] = byYear.map(([y, list]) => ({
    id: String(y),
    label: (
      <span className="inline-flex items-center gap-2">
        <span className="tabular">{t("ปีการศึกษา {y}", { y })}</span>
        {list.some(tm => tm.is_active) && <Chip tone="success">active</Chip>}
      </span>
    ),
    textValue: `${y}`,
  }));

  const defaultYear = useMemo(() => {
    if (yearParam && byYear.some(([y]) => String(y) === yearParam)) return yearParam;
    const active = (terms ?? []).find(t => t.is_active);
    if (active) return String(active.academic_year);
    return byYear[0] ? String(byYear[0][0]) : "";
  }, [yearParam, byYear, terms]);

  const yearTerms = useMemo(() => {
    const y = Number(defaultYear);
    return byYear.find(([yr]) => yr === y)?.[1] ?? [];
  }, [byYear, defaultYear]);

  const semLabel = (n: number) => SEMESTER_LABELS[n] ? t(SEMESTER_LABELS[n]) : t("ภาค {n}", { n });
  const termOptions: SelectOption[] = yearTerms.map(tm => ({
    id: tm.id,
    label: (
      <span className="inline-flex items-center gap-2">
        <span>{semLabel(tm.semester)}</span>
        {tm.is_active && <Chip tone="success">active</Chip>}
      </span>
    ),
    textValue: semLabel(tm.semester),
  }));

  const defaultTerm = useMemo(() => {
    if (termParam && yearTerms.some(t => t.id === termParam)) return termParam;
    const active = yearTerms.find(t => t.is_active);
    return active?.id ?? yearTerms[0]?.id ?? "";
  }, [termParam, yearTerms]);

  useEffect(() => {
    if (!terms || byYear.length === 0) return;
    if (yearParam !== defaultYear || termParam !== defaultTerm) {
      const sp = new URLSearchParams();
      if (defaultYear) sp.set("year", defaultYear);
      if (defaultTerm) sp.set("term", defaultTerm);
      router.replace(`/ta?${sp.toString()}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultYear, defaultTerm, terms]);

  const {
    data: courses,
    error: coursesError,
    isLoading: coursesLoading,
    mutate: reloadCourses,
  } = useSWR<TC[]>(defaultTerm ? `/me/ta-courses?term_id=${defaultTerm}` : null);

  const { data: status } = useSWR<TAStatus[]>("/dashboard/ta/me");
  // Document state drives the "ต้องดำเนินการ" band — a rejected file is the
  // one thing that silently blocks payout for every course at once.
  const { data: docs } = useSWR<DocRow[]>("/me/documents");
  const statusById = useMemo(() => {
    const m = new Map<string, TAStatus>();
    (status ?? []).forEach(s => m.set(s.teaching_course_id, s));
    return m;
  }, [status]);

  // Local calendar date (YYYY-MM-DD) to compare against a period's Gregorian
  // window. Computed once; the badge only needs day-granularity.
  const today = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  // Per-course monthly submission rows so the home page can show the current
  // step without the TA having to click into /ta/reminders.
  const { data: submissions } = useSWR<SubmissionRow[]>("/me/submission-periods");
  // Courses that have asked for this TA but are not decided yet. They are not
  // in /me/ta-courses (approved only), so a TA used to learn of a request only
  // when it was approved — or never, if their missing timetable held it.
  const { data: pendingRequests } = useSWR<PendingRequest[]>("/me/ta-requests/pending");
  const { docState } = useTAOnboarding();
  const currentByCourse = useMemo(() => {
    // Surface the single period a TA most needs to see: the OLDEST month not yet
    // finished, so signing one month keeps that month on the card (now reading
    // "รออาจารย์ลงนาม") instead of the card jumping to the next pending month and
    // looking perpetually stuck. A month whose window hasn't opened is never
    // actionable, so it only wins when there's nothing open left to do.
    //   tier 2 — not finished, window open  → the live bottleneck
    //   tier 1 — not finished, window future → coming up, can't act yet
    //   tier 0 — finished (finance_sent/skipped)
    const isDone = (r: SubmissionRow) => r.status === "finance_sent" || r.status === "skipped";
    const tier = (r: SubmissionRow) => (isDone(r) ? 0 : r.starts_on <= today ? 2 : 1);
    const key = (r: SubmissionRow) => r.starts_on || r.due_date;
    // Within a not-finished tier prefer the oldest month; among finished ones
    // prefer the newest so the card reflects the most recent payout.
    const better = (r: SubmissionRow, prev: SubmissionRow) => {
      const tr = tier(r), tp = tier(prev);
      if (tr !== tp) return tr > tp;
      return tr === 0 ? key(r) > key(prev) : key(r) < key(prev);
    };
    const map = new Map<string, SubmissionRow>();
    for (const r of submissions ?? []) {
      const prev = map.get(r.teaching_course_id);
      if (!prev || better(r, prev)) map.set(r.teaching_course_id, r);
    }
    return map;
  }, [submissions, today]);

  function setYear(y: string) {
    const list = byYear.find(([yr]) => String(yr) === y)?.[1] ?? [];
    const nextTerm = list.find(t => t.is_active)?.id ?? list[0]?.id ?? "";
    const sp = new URLSearchParams();
    if (y) sp.set("year", y);
    if (nextTerm) sp.set("term", nextTerm);
    router.replace(`/ta?${sp.toString()}`);
  }
  function setTerm(id: string) {
    const sp = new URLSearchParams();
    if (defaultYear) sp.set("year", defaultYear);
    if (id) sp.set("term", id);
    router.replace(`/ta?${sp.toString()}`);
  }

  const termsLoaded = terms !== undefined;
  const noTerms = termsLoaded && terms!.length === 0;

  const activeTerm = yearTerms.find(t => t.id === defaultTerm);
  const termDisplay = activeTerm
    ? `${activeTerm.academic_year}/${activeTerm.semester} - ${SEMESTER_LABELS[activeTerm.semester] ? t(SEMESTER_LABELS[activeTerm.semester]) : ""}`
    : "";

  return (
    <div>
      <PageHeader
        title={t("หน้าหลักของฉัน")}
        description={t("รายวิชาที่รับเป็น TA และสิ่งที่ต้องดำเนินการในภาคเรียนนี้")}
        actions={
          noTerms ? null : (
            <div data-tour="ta-home-term" className="flex gap-2 items-end flex-wrap">
              <SelectField
                label={t("ปีการศึกษา")}
                value={defaultYear}
                onChange={setYear}
                options={yearOptions}
                className="min-w-[180px]"
              />
              <SelectField
                label={t("ภาคเรียน")}
                value={defaultTerm}
                onChange={setTerm}
                options={termOptions}
                isDisabled={yearTerms.length === 0}
                className="min-w-[180px]"
              />
            </div>
          )
        }
      />

      {noTerms ? (
        <Panel>
          <EmptyState
            icon={<CalendarX2 size={28} />}
            title={t("ยังไม่มีปีการศึกษา / ภาคเรียนในระบบ")}
            description={t("กรุณาแจ้งเจ้าหน้าที่เพื่อสร้างปีการศึกษาและภาคเรียนก่อน")}
          />
        </Panel>
      ) : termsLoaded && yearTerms.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<CalendarClock size={28} />}
            title={t("ไม่มีภาคเรียนในปีการศึกษานี้")}
            description={t("ลองเลือกปีการศึกษาอื่น")}
          />
        </Panel>
      ) : (
        <>
          {/* Setup first: until these are done the TA cannot log hours, so the
              course list below is academic. Above AlertsSection because those
              are recurring term chores, this is a one-time prerequisite. */}
          <OnboardingChecklistCard />

          <AlertsSection
            docs={docs}
            submissions={submissions}
            courses={courses}
            today={today}
          />

          <PendingRequestsSection requests={pendingRequests} docState={docState} />

          <SectionHeading>{t("รายวิชาที่ฉันเป็น TA")}</SectionHeading>
          <Panel padded={false} data-tour="ta-home-courses">
            {coursesError ? (
              <EmptyState
                icon={<AlertTriangle size={28} />}
                title={t("โหลดรายวิชาไม่สำเร็จ")}
                description={t("เกิดข้อผิดพลาดขณะดึงข้อมูล โปรดลองใหม่อีกครั้ง")}
                action={
                  <Button variant="secondary" size="sm" onPress={() => reloadCourses()}>
                    <RefreshCw size={14} /> {t("ลองใหม่")}
                  </Button>
                }
              />
            ) : coursesLoading || courses === undefined ? (
              <SkelRegion label={t("กำลังโหลดรายวิชา")} className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 3 }, (_, i) => <CourseCardSkeleton key={i} />)}
              </SkelRegion>
            ) : !courses || courses.length === 0 ? (
              <EmptyState
                icon={<BookOpen size={28} />}
                title={t("ยังไม่มีวิชาในภาคเรียนนี้")}
                description={
                  (pendingRequests?.length ?? 0) > 0
                    ? t("วิชาจะมาแสดงที่นี่เมื่อคำขอด้านบนได้รับการอนุมัติ")
                    : t("อาจารย์ยังไม่ได้เสนอชื่อคุณเป็น TA")
                }
              />
            ) : (
              // Card grid rather than table rows: each course carries several
              // independent facts (hours, money, submission step) that a row
              // squeezes into one line and truncates first on narrow screens.
              <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
                {courses!.map(c => (
                  <CourseCard
                    key={c.id}
                    course={c}
                    status={statusById.get(c.id)}
                    submission={currentByCourse.get(c.id)}
                    // Status and submissions are separate requests from the
                    // course list; until each lands its line shows a
                    // placeholder instead of "no status" / "ยังไม่เปิดรอบเบิกจ่าย".
                    statusLoading={status === undefined}
                    submissionLoading={submissions === undefined}
                    today={today}
                  />
                ))}
              </div>
            )}
          </Panel>

          {/* Announcements sit beside the courses rather than under them: a TA
              with no course assigned yet sees an otherwise empty page, and the
              faculty's news is the one thing that is still worth reading. The
              feed renders its own "ยังไม่มีประกาศ" state, so the card is always
              present and the page never changes shape. */}
          <SectionHeading
            action={
              <Link
                href="/announcements"
                className="text-xs font-medium text-muted underline underline-offset-2 hover:text-foreground"
              >
                {t("ดูทั้งหมด")}
              </Link>
            }
          >
            {t("ประชาสัมพันธ์")}
          </SectionHeading>
          {/* title={null}, not undefined: the prop defaults to "ประชาสัมพันธ์"
              when undefined, which would print the heading twice — once here
              and once inside the card. null is falsy so Panel drops its header
              entirely, matching the courses section above. */}
          <div data-tour="ta-home-announce">
            <AnnouncementFeed title={null} compact limit={5} />
          </div>
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Section pieces                                                             */
/* -------------------------------------------------------------------------- */

/** Small-caps heading that separates the page into scannable bands. */
function SectionHeading({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 mt-6 flex items-center justify-between gap-3 first:mt-0">
      <h2 className="text-sm font-semibold text-foreground">{children}</h2>
      {action}
    </div>
  );
}

/**
 * What the TA is spending against their limits. Every number here is one the
 * system enforces elsewhere, so seeing it early explains a later refusal
 * instead of leaving it to be discovered at the work-log screen.
 */
// UsageSection (the "ภาพรวมของฉัน" stat cards) was removed at the lecturers'
// request. Everything it showed is available where it is actionable: the quota
// and hours on each course card below, the document status on /ta/documents.
// A row of counters at the top of the page repeated all of it without giving
// the TA anything to do about any of it.

/**
 * Things that need the TA to act. Rendered only when there is something —
 * a permanent "all clear" panel trains people to skip the region entirely.
 */
function AlertsSection({
  docs, submissions, courses, today,
}: {
  docs?: DocRow[];
  submissions?: SubmissionRow[];
  courses?: TC[];
  today: string;
}) {
  const { t, fmtDate } = useI18n();
  const rejected = (docs ?? []).filter(d => d.status === "rejected");
  // "ต้องดำเนินการ" means the TA has to do something. Waiting for staff is not
  // that. This block used to count APPROVED documents and then title the alert
  // "ยังส่งเอกสารไม่ครบ" with a "ไปส่งเอกสาร" link — so a TA who had sent all
  // three files was told to go send them, every visit, until an officer got
  // round to reviewing. Count what the TA controls: files not yet sent.
  // docs still loading → 0, not 3: otherwise every visit flashes "ขาดอีก 3
  // รายการ" until /me/documents answers.
  // Which documents depends on nationality (ta_required_doc_kinds).
  const { data: profile } = useSWR<{ nationality?: string } | undefined>(
    "/me/profile", (u: string) => api.get<{ nationality?: string }>(u).catch(() => undefined));
  const kinds = requiredDocKinds(profile?.nationality);
  const notSent = docs === undefined ? 0 : kinds.length - docs.filter(
    d => kinds.includes(d.kind) && d.status !== "rejected" && d.status !== "needs_fix").length;

  // Only months whose window has opened can be acted on.
  //
  // "Closed" is not just the flag: the backend also closes a period once today
  // passes due_date + one grace day (period_lock.go). Testing the flag alone put
  // a past-due month under "ต้องดำเนินการ" with the future-tense warning
  // "ถ้าเลยกำหนด เดือนนี้จะถูกปิด" — on a month that had already closed.
  // Bounced worklogs, by course. The band handled rejected DOCUMENTS and
  // nothing else, so a lecturer sending hours back produced one bell
  // notification and no trace anywhere the TA actually looks.
  const bounced = (submissions ?? []).filter(
    r => r.status === "pending" && !periodPastDue(r, today) && r.worklog_rejected > 0,
  );
  const openPeriods = (submissions ?? []).filter(
    r => r.status === "pending" && !periodPastDue(r, today) &&
         r.starts_on <= today && r.worklog_unapproved > 0,
  );
  // Past-due months with rows the TA never sent. Nothing they can do alone, but
  // hiding it is how ten rows sat unnoticed until payday.
  const missed = (submissions ?? []).filter(
    r => r.status === "pending" && periodPastDue(r, today) && r.worklog_waiting_ta > 0,
  );
  const dueSoon = openPeriods;

  const hasCourses = (courses?.length ?? 0) > 0;
  if (rejected.length === 0 && notSent <= 0 && dueSoon.length === 0 &&
      missed.length === 0 && bounced.length === 0) return null;

  return (
    <>
      <SectionHeading>{t("ต้องดำเนินการ")}</SectionHeading>
      <div data-tour="ta-home-alerts" className="space-y-2">
        {rejected.length > 0 && (
          <Alert
            status="danger"
            icon={<AlertTriangle size={16} />}
            title={t("มีเอกสารถูกตีกลับ {n} รายการ", { n: rejected.length })}
            description={rejected.map(d => d.reject_reason).filter(Boolean).join(" · ") || t("เจ้าหน้าที่ขอให้แก้ไขและส่งใหม่")}
            action={
              <Link href="/ta/documents" className="text-sm font-medium underline underline-offset-2">
                {t("ไปแก้เอกสาร")}
              </Link>
            }
          />
        )}
        {notSent > 0 && rejected.length === 0 && (
          <Alert
            status="warning"
            icon={<FileCheck2 size={16} />}
            title={t("ยังส่งเอกสารไม่ครบ (ขาดอีก {n} รายการ)", { n: notSent })}
            description={
              hasCourses
                ? t("ต้องผ่านครบทั้ง {n} ไฟล์ ก่อนจึงจะเบิกค่าตอบแทนได้", { n: kinds.length })
                : t("เตรียมเอกสารไว้ล่วงหน้าได้ แม้ยังไม่ได้รับมอบหมายวิชา")
            }
            action={
              <Link href="/ta/documents" className="text-sm font-medium underline underline-offset-2">
                {t("ไปส่งเอกสาร")}
              </Link>
            }
          />
        )}
        {bounced.map(r => (
          <Alert
            key={"bounced" + r.period_id + r.teaching_course_id}
            status="danger"
            icon={<CalendarClock size={16} />}
            title={t("{course} อาจารย์ตีกลับบันทึกเวลา {n} รายการ", { course: r.course_code, n: r.worklog_rejected })}
            description={t("รอบ {period} · แก้ไขแล้วส่งอนุมัติใหม่ภายใน {due}", { period: r.label, due: fmtDate(r.due_date) })}
            action={
              <Link
                href={`/ta/courses/${r.teaching_course_id}/worklog`}
                className="text-sm font-medium underline underline-offset-2"
              >
                {t("ไปแก้ไข")}
              </Link>
            }
          />
        ))}
        {dueSoon.map(r => (
          <Alert
            key={r.period_id + r.teaching_course_id}
            status="warning"
            icon={<CalendarClock size={16} />}
            // Named by who has to move. Telling a TA the lecturer has not
            // approved rows the TA never sent points them at the wrong person
            // and hides the one action that would fix it.
            title={
              r.worklog_waiting_ta > 0
                ? t("รอบ {period} คุณยังไม่ได้ส่งอนุมัติ {n} รายการ", { period: r.label, n: r.worklog_waiting_ta })
                : t("รอบ {period} รออาจารย์อนุมัติ {n} รายการ", { period: r.label, n: r.worklog_waiting_lecturer })
            }
            description={
              r.worklog_waiting_ta > 0
                ? t("ครบกำหนด {due} ถ้าเลยกำหนด เดือนนี้จะถูกปิดและส่งเองไม่ได้อีก", { due: fmtDate(r.due_date) })
                : t("ครบกำหนด {due} คุณส่งครบแล้ว รออาจารย์กดอนุมัติ", { due: fmtDate(r.due_date) })
            }
            action={
              <Link
                href={`/ta/courses/${r.teaching_course_id}/worklog`}
                className="text-sm font-medium underline underline-offset-2"
              >
                {t("เปิดบันทึกเวลา")}
              </Link>
            }
          />
        ))}
      </div>

      {/* Settled, not outstanding.
          A month whose deadline passed with rows unsent is closed for good —
          staff decided (03/08/2026) there is no back-dated submission: the
          hours are treated as not claimed. So it is reported as an OUTCOME,
          below the action list and with no link, rather than as another thing
          to chase. Listing it under "ต้องดำเนินการ" promised a way back that
          does not exist. */}
      {missed.length > 0 && (
        <>
          <h2 className="mt-5 mb-2 text-sm font-medium text-ink-2">{t("รอบที่ปิดไปแล้ว")}</h2>
          <div className="space-y-2">
            {missed.map(r => (
              <Alert
                key={"missed" + r.period_id + r.teaching_course_id}
                status="default"
                icon={<CalendarClock size={16} />}
                title={t("รอบ {period} ถือว่าไม่ประสงค์ลงเวลา {n} รายการ", { period: r.label, n: r.worklog_waiting_ta })}
                description={t("ครบกำหนดไปแล้วเมื่อ {due} รายการที่ไม่ได้ส่งภายในกำหนดถือเป็นการไม่ประสงค์ลงเวลา และไม่นำมาคิดค่าตอบแทน", { due: fmtDate(r.due_date) })}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}

/**
 * Courses whose lecturer has asked for this TA, still waiting on a verdict.
 * Shown as cards like the real ones but inert: there is no course page to open
 * yet. Each says what it is stuck on, so the TA can clear their part now
 * rather than find out at approval (TA feedback 05/10/2026).
 */
function PendingRequestsSection({ requests, docState }: { requests?: PendingRequest[]; docState?: DocState }) {
  const { t } = useI18n();
  if (!requests || requests.length === 0) return null;
  // Documents never hold a request up (the decision treats them as a warning),
  // but they do hold up every hour logged afterwards. Worth one line while the
  // TA is here and it is their move.
  const docsTodo = docState === "not_sent" || docState === "rejected";
  return (
    <>
      <SectionHeading>{t("วิชาที่ขอคุณเป็น TA (รออนุมัติ)")}</SectionHeading>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {requests.map(r => (
          <PendingRequestCard key={r.id} req={r} docsTodo={docsTodo} />
        ))}
      </div>
    </>
  );
}

function PendingRequestCard({ req, docsTodo }: { req: PendingRequest; docsTodo: boolean }) {
  const { t } = useI18n();
  const term = `${req.academic_year}/${req.semester}`;
  const course = { code: req.code, alt_codes: req.alt_codes };
  return (
    <div
      aria-disabled
      className="flex min-w-0 flex-col rounded-xl border border-dashed border-[var(--hairline)] bg-surface p-4"
    >
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-muted">
          <Hourglass size={17} />
        </div>
        <Tip content={`${courseCodeLabel(course)} ${req.name_th}`}>
          <div className="min-w-0 flex-1" tabIndex={-1}>
            <div className="truncate font-semibold tabular"><CourseCode c={course} /></div>
            <div className="truncate text-xs text-muted">{req.name_th}</div>
          </div>
        </Tip>
        <Chip tone="info">{t("รออนุมัติ")}</Chip>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span>{t("ภาคเรียน {term}", { term })}</span>
        {req.sections.length > 0 && <span>· {t("กลุ่ม {sections}", { sections: req.sections.join(", ") })}</span>}
        <span className="min-w-0 truncate">· {t("ผู้ขอ {name}", { name: req.lecturer_name })}</span>
      </div>

      {/* What it is stuck on, named by whose move it is. */}
      <div className="mt-3 rounded-lg bg-surface-secondary px-3 py-2 text-xs">
        {req.waiting_on_me ? (
          <>
            <div className="font-medium text-warning-soft-foreground">{t("รอคุณบันทึกตารางเรียนภาคเรียน {term}", { term })}</div>
            <div className="mt-0.5 text-muted">
              {t(req.requires_resubmission ? "กรอกตารางเรียนให้ครบแล้วกดยืนยัน ระบบจะพิจารณาคำขอ TA ใหม่" : "ระบบจะพิจารณาเมื่อเอกสารผ่านอนุมัติครบและตารางเรียนเรียบร้อย")}
            </div>
            <Link
              href={`/ta/schedule?term_id=${req.term_id}`}
              className="mt-1.5 inline-flex items-center gap-1 font-medium text-link underline underline-offset-2"
            >
              {t("ไปสร้างตารางเรียน")} <ArrowRight size={12} />
            </Link>
          </>
        ) : req.waiting_on_documents ? (
          <>
            <div className="font-medium text-foreground">{t("รอเอกสารผ่านการอนุมัติจากเจ้าหน้าที่ครบทุกประเภท")}</div>
            <Link href="/ta/documents" className="mt-1.5 inline-flex items-center gap-1 font-medium text-link underline underline-offset-2">
              {t("ตรวจสอบสถานะเอกสาร")} <ArrowRight size={12} />
            </Link>
          </>
        ) : req.waiting_on_others > 0 ? (
          <>
            <div className="font-medium text-foreground">
              {t("รอ TA อีก {n} คนในคำขอเดียวกันบันทึกตารางเรียน", { n: req.waiting_on_others })}
            </div>
            <div className="mt-0.5 text-muted">{t("ส่วนของคุณครบแล้ว ไม่ต้องทำอะไรเพิ่ม")}</div>
          </>
        ) : (
          <>
            <div className="font-medium text-foreground">{t("ระบบกำลังพิจารณาคำขอ")}</div>
            <div className="mt-0.5 text-muted">{t("ส่วนของคุณครบแล้ว ผลจะแจ้งให้ทราบเร็ว ๆ นี้")}</div>
          </>
        )}
        {docsTodo && (
          <div className="mt-2 border-t border-[var(--hairline)] pt-2 text-muted">
            {t.rich("อีกขั้นที่ต้องทำ: {link} ต้องผ่านก่อนจึงบันทึกเวลาได้", {
              link: (
                <Link href="/ta/documents" className="font-medium text-link underline underline-offset-2">
                  {t("ส่งเอกสารประกอบการเบิกจ่าย")}
                </Link>
              ),
            })}
          </div>
        )}
      </div>

      <div className="mt-3 flex items-center gap-1.5 border-t border-[var(--hairline)] pt-3 text-[11px] text-muted">
        <Lock size={12} className="shrink-0" aria-hidden />
        {t("เปิดหน้ารายวิชาได้เมื่อคำขอได้รับการอนุมัติ")}
      </div>
    </div>
  );
}

/** One course, with its independent facts given room to breathe. */
function CourseCard({
  course, status, submission, statusLoading, submissionLoading, today,
}: {
  course: TC;
  status?: TAStatus;
  submission?: SubmissionRow;
  statusLoading?: boolean;
  submissionLoading?: boolean;
  today: string;
}) {
  const { t, fmtDate } = useI18n();
  const badge = submission ? submissionBadge(submission, today) : null;
  return (
    <Link
      href={`/ta/courses/${course.id}`}
      // min-w-0: a grid item defaults to min-width:auto, so the longest line
      // inside sets the card's floor. On a phone that made the card 460px wide
      // in a 309px column and the whole page scrolled sideways.
      className="group flex min-w-0 flex-col rounded-xl border border-[var(--hairline)] bg-surface p-4 transition-colors hover:bg-surface-secondary"
    >
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-soft-foreground">
          <BookOpen size={17} />
        </div>
        <Tip content={`${courseCodeLabel(course)} ${course.name_th}`}>
          <div className="min-w-0 flex-1" tabIndex={-1}>
            <div className="truncate font-semibold tabular"><CourseCode c={course} /></div>
            <div className="truncate text-xs text-muted">{course.name_th}</div>
          </div>
        </Tip>
        <ArrowRight
          size={15}
          className="mt-1 shrink-0 text-muted transition-colors group-hover:text-link"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span>{t("นักศึกษา {n} คน", { n: course.num_students })}</span>
        {statusLoading && <SkelValue className="h-3 w-24" />}
        {status && (
          <>
            <span>· {t("อนุมัติ {hours}", { hours: hoursSplitText(status.hours_approved_regular, status.hours_approved_special) })}</span>
            {status.hours_pending > 0 && (
              <span>· {t("รอ {hours}", { hours: hoursSplitText(status.hours_pending_regular, status.hours_pending_special) })}</span>
            )}
          </>
        )}
      </div>

      {statusLoading && (
        <div className="mt-2 flex h-5 items-center"><SkelValue className="h-4 w-20" /></div>
      )}
      {status && (
        <div className="mt-2 text-sm font-medium text-success-soft-foreground">
          {/* An ESTIMATE from approved hours × rate. The real payout can be
              lower (the course budget is shared out when it runs short), so
              the figure must never read as the amount that will be paid. */}
          <span className="mr-1 text-xs font-normal text-muted">{t("ประมาณการ")}</span>
          ฿{status.estimated_baht.toLocaleString(undefined, { maximumFractionDigits: 0 })}{/* i18n-ignore — baht symbol */}
          {(status.lumpsum_baht ?? 0) > 0 && (
            <span className="ml-1.5 text-xs font-normal text-muted">
              {t("+ เหมาจ่ายภาคพิเศษ ฿{amount}/ภาค", { amount: (status.lumpsum_baht ?? 0).toLocaleString() })}
            </span>
          )}
          {status.estimated_baht_special > 0 && status.estimated_baht_regular > 0 && (
            <span className="ml-1.5 text-xs font-normal text-muted">
              {bahtSplitText(status.estimated_baht_regular, status.estimated_baht_special)}
            </span>
          )}
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--hairline)] pt-3">
        {submissionLoading ? (
          <SkelValue className="h-5 w-28 rounded-full" />
        ) : badge ? <Chip tone={badge.tone}>{t(badge.label)}</Chip> : <Chip tone="neutral">{t("ยังไม่เปิดรอบเบิกจ่าย")}</Chip>}
        {submission && (
          <span className="min-w-0 truncate text-[11px] text-muted">
            {submission.is_closed ? t("ปิดแล้ว") : t("ครบกำหนด {due}", { due: fmtDate(submission.due_date) })}
          </span>
        )}
      </div>
    </Link>
  );
}

/** Same box model as CourseCard so the grid doesn't jump when courses land. */
function CourseCardSkeleton() {
  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-[var(--hairline)] bg-surface p-4">
      <div className="flex items-start gap-3">
        <Skel className="size-9 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1 flex flex-col gap-1.5 pt-0.5">
          <Skel className="h-4 w-24" />
          <Skel className="h-3 w-3/4" />
        </div>
      </div>
      <Skel className="mt-3 h-3 w-2/3" />
      <Skel className="mt-2 h-4 w-20" />
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--hairline)] pt-3">
        <Skel className="h-5 w-28 rounded-full" />
        <Skel className="h-3 w-20" />
      </div>
    </div>
  );
}
