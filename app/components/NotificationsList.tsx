"use client";
import useSWR, { mutate } from "swr";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Bell, Check, CheckCheck } from "lucide-react";
import { api } from "../lib/api";
import { notify } from "../lib/notify";
import { PageHeader, Panel, EmptyState, Button } from "./ui";
import { Skel, SkelRegion } from "./Skeletons";
import { msg, useI18n } from "../lib/i18n/client";

interface Notif {
  id: string;
  title: string;
  body: string;
  link?: string | null;
  read_at?: string | null;
  created_at: string;
}

// Shared UI for the "การเตือน" page — driven by /me/notifications so it works
// for every role. Wrap it in a role-specific page component (e.g. /ta uses
// this with a role-specific banner via `header` prop).
export default function NotificationsList({
  title = msg("การเตือน"),
  description = msg("ข่าวสารและการแจ้งเตือนสำหรับคุณ"),
  header,
}: {
  title?: string;
  description?: string;
  header?: React.ReactNode;
}) {
  const { t, intl } = useI18n();
  const [tab, setTab] = useState<"all" | "unread">("all");
  const key = tab === "unread"
    ? "/me/notifications?limit=100&unread=1"
    : "/me/notifications?limit=100";
  // keepPreviousData: flipping ทั้งหมด ⇄ ยังไม่อ่าน keeps the current list on
  // screen (dimmed) until the other one lands, instead of blanking it.
  // `isLoading && data` = showing the other tab's list; a plain focus
  // revalidation of the same tab never dims.
  const { data, error, isLoading } = useSWR<Notif[]>(key, { keepPreviousData: true });
  const list = data ?? [];
  const loading = !data && !error;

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
    <div>
      <PageHeader title={t(title)} description={t(description)} />
      {header}

      <div data-tour="ntf-filters" className="flex items-center gap-2 mb-3 flex-wrap">
        <button
          type="button"
          onClick={() => setTab("all")}
          className={`chip cursor-pointer transition ${tab === "all" ? "chip-brand" : "chip-neutral"}`}
        >
          {t("ทั้งหมด")}
        </button>
        <button
          type="button"
          onClick={() => setTab("unread")}
          className={`chip cursor-pointer transition ${tab === "unread" ? "chip-brand" : "chip-neutral"}`}
        >
          {t("ยังไม่อ่าน")}
        </button>
        <div className="flex-1" />
        <Button variant="ghost" size="sm" onPress={markAll} disabled={list.every(n => n.read_at)}>
          <CheckCheck size={13} /> {t("อ่านทั้งหมด")}
        </Button>
      </div>

      <Panel
        padded={false}
        data-tour="ntf-list"
        className={`transition-opacity ${isLoading && data ? "opacity-60" : ""}`}
      >
        {loading ? (
          <NotifSkeleton />
        ) : list.length === 0 ? (
          <EmptyState
            icon={<Bell size={28} />}
            title={tab === "unread" ? t("ไม่มีการเตือนที่ยังไม่อ่าน") : t("ยังไม่มีการเตือน")}
            description={t("ระบบจะแจ้งเตือนเมื่อมีข่าวสารสำคัญ")}
          />
        ) : (
          <ul className="divide-y divide-[var(--hairline)]">
            {list.map(n => (
              <li key={n.id}>
                <div className="flex items-start gap-3 px-4 py-3 hover:bg-surface-secondary transition-colors">
                  <div
                    className={
                      "w-8 h-8 rounded-lg flex items-center justify-center shrink-0 " +
                      (n.read_at
                        ? "bg-slate-100 text-muted"
                        : "bg-accent-soft text-accent-soft-foreground")
                    }
                  >
                    <Bell size={14} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={"text-sm " + (n.read_at ? "text-muted" : "font-medium")}>
                      {n.title}
                    </div>
                    <div className="text-xs text-muted mt-0.5 whitespace-pre-wrap">{n.body}</div>
                    <div className="text-[11px] text-muted mt-1 tabular">
                      {formatDate(n.created_at, intl)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!n.read_at && (
                      <Button variant="ghost" size="sm" onPress={() => markRead(n.id)}>
                        <Check size={13} /> {t("อ่านแล้ว")}
                      </Button>
                    )}
                    {n.link && (
                      <Link href={n.link} target={/^\/support(?:\/|\?|$)/.test(n.link) ? "_blank" : undefined} rel={/^\/support(?:\/|\?|$)/.test(n.link) ? "noopener noreferrer" : undefined}>
                        <Button variant="ghost" size="sm">
                          {t("เปิด")} <ArrowRight size={13} />
                        </Button>
                      </Link>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/** Rows shaped like the real ones: icon tile, title, body, timestamp. */
function NotifSkeleton() {
  return (
    <SkelRegion>
      <ul className="divide-y divide-[var(--hairline)]">
        {Array.from({ length: 5 }, (_, i) => (
          <li key={i} className="flex items-start gap-3 px-4 py-3">
            <Skel className="w-8 h-8 rounded-lg shrink-0" />
            <div className="min-w-0 flex-1 flex flex-col gap-1.5">
              <Skel className="h-4 w-1/2" />
              <Skel className="h-3 w-3/4" />
              <Skel className="h-2.5 w-28" />
            </div>
          </li>
        ))}
      </ul>
    </SkelRegion>
  );
}

function formatDate(iso: string, intl: string) {
  try {
    const d = new Date(iso);
    // An unparseable timestamp does NOT throw: `new Date()` yields an Invalid
    // Date whose toLocaleString returns the literal string "Invalid Date", so
    // the catch below never fires and that text renders straight into the row.
    // Fall back to the raw value instead — it at least shows what arrived.
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(intl, {
      year: "numeric", month: "short", day: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return iso;
  }
}
