"use client";
import useSWR from "swr";
import {
  ArrowLeft, LayoutDashboard, Clock, CalendarOff,
  IdCard, CalendarDays, FileText, Bell, Megaphone, CalendarClock,
} from "lucide-react";
import { requiresClassSchedule } from "../lib/studyLevel";
import type { Me } from "../lib/api";
import { msg, useI18n } from "../lib/i18n/client";
import Shell, { type NavSection, type UserMenuItem } from "../components/Shell";
import NotificationBell from "../components/NotificationBell";
import TaTourLauncher from "./tours/TourLauncher";
import CourseSwitcher from "../components/CourseSwitcher";
import { TAApprovalBanner } from "./TAGate";

// Only the fields the badge needs; the worklog page owns the full shape.
interface AssignmentTally { id: string; submittable_count: number }
interface CourseInfo { unresolved_makeups?: number }

// Per-course sidebar for TAs — same app-level Shell pattern as the lecturer's
// per-course view, so the sidebar sits flush against the viewport edge.
export default function TACourseShell({
  me, tcId, courseCode, courseName, children,
}: {
  me: Me;
  tcId: string;
  courseCode?: string;
  courseName?: string;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  // Rows the TA can still SEND, summed across every section they hold on this
  // course. A TA assisting two sections has two separate piles and can only see
  // one of them at a time on the worklog screen, so the count that matters is
  // the one that spans them — visible before they even open the page.
  //
  // Deliberately not unsent_count: a period that closed with rows unsent is
  // settled (ไม่ประสงค์ลงเวลา), and a badge counting them nags forever about
  // something nobody can act on.
  const { data: assignments } = useSWR<AssignmentTally[]>(
    tcId ? `/me/assignments?teaching_course_id=${tcId}` : null,
  );
  const unsentTotal = (assignments ?? []).reduce((n, a) => n + (a.submittable_count ?? 0), 0);

  // คาบที่ตกวันหยุดและยังไม่มีวันชดเชย — เดิมนับไว้เฉพาะเมนูของอาจารย์ เพราะ TA
  // ทำอะไรไม่ได้นอกจากรอ ตอนนี้ TA กำหนดวันชดเชยเองได้แล้ว ตัวเลขนี้จึงเป็นงาน
  // ที่ทำได้จริง (และเป็นเงื่อนไขว่าจะลงเวลาคาบนั้นได้หรือไม่) จึงติดไว้ด้วย
  const { data: courseInfo } = useSWR<CourseInfo>(
    tcId ? `/teaching-courses/${tcId}` : null,
  );
  const pendingMakeups = courseInfo?.unresolved_makeups ?? 0;

  const nav: NavSection[] = [
    {
      items: [
        { label: msg("กลับหน้ารายวิชา"), href: "/ta", icon: ArrowLeft, exact: true },
      ],
    },
    {
      title: courseCode ? t("รายวิชา {code}", { code: courseCode }) : msg("รายวิชา"),
      items: [
        { label: msg("ภาพรวม"), href: `/ta/courses/${tcId}`, icon: LayoutDashboard, exact: true },
        {
          label: msg("ลงเวลาปฏิบัติงาน"),
          href: `/ta/courses/${tcId}/worklog`,
          icon: Clock,
          badge: unsentTotal,
          badgeLabel: msg("ยังไม่ได้ส่งอนุมัติ"),
        },
        {
          label: msg("วันหยุดและวันชดเชย"),
          href: `/ta/courses/${tcId}/holidays`,
          icon: CalendarOff,
          badge: pendingMakeups,
          badgeLabel: msg("รอกำหนดวันชดเชย"),
        },
      ],
    },
  ];

  const userMenuItems: UserMenuItem[] = [
    { id: "profile",   label: msg("โปรไฟล์และบัญชี"),     href: "/account",          icon: IdCard },
    { id: "docs",      label: msg("เอกสารของฉัน"),       href: "/ta/documents",     icon: FileText },
    { id: "schedule",  label: msg("ตารางเรียนของฉัน"),   href: "/ta/schedule",      icon: CalendarDays },
    { id: "reminders", label: msg("สถานะการเบิกจ่าย"),   href: "/ta/reminders",     icon: CalendarClock },
    { id: "announce",  label: msg("ประกาศ"),              href: "/announcements",    icon: Megaphone },
    { id: "notif",     label: msg("การเตือน"),           href: "/ta/notifications", icon: Bell },
  ];

  return (
    <Shell
      me={me}
      brandTitle="COCO TAS"
      nav={nav}
      userMenuItems={userMenuItems.filter(item => item.id !== "schedule" || requiresClassSchedule(me.study_level))}
      titleScope={[courseCode, courseName].filter(Boolean).join(" ") || undefined}
      // สลับวิชาได้จากแถบบนเหมือนฝั่งอาจารย์ — รายการมาจาก /me/ta-courses
      // (เฉพาะวิชาที่ตัวเองเป็น TA) ไม่ใช่ทุกวิชาในเทอม
      topBarLeft={
        <div data-tour="course-switcher" className="min-w-0">
          <CourseSwitcher tcId={tcId} siblingsPath="/me/ta-courses" />
        </div>
      }
      topBarAccessory={
        <>
          <TaTourLauncher />
          <div data-tour="notif-bell" className="shrink-0">
            <NotificationBell seeAllHref="/ta/notifications" />
          </div>
        </>
      }
    >
      <TAApprovalBanner />
      {children}
    </Shell>
  );
}
