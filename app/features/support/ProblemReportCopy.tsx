"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { maskDigits } from "../../lib/errorReporting";
import { useI18n } from "../../lib/i18n/client";
import type { Message } from "./types";
import styles from "./support.module.css";

function isProblemReport(body: string): boolean {
 const start = body.lastIndexOf("\n\n{");
 const payload = start >= 0 ? body.slice(start + 2) : body.trim();
 if (!payload.startsWith("{")) return false;
 try {
  const report = JSON.parse(payload);
  return typeof report.message === "string" && typeof report.page === "string" &&
   typeof report.at === "string" && typeof report.release === "string" && Array.isArray(report.history);
 } catch { return false; }
}

/** Copy only the selected report, never the requester's identity or other chat messages. */
export default function ProblemReportCopy({ message, enabled }: { message: Message; enabled: boolean }) {
 const { t } = useI18n();
 const [copied, setCopied] = useState(false);
 const [failed, setFailed] = useState(false);
 if (!enabled || message.deleted_at || !isProblemReport(message.body)) return null;
 const text = maskDigits([
  t("รายละเอียดปัญหา"),
  t("รหัสเรื่อง: {id}", { id: message.ticket_id }),
  t("รหัสข้อความ: {id}", { id: message.id }),
  t("เวลาที่ส่งรายงาน: {at}", { at: message.created_at }),
  "", message.body,
 ].join("\n"));
 async function copy() {
  try {
   await navigator.clipboard.writeText(text);
   setCopied(true); setFailed(false);
  } catch { setCopied(false); setFailed(true); }
 }
 return <div className={styles.reportCopy}>
  <button type="button" className={styles.secondary} onClick={() => void copy()}>
   {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
   {t("คัดลอกรายละเอียดปัญหา")}
  </button>
  {copied && <span role="status">{t("คัดลอกแล้ว")}</span>}
  {failed && <><p role="alert">{t("คัดลอกไม่สำเร็จ เลือกข้อความด้านล่างเพื่อคัดลอกด้วยตนเอง")}</p>
   <textarea aria-label={t("รายละเอียดปัญหาสำหรับคัดลอก")} readOnly rows={5} value={text} onFocus={event => event.currentTarget.select()} />
  </>}
 </div>;
}
