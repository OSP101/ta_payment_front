"use client";
import { useCourseCodePolicy } from "../../components/useCourseCodePolicy";
import CourseCodePolicyNotice from "../../components/CourseCodePolicyNotice";
import { COURSE_CODE_MAX_LENGTH, normalizeCourseCode } from "../../lib/courseCodePolicy";
import { useEffect, useMemo, useState } from "react";
import useSWR, { mutate } from "swr";
import { useRouter } from "next/navigation";
import type { Key } from "@heroui/react";
import {
  Autocomplete, EmptyState, Label, ListBox, SearchField, useFilter, toast,
} from "@heroui/react";
import { BookPlus, CircleAlert, Clock, Check, Plus, X, GitMerge } from "lucide-react";
import { api } from "../../lib/api";
import { notify } from "../../lib/notify";
import { formatFullName } from "../../lib/prefixes";
import { courseCodeLabel, courseCodes, pickPrimaryCode } from "../../lib/courseCode";
import {
  Modal, Button, FieldGroup, TextInput, Alert, Chip, Select, Tip,
} from "../../components/ui";
import { useI18n } from "../../lib/i18n/client";

// Clamp a typed section count to a whole number in [0, 99] — blocks decimals,
// NaN, and out-of-range values that would otherwise reach the backend.
function clampSectionCount(v: string): number {
  return Math.min(99, Math.max(0, Math.floor(Number(v) || 0)));
}
import SectionScheduleEditor, {
  type SectionScheduleRow, toApiPayload, validateRows,
} from "../../components/SectionScheduleEditor";

interface Draft {
  // Course identity, typed in directly — there is no central catalog. This is
  // the manual "reserve course" path for courses not in the imported file.
  // English-only naming policy: no Thai name field.
  code: string;
  name_en: string;
  level: "undergrad" | "graduate";
  // Which curriculum/program the course serves — applied to every section on
  // open. "" = ยังไม่ระบุ, left NULL on the backend (same convention as the
  // per-section field in the staff settings page).
  curriculum: string;
  credits: number;
  lecture_hrs: number;
  lab_hrs: number;
  self_hrs: number;
  // Teaching lecturer(s). Only collected when a non-lecturer (staff) opens the
  // course — a lecturer opening their own course is auto-assigned server-side.
  lecturer_ids: string[];
  primary_lecturer_id: string;
  regular_sections: number;
  special_sections: number;
  // Keyed by sec_no. Section schedules are required at course-open time —
  // TAs consume them immediately for time-clock validation.
  schedules: Record<string, SectionScheduleRow[]>;
  // Keyed by sec_no. Student count per section — drives the budget estimate.
  students: Record<string, number>;
}

const EMPTY: Draft = {
  code: "",
  name_en: "",
  level: "undergrad",
  curriculum: "",
  credits: 3,
  lecture_hrs: 3,
  lab_hrs: 0,
  self_hrs: 6,
  lecturer_ids: [],
  primary_lecturer_id: "",
  regular_sections: 1,
  special_sections: 0,
  schedules: {},
  students: {},
};

// Clamp a typed hour/credit value to a whole number in [0, 30].
function clampHrs(v: string): number {
  return Math.min(30, Math.max(0, Math.floor(Number(v) || 0)));
}

// Same source as the settings "หลักสูตร" tab (CurriculaSection in
// staff/settings/page.tsx) — only the undergrad rows are choosable here:
// sections.curriculum stores an undergrad-shaped token (CS/IT/GIS/AI/CY/
// KKBS/OTHER); the graduate rows (CS_GRAD, DSAI_GRAD) are a print-time
// derivation from that token + course level, never a value a section holds
// directly (see printCurriculumCode in the backend's curriculum.go).
interface CurriculumRow {
  code: string;
  full_name_th: string;
  level: "undergrad" | "graduate";
}

function sanitizeCode(v: string): string { return normalizeCourseCode(v).slice(0, COURSE_CODE_MAX_LENGTH); }

// What the term's course list gives us for the duplicate-code and same-name
// checks. lecture_hrs/lab_hrs gate the schedule editor when merging into it.
interface OpenCourse {
  id: string;
  code: string;
  alt_codes?: string[];
  name_th: string;
  name_en?: string | null;
  lecture_hrs: number;
  lab_hrs: number;
  lecturer_names?: string;
  exported_at?: string | null;
}

// Same-name test as the backend's normalizeCourseName: case- and
// whitespace-insensitive.
function normalizeCourseName(s: string): string {
  return s.trim().toUpperCase().split(/\s+/).join(" ");
}

// Exported for LecturerPanel.tsx (staff/teaching/[tcId]) — same shape and
// picker used to assign lecturers when a course is opened is reused to
// correct that assignment afterwards, via ReplaceLecturers.
export interface LecturerUser {
  id: string;
  title?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email: string;
}
export function lecturerName(u: LecturerUser): string {
  return formatFullName(u) || u.email;
}

// CP KKU numbering: sec_no runs continuously across tracks — regular gets 1..N,
// special continues N+1..N+M. (Existing courses in the DB may still carry the
// legacy 801+ scheme; only new courses use this continuous scheme.)
function regularSecNos(n: number): string[] {
  return Array.from({ length: n }, (_, i) => String(i + 1));
}
function specialSecNos(n: number, regular: number): string[] {
  return Array.from({ length: n }, (_, i) => String(regular + i + 1));
}
function buildSections(
  regular: number, special: number,
  schedules: Record<string, SectionScheduleRow[]>,
  students: Record<string, number>,
  curriculum: string,
): {
  sec_no: string;
  track: "regular" | "special";
  num_students: number;
  curriculum?: string;
  schedules: ReturnType<typeof toApiPayload>;
}[] {
  // num_students is captured per section on the form (drives budget). Missing
  // entries default to 0 so a course can still open before enrolment is known.
  const one = (sec_no: string, track: "regular" | "special") => ({
    sec_no,
    track,
    num_students: students[sec_no] ?? 0,
    ...(curriculum ? { curriculum } : {}),
    schedules: toApiPayload(schedules[sec_no] ?? []),
  });
  return [
    ...regularSecNos(regular).map(n => one(n, "regular")),
    ...specialSecNos(special, regular).map(n => one(n, "special")),
  ];
}

export default function OpenCourseModal({
  open, onClose, termId, termLabel, redirectBase = "/lecturer/courses",
  pickLecturers = false,
}: {
  open: boolean;
  onClose: () => void;
  termId: string;
  termLabel: string;
  redirectBase?: string;
  // When true (staff opening a course), the form collects the teaching
  // lecturer(s) instead of silently attributing the course to the opener.
  pickLecturers?: boolean;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const codePolicy = useCourseCodePolicy(open);
  const { data: lecturerData } = useSWR<{ items: LecturerUser[] }>(
    open && pickLecturers ? "/users?role=lecturer&limit=200" : null,
  );
  // Courses already open this term — powers the live duplicate-code check so
  // the user learns about a clash while typing, not on submit, and the
  // same-name check that offers to merge codes (see sameNameCourse).
  const { data: openCourses } = useSWR<OpenCourse[]>(
    open && termId ? `/teaching-courses?term_id=${termId}` : null,
  );
  const existingCodes = useMemo(
    () => new Set((openCourses ?? []).flatMap(c => [c.code, ...(c.alt_codes ?? [])])),
    [openCourses],
  );
  const lecturers = useMemo(() => lecturerData?.items ?? [], [lecturerData]);
  // Curriculum choices come straight from the DB (same /curricula list the
  // settings "หลักสูตร" tab edits) so a renamed/added programme shows up here
  // without a code change. Fetched whenever the modal is open, not just when
  // pickLecturers is set — every course-open form offers this field.
  const { data: curriculaData } = useSWR<CurriculumRow[]>(open ? "/curricula" : null);
  const curriculumOptions = useMemo(() => {
    const rows = (curriculaData ?? []);
    return [
      { id: "", label: t("ยังไม่ระบุ") },
      ...rows.map(c => ({ id: c.code, label: `${c.full_name_th} (${c.code})` })),
    ];
  }, [curriculaData, t]);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Special sections are opt-in — regular is primary, special reveals via
  // "+ เปิดภาคพิเศษด้วย" so the UI stops treating them as equal peers.
  const [showSpecial, setShowSpecial] = useState(false);
  // Same name already open under another code: staff must say whether this is
  // the same class (merge — students added together, one budget) or not.
  const [mergeChoice, setMergeChoice] = useState<"merge" | "separate" | null>(null);

  // Reset every time the modal is (re)opened.
  useEffect(() => {
    if (open) { setDraft(EMPTY); setErr(null); setShowSpecial(false); setMergeChoice(null); }
  }, [open]);

  const sameNameCourse = useMemo(() => {
    const key = normalizeCourseName(draft.name_en);
    if (!key) return null;
    return (openCourses ?? []).find(c =>
      normalizeCourseName(c.name_th) === key || normalizeCourseName(c.name_en ?? "") === key,
    ) ?? null;
  }, [openCourses, draft.name_en]);
  // A different match resets the answer — it was given about another course.
  useEffect(() => { setMergeChoice(null); }, [sameNameCourse?.id]);
  const mergeTarget = sameNameCourse && mergeChoice === "merge" ? sameNameCourse : null;
  const mergeLocked = !!sameNameCourse?.exported_at;
  // Sections merged in under a second code are numbered "<code>-<n>" on the
  // course, so the two "sec 1"s stay apart (same rule as the import).
  const secLabel = (n: string) => (mergeTarget ? `${draft.code}-${n}` : n);

  // Which meeting kinds the typed course has — drives what the schedule editor
  // lets the lecturer pick. See [[schedule-kind-rules]].
  // When merging, the target course's credit split is the one that gates.
  const gateLectureHrs = mergeTarget ? mergeTarget.lecture_hrs : draft.lecture_hrs;
  const gateLabHrs = mergeTarget ? mergeTarget.lab_hrs : draft.lab_hrs;
  const allowedKinds = useMemo<("lecture" | "lab")[]>(() => {
    const k: ("lecture" | "lab")[] = [];
    if (gateLectureHrs > 0) k.push("lecture");
    if (gateLabHrs > 0) k.push("lab");
    return k.length > 0 ? k : ["lecture", "lab"];
  }, [gateLectureHrs, gateLabHrs]);

  const totalSections = draft.regular_sections + draft.special_sections;

  // All active section numbers — used to gate "every section has a schedule".
  const allSecNos = useMemo(() => [
    ...regularSecNos(draft.regular_sections),
    ...specialSecNos(draft.special_sections, draft.regular_sections),
  ], [draft.regular_sections, draft.special_sections]);

  const scheduleBlocked = Object.values(draft.schedules).some(rows =>
    rows.length > 0 && validateRows(rows).hasBlockingError,
  );
  const scheduleComplete =
    totalSections > 0 && allSecNos.every(sec => (draft.schedules[sec] ?? []).length > 0);
  // Student count is required per section — guards against opening a course
  // with no enrolment (budget would be 0). Each section must be ≥ 1.
  const studentsComplete =
    totalSections > 0 && allSecNos.every(sec => (draft.students[sec] ?? 0) >= 1);

  // Running enrolment totals, shown so staff can sanity-check against the file.
  const totalRegularStudents = regularSecNos(draft.regular_sections)
    .reduce((sum, sec) => sum + (draft.students[sec] ?? 0), 0);
  const totalSpecialStudents = specialSecNos(draft.special_sections, draft.regular_sections)
    .reduce((sum, sec) => sum + (draft.students[sec] ?? 0), 0);

  // Course-code gate: format must match the current shared policy AND the
  // code must not already be open in this term. codeError doubles as the
  // inline message under the field.
  const codeValid = !codePolicy.error && codePolicy.matches(draft.code);
  const codeDuplicate = codeValid && existingCodes.has(draft.code);
  const codeError =
    draft.code === "" ? null
    : codePolicy.data && !codeValid ? t("รหัสวิชาไม่ตรงกับเงื่อนไขปัจจุบัน")
    : codeDuplicate ? t("วิชารหัสนี้เปิดอยู่แล้วในเทอมนี้ เปิดซ้ำไม่ได้") : null;

  // Progressive reveal gates: each step unlocks the next only when its
  // required fields are filled cleanly. When pickLecturers is on, an extra
  // "อาจารย์ผู้สอน" step sits between course and sections (shifting numbers).
  // A same-name match blocks step 1 until staff answer merge-or-separate; a
  // merge into an exported (locked) course is not offered at all.
  const mergeUndecided = !!sameNameCourse && !mergeLocked && mergeChoice === null;
  const step1Done = codeValid && !codeDuplicate && !mergeUndecided;
  // A merge keeps the target's lecturers — the lecturer step is skipped.
  const askLecturers = pickLecturers && !mergeTarget;
  const selectedPrimary = draft.lecturer_ids.includes(draft.primary_lecturer_id) ? draft.primary_lecturer_id : draft.lecturer_ids.length === 1 ? draft.lecturer_ids[0] : "";
  const lecturersDone = !askLecturers || !!selectedPrimary;
  const sectionsReady = step1Done && lecturersDone;
  const sectionsDone = sectionsReady && totalSections > 0;
  const step3Done = sectionsDone && scheduleComplete && studentsComplete && !scheduleBlocked;
  const secStepNo = askLecturers ? 3 : 2;
  const schedStepNo = askLecturers ? 4 : 3;

  const canSubmit = step3Done && !saving;

  async function submit() {
    if (!canSubmit) return;
    setSaving(true);
    setErr(null);
    try {
      if (mergeTarget) {
        // Fold the typed code and its sections into the existing course. The
        // course keeps its own level, credits and lecturers; the budget is
        // recomputed from the combined student counts server-side.
        await api.post(`/teaching-courses/${mergeTarget.id}/merge-code`, {
          code: draft.code,
          sections: buildSections(
            draft.regular_sections, draft.special_sections, draft.schedules, draft.students,
            draft.curriculum,
          ),
        });
        await mutate((k: string) => typeof k === "string" && k.startsWith("/teaching-courses"));
        toast.success(t("รวมรหัสวิชาแล้ว"), {
          description: t("{code} รวมเข้ากับ {target} {name}", { code: draft.code, target: courseCodeLabel(mergeTarget), name: mergeTarget.name_th }),
        });
        onClose();
        router.push(`${redirectBase}/${mergeTarget.id}`);
        return;
      }
      // starts_on/ends_on omitted — staff fills the teaching window later.
      // Backend columns are nullable and worklog validation defaults to an
      // unbounded window when null.
      // English-only naming: name_th is omitted — the backend falls back to
      // the English name (then the code) for the NOT NULL display column.
      const body = {
        term_id: termId,
        code: draft.code,
        name_en: draft.name_en.trim() || undefined,
        level: draft.level,
        credits: draft.credits,
        lecture_hrs: draft.lecture_hrs,
        lab_hrs: draft.lab_hrs,
        self_hrs: draft.self_hrs,
        ...(pickLecturers ? { lecturer_ids: draft.lecturer_ids, primary_lecturer_id: selectedPrimary } : {}),
        sections: buildSections(
          draft.regular_sections, draft.special_sections, draft.schedules, draft.students,
          draft.curriculum,
        ),
      };
      const res = await api.post<{ id: string }>("/teaching-courses", body);
      await mutate((k: string) => typeof k === "string" && k.startsWith("/teaching-courses"));
      toast.success(t("เปิดรายวิชาเรียบร้อยแล้ว"), {
        description: [draft.code, draft.name_en.trim() || t("(ไม่ระบุชื่อ)")].join(" "),
      });
      onClose();
      router.push(`${redirectBase}/${res.id}`);
    } catch (e) {
      // e.g. this faculty course is already opened for the term — surface the
      // backend's (Thai) reason both inline and as a toast.
      setErr((e as Error).message || t("เปิดรายวิชาไม่สำเร็จ"));
      notify.error(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      icon={<BookPlus size={20} />}
      title={<span>{t.rich("เปิดรายวิชาใหม่ · {term}", { term: <span className="text-muted font-normal">{termLabel}</span> })}</span>}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>{t("ยกเลิก")}</Button>
          <Button variant="primary" onClick={submit} disabled={!canSubmit} isPending={saving}>
            {mergeTarget
              ? <><GitMerge size={14} />{t("รวมเข้ากับ {code}", { code: mergeTarget.code })}</>
              : <><BookPlus size={14} />{t("เปิดรายวิชา")}</>}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {/* Step 1 — always visible. Manual course entry (reserve courses not in
            the imported registrar file). */}
        <StepCard n={1} title={t("ข้อมูลวิชา")} done={step1Done}>
          <CourseCodePolicyNotice policy={codePolicy} />
          <div className="text-xs text-muted mb-3">
            {t("สำหรับวิชาที่ไม่มีในไฟล์นำเข้า กรอกรหัสและข้อมูลหน่วยกิตเอง")}
          </div>
          {/* Code : name = 1/3 : 2/3 — the code is short and fixed-format,
              the name is the field that actually needs the room. */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <FieldGroup
              label={t("รหัสวิชา")}
              hint={codeError ? undefined : t("ตัวอย่างรหัสที่รองรับ: {codes}", { codes: codePolicy.examples })}
              error={codeError}
            >
              <TextInput
                value={draft.code}
                onChange={e => setDraft(d => ({ ...d, code: sanitizeCode(e.target.value) }))}
                placeholder={codePolicy.data ? codePolicy.examples.split(", ")[0] : ""}
                maxLength={COURSE_CODE_MAX_LENGTH}
                aria-label={t("รหัสวิชา")}
                className={"tabular" + (codeError ? " ring-1 ring-danger" : "")}
              />
            </FieldGroup>
            <div className="md:col-span-2">
              <FieldGroup label={t("ชื่อวิชา (อังกฤษ)")}>
                <TextInput
                  value={draft.name_en}
                  onChange={e => setDraft(d => ({ ...d, name_en: e.target.value }))}
                  placeholder="WEB PROGRAMMING"
                />
              </FieldGroup>
            </div>
          </div>
          {sameNameCourse && codeValid && !codeDuplicate && (
            <div className="mt-3">
              {mergeLocked ? (
                <Alert
                  status="warning"
                  title={t("มีวิชาชื่อนี้เปิดอยู่แล้ว: {code} {name}", { code: courseCodeLabel(sameNameCourse), name: sameNameCourse.name_th })}
                  description={t("วิชานั้นส่งออกไฟล์แล้ว รวมรหัสเพิ่มไม่ได้ วิชานี้จะเปิดแยก")}
                />
              ) : (
                <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3 text-sm">
                  <p className="font-medium inline-flex items-center gap-1.5">
                    <GitMerge size={14} />
                    {t.rich("มีวิชาชื่อนี้เปิดอยู่แล้ว: {code} {name}", { code: <span className="tabular">{courseCodeLabel(sameNameCourse)}</span>, name: sameNameCourse.name_th })}
                    {sameNameCourse.lecturer_names && <span className="text-muted font-normal">· {sameNameCourse.lecturer_names}</span>}
                  </p>
                  <p className="text-xs text-muted mt-0.5">{t("วิชาเดียวกันคนละรหัสใช่ไหม")}</p>
                  <div className="mt-2 flex flex-col gap-1.5">
                    <label className="inline-flex items-start gap-2 cursor-pointer">
                      <input type="radio" name="merge-choice" className="mt-1" checked={mergeChoice === "merge"} onChange={() => setMergeChoice("merge")} />
                      <span>
                        <b>{t("ใช่ รวมเป็นวิชาเดียว")}</b>
                        <span className="block text-xs text-muted">
                          {t("เพิ่ม {code} เป็นอีกรหัสของวิชานี้ นับนักศึกษารวมกัน คิดงบก้อนเดียว ใช้ระดับ หน่วยกิต และอาจารย์ตามวิชาเดิม section ที่เลขและประเภทตรงกันจะรวมเป็น section เดียว (บวกจำนวนนักศึกษา ใช้ตารางเรียนของวิชาเดิม) · เอกสารจะพิมพ์รหัส {codes}", {
                            code: draft.code,
                            codes: mergedCodesLabel([...courseCodes(sameNameCourse), draft.code]),
                          })}
                        </span>
                      </span>
                    </label>
                    <label className="inline-flex items-start gap-2 cursor-pointer">
                      <input type="radio" name="merge-choice" className="mt-1" checked={mergeChoice === "separate"} onChange={() => setMergeChoice("separate")} />
                      <span>
                        <b>{t("ไม่ใช่ เปิดแยกเป็นวิชาใหม่")}</b>
                        <span className="block text-xs text-muted">{t("คนละวิชา คนละงบ")}</span>
                      </span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}
          {!mergeTarget && <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
            <FieldGroup label={t("ระดับ")}>
              <Select
                value={draft.level}
                onChange={e => setDraft(d => ({ ...d, level: e.target.value as Draft["level"] }))}
              >
                <option value="undergrad">{t("ปริญญาตรี")}</option>
                <option value="graduate">{t("บัณฑิตศึกษา")}</option>
              </Select>
            </FieldGroup>
            <FieldGroup label={t("หลักสูตร")} hint={t("ใช้กับทุก section ของวิชานี้ แก้ทีหลังได้ที่หน้าตั้งค่ารายวิชา")}>
              <Select
                value={draft.curriculum}
                onChange={e => setDraft(d => ({ ...d, curriculum: e.target.value }))}
              >
                {curriculumOptions.map(o => (
                  <option key={o.id} value={o.id}>{o.label}</option>
                ))}
              </Select>
            </FieldGroup>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
            <FieldGroup label={t("หน่วยกิต")}>
              <TextInput type="number" min={0} max={30} step={1} value={draft.credits}
                onChange={e => setDraft(d => ({ ...d, credits: clampHrs(e.target.value) }))} />
            </FieldGroup>
            <FieldGroup label={t("ชม.บรรยาย")} hint="lecture">
              <TextInput type="number" min={0} max={30} step={1} value={draft.lecture_hrs}
                onChange={e => setDraft(d => ({ ...d, lecture_hrs: clampHrs(e.target.value) }))} />
            </FieldGroup>
            <FieldGroup label={t("ชม.ปฏิบัติ")} hint="lab">
              <TextInput type="number" min={0} max={30} step={1} value={draft.lab_hrs}
                onChange={e => setDraft(d => ({ ...d, lab_hrs: clampHrs(e.target.value) }))} />
            </FieldGroup>
            <FieldGroup label={t("ชม.ศึกษาเอง")} hint="self">
              <TextInput type="number" min={0} max={30} step={1} value={draft.self_hrs}
                onChange={e => setDraft(d => ({ ...d, self_hrs: clampHrs(e.target.value) }))} />
            </FieldGroup>
          </div>
          </>}
        </StepCard>

        {/* Lecturer step — staff-only. A lecturer opening their own course is
            auto-assigned server-side and never sees this. */}
        {askLecturers && step1Done && (
          <StepCard n={2} title={t("อาจารย์ผู้สอน")} done={lecturersDone}>
            <div className="text-xs text-muted mb-2">
              {t("เลือกอาจารย์ผู้สอนของรายวิชานี้ (เลือกได้มากกว่า 1 คน)")}
            </div>
            <LecturerPicker
              lecturers={lecturers}
              selected={draft.lecturer_ids}
              onChange={ids => setDraft(d => ({ ...d, lecturer_ids: ids }))}
            />
            {draft.lecturer_ids.length > 0 && <FieldGroup label={t("ผู้รับผิดชอบอนุมัติ TA")}>
              <select aria-label={t("ผู้รับผิดชอบอนุมัติ TA")} className="w-full rounded-lg border border-(--hairline) bg-surface px-3 py-2 text-sm" value={selectedPrimary} onChange={e => setDraft(d => ({ ...d, primary_lecturer_id: e.target.value }))}>
                <option value="">{t("เลือกอาจารย์หลัก 1 คน")}</option>
                {draft.lecturer_ids.map(id => <option key={id} value={id}>{(lecturers.find(l => l.id === id) ? lecturerName(lecturers.find(l => l.id === id)!) : id)}</option>)}
              </select>
              <p className="text-xs text-muted">{t("เฉพาะอาจารย์หลักจัดการคำขอ TA และอนุมัติเวลา ผู้สอนร่วมดูข้อมูลและประวัติได้")}</p>
            </FieldGroup>}
          </StepCard>
        )}

        {/* Sections — revealed after course (+ lecturer, if staff). Two columns
            side-by-side: regular on the left is primary; the right column is
            either the "+ เปิดภาคพิเศษ" opt-in or the special input once on. */}
        {sectionsReady && (
          <StepCard n={secStepNo} title={t("กลุ่มเรียน (section)")} done={sectionsDone}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <FieldGroup
                label={<span className="inline-flex items-center gap-2">{t("ภาคปกติ")} <Chip tone="brand">regular</Chip></span>}
                hint={
                  draft.regular_sections > 0
                    ? t("จะสร้าง sec {secs}", { secs: regularSecNos(draft.regular_sections).map(n => secLabel(n)).join(", ") })
                    : t("ยังไม่เปิด section ภาคปกติ")
                }
              >
                <TextInput
                  type="number" min={0} max={99} step={1}
                  value={draft.regular_sections}
                  onChange={e => setDraft(d => ({ ...d, regular_sections: clampSectionCount(e.target.value) }))}
                  className="max-w-[140px]"
                />
              </FieldGroup>

              {!showSpecial ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowSpecial(true);
                    setDraft(d => ({ ...d, special_sections: d.special_sections || 1 }));
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-xs font-medium text-muted hover:text-link hover:border-accent min-h-19"
                >
                  <Plus size={14} />{t("เปิด section ภาคพิเศษด้วย")}
                </button>
              ) : (
                <FieldGroup
                  label={
                    <span className="inline-flex items-center gap-2 w-full">
                      {t("ภาคพิเศษ")} <Chip tone="warn">special</Chip>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSpecial(false);
                          setDraft(d => ({ ...d, special_sections: 0 }));
                        }}
                        className="ms-auto inline-flex items-center gap-1 text-xs text-muted hover:text-danger-soft-foreground"
                        aria-label={t("ยกเลิกภาคพิเศษ")}
                      >
                        <X size={12} />{t("ยกเลิก")}
                      </button>
                    </span>
                  }
                  hint={
                    draft.special_sections > 0
                      ? t("จะสร้าง sec {secs}", { secs: specialSecNos(draft.special_sections, draft.regular_sections).map(n => secLabel(n)).join(", ") })
                      : t("ยังไม่กำหนดจำนวน")
                  }
                >
                  <TextInput
                    type="number" min={0} max={99} step={1}
                    value={draft.special_sections}
                    onChange={e => setDraft(d => ({ ...d, special_sections: clampSectionCount(e.target.value) }))}
                    className="max-w-[140px]"
                  />
                </FieldGroup>
              )}
            </div>

            {totalSections > 0 && (
              <div className="text-xs text-muted mt-3 pt-3 border-t border-border">
                {t.rich("รวมทั้งหมด {n} section", { n: <b className="tabular">{totalSections}</b> })}
              </div>
            )}
          </StepCard>
        )}

        {/* Schedule + enrolment — schedule is required (TA time-clock reads it);
            per-section student count drives the budget estimate. */}
        {sectionsDone && (
          <StepCard n={schedStepNo} title={t("จำนวนนักศึกษา + ตารางเรียนต่อ section")} done={step3Done}>
            <div className="text-xs text-muted mb-2">
              {t("กรอกจำนวนนักศึกษาของแต่ละ section (จำเป็น) แล้วกดที่ section เพื่อกำหนดวัน-เวลาเรียน (ต้องมีตารางครบทุก section)")}
            </div>
            <SectionSchedulesPanel
              regularSecs={regularSecNos(draft.regular_sections)}
              specialSecs={specialSecNos(draft.special_sections, draft.regular_sections)}
              schedules={draft.schedules}
              students={draft.students}
              allowedKinds={allowedKinds}
              onChange={(sec, rows) =>
                setDraft(d => ({ ...d, schedules: { ...d.schedules, [sec]: rows } }))
              }
              onStudentsChange={(sec, n) =>
                setDraft(d => ({ ...d, students: { ...d.students, [sec]: n } }))
              }
            />
            <div className="flex items-center gap-3 text-xs mt-3 pt-3 border-t border-border">
              <span className="text-muted">{t("รวมนักศึกษา")}</span>
              <Chip tone="brand">{t("ปกติ {n} คน", { n: totalRegularStudents })}</Chip>
              {draft.special_sections > 0 && (
                <Chip tone="warn">{t("พิเศษ {n} คน", { n: totalSpecialStudents })}</Chip>
              )}
              <span className="ms-auto font-medium tabular">
                {t("รวม {n} คน", { n: totalRegularStudents + totalSpecialStudents })}
              </span>
            </div>
            {!studentsComplete && (
              <div className="text-xs text-warning-soft-foreground font-medium mt-2">
                {t("กรุณากรอกจำนวนนักศึกษาให้ครบทุก section (อย่างน้อย 1 คน) ก่อนเปิดรายวิชา")}
              </div>
            )}
          </StepCard>
        )}

        {err && (
          <Alert status="danger" icon={<CircleAlert size={16} />} title={t("เปิดรายวิชาไม่สำเร็จ")} description={err} />
        )}
      </div>
    </Modal>
  );
}

function SectionSchedulesPanel({
  regularSecs, specialSecs, schedules, students, allowedKinds, onChange, onStudentsChange,
}: {
  regularSecs: string[];
  specialSecs: string[];
  schedules: Record<string, SectionScheduleRow[]>;
  students: Record<string, number>;
  allowedKinds: ("lecture" | "lab")[];
  onChange: (sec: string, rows: SectionScheduleRow[]) => void;
  onStudentsChange: (sec: string, n: number) => void;
}) {
  const allSecs = [
    ...regularSecs.map(n => ({ sec: n, track: "regular" as const })),
    ...specialSecs.map(n => ({ sec: n, track: "special" as const })),
  ];
  const { t } = useI18n();
  const [openSec, setOpenSec] = useState<string | null>(null);

  return (
    <div className="divide-y divide-border rounded-md border border-border bg-surface">
      {allSecs.map(({ sec, track }) => {
          const rows = schedules[sec] ?? [];
          const isOpen = openSec === sec;
          return (
            <div key={sec} className="p-2">
              <div className="w-full flex flex-wrap items-center gap-x-2 gap-y-1.5">
                <button
                  type="button"
                  onClick={() => setOpenSec(isOpen ? null : sec)}
                  className="flex items-center gap-2 text-left min-w-0"
                >
                  <Clock size={13} className="text-muted shrink-0" />
                  <span className="text-sm font-medium tabular">Sec {sec}</span>
                  <Chip tone={track === "special" ? "warn" : "brand"}>
                    {track === "special" ? t("ภาคพิเศษ") : t("ภาคปกติ")}
                  </Chip>
                </button>
                {/* Per-section enrolment — stops row toggle from firing. */}
                <label className="ms-auto flex items-center gap-1.5 text-xs"
                       onClick={e => e.stopPropagation()}>
                  <span className={(students[sec] ?? 0) < 1 ? "text-warning-soft-foreground font-medium" : "text-muted"}>{t("นศ.")}</span>
                  <TextInput
                    type="number" min={0} max={999} step={1}
                    value={students[sec] ?? 0}
                    onChange={e => onStudentsChange(sec, Math.min(999, Math.max(0, Math.floor(Number(e.target.value) || 0))))}
                    className={"w-[72px] tabular" + ((students[sec] ?? 0) < 1 ? " ring-1 ring-warning" : "")}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setOpenSec(isOpen ? null : sec)}
                  className={
                    "text-xs shrink-0 " +
                    (rows.length > 0 ? "text-muted" : "text-warning-soft-foreground font-medium")
                  }
                >
                  {rows.length > 0 ? t("{n} คาบ", { n: rows.length }) : t("ต้องกำหนดตาราง")}
                </button>
              </div>
              {isOpen && (
                <div className="mt-2">
                  <SectionScheduleEditor
                    value={rows}
                    onChange={next => onChange(sec, next)}
                    allowedKinds={allowedKinds}
                    compact
                  />
                </div>
              )}
            </div>
          );
        })}
    </div>
  );
}

function StepCard({
  n, title, done, children,
}: {
  n: number;
  title: string;
  done: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="flex items-center gap-2 mb-3">
        <div
          className={
            "w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 " +
            (done
              ? "bg-success-soft text-success-soft-foreground"
              : "bg-accent-soft text-accent-soft-foreground")
          }
          aria-hidden
        >
          {done ? <Check size={12} /> : n}
        </div>
        <div className="font-semibold text-sm">{title}</div>
      </div>
      {children}
    </div>
  );
}

// LecturerPicker — add lecturers via autocomplete, shown as removable chips.
// At least one is required (gated by the parent's lecturersDone).
function LecturerPicker({
  lecturers, selected, onChange,
}: {
  lecturers: LecturerUser[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  const byId = useMemo(() => new Map(lecturers.map(u => [u.id, u])), [lecturers]);
  const available = lecturers.filter(u => !selected.includes(u.id));
  return (
    <div>
      {/* key remounts the autocomplete after each pick so it clears its input */}
      <LecturerAutocomplete
        key={selected.length}
        items={available}
        onPick={id => { if (id && !selected.includes(id)) onChange([...selected, id]); }}
      />
      {selected.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {selected.map(id => {
            const u = byId.get(id);
            return (
              <Chip key={id} tone="brand">
                {u ? lecturerName(u) : id}
                <Tip content={t("เอาออก")}><button
                  type="button"
                  onClick={() => onChange(selected.filter(x => x !== id))}
                  className="ms-1 inline-flex hover:text-danger-soft-foreground"
                  aria-label={t("เอาออก")}
                >
                  <X size={11} />
                </button></Tip>
              </Chip>
            );
          })}
        </div>
      ) : (
        <div className="text-xs text-warning-soft-foreground font-medium mt-2">{t("ยังไม่ได้เลือกอาจารย์ ต้องเลือกอย่างน้อย 1 คน")}</div>
      )}
    </div>
  );
}

export function LecturerAutocomplete({
  items, onPick,
}: {
  items: LecturerUser[];
  onPick: (id: string) => void;
}) {
  const { t } = useI18n();
  const { contains } = useFilter({ sensitivity: "base" });
  return (
    <Autocomplete
      className="w-full"
      placeholder={t("พิมพ์ค้นหาอาจารย์…")}
      selectionMode="single"
      value={null}
      onChange={(k: Key | Key[] | null) => onPick(String(k ?? ""))}
    >
      <Label className="sr-only">{t("อาจารย์ผู้สอน")}</Label>
      <Autocomplete.Trigger>
        <Autocomplete.Value />
        <Autocomplete.ClearButton />
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      <Autocomplete.Popover>
        <Autocomplete.Filter filter={contains}>
          <SearchField autoFocus name="search" variant="secondary">
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={t("ค้นหาอาจารย์…")} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            className="max-h-[280px] overflow-y-auto"
            renderEmptyState={() => <EmptyState>{t("ไม่พบอาจารย์")}</EmptyState>}
          >
            {items.map(u => (
              <ListBox.Item key={u.id} id={u.id} textValue={`${lecturerName(u)} ${u.email}`}>
                <Tip content={`${lecturerName(u)}\n${u.email}`}>
                  <div tabIndex={-1} className="min-w-0">
                    <div className="font-medium truncate">{lecturerName(u)}</div>
                    <div className="text-xs text-muted truncate">{u.email}</div>
                  </div>
                </Tip>
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}

/** How the documents print a merged course's codes: primary first, then the
 *  rest, joined with "/" — mirrors CourseCodesSQL on the server. */
function mergedCodesLabel(codes: string[]): string {
  const primary = pickPrimaryCode(codes);
  return [primary, ...codes.filter(c => c !== primary)].join("/");
}
