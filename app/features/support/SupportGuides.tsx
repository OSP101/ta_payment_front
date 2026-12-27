"use client";
import { SUPPORT_CHAT_URL } from "../../lib/support-contact";
import Link from "next/link";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
import {useI18n} from "../../lib/i18n/client";
import {msg} from "../../lib/i18n/core";
import SupportHeader from "./SupportHeader";
import {useSupport} from "./SupportProvider";
import styles from "./support.module.css";
const guides:Record<string,{key:string;path:string;title:string;role:string}>={
 "ta-home":{key:"ta-home",path:"/ta",title:msg("หน้าหลักของ TA"),role:"ta"},
 "ta-documents":{key:"ta-documents",path:"/ta/documents",title:msg("เอกสารสำหรับการเบิกจ่าย"),role:"ta"},
 "ta-schedule":{key:"ta-schedule",path:"/ta/schedule",title:msg("ตารางเรียนของฉัน"),role:"ta"},
 "lecturer-home":{key:"lect-home",path:"/lecturer",title:msg("หน้าหลักของอาจารย์"),role:"lecturer"},
 "staff-review":{key:"review",path:"/staff/review",title:msg("ตรวจเอกสาร TA"),role:"staff"},
 "staff-approvals":{key:"approvals",path:"/staff/approvals",title:msg("ตรวจคำขอ TA"),role:"staff"},
 "staff-payouts":{key:"payouts",path:"/staff/payouts",title:msg("การเบิกจ่าย"),role:"staff"},
 "staff-teaching":{key:"teaching",path:"/staff/teaching",title:msg("รายวิชาที่เปิดสอน"),role:"staff"},
};
export default function SupportGuides({id}:{id?:string}){
 const {t}=useI18n();const s=useSupport();const router=useRouter();const allowed=(role:string)=>s.me.roles.includes(role as never)||(role==="staff"&&s.me.roles.includes("admin"));
 useEffect(()=>{const v=id?guides[id]:undefined;if(!v||!allowed(v.role))return;try{sessionStorage.setItem("support-requested-tour",JSON.stringify({key:v.key,path:v.path,expires:Date.now()+60000}));router.replace(v.path);}catch{/* A storage-blocked browser can use the ordinary page tour button. */}},[id,s.me.roles,router]);
 return <main className={styles.workspace}><SupportHeader/><section className={styles.operationsPage}><Link href={SUPPORT_CHAT_URL} target="_blank" rel="noopener noreferrer">{t("กลับไปแชต")}</Link><h2>{t("ไกด์การใช้งาน")}</h2><p>{t("เลือกหน้าที่ต้องการ ระบบจะเปิดไกด์ชี้ตำแหน่งโดยไม่เปลี่ยนข้อมูลของคุณ")}</p><ul className={styles.guideList}>{Object.entries(guides).filter(([,v])=>allowed(v.role)).map(([key,v])=><li key={key}><Link className={styles.secondary} href={`/support/guides/${key}`}>{t(v.title)}</Link><Link href={v.path}>{t("เปิดหน้าในระบบ")}</Link></li>)}</ul>{id&&<p role="status">{t("หากไกด์ไม่เริ่ม ให้กดสอนการใช้งานบนหน้าที่เปิด")}</p>}</section></main>;
}
