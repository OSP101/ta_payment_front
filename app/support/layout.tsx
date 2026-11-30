import { requireRole } from "../lib/session";
import { getT } from "../lib/i18n/server";
import SupportProvider from "../features/support/SupportProvider";
import application from "../features/support/manifest.json";
import styles from "../features/support/support.module.css";

export async function generateMetadata() {
 const {t}=await getT();
 return { title: { absolute: t("ศูนย์ช่วยเหลือ") + " v." + application.version } };
}

export default async function SupportLayout({ children }: { children: React.ReactNode }) {
 const me = await requireRole("ta", "lecturer", "staff", "admin");
 if (process.env.SUPPORT_ENABLED === "false") { const {t}=await getT(); return <main className={styles.workspace}><header className={styles.pageHeader}><div className={styles.identity}><h1>{t("ศูนย์ช่วยเหลือ")}</h1><span className={styles.appVersion}>v.{application.version}</span></div></header><p className={styles.empty}>{t("ศูนย์ช่วยเหลือยังไม่เปิดใช้งาน")}</p></main>; }
 return <SupportProvider key={me.id} me={me}>{children}</SupportProvider>;
}
