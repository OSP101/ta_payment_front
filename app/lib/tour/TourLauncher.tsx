"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { GraduationCap } from "lucide-react";
import { startTour, type TourStep } from "./engine";
import { Tip } from "../../components/ui";
import { useI18n } from "../i18n/client";

export type TourDef = {
  /** Unique key — also used for the "seen" flag in localStorage. */
  key: string;
  match: (path: string) => boolean;
  steps: TourStep[];
};

const DEFAULT_SEEN_PREFIX = "ta-payment:tour-seen:";

/**
 * Top-bar "สอนการใช้งาน" button, shared by every role area. Each area passes
 * its own tour definitions; the button starts the tour matching the current
 * page.
 *
 * The tour whose key equals `autoStartKey` auto-starts on the user's very
 * first visit; on other pages a not-yet-seen tour only makes the button
 * pulse — auto-opening a popover on every screen would get in the way of
 * real work.
 */
export default function TourLauncher({
  tours,
  autoStartKey,
  seenPrefix = DEFAULT_SEEN_PREFIX,
}: {
  tours: TourDef[];
  autoStartKey?: string;
  /** Override to keep pre-existing "seen" flags valid (staff shipped first). */
  seenPrefix?: string;
}) {
  const { t } = useI18n();
  const pathname = usePathname();
  const tour = tours.find((t) => t.match(pathname ?? ""));
  const [unseen, setUnseen] = useState(false);
  const autoStarted = useRef(false);

  const launch = useCallback(() => {
    if (!tour) return;
    try {
      localStorage.setItem(seenPrefix + tour.key, "1");
    } catch {
      /* private mode — tour still runs, just re-pulses next time */
    }
    setUnseen(false);
    startTour(tour.steps);
  }, [tour, seenPrefix]);

  useEffect(() => {
    if (!tour) {
      setUnseen(false);
      return;
    }
    try {
      const requested=JSON.parse(sessionStorage.getItem("support-requested-tour")??"null");
      if(requested?.key===tour.key&&requested.path===pathname&&requested.expires>Date.now()){
        const timer=setTimeout(()=>{sessionStorage.removeItem("support-requested-tour");autoStarted.current=true;launch();},1200);return()=>clearTimeout(timer);
      }
      if(requested&&requested.expires<=Date.now())sessionStorage.removeItem("support-requested-tour");
    }catch{/* The ordinary tour button remains usable. */}
    let seen = false;
    try {
      seen = localStorage.getItem(seenPrefix + tour.key) !== null;
    } catch {
      seen = true;
    }
    setUnseen(!seen);
    if (tour.key === autoStartKey && !seen && !autoStarted.current) {
      autoStarted.current = true;
      // Give the page a moment to render its panels so the tour can anchor
      // to them instead of falling back to centered cards.
      const t = setTimeout(launch, 1200);
      return () => clearTimeout(t);
    }
  }, [tour, autoStartKey, launch, pathname]);

  if (!tour) return null;

  return (
    <Tip content={t("ดูคำแนะนำการใช้งานของหน้านี้")}><button
      type="button"
      data-tour="tour-button"
      onClick={launch}
      // A phone's top bar has no room to spare, and the tour it opens is
      // built around anchoring to desktop panel layouts anyway — hidden below
      // sm rather than shrunk to icon-only like the other controls here.
      className="relative hidden h-9 shrink-0 items-center gap-1.5 rounded-lg border border-(--border) bg-(--panel-bg) px-2.5 text-sm font-medium text-(--ink-2) transition-colors hover:bg-(--sidebar-hover) hover:text-(--ink-1) sm:inline-flex"
    >
      <GraduationCap size={16} />
      <span className="hidden lg:inline">{t("สอนการใช้งาน")}</span>
      {unseen && (
        <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-(--brand) opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-(--brand)" />
        </span>
      )}
    </button></Tip>
  );
}
