"use client";

import { usePathname } from "next/navigation";
import { ExternalLink, MessageCircle } from "lucide-react";
import { useI18n } from "../../lib/i18n/client";
import { SupportSoundToggle, useSupportNotifications } from "./SupportNotifications";
import styles from "./support.module.css";

/** The host only supplies an entry link. Chat runs in the Help Center tab. */
export default function SupportEntry() {
 const pathname = usePathname();
 const {t}=useI18n(); const {unread}=useSupportNotifications();
 if (["/support", "/docs-embed", "/p/", "/login", "/setup-2fa", "/change-password"].some(path=>pathname.startsWith(path))) return null;
 return <div className={styles.launcherArea}><a className={styles.launcher} href={`/support?from=${encodeURIComponent(pathname)}`} target="_blank" rel="noopener noreferrer" aria-label={t("เปิดศูนย์ช่วยเหลือในแท็บใหม่")}><MessageCircle size={21}/><span>{t("ศูนย์ช่วยเหลือ")}</span>{unread>0&&<b className={styles.badge}>{unread}</b>}<ExternalLink size={15}/></a><SupportSoundToggle/></div>;
}
