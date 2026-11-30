"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, ArrowRight, ShieldAlert, PartyPopper, Hourglass } from "lucide-react";
import { Panel, Button, ProgressBar } from "../components/ui";
import { useTAApproval } from "./TAGate";
import { useTAOnboarding } from "./useTAOnboarding";
import { useI18n } from "../lib/i18n/client";

/* -------------------------------------------------------------------------- */
/* Onboarding checklist — inline, in the content flow                         */
/* -------------------------------------------------------------------------- */
//
// This was a fixed panel in the bottom-right corner. Three things were wrong
// with that:
//
//   * the bottom-right is where chat widgets and promos live, so people have
//     learned to ignore it — a required task is the worst thing to put there;
//   * the hierarchy was inverted: the mandatory work sat in a box that looked
//     dismissible, while the main column showed an empty state the TA could do
//     nothing about;
//   * it covered the announcements card, worst on small screens.
//
// It also contradicted the page's own subtitle ("…และสิ่งที่ต้องดำเนินการใน
// ภาคเรียนนี้") by living outside the content it claimed to be part of.

const SEEN_KEY = "ta-payment:onboarding-done-seen";

interface Step {
  done: boolean;
  title: string;
  description: string;
  href: string;
  /** Imperative label — "ทำต่อ" says nothing about what happens next. */
  action: string;
}

export default function OnboardingChecklistCard() {
  const { approved } = useTAApproval();
  const { t } = useI18n();
  const { loading, docState, docsDone, docLabel, scheduleRequired, scheduleDone, doneCount, total, allDone } =
    useTAOnboarding();

  // The green "all set" bar is a receipt, not a permanent fixture: show it once
  // per session and never again. sessionStorage rather than a timer — a timer
  // would remove it mid-glance, which reads as a glitch.
  const [showDoneBar, setShowDoneBar] = useState(false);
  useEffect(() => {
    if (!allDone || approved) return;
    try {
      if (sessionStorage.getItem(SEEN_KEY) === "1") return;
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      // Storage blocked: show it this render and accept that a reload repeats it.
    }
    setShowDoneBar(true);
  }, [allDone, approved]);

  // Never claim "incomplete" before the data has landed; a checklist that
  // flashes 0/2 and then vanishes is worse than a beat of nothing.
  if (loading) return null;

  // Sent, now with staff. The checklist used to strike the step through and,
  // once the timetable was in too, vanish — leaving a TA whose every action was
  // still locked with nothing on the page saying why (TA feedback 05/10/2026).
  // Checked before `approved`: an approved profile can still have a re-uploaded
  // file in the queue, and saying so is still true.
  if (docState === "pending_review") {
    return <DocsInReviewCard approved={approved} scheduleDone={scheduleDone} scheduleRequired={scheduleRequired} />;
  }

  // An approved TA cleared onboarding for good — nothing to say, ever.
  if (approved) return null;

  if (allDone) {
    if (!showDoneBar) return null;
    return (
      <div
        className="mb-6 flex items-center gap-3 rounded-xl border border-emerald-300 bg-emerald-50/70 px-4 py-3"
        role="status"
      >
        <PartyPopper size={18} className="shrink-0 text-success-soft-foreground" />
        <div className="text-sm text-emerald-900">
          {scheduleRequired ? t.rich("{done} ทำครบทั้ง 2 ขั้นตอนแล้ว", { done: <b>{t("เตรียมพร้อมเรียบร้อย")}</b> }) : t("เตรียมพร้อมเรียบร้อย")}
        </div>
      </div>
    );
  }

  const steps: Step[] = [
    {
      done: docsDone,
      title: t("ส่งเอกสารประกอบการเบิกจ่าย"),
      description: docLabel ?? t("กรอกข้อมูล + อัปโหลด 3 เอกสารให้ครบ"),
      href: "/ta/documents",
      action: t("ส่งเอกสาร"),
    },
    {
      done: scheduleDone,
      title: t("สร้างตารางเรียนของฉัน"),
      description: t("ระบุคาบเรียนบนตาราง หรือทำเครื่องหมาย WBA ถ้าไม่มีคาบประจำ"),
      href: "/ta/schedule",
      action: t("สร้างตารางเรียน"),
    },
  ].filter(step => scheduleRequired || step.href !== "/ta/schedule");

  return (
    <div className="mb-6">
      <Panel className="border-amber-300" data-tour="ta-home-checklist">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning-soft-foreground">
            <ShieldAlert size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-sm font-semibold text-foreground">
                {t("โปรดทำให้ครบก่อนเริ่มใช้งาน")}
              </h2>
              <span className="text-xs tabular-nums text-muted">{doneCount}/{total}</span>
            </div>
            {/* Says WHY, not how the widget behaves. The old line ("ระบบจะปิด
                กล่องนี้ให้อัตโนมัติ") described the UI to itself noise once
                the card sits in the page like everything else. */}
            <p className="mt-0.5 text-xs text-muted">
              {scheduleRequired ? t("ต้องทำครบทั้ง 2 ขั้นตอน ระบบจึงจะเริ่มบันทึกชั่วโมงและเบิกจ่ายให้ได้") : t("ส่งเอกสารประกอบการเบิกจ่าย")}
            </p>
          </div>
        </div>

        <div className="mt-3">
          <ProgressBar
            value={(doneCount / total) * 100}
            tone="warn"
            label={t("ความคืบหน้าการเริ่มต้นใช้งาน {done} จาก {total} ขั้นตอน", { done: doneCount, total })}
          />
        </div>

        <ul className="mt-2 divide-y divide-[var(--hairline)]">
          {steps.map(s => (
            <li key={s.href} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              {s.done
                ? <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-success-soft-foreground" aria-hidden />
                : <Circle size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />}
              {/* basis-56 keeps the text from shrinking to make room for the
                  button: on a phone the two then no longer fit side by side and
                  flex-wrap drops the button to its own line. */}
              <div className="min-w-0 flex-1 basis-56">
                <div className={
                  "text-sm " + (s.done
                    ? "text-muted line-through"
                    : "font-medium text-foreground")
                }>
                  {s.title}
                </div>
                <div className="mt-0.5 text-xs text-muted">{s.description}</div>
              </div>
              {!s.done && (
                <Link href={s.href} className="ms-auto shrink-0">
                  <Button variant="primary" size="sm" aria-label={s.action}>
                    {s.action} <ArrowRight size={13} />
                  </Button>
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

/**
 * Documents are in and waiting on staff. Nothing for the TA to do about the
 * documents themselves, so the card says so plainly and spends its one action
 * on the step they CAN take meanwhile: the timetable, which every pending TA
 * request is also waiting on.
 */
function DocsInReviewCard({ approved, scheduleDone, scheduleRequired }: { approved: boolean; scheduleDone: boolean; scheduleRequired: boolean }) {
  const { t } = useI18n();
  return (
    <div className="mb-6">
      <Panel className="border-sky-300" data-tour="ta-home-checklist">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-soft-foreground">
            <Hourglass size={18} />
          </div>
          <div className="min-w-0 flex-1 basis-56">
            <h2 className="text-sm font-semibold text-foreground">
              {t("เอกสารของคุณอยู่ระหว่างรอเจ้าหน้าที่ตรวจสอบ")}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {approved
                ? t("ส่งครบแล้ว ไม่ต้องทำอะไรเพิ่ม ระบบจะแจ้งให้ทราบเมื่อตรวจเสร็จหรือมีไฟล์ที่ต้องแก้ไข")
                : t("ส่งครบแล้ว ไม่ต้องทำอะไรเพิ่ม ระหว่างนี้ดูเมนูต่าง ๆ ได้ แต่จะบันทึกเวลาได้เมื่อเจ้าหน้าที่อนุมัติเอกสารแล้ว")}
            </p>
            {scheduleRequired && (scheduleDone ? (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                <CheckCircle2 size={14} className="shrink-0 text-success-soft-foreground" aria-hidden />
                {t("บันทึกตารางเรียนของภาคเรียนนี้แล้ว")}
              </p>
            ) : (
              <p className="mt-2 text-xs text-foreground">
                {t.rich("{lead} คำขอ TA ที่อาจารย์ส่งมาจะรอตารางเรียนของคุณก่อนจึงพิจารณาได้", { lead: <b>{t("ระหว่างรอ สร้างตารางเรียนไว้ก่อนได้เลย")}</b> })}
              </p>
            ))}
          </div>
          {scheduleRequired && !scheduleDone && (
            <Link href="/ta/schedule" className="ms-auto shrink-0">
              <Button variant="primary" size="sm" aria-label={t("สร้างตารางเรียน")}>
                {t("สร้างตารางเรียน")} <ArrowRight size={13} />
              </Button>
            </Link>
          )}
        </div>
      </Panel>
    </div>
  );
}
