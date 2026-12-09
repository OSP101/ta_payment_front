"use client";
import { FileWarning, Code2 } from "lucide-react";
import { useI18n } from "../../lib/i18n/client";
import { parseProblemReport } from "./problemReportView";
import styles from "./support.module.css";

export default function ProblemReportMessage({ body, developer, fallback }: { body: string; developer: boolean; fallback: React.ReactNode }) {
 const { t } = useI18n();
 const parsed = parseProblemReport(body);
 if (!parsed) return <>{fallback}</>;
 const { description, report } = parsed;
 return <div className={styles.problemReport}>
  <h3><FileWarning size={17} aria-hidden />{t("รายงานปัญหาการใช้งาน")}</h3>
  <div className={styles.reportDescription}>
   <span>{t("ผู้ใช้แจ้ง")}</span>
   <p>{description || report.message}</p>
  </div>
  {description && description !== report.message && <div className={styles.reportSystemMessage}>
   <span>{t("ข้อความแจ้งเตือนจากระบบ")}</span><p>{report.message}</p>
  </div>}
  {developer && <details className={styles.reportTechnical} open>
   <summary><Code2 size={16} aria-hidden />{t("ข้อมูลทางเทคนิค")}</summary>
   <dl><div><dt>{t("หน้าที่พบปัญหา")}</dt><dd>{report.page}</dd></div><div><dt>{t("รุ่นของระบบ")}</dt><dd>{report.release}</dd></div></dl>
   <pre tabIndex={0} aria-label={t("ข้อมูลรายงานแบบ JSON")}><code>{JSON.stringify(report, null, 2)}</code></pre>
  </details>}
 </div>;
}
