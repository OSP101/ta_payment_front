"use client";
import { use, useMemo } from "react";
import useSWR from "swr";
import TACompensationNotice, { useTACompensation } from "../../../components/TACompensationNotice";
import { hoursSplitText } from "../../../lib/trackSplit";
import Link from "next/link";
import { BookOpen, Clock, Wallet, CalendarClock, ArrowRight, MapPin, AlertTriangle, CircleAlert } from "lucide-react";
import { ApiError } from "../../../lib/api";
import {
  PageHeader, Panel, StatCard, EmptyState, Chip, Alert, Button, type ChipTone,
} from "../../../components/ui";
import { courseCodeLabel } from "../../../lib/courseCode";
import { Skel, SkelRegion, SkelValue } from "../../../components/Skeletons";
import { msg, useI18n } from "../../../lib/i18n/client";

interface SectionSchedule {
  id: string;
  kind: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  room?: string;
}
interface Section {
  id: string;
  sec_no: string;
  track: string;
  room?: string;
  num_students: number;
  schedules?: SectionSchedule[];
}
interface TC {
  id: string;
  term_id: string;
  code: string;
  alt_codes?: string[];
  name_th: string;
  num_students: number;
  num_students_regular: number;
  num_students_special: number;
  sections?: Section[];
}

interface TAStatus {
  teaching_course_id: string;
  stage: "draft" | "submitted" | "approved" | "exported" | "rejected";
  hours_approved: number;
  hours_approved_regular: number;
  hours_approved_special: number;
  hours_pending: number;
  hours_pending_regular: number;
  hours_pending_special: number;
  estimated_baht: number;
  estimated_baht_regular: number;
  estimated_baht_special: number;
}

interface Workload {
  help_teach_hrs: number; help_teach_desc: string;
  prep_hrs: number; prep_desc: string;
  grade_hrs: number; grade_desc: string;
  other_hrs: number; other_desc: string;
  check_work_hrs: number; attendance_hrs: number;
  ug_other_hrs: number; ug_other_desc: string;
  lab_hrs: number; lab_other_hrs: number; lab_other_desc: string;
}

interface Assignment {
  workload?: Workload | null;
  id: string;
  teaching_course_id: string;
  course_code: string;
  course_name: string;
  section_id: string;
  sec_no: string;
  track: string;
  level: string;
  /** 'active' | 'trimmed'. Dropped sections never reach this list. */
  state?: string;
  /** Why some sessions of this section are unavailable, in Thai. */
  state_reason?: string;
}

// Keep the request's individual duties: graduate help-teaching is one shared
// allocation, and undergraduate lecture/lab support have separate descriptions.
function assignedDuties(a: Assignment) {
  const w = a.workload;
  if (!w) return [];
  const duties = a.level === "undergrad" ? [
    { label: msg("ตรวจการบ้าน / รายงาน"), hours: w.check_work_hrs, description: "" },
    { label: msg("เช็คชื่อ"), hours: w.attendance_hrs, description: "" },
    { label: msg("อื่น ๆ (บรรยาย)"), hours: w.ug_other_hrs, description: w.ug_other_desc },
    { label: msg("สอนปฏิบัติการ"), hours: w.lab_hrs, description: "" },
    { label: msg("อื่น ๆ (ปฏิบัติการ)"), hours: w.lab_other_hrs, description: w.lab_other_desc },
  ] : [
    { label: msg("ช่วยสอน"), hours: w.help_teach_hrs, description: w.help_teach_desc },
    { label: msg("เตรียมการสอน"), hours: w.prep_hrs, description: w.prep_desc },
    { label: msg("ตรวจการบ้าน / รายงาน"), hours: w.grade_hrs, description: w.grade_desc },
    { label: msg("อื่น ๆ"), hours: w.other_hrs, description: w.other_desc },
  ];
  return duties.filter(duty => duty.hours > 0);
}

const DOW_LABEL = [msg("อา"), msg("จ"), msg("อ"), msg("พ"), msg("พฤ"), msg("ศ"), msg("ส")];
const KIND_LABEL: Record<string, string> = {
  lecture: msg("บรรยาย"),
  lab: msg("ปฏิบัติการ"),
  review: msg("ตรวจงาน"),
};

const STAGE_LABEL: Record<TAStatus["stage"], string> = {
  draft: msg("แบบร่าง"),
  submitted: msg("รออนุมัติ"),
  approved: msg("อนุมัติแล้ว"),
  exported: msg("ส่งออกแล้ว"),
  // Bounced rows the TA can still fix; outranks approved (dashboard.go).
  rejected: msg("อาจารย์ตีกลับ ต้องแก้ไข"),
};
const STAGE_TONE: Record<TAStatus["stage"], ChipTone> = {
  draft: "neutral",
  submitted: "warn",
  approved: "success",
  exported: "brand",
  rejected: "danger",
};

export default function TACoursePage({ params }: { params: Promise<{ tcId: string }> }) {
  const { tcId } = use(params);
  const { t } = useI18n();
  const { data: compensation, isLoading: compensationLoading, error: compensationError } = useTACompensation(tcId);
  const claimable = compensationError || compensation?.unavailable_reason ? null : compensation?.forecast?.claimable_baht;
  const courseKey = tcId ? `/teaching-courses/${tcId}` : null;
  const { data: course, error: courseError } = useSWR<TC>(courseKey);
  const { data: scheduleAccess } = useSWR<{locked: boolean; lock_reason: string}>(course?.term_id ? `/me/schedule?term_id=${course.term_id}` : null);
  const { data: status } = useSWR<TAStatus[]>("/dashboard/ta/me");
  const { data: myAssignments, error: assignmentsError } = useSWR<Assignment[]>(
    tcId ? `/me/assignments?teaching_course_id=${tcId}` : null,
  );

  const myStatus = useMemo(
    () => (status ?? []).find(s => s.teaching_course_id === tcId),
    [status, tcId],
  );

  // Only sections the TA is actually assigned to — surface those so the TA
  // sees their schedule, not the whole course.
  const mySectionIds = useMemo(
    () => new Set((myAssignments ?? []).map(a => a.section_id)),
    [myAssignments],
  );
  // Assignments where the deferred decision removed some sessions.
  const trimmed = useMemo(
    () => (myAssignments ?? []).filter(a => a.state === "trimmed" && a.state_reason),
    [myAssignments],
  );

  const mySections = useMemo(() => {
    const secs = (course?.sections ?? []).filter(s => mySectionIds.has(s.id));
    return secs.length > 0 ? secs : (course?.sections ?? []);
  }, [course, mySectionIds]);

  const notFound = courseError instanceof ApiError && courseError.status === 404;
  // The stat cards read /dashboard/ta/me and the section list reads the course
  // plus my assignments — three independent requests, so each block fills in
  // on its own. The section list waits for both of its inputs: rendering all
  // sections first and then narrowing to mine made the list shrink visibly.
  const statusLoading = status === undefined;
  const sectionsReady = !!course && (myAssignments !== undefined || !!assignmentsError);

  return (
    <div>
      <PageHeader
        title={course ? `${courseCodeLabel(course)} ${course.name_th}` : t("รายวิชา")}
        description={t("ภาพรวมสถานะภาระงาน TA ในรายวิชานี้")}
        actions={
          <Link href={`/ta/courses/${tcId}/worklog`}>
            <Button variant="primary">
              <Clock size={14} /> {t("ลงเวลาปฏิบัติงาน")}
            </Button>
          </Link>
        }
      />

      {notFound ? (
        <Panel>
          <EmptyState title={t("ไม่พบรายวิชา")} description={t("อาจถูกลบ หรือคุณไม่ได้เป็น TA ของรายวิชานี้")} />
        </Panel>
      ) : courseError ? (
        <Panel>
          <Alert
            status="danger"
            icon={<CircleAlert size={16} />}
            title={t("โหลดข้อมูลรายวิชาไม่สำเร็จ")}
            description={(courseError as Error).message || t("กรุณาลองใหม่อีกครั้ง")}
          />
        </Panel>
      ) : (
        <>
          {scheduleAccess?.locked && <div className="mb-4"><Alert status="warning" title={t("การแก้ไขตารางเรียนและคำขอ TA")} description={scheduleAccess.lock_reason} /></div>}
          <TACompensationNotice courseId={tcId} />
          {/* Hours + stage summary */}
          <div data-tour="ta-course-stats" className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <StatCard
              label={t("สถานะ")}
              value={statusLoading ? <SkelValue className="h-7 w-20" /> : myStatus ? t(STAGE_LABEL[myStatus.stage]) : "-"}
              icon={<CalendarClock size={18} />}
              tone={myStatus?.stage === "rejected" ? "danger" : myStatus?.stage === "approved" ? "success" : myStatus?.stage === "submitted" ? "warn" : "brand"}
            />
            {/* Hours and money are named by track: ภาคปกติ and ภาคพิเศษ are
                paid at different rates from different budgets, so one total
                would say nothing about what arrives. */}
            <StatCard
              label={t("ชม.อนุมัติแล้ว")}
              value={statusLoading ? <SkelValue className="h-7 w-14" /> : (myStatus?.hours_approved ?? 0).toFixed(1)}
              hint={(myStatus?.hours_approved ?? 0) > 0 ? hoursSplitText(myStatus?.hours_approved_regular ?? 0, myStatus?.hours_approved_special ?? 0) : undefined}
              icon={<Clock size={18} />}
              tone="success"
            />
            <StatCard
              label={t("ชม.รออนุมัติ")}
              value={statusLoading ? <SkelValue className="h-7 w-14" /> : (myStatus?.hours_pending ?? 0).toFixed(1)}
              hint={(myStatus?.hours_pending ?? 0) > 0 ? hoursSplitText(myStatus?.hours_pending_regular ?? 0, myStatus?.hours_pending_special ?? 0) : undefined}
              icon={<Clock size={18} />}
              tone="warn"
            />
            <StatCard
              label={t("คาดว่าจะเบิกได้")}
              value={compensationLoading ? <SkelValue className="h-7 w-20" /> : claimable == null ? t("ยังตรวจสอบยอดเบิกไม่ได้") : `฿${claimable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              icon={<Wallet size={18} />}
              tone="brand"
            />
          </div>

          {myAssignments && myAssignments.length === 0 && (
            <div className="mb-4">
              <Alert
                status="warning"
                icon={<AlertTriangle size={16} />}
                title={t("ยังไม่พบ assignment ของคุณในรายวิชานี้")}
                description={t("อาจารย์อาจยังไม่ได้ยืนยันการมอบหมาย หรือคำขอยังอยู่ระหว่างพิจารณา")}
              />
            </div>
          )}

          {/* Sessions this TA cannot cover because their own class runs at the
              same time. The work-log screen will refuse those entries, so the
              reason has to be visible here rather than discovered as a rejected
              save. */}
          {trimmed.length > 0 && (
            <div className="mb-4">
              <Alert
                status="warning"
                icon={<CalendarClock size={16} />}
                title={t("บางคาบของคุณถูกตัดออกเพราะตรงกับตารางเรียน")}
                description={
                  <div className="space-y-2">
                    {/* state_reason is multi-line: a heading, one bullet per
                        clashing session, then what is still possible. */}
                    {trimmed.map(a => (
                      <div key={a.id} className="whitespace-pre-line">{a.state_reason}</div>
                    ))}
                    <div className="text-xs opacity-80 pt-1">
                      {t("คาบที่เหลือยังลงบันทึกเวลาได้ตามปกติ หากตารางเรียนของคุณเปลี่ยน (เช่น ถอนวิชาหรือย้ายกลุ่มเรียน) กรุณาติดต่อเจ้าหน้าที่ให้แก้ไขตารางเรียน")}
                    </div>
                  </div>
                }
              />
            </div>
          )}

          <Panel
            title={t("งานที่ได้รับมอบหมาย")}
            description={t("รายละเอียดจากฟอร์มคำขอ TA ของอาจารย์ แสดงชั่วโมงต่อสัปดาห์แยกตามกลุ่มเรียน")}
            className="mb-4"
            padded={false}
          >
            {assignmentsError ? (
              <div className="p-4">
                <Alert status="danger" title={t("โหลดรายละเอียดงานไม่สำเร็จ")} description={t("กรุณาลองใหม่อีกครั้ง")} />
              </div>
            ) : !myAssignments ? (
              <SkelRegion className="p-4 space-y-3">
                <Skel className="h-5 w-40" />
                <Skel className="h-4 w-full" />
                <Skel className="h-4 w-3/4" />
              </SkelRegion>
            ) : myAssignments.length === 0 ? (
              <div className="p-6">
                <EmptyState title={t("ยังไม่มีงานที่ได้รับมอบหมาย")} description={t("รายละเอียดจะแสดงเมื่อคำขอ TA ของอาจารย์ได้รับอนุมัติ")} />
              </div>
            ) : (
              <div className="divide-y divide-[var(--hairline)]">
                {myAssignments.map(a => {
                  const duties = assignedDuties(a);
                  const total = duties.reduce((sum, duty) => sum + duty.hours, 0);
                  return (
                    <section key={a.id} className="p-4" aria-label={t("กลุ่มเรียน {n}", { n: a.sec_no })}>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm font-semibold">{t("กลุ่มเรียน {n}", { n: a.sec_no })}</h2>
                          <Chip tone={a.track === "special" ? "warn" : "info"}>
                            {a.track === "special" ? t("ภาคพิเศษ") : t("ภาคปกติ")}
                          </Chip>
                        </div>
                        {duties.length > 0 && (
                          <span className="text-sm font-medium tabular-nums">
                            {t("รวม {n} ชั่วโมง/สัปดาห์", { n: total.toLocaleString(undefined, { maximumFractionDigits: 2 }) })}
                          </span>
                        )}
                      </div>
                      {duties.length === 0 ? (
                        <p className="text-sm text-muted">{t("ยังไม่มีรายละเอียดชั่วโมงงานในฟอร์มคำขอ กรุณาติดต่ออาจารย์ผู้สอน")}</p>
                      ) : (
                        <dl className="divide-y divide-[var(--hairline)]">
                          {duties.map(duty => (
                            <div key={duty.label} className="flex items-start justify-between gap-4 py-3">
                              <dt className="min-w-0 text-sm">
                                <span className="font-medium">{t(duty.label)}</span>
                                {duty.description && <p className="mt-1 text-muted whitespace-pre-line break-words">{duty.description}</p>}
                              </dt>
                              <dd className="shrink-0 text-sm tabular-nums">
                                {t("{n} ชั่วโมง/สัปดาห์", { n: duty.hours.toLocaleString(undefined, { maximumFractionDigits: 2 }) })}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </Panel>

          {/* Section schedule */}
          <Panel
            title={t("ตารางสอนของรายวิชา")}
            data-tour="ta-course-schedule"
            description={
              !sectionsReady
                ? <SkelValue className="h-3 w-56" />
                : mySections.length > 0 && mySectionIds.size > 0
                ? t("แสดงเฉพาะ section ที่คุณเป็น TA ({n} section)", { n: mySections.length })
                : t("รายวิชานี้มี {n} section", { n: course?.sections?.length ?? 0 })
            }
            className="mb-4"
            padded={false}
          >
            {!sectionsReady ? (
              <SkelRegion className="divide-y divide-[var(--hairline)]">
                {Array.from({ length: 2 }, (_, i) => (
                  <div key={i} className="p-4 flex flex-col md:flex-row md:items-start gap-3">
                    <div className="flex items-center gap-2 md:w-40 shrink-0">
                      <Skel className="h-7 w-14 rounded-full" />
                      <Skel className="h-3 w-12" />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-2">
                      <Skel className="h-5 w-64 max-w-full" />
                      <Skel className="h-5 w-52 max-w-full" />
                    </div>
                  </div>
                ))}
              </SkelRegion>
            ) : mySections.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<BookOpen size={24} />}
                  title={t("ยังไม่มี section")}
                  description={t("อาจารย์ยังไม่ได้สร้าง section สำหรับรายวิชานี้")}
                />
              </div>
            ) : (
              <ul className="divide-y divide-[var(--hairline)]">
                {mySections.map(sec => (
                  <li key={sec.id} className="p-4 flex flex-col md:flex-row md:items-start gap-3">
                    <div className="flex items-center gap-2 md:w-40 shrink-0">
                      <span className={
                        "inline-flex items-center justify-center min-w-8 h-7 px-2 rounded-full text-xs font-semibold tabular-nums " +
                        (sec.track === "special" ? "bg-warning-soft text-warning-soft-foreground" : "bg-accent-soft text-accent-soft-foreground")
                      }>
                        sec {sec.sec_no}
                      </span>
                      <span className="text-xs text-muted">
                        {sec.track === "special" ? t("ภาคพิเศษ") : t("ภาคปกติ")}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      {sec.room && (
                        <div className="text-xs text-muted flex items-center gap-1 mb-1">
                          <MapPin size={12} /> {sec.room}
                        </div>
                      )}
                      {(sec.schedules ?? []).length === 0 ? (
                        <div className="text-xs text-muted">{t("ยังไม่ระบุตารางสอน")}</div>
                      ) : (
                        <ul className="flex flex-col gap-1">
                          {sec.schedules!.map(sch => (
                            <li key={sch.id} className="text-sm flex items-center gap-2 flex-wrap">
                              <span className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded bg-surface-secondary text-xs font-medium">
                                {DOW_LABEL[sch.day_of_week] ? t(DOW_LABEL[sch.day_of_week]) : "-"}
                              </span>
                              <span className="tabular-nums text-foreground/90">
                                {sch.start_time.slice(0, 5)}–{sch.end_time.slice(0, 5)}
                              </span>
                              <Chip tone={sch.kind === "lab" ? "warn" : "info"}>
                                {KIND_LABEL[sch.kind] ? t(KIND_LABEL[sch.kind]) : sch.kind}
                              </Chip>
                              {sch.room && (
                                <span className="text-xs text-muted inline-flex items-center gap-1">
                                  <MapPin size={11} /> {sch.room}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* Big CTA to worklog */}
          <Panel>
            <Link
              href={`/ta/courses/${tcId}/worklog`}
              className="flex items-center gap-4 group"
            >
              <div className="w-10 h-10 rounded-lg bg-accent-soft text-accent-soft-foreground flex items-center justify-center shrink-0">
                <Clock size={18} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-foreground">{t("ลงเวลาปฏิบัติงาน")}</div>
                <div className="text-xs text-muted mt-0.5">
                  {t("บันทึกชั่วโมงการทำงานประจำวัน แล้วส่งให้อาจารย์อนุมัติ")}
                </div>
              </div>
              <ArrowRight size={16} className="text-muted group-hover:text-link transition-colors shrink-0" />
            </Link>
          </Panel>
        </>
      )}
    </div>
  );
}
