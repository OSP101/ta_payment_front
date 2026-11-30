"use client";
import Link from "next/link";
import { BookOpen, MessageCircle, Search, ChartNoAxesCombined, GraduationCap } from "lucide-react";
import { useI18n } from "../../lib/i18n/client";
import { defaultAudience } from "../../lib/docs/audience";
import { useSupport } from "./SupportProvider";
import application from "./manifest.json";
import styles from "./support.module.css";
export default function SupportHeader(){
 const {t}=useI18n();const {me,meta}=useSupport();
 return <header className={styles.pageHeader}><div className={styles.identity}><MessageCircle size={24} aria-hidden/><h1>{t("ศูนย์ช่วยเหลือ")}</h1><span className={styles.appVersion}>v.{application.version}</span></div><div className={styles.headerControls}><Link href="/support/guides" className={styles.secondary} aria-label={t("ไกด์การใช้งาน")}><GraduationCap size={18}/><span className={styles.headerActionLabel}>{t("ไกด์การใช้งาน")}</span></Link>{meta?.desk&&<Link href="/support/operations" className={styles.secondary} aria-label={t("ภาพรวมศูนย์ช่วยเหลือ")}><ChartNoAxesCombined size={18}/><span className={styles.headerActionLabel}>{t("ภาพรวมศูนย์ช่วยเหลือ")}</span></Link>}<Link href="/support/knowledge" className={styles.secondary} aria-label={t("ค้นหาวิธีแก้ปัญหา")}><Search size={18}/><span className={styles.headerActionLabel}>{t("ค้นหาวิธีแก้ปัญหา")}</span></Link><Link href={`/docs/${defaultAudience(me)}`} target="_blank" rel="noopener noreferrer" className={styles.secondary} aria-label={t("คู่มือการใช้งาน")}><BookOpen size={17}/><span className={styles.headerActionLabel}>{t("คู่มือการใช้งาน")}</span></Link></div></header>;
}
