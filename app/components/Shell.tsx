"use client";
import { SUPPORT_CHAT_URL } from "../lib/support-contact";
import FooterCredit from "./FooterCredit";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  Button,
  Dropdown,
  Label,
} from "@heroui/react";
import {
  ChevronDown,
  ExternalLink,
  IdCard,
  LogOut,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Menu,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import type { Me } from "../lib/api";
import { api } from "../lib/api";
import { notify } from "../lib/notify";
import { formatFullName } from "../lib/prefixes";
import UserAvatar from "./UserAvatar";
import ThemeSwitch from "./ThemeSwitch";
import LanguageSwitch from "./LanguageSwitch";
import TextSizeControl from "./TextSizeControl";
import { BetaBadge, BetaNoticeModal, hasSeenBetaNotice } from "./BetaNotice";
import useDocumentTitle from "../lib/useDocumentTitle";
import { msg, useI18n } from "../lib/i18n/client";
import useUnreadCount from "../lib/useUnreadCount";
import { DocsPanelProvider, DocsDock } from "./docs/DocsPanel";
import { defaultAudience } from "../lib/docs/audience";
import { Tip } from "./ui";

const SIDEBAR_KEY = "ta-payment:sidebar-collapsed";
/** Expanded panel, 256px. Down from w-68/w-72 (272/288). Measured, not
 *  guessed: at this width a nav label gets 189px, or ~159px once a count badge
 *  takes its place — and the longest label in the app ("ตรวจแบบฟอร์มใบแจ้งหนี้")
 *  is 144px, so nothing wraps or truncates. One width at every breakpoint
 *  keeps that guarantee from depending on the viewport. */
const PANEL_W = "w-64";
/** Icon rail. Wide enough for a 36px hit target plus breathing room. */
const RAIL_W = "w-16";

/**
 * How far this shell's fixed/sticky chrome sits from the true viewport top —
 * 0px outside demo mode, or DemoBanner.tsx's own height when its strip is
 * stacked above it. DemoBanner owns and measures this var itself; Shell.tsx
 * never needs to import anything demo-related — outside demo mode the var
 * is simply unset and this falls back to `0px`, identical to not existing.
 */
const DEMO_CHROME_OFFSET = "top-[var(--demo-banner-h,0px)]";

/** Tab titles for routes that render inside a shell but have no sidebar or
 *  dropdown entry to borrow a label from — reached from a banner or a
 *  notification link instead. Without these the tab reads just "COCO TAS". */
const UNLISTED_TITLES: Record<string, string> = {
  "/ta/notifications": msg("การเตือน"),
  "/ta/reminders": msg("สถานะการเบิกจ่ายรายเดือน"),
  // In the lecturer/TA sidebars, but not the staff one.
  "/document-progress": msg("ความคืบหน้าเอกสาร"),
  "/executive": msg("มุมมองผู้บริหาร"),
};

// Lets a page inside the shell supply the title scope itself, for pages that
// load their own subject (a staff course detail page) instead of getting it
// from a layout the way the course shells do.
const TitleScopeContext = createContext<(scope: string | undefined) => void>(() => {});

/** Puts `scope` between the page name and the brand in the tab title while
 *  the calling page is mounted — see Shell's `titleScope`. */
export function useTitleScope(scope: string | undefined) {
  const set = useContext(TitleScopeContext);
  useEffect(() => {
    set(scope);
    return () => set(undefined);
  }, [set, scope]);
}

export interface NavItem {
  label: string;
  href: string;
  icon?: React.ComponentType<{ className?: string; size?: number }>;
  /**
   * Ordinal shown in place of the icon, for menus that are a SEQUENCE rather
   * than a set of destinations. The staff "สิ่งที่ต้องทำ" group uses this so the
   * order of work is readable from the sidebar — icons all look equally
   * important and say nothing about what comes first. Takes precedence over
   * `icon`.
   */
  step?: number;
  external?: boolean;
  exact?: boolean;
  /** ตัวเลขค้างที่ต้องทำ — แสดงเป็นตัวนับสีแดงท้ายเมนู (0/undefined = ไม่แสดง) */
  badge?: number;
  /** คำอธิบายของ badge สำหรับ screen reader เช่น "รอกำหนดวันชดเชย" */
  badgeLabel?: string;
  /**
   * State of the thing behind the link, when it is a state rather than a
   * count. `warn` = the user has to do something; `pending` = it is done and
   * waiting on someone else; `done` = finished, nothing left for anyone. A count badge would be wrong for both: "1" next
   * to "เอกสารของฉัน" says nothing about whether that 1 is the user's problem.
   * `badge` wins if both are set.
   */
  status?: NavStatus;
  /** Why the status icon is there, for screen readers and the hover tooltip. */
  statusLabel?: string;
}
export type NavStatus = "warn" | "pending" | "done";

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export interface UserMenuItem {
  id: string;
  label: string;
  href: string;
  icon?: React.ComponentType<{ className?: string; size?: number }>;
}

interface Props {
  me: Me;
  brandTitle: string;
  nav: NavSection[];
  // Personal items shown in the top-right user dropdown (profile, personal
  // schedule, notifications, etc.). Separate from `nav` so they can live
  // with account info instead of the feature sidebar.
  userMenuItems?: UserMenuItem[];
  // Custom slot rendered in the header just left of the avatar dropdown —
  // typically a notification bell or similar contextual control.
  topBarAccessory?: React.ReactNode;
  // Optional control rendered in the header's left area in place of the page
  // title — e.g. a course switcher that stays put while you move between pages.
  topBarLeft?: React.ReactNode;
  // Scope control rendered NEXT TO the title rather than replacing it — for a
  // selector that applies to every page (the staff term switcher). Separate
  // from topBarLeft because the page title still carries its weight here: the
  // term says which data, the title says which task.
  topBarScope?: React.ReactNode;
  // What the pages under this shell belong to, placed between the page name
  // and the brand in the tab title: "ภาพรวม | CP363205 Data … | COCO TAS".
  // A course shell passes its code and name, so two open courses are
  // distinguishable at a glance in the tab strip.
  titleScope?: string;
  // When true, the sidebar and mobile drawer are omitted — used for a
  // browse-oriented "home" that mimics the lecturer's shell.
  hideSidebar?: boolean;
  children: React.ReactNode;
}

export default function Shell({
  me,
  brandTitle,
  nav: navKeys,
  userMenuItems: userMenuKeys,
  topBarAccessory,
  topBarLeft,
  topBarScope,
  titleScope,
  hideSidebar = false,
  children,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useI18n();
  // Role shells hand over Thai labels (marked with msg()); translated once
  // here so every row, tooltip and the tab title below see the reader's
  // language.
  const nav = useMemo(() => navKeys.concat({ title: msg("ช่วยเหลือ"), items: [{ label: msg("ศูนย์ช่วยเหลือ"), href: SUPPORT_CHAT_URL, icon: MessageCircle, external: true }] }).map(s => ({
    ...s,
    title: s.title && t(s.title),
    items: s.items.map(i => ({
      ...i,
      label: t(i.label),
      badgeLabel: i.badgeLabel && t(i.badgeLabel),
      statusLabel: i.statusLabel && t(i.statusLabel),
    })),
  })), [navKeys, t]);
  const userMenuItems = useMemo(
    () => userMenuKeys?.map(i => ({ ...i, label: t(i.label) })),
    [userMenuKeys, t],
  );
  const [mobileOpen, setMobileOpen] = useState(false);

  // A page built around one wide data table (columns of names, emails, role
  // chips...) reads cramped at the 1400px cap that keeps prose-heavy pages
  // comfortable to read. A staff desk is typically a 1920px+ monitor with
  // real room to spare — worth giving back on the pages that have columns to
  // fill it with.
  const WIDE_ROUTES = [
    "/staff/users", "/staff/teaching", "/staff/approvals", "/staff/review",
    "/staff/payouts", "/staff/appointments",
  ];
  const isWide = WIDE_ROUTES.some(p => pathname === p || pathname.startsWith(`${p}/`));

  // Beta notice: pops up once per browser (auto-dismissed the same way as a
  // manual open) and stays reachable afterward via the badge next to the logo.
  const [betaOpen, setBetaOpen] = useState(false);
  useEffect(() => {
    if (!hasSeenBetaNotice()) setBetaOpen(true);
  }, []);

  // Collapsed = the icon rail. Persisted because it is a working preference,
  // not a per-page mode: someone who narrowed the chrome to see more of a
  // timetable means it for the whole session, not one route.
  const [collapsed, setCollapsed] = useState(false);
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(SIDEBAR_KEY) === "1");
    } catch {
      // Storage blocked — start expanded, which is the safe default.
    }
  }, []);
  function setCollapsedPersistent(v: boolean) {
    setCollapsed(v);
    if (v) setHovered(false);
    try {
      localStorage.setItem(SIDEBAR_KEY, v ? "1" : "0");
    } catch {
      // Not fatal; the choice just won't survive a reload.
    }
  }
  // Labels show when the panel is pinned open, or while the pointer rests on
  // the rail. Leaving the rail returns it to icons with no click needed.
  const sidebarOpen = !collapsed || hovered;

  async function logout() {
    try {
      await api.post("/auth/logout");
    } catch (e) {
      // The session cookie is httpOnly, so we can't clear it client-side. Warn
      // the user (shared-lab machines) but still navigate away.
      notify.error(e);
    }
    // Local only, including for a session opened through KKU: ending the KKU
    // session would sign the person out of every other KKU system they have
    // open (see AuthHandler.Logout). The banner on /login says so, for the
    // shared-machine case where that is what they actually wanted.
    router.push("/login?reason=signed_out");
    router.refresh();
  }

  const flatItems = useMemo(() => nav.flatMap(s => s.items), [nav]);

  const activeHref = useMemo(() => matchActiveHref(flatItems, pathname), [flatItems, pathname]);

  const currentTitle = useMemo(() => {
    const active = flatItems.find(i => i.href === activeHref);
    return active?.label ?? brandTitle;
  }, [flatItems, activeHref, brandTitle]);

  // /account, /announcements, /notifications and /document-progress aren't in
  // the sidebar — they live in the user dropdown — so the tab title needs its
  // own match against userMenuItems too, separate from activeHref (which only
  // drives sidebar highlighting).
  const tabTitle = useMemo(() => {
    if (currentTitle !== brandTitle) return currentTitle;
    const items = userMenuItems ?? [];
    const href = matchActiveHref(items, pathname);
    return items.find(i => i.href === href)?.label
      ?? (pathname && UNLISTED_TITLES[pathname] ? t(UNLISTED_TITLES[pathname]) : undefined)
      ?? null;
  }, [currentTitle, brandTitle, userMenuItems, pathname, t]);

  const [pageScope, setPageScope] = useState<string | undefined>();
  const scope = titleScope ?? pageScope;
  useDocumentTitle(
    tabTitle && scope ? `${tabTitle} | ${scope}` : tabTitle,
    useUnreadCount(),
  );

  return (
    <TitleScopeContext.Provider value={setPageScope}>
    <DocsPanelProvider audience={defaultAudience(me)}>
    <div className="min-h-screen flex bg-background">
      {/* Desktop sidebar.
          Two widths: a full panel, and a 64px icon rail. The rail is the
          collapsed state; hovering it expands the panel OVER the content
          rather than pushing it, so peeking at a label never reflows the page
          you are reading. The placeholder div keeps the rail's width in the
          layout while the panel itself is fixed. */}
      {!hideSidebar && (
      <div className={`hidden md:block shrink-0 relative ${collapsed ? RAIL_W : PANEL_W}`}>
        <aside
          onMouseEnter={() => collapsed && setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          className={
            // top/bottom instead of inset-y-0: top reads --demo-banner-h (see
            // DemoBanner.tsx), which is unset → 0px outside demo mode, so
            // this is pixel-identical to inset-y-0 everywhere else.
            `fixed ${DEMO_CHROME_OFFSET} bottom-0 left-0 z-30 flex flex-col bg-surface border-r border-border ` +
            "transition-[width] duration-150 ease-out " +
            (sidebarOpen ? `${PANEL_W} ` : `${RAIL_W} `) +
            (collapsed && hovered ? "shadow-xl" : "")
          }
        >
          {sidebarOpen ? (
            <BrandBlock brandTitle={brandTitle} onBetaClick={() => setBetaOpen(true)} />
          ) : (
            <div className="h-14 flex items-center justify-center border-b border-border">
              {/* Same logo as the open panel, so collapsing does not
                  swap the brand for a different mark. */}
              <Link href="/" aria-label={t("{brand} ไปหน้าแรก", { brand: brandTitle })}
                    className="rounded-md p-1 hover:bg-surface-secondary transition-colors">
                <Image
                  src="/images/logo-cp-1.png"
                  alt=""
                  width={28}
                  height={28}
                  priority
                  className="w-7 h-7 shrink-0 object-contain"
                />
              </Link>
            </div>
          )}
          <nav data-tour="nav" className="flex-1 overflow-y-auto overflow-x-hidden py-2">
            {nav.map((section, i) => (
              <div key={i} className="mb-1">
                {section.title && (
                  sidebarOpen ? (
                    <div className="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted truncate">
                      {section.title}
                    </div>
                  ) : (
                    // A heading cannot survive 64px, but the grouping still
                    // carries meaning — keep the boundary as a rule.
                    i > 0 && <div className="mx-3 my-2 border-t border-border" />
                  )
                )}
                {section.items.map(item => (
                  <NavRow key={item.href} item={item} activeHref={activeHref}
                          rail={!sidebarOpen}
                          onClick={() => setMobileOpen(false)} />
                ))}
              </div>
            ))}
          </nav>
          <div className="border-t border-border p-2">
            <Tip content={collapsed ? t("ขยายเมนู") : t("ย่อเมนู")}><button
              type="button"
              onClick={() => setCollapsedPersistent(!collapsed)}
              aria-label={collapsed ? t("ขยายเมนู") : t("ย่อเมนู")}
              aria-expanded={!collapsed}
              className={
                "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-foreground/70 " +
                "hover:bg-surface-secondary hover:text-foreground w-full " +
                (sidebarOpen ? "" : "justify-center px-0")
              }
            >
              {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
              {sidebarOpen && <span className="truncate">{t("ย่อเมนู")}</span>}
            </button></Tip>
          </div>
        </aside>
      </div>
      )}

      {/* Mobile drawer */}
      {!hideSidebar && mobileOpen && (
        <div
          className={`md:hidden fixed ${DEMO_CHROME_OFFSET} inset-x-0 bottom-0 z-40`}
          onClick={() => setMobileOpen(false)}
        >
          <div className="absolute inset-0 bg-backdrop" />
          <aside className="absolute inset-y-0 left-0 w-[85vw] max-w-75 bg-surface shadow-xl flex flex-col"
                 onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between p-3 border-b border-border">
              <BrandMark brandTitle={brandTitle} onBetaClick={() => setBetaOpen(true)} />
              <Tip content={t("ปิดเมนู")}>
                <Button variant="ghost" isIconOnly size="sm" onPress={() => setMobileOpen(false)} aria-label={t("ปิดเมนู")}>
                  <X size={18} />
                </Button>
              </Tip>
            </div>
            <nav className="flex-1 overflow-y-auto py-2">
              {nav.map((section, i) => (
                <div key={i} className="mb-1">
                  {section.title && (
                    <div className="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                      {section.title}
                    </div>
                  )}
                  {section.items.map(item => (
                    <NavRow key={item.href} item={item} activeHref={activeHref} onClick={() => setMobileOpen(false)} />
                  ))}
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main column */}
      <main className="flex-1 flex flex-col min-w-0 min-h-screen">
        <TopBar
          title={currentTitle}
          me={me}
          brandTitle={brandTitle}
          onLogout={logout}
          onOpenMobile={() => setMobileOpen(true)}
          userMenuItems={userMenuItems}
          topBarAccessory={topBarAccessory}
          topBarLeft={topBarLeft}
          topBarScope={topBarScope}
          showMobileMenu={!hideSidebar}
          showBrandInHeader={hideSidebar}
          onBetaClick={() => setBetaOpen(true)}
        />
        <div className={`flex-1 p-4 md:p-8 w-full mx-auto ${isWide ? "max-w-[2000px]" : "max-w-[1400px]"}`}>
          {children}
        </div>
        <footer className={`w-full mx-auto px-4 md:px-8 pb-4 text-center text-xs text-muted ${isWide ? "max-w-[2000px]" : "max-w-[1400px]"}`}>
          <FooterCredit />
        </footer>
      </main>
      {/* Contextual manual — docks as a column beside <main> on wide screens
          (the page narrows to make room), overlays on small ones. */}
      <DocsDock />
      <BetaNoticeModal open={betaOpen} onClose={() => setBetaOpen(false)} />
    </div>
    </DocsPanelProvider>
    </TitleScopeContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */
/* Sidebar sub-components                                                     */
/* -------------------------------------------------------------------------- */

function BrandBlock({ brandTitle, onBetaClick }: { brandTitle: string; onBetaClick: () => void }) {
  return (
    <div className="h-14 px-4 flex items-center border-b border-border">
      <BrandMark brandTitle={brandTitle} onBetaClick={onBetaClick} />
    </div>
  );
}

function BrandMark({ brandTitle, onBetaClick }: { brandTitle: string; onBetaClick: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <Link
        href="/"
        aria-label={t("{brand} ไปหน้าแรก", { brand: brandTitle })}
        className="flex items-center gap-2 rounded-md -mx-1 px-1 py-0.5 hover:bg-surface-secondary transition-colors min-w-0"
      >
        <Image
          src="/images/logo-cp-1.png"
          alt=""
          width={28}
          height={28}
          priority
          className="w-7 h-7 shrink-0 object-contain"
        />
        <div className="font-semibold text-[15px] text-foreground leading-tight truncate">{brandTitle}</div>
      </Link>
      <BetaBadge onClick={onBetaClick} />
    </div>
  );
}

/** Executive titles are long ("รองคณบดีฝ่ายวิชาการ", "หัวหน้าสาขาวิชาวิทยาการ
 *  คอมพิวเตอร์"); the top bar only has room for the rank. Longest prefix
 *  first so "ผู้ช่วยคณบดี" is not read as "คณบดี". */
// i18n-ignore-next-line — matched against the stored position text (data), shown as entered
const POSITION_RANKS = ["ผู้ช่วยอธิการบดี", "รองอธิการบดี", "อธิการบดี", "ผู้ช่วยคณบดี", "รองคณบดี", "คณบดี", "หัวหน้าสาขาวิชา", "หัวหน้าภาควิชา", "ผู้อำนวยการ"];
function shortPosition(title: string): string {
  const t = title.trim();
  for (const rank of POSITION_RANKS) {
    if (t.startsWith(rank)) return rank;
  }
  return t;
}

function matchActiveHref(items: NavItem[], pathname: string | null): string | null {
  if (!pathname) return null;
  let best: { href: string; length: number } | null = null;
  for (const item of items) {
    if (item.external) continue;
    const matches = item.exact
      ? pathname === item.href
      : pathname === item.href || pathname.startsWith(item.href + "/");
    if (!matches) continue;
    if (!best || item.href.length > best.length) {
      best = { href: item.href, length: item.href.length };
    }
  }
  return best?.href ?? null;
}

function NavRow({
  item,
  activeHref,
  rail = false,
  onClick,
}: {
  item: NavItem;
  activeHref: string | null;
  /** Icon-only mode: labels and count badges have no room. */
  rail?: boolean;
  onClick?: () => void;
}) {
  const { t } = useI18n();
  const Icon = item.icon;
  const active = !item.external && item.href === activeHref;

  const cls = [
    "flex items-center gap-2.5 px-3 py-2 mx-2 my-0.5 rounded-lg text-sm font-medium transition-colors",
    rail ? "justify-center px-0" : "",
    active
      ? "bg-accent-soft text-accent-soft-foreground"
      : "text-foreground/80 hover:bg-surface-secondary hover:text-foreground",
  ].join(" ");

  // A step number occupies the icon slot at the same 16px box, so numbered and
  // icon rows keep a single text alignment down the sidebar.
  const leading = item.step ? (
    <span
      aria-hidden
      className={
        "inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold leading-none " +
        // Both states tint a circle behind the row's own text colour. Inverting
        // on active (solid fill + `accent-soft` text) looked right in the
        // palette but `accent-soft` is a translucent token — 15% alpha on a
        // solid fill rendered the number invisible.
        (active
          ? "bg-accent-soft-foreground/15 text-accent-soft-foreground"
          : "bg-foreground/10 text-foreground/70")
      }
    >
      {item.step}
    </span>
  ) : Icon ? (
    <Icon size={16} />
  ) : null;

  const hasBadge = !!item.badge && item.badge > 0;
  // Badge wins: a number is more specific than a state, and showing both puts
  // two competing marks on one row.
  const status = hasBadge ? undefined : item.status;
  // Amber = your move, blue = waiting on staff, green = finished. Each also has
  // its own shape, so the three still differ for anyone who cannot tell the
  // colours apart. The darker *-soft-foreground shades: the bright ones were
  // near-invisible on the active row's tinted background.
  const statusIcon = status === "warn"
    ? <AlertTriangle size={16} className="text-[var(--warning-soft-foreground)]" />
    : status === "pending"
      ? <Clock size={16} className="text-[var(--accent-soft-foreground)]" />
      : status === "done"
        ? <CheckCircle2 size={16} className="text-[var(--success-soft-foreground)]" />
        : null;
  const statusTitle = status
    ? (item.statusLabel ?? (status === "warn" ? t("ต้องดำเนินการ") : status === "pending" ? t("รอตรวจสอบ") : t("เรียบร้อยแล้ว")))
    : undefined;

  if (item.external) {
    return (
      <Tip placement="right" content={rail ? item.label : undefined}><a href={item.href} target="_blank" rel="noopener noreferrer" className={cls}
         onClick={onClick}>
        {leading}
        {!rail && (
          <>
            <span className="flex-1">{item.label}</span>
            <ExternalLink size={13} className="opacity-60" />
          </>
        )}
      </a></Tip>
    );
  }
  const badgeTitle = hasBadge ? t("{label} {n} รายการ", { label: item.badgeLabel ?? t("ค้างอยู่"), n: item.badge }) : undefined;
  return (
    // Tooltip in rail mode: the label is the only thing that says what the
    // icon does, and hiding it entirely would make the rail a guessing game
    // for anyone who has not memorised the order.
    <Tip dom placement="right" content={rail ? [item.label, badgeTitle ?? statusTitle].filter(Boolean).join("\n") : undefined}>
    <Link href={item.href} className={cls} onClick={onClick}
          aria-label={rail ? item.label : undefined}>
      {rail ? (
        <span className="relative inline-flex">
          {leading}
          {/* No room for a count or an icon — a dot still answers "does this
              need me?", which is what both marks exist for. Amber vs grey keeps
              "your turn" separate from "waiting on staff". */}
          {(hasBadge || status) && (
            <span
              aria-label={badgeTitle ?? statusTitle}
              className={
                "absolute -top-1 -right-1 size-2 rounded-full ring-2 ring-surface " +
                (hasBadge ? "bg-danger" : status === "warn" ? "bg-warning"
                  : status === "done" ? "bg-success" : "bg-accent")
              }
            />
          )}
        </span>
      ) : (
        <>
          {leading}
          <span className="flex-1 truncate">{item.label}</span>
          {hasBadge && (
            <Tip content={badgeTitle}><span
              className="inline-flex min-w-5 items-center justify-center rounded-full bg-danger px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white"
              aria-label={badgeTitle}
              tabIndex={-1}
            >
              {item.badge}
            </span></Tip>
          )}
          {statusIcon && (
            <Tip content={statusTitle}><span className="shrink-0" aria-label={statusTitle} tabIndex={-1}>
              {statusIcon}
            </span></Tip>
          )}
        </>
      )}
    </Link>
    </Tip>
  );
}

// Priority order — a user may have multiple roles (e.g. staff + lecturer),
// so pick the most privileged label to show.
// Returns a Thai key; translate where it is shown (t(roleLabel(...))).
export function roleLabel(roles: string[]): string {
  if (roles.includes("admin")) return msg("ผู้ดูแลระบบ");
  if (roles.includes("staff")) return msg("เจ้าหน้าที่");
  if (roles.includes("lecturer")) return msg("อาจารย์");
  if (roles.includes("ta")) return msg("ผู้ช่วยสอน (TA)");
  return msg("ผู้ใช้งาน");
}

/* -------------------------------------------------------------------------- */
/* Top bar                                                                    */
/* -------------------------------------------------------------------------- */

function TopBar({
  title,
  me,
  brandTitle,
  onLogout,
  onOpenMobile,
  userMenuItems,
  topBarAccessory,
  topBarLeft,
  topBarScope,
  showMobileMenu = true,
  showBrandInHeader = false,
  onBetaClick,
}: {
  title: string;
  me: Me;
  brandTitle: string;
  onLogout: () => void;
  onOpenMobile: () => void;
  userMenuItems?: UserMenuItem[];
  topBarAccessory?: React.ReactNode;
  topBarLeft?: React.ReactNode;
  topBarScope?: React.ReactNode;
  showMobileMenu?: boolean;
  showBrandInHeader?: boolean;
  onBetaClick: () => void;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const menuItems = userMenuItems ?? [];
  const fullName = formatFullName(me);
  const roleLbl = t(roleLabel(me.roles));
  // Display-only: a lecturer can also hold an administrative post (หัวหน้า
  // สาขาวิชา, ประธานหลักสูตร, ...) alongside their teaching role. Appended
  // rather than replacing roleLbl, since the role still says what the account
  // can DO — this just says what else the person IS.
  // Short form ("รองคณบดี") everywhere in the chrome; the full title lives on the profile page.
  const roleWithPosition = me.admin_position ? `${roleLbl} · ${shortPosition(me.admin_position)}` : roleLbl;
  return (
    <header className={`h-14 border-b border-border bg-surface flex items-center gap-2 sm:gap-3 px-3 sm:px-4 md:px-6 sticky ${DEMO_CHROME_OFFSET} z-30`}>
      {showMobileMenu && (
        <Tip content={t("เปิดเมนู")}>
        <Button variant="ghost" isIconOnly size="sm" onPress={onOpenMobile}
                aria-label={t("เปิดเมนู")} className="md:hidden shrink-0 size-9!">
          <Menu size={20} />
        </Button>
        </Tip>
      )}
      {showBrandInHeader ? (
        <div className="flex-1 min-w-0 flex items-center gap-2">
          <BrandMark brandTitle={brandTitle} onBetaClick={onBetaClick} />
        </div>
      ) : topBarLeft ? (
        <div className="flex-1 min-w-0 flex items-center">{topBarLeft}</div>
      ) : (
        // On a phone the title is squeezed to a couple of characters by the
        // controls beside it, and every page already leads with its own
        // heading — so it is the first thing to give up the space. The flex-1
        // wrapper itself stays, though: it is what pushes the term switcher,
        // notifications and avatar to the right edge instead of piling them
        // up right after the menu button, which is what happened when this
        // div (not just the title inside it) used to be the thing hidden.
        <div className="flex flex-1 min-w-0 items-center gap-3">
          <div className="hidden sm:block text-sm font-medium text-foreground truncate">{title}</div>
        </div>
      )}

      {topBarScope}
      {topBarAccessory}

      <div className="hidden lg:block">
        <TextSizeControl />
      </div>

      <Dropdown>
        <Button variant="ghost" aria-label={t("เมนูผู้ใช้")} className="px-1.5! gap-2! h-auto! py-1! shrink-0">
          <UserAvatar firstName={me.first_name} lastName={me.last_name} src={me.avatar_url} />
          <div className="hidden sm:flex flex-col items-start min-w-0 leading-tight">
            <span className="text-sm font-medium text-foreground truncate max-w-40 md:max-w-56">
              {fullName}
            </span>
            <span className="text-xs text-muted truncate max-w-40 md:max-w-56">
              {roleWithPosition}
            </span>
          </div>
          <ChevronDown size={14} className="hidden sm:block" />
        </Button>
        <Dropdown.Popover>
          <div className="px-3 py-2.5 border-b border-border">
            <div className="text-sm font-medium text-foreground truncate max-w-50">
              {fullName}
            </div>
            <div className="text-xs text-muted truncate max-w-50">{roleWithPosition}</div>
            <div className="text-xs text-muted truncate max-w-50">{me.email}</div>
          </div>
          <div className="px-3 py-2 border-b border-border flex items-center justify-between gap-3">
            <span className="text-xs text-muted">{t("ธีม")}</span>
            <ThemeSwitch signedIn />
          </div>
          <div className="px-3 py-2 border-b border-border flex items-center justify-between gap-3">
            <span className="text-xs text-muted">{t("ภาษา")}</span>
            <LanguageSwitch signedIn />
          </div>
          <div className="px-3 py-2 border-b border-border flex items-center justify-between gap-3">
            <span className="text-xs text-muted">{t("ขนาดตัวอักษร")}</span>
            <TextSizeControl />
          </div>
          <Dropdown.Menu
            onAction={(key: React.Key) => {
              if (key === "logout") { onLogout(); return; }
              const item = menuItems.find(m => m.id === String(key));
              if (item) router.push(item.href);
            }}
          >
            {menuItems.map(item => {
              const Icon = item.icon ?? IdCard;
              return (
                <Dropdown.Item key={item.id} id={item.id} textValue={item.label}>
                  <Icon className="size-4 shrink-0" />
                  <Label>{item.label}</Label>
                </Dropdown.Item>
              );
            })}
            <Dropdown.Item id="logout" textValue={t("ออกจากระบบ")} variant="danger">
              <LogOut className="size-4 shrink-0 text-danger-soft-foreground" />
              <Label>{t("ออกจากระบบ")}</Label>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </header>
  );
}
