"use client";
import {
  LayoutDashboard, IdCard, CalendarDays, FileText, Route, Megaphone, CalendarClock,
} from "lucide-react";
import { requiresClassSchedule } from "../lib/studyLevel";
import type { Me } from "../lib/api";
import { msg } from "../lib/i18n/client";
import Shell, { type NavSection, type NavStatus, type UserMenuItem } from "../components/Shell";
import NotificationBell from "../components/NotificationBell";
import TaTourLauncher from "./tours/TourLauncher";
import { useTAOnboarding } from "./useTAOnboarding";
import { EnrollmentScopeSwitcher } from "./EnrollmentScopeModal";

// The TA's pages now live in the left sidebar rather than behind the avatar
// dropdown. Hiding a whole feature set inside a menu that people read as
// "account settings" meant the only discoverable route to a TA's own schedule
// or documents was a link on the home page — and none at all from anywhere
// else. A sidebar shows the same items without a click, and matches the staff
// shell so the two roles are not learned separately.
//
// The dropdown keeps what genuinely belongs to the account: who you are signed
// in as, and sign-out (Shell adds that itself).
const buildNav = (docsStatus?: NavStatus, docsLabel?: string,
                 schedStatus?: NavStatus, schedLabel?: string): NavSection[] => [
  {
    title: msg("ภาพรวม"),
    items: [{ label: msg("หน้าหลัก"), href: "/ta", icon: LayoutDashboard, exact: true }],
  },
  {
    title: msg("ของฉัน"),
    items: [
      // /account, not /ta/profile: both rendered the same component, and the
      // shared route now carries whichever shell the reader belongs to. One
      // page, one URL, identical for a TA and a lecturer. /ta/profile still
      // resolves — it redirects here — so old links and bookmarks survive.
      { label: msg("โปรไฟล์และบัญชี"), href: "/account", icon: IdCard },
      { label: msg("เอกสารของฉัน"), href: "/ta/documents", icon: FileText,
        status: docsStatus, statusLabel: docsLabel },
      { label: msg("ตารางเรียนของฉัน"), href: "/ta/schedule", icon: CalendarDays,
        status: schedStatus, statusLabel: schedLabel },
    ],
  },
  {
    title: msg("ติดตาม"),
    items: [
      // The per-month payout tracker. It used to be reachable only from the
      // avatar dropdown inside a course, so a TA on the home screen had no
      // way in at all.
      { label: msg("สถานะการเบิกจ่าย"), href: "/ta/reminders", icon: CalendarClock },
      { label: msg("ความคืบหน้าเอกสาร"), href: "/document-progress", icon: Route },
      { label: msg("ประกาศ"), href: "/announcements", icon: Megaphone },
    ],
  },
];

// Nothing left to put here: every destination moved to the sidebar. Shell still
// renders the account block and sign-out.
const userMenuItems: UserMenuItem[] = [];

export default function TAShell({
  me,
  children,
}: {
  me: Me;
  children: React.ReactNode;
}) {
  // Same hook the checklist card uses — the sidebar marks and the card can no
  // longer drift apart (they did: the card counted a sent-back file as done).
  const { loading, docState, docLabel, scheduleDone, scheduleLabel } = useTAOnboarding();

  // Every state gets a mark (06/10/2026): ยังไม่ส่ง/ถูกตีกลับ ⚠, รออนุมัติ 🕒,
  // อนุมัติแล้ว ✓ — a finished item used to show nothing, which read the same
  // as "not loaded yet".
  const docsStatus: NavStatus | undefined =
    docState === "rejected" || docState === "not_sent" ? "warn"
      : docState === "pending_review" ? "pending"
        : docState === "approved" ? "done"
          : undefined;

  const nav = buildNav(
    docsStatus, docState === "approved" ? msg("เอกสารอนุมัติแล้ว") : docLabel,
    // No mark at all while the hook is still loading — it would flash on
    // every page load and then change.
    loading ? undefined : scheduleDone ? "done" : "warn",
    scheduleDone ? msg("ทำตารางเรียนของภาคเรียนนี้แล้ว") : scheduleLabel,
  ).map(section => ({ ...section, items: section.items.filter(item =>
    item.href !== "/ta/schedule" || requiresClassSchedule(me.study_level)) }));

  return (
    <Shell
      me={me}
      brandTitle="COCO TAS"
      nav={nav}
      userMenuItems={userMenuItems}
      topBarAccessory={
        <>
          <EnrollmentScopeSwitcher />
          <TaTourLauncher />
          <div data-tour="notif-bell" className="shrink-0">
            <NotificationBell seeAllHref="/ta/notifications" />
          </div>
        </>
      }
    >
      {children}
    </Shell>
  );
}
