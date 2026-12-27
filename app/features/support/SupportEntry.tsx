"use client";

import { usePathname } from "next/navigation";
import { ExternalLink, MessageCircle } from "lucide-react";
import { useI18n } from "../../lib/i18n/client";
import { SUPPORT_CHAT_URL } from "../../lib/support-contact";
import styles from "./support.module.css";

/** Open the shared Google Chat contact in a new tab. */
export default function SupportEntry() {
 const pathname = usePathname();
 const {t}=useI18n();
 if (["/support", "/docs-embed", "/p/", "/login", "/setup-2fa", "/change-password"].some(path=>pathname.startsWith(path))) return null;
 return <div className={styles.launcherArea}><a className={styles.launcher} href={SUPPORT_CHAT_URL} target="_blank" rel="noopener noreferrer" aria-label={t("เปิดศูนย์ช่วยเหลือในแท็บใหม่")}><MessageCircle size={21}/><span>{t("ศูนย์ช่วยเหลือ")}</span><ExternalLink size={15}/></a></div>;
}
