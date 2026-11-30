"use client";
import useSWR, { mutate } from "swr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dropdown } from "@heroui/react";
import { Bell, BellRing, Check } from "lucide-react";
import { api } from "../lib/api";
import { notify } from "../lib/notify";
import { isSameOrigin, sameOriginPath } from "../lib/safePath";
import { IconButton } from "./ui";
import { Skel, SkelRegion } from "./Skeletons";
import useUnreadCount from "../lib/useUnreadCount";
import { useI18n } from "../lib/i18n/client";

interface Notif {
  id: string;
  title: string;
  body: string;
  link?: string | null;
  read_at?: string | null;
  created_at: string;
}

// Shared bell used in every role shell. Onboarding state (for un-approved TAs)
// is intentionally *not* driven by this component — that lives in the inline
// OnboardingChecklistCard on the TA home so the two signals don't compete.
export default function NotificationBell({
  seeAllHref = "/notifications",
}: {
  seeAllHref?: string;
}) {
  const router = useRouter();
  const { t, intl } = useI18n();
  const { data, error } = useSWR<Notif[]>("/me/notifications?limit=10");
  const list = data ?? [];

  // Accurate total, not capped by the 10-item preview list above.
  const unreadCount = useUnreadCount();
  const show = unreadCount > 0;

  async function markRead(id: string) {
    try {
      await api.post(`/me/notifications/${id}/read`);
      mutate((k) => typeof k === "string" && k.startsWith("/me/notifications"));
    } catch (e) {
      notify.error(e);
    }
  }

  async function markAll() {
    try {
      await api.post(`/me/notifications/read-all`);
      mutate((k) => typeof k === "string" && k.startsWith("/me/notifications"));
      notify.success(t("ทำเครื่องหมายอ่านทั้งหมดแล้ว"));
    } catch (e) {
      notify.error(e);
    }
  }

  return (
    <Dropdown>
      <IconButton
        variant="ghost"
        size="sm"
        label={show ? t("การเตือน {n} รายการ", { n: unreadCount }) : t("การเตือน")}
        className="relative"
      >
        {show ? <BellRing size={18} /> : <Bell size={18} />}
        {show && (
          <span
            aria-hidden
            className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-danger text-danger-foreground text-[10px] font-semibold flex items-center justify-center leading-none"
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </IconButton>

      <Dropdown.Popover className="w-[calc(100vw-1.5rem)] max-w-[380px] sm:w-auto sm:min-w-[320px]">
        <div className="px-3 py-2.5 border-b border-border flex items-center justify-between">
          <div className="text-sm font-semibold text-foreground">{t("การเตือน")}</div>
          <div className="flex items-center gap-1">
            {show && (
              <button
                type="button"
                onClick={markAll}
                className="text-xs text-link hover:underline inline-flex items-center gap-1"
              >
                <Check size={11} /> {t("อ่านทั้งหมด")}
              </button>
            )}
            <Link href={seeAllHref} className="text-xs text-link hover:underline ms-2">
              {t("ดูทั้งหมด")}
            </Link>
          </div>
        </div>

        <div className="max-h-[360px] overflow-y-auto">
          {!data && !error ? (
            // Opened before the preview arrived — rows, not a "no notifications" flash.
            <SkelRegion>
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="px-3 py-2.5 border-b border-border last:border-b-0 flex items-start gap-2">
                  <span className="w-2 h-2 shrink-0" />
                  <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                    <Skel className="h-3.5 w-2/3" />
                    <Skel className="h-3 w-full" />
                    <Skel className="h-2.5 w-20" />
                  </div>
                </div>
              ))}
            </SkelRegion>
          ) : list.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-muted">{t("ยังไม่มีการเตือน")}</div>
          ) : (
            list.map(n => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  if (!n.read_at) markRead(n.id);
                  // Only same-origin targets go through the router. Resolved
                  // rather than prefix-matched, because "//host" also starts
                  // with a slash but leaves the app's origin.
                  if (n.link) {
                    if (isSameOrigin(n.link)) {
                      const path = sameOriginPath(n.link);
                      if (new URL(path, window.location.origin).pathname === "/support" || new URL(path, window.location.origin).pathname.startsWith("/support/")) window.open(path, "_blank", "noopener,noreferrer");
                      else router.push(path);
                    }
                    else window.open(n.link, "_blank", "noopener");
                  }
                }}
                className="w-full text-start px-3 py-2.5 border-b border-border last:border-b-0 hover:bg-surface-secondary transition-colors"
              >
                <div className="flex items-start gap-2">
                  <div
                    className={
                      "w-2 h-2 rounded-full mt-1.5 shrink-0 " +
                      (n.read_at ? "bg-transparent" : "bg-accent")
                    }
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <div className={"text-sm text-foreground " + (n.read_at ? "" : "font-medium")}>
                      {n.title}
                    </div>
                    <div className="text-xs text-muted mt-0.5 line-clamp-2">{n.body}</div>
                    <div className="text-[10px] text-muted mt-1">
                      {new Date(n.created_at).toLocaleString(intl, {
                        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
                      })}
                    </div>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </Dropdown.Popover>
    </Dropdown>
  );
}
