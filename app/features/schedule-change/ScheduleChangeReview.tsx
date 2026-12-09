"use client";
import {useState} from "react";
import useSWR, {mutate} from "swr";
import {api,apiUrl,errMessage} from "../../lib/api";
import {useI18n} from "../../lib/i18n/client";
import {Alert,Button,ConfirmDialog,TextArea,FieldGroup} from "../../components/ui";
import type {Block} from "../../components/ScheduleGrid";
import type {ScheduleChange} from "./types";
const days=["อาทิตย์","จันทร์","อังคาร","พุธ","พฤหัสบดี","ศุกร์","เสาร์"];
const statuses={pending:"รอเจ้าหน้าที่ตรวจสอบ",approved:"อนุมัติและแก้ไขแล้ว",rejected:"ปฏิเสธคำร้อง",cancelled:"ถอนคำร้องแล้ว"};
export default function ScheduleChangeReview({ticketId,desk}:{ticketId:string;desk:boolean}){
 const {t}=useI18n();const key=`/support/tickets/${ticketId}/schedule-change`;
 const {data:r,error:loadError,mutate:refresh}=useSWR<ScheduleChange|null>(key,{refreshInterval:5000});
 const [reason,setReason]=useState("");const [confirm,setConfirm]=useState<"approved"|"rejected"|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 async function decide(){if(!confirm)return;setBusy(true);setError("");try{await api.post(`${key}/decision`,{decision:confirm,reason:reason.trim()});await refresh();await mutate(k=>Array.isArray(k)&&String(k[0]).startsWith("support"));setConfirm(null);}catch(e){setError(errMessage(e));}finally{setBusy(false);}}
 if(loadError)return <Alert status="danger" title={t("โหลดรายละเอียดคำร้องไม่สำเร็จ")} description={errMessage(loadError)}/>;
 if(!r)return null;
 function scheduleText(b:Block){return `${t(days[b.day_of_week])} ${b.start_time.slice(0,5)}–${b.end_time.slice(0,5)} · ${t("กลุ่มเรียน")} ${b.sec_no||"–"}`;}
 return <section className="mb-4 space-y-3 rounded-lg border border-border bg-surface p-4" aria-label={t("ตรวจคำร้องแก้ไขตารางเรียน")}>
  <div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">{t("คำร้องแก้ไขตารางเรียน")} · {r.course_code}</h2><span className="text-sm text-muted">{t(statuses[r.status])}</span></div>
  <p className="whitespace-pre-wrap break-words text-sm"><strong>{t("เหตุผล")}: </strong>{r.reason}</p>
  <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="hidden sm:table-header-group"><tr className="border-b border-border"><th className="p-2">{t("คาบเรียน")}</th><th className="p-2">{t("ข้อมูลเดิม")}</th><th className="p-2">{t("ข้อมูลที่ขอแก้ไข")}</th></tr></thead><tbody>{r.original_blocks.map(b=><tr key={b.id} className="block border-b border-border sm:table-row"><td className="block p-2 sm:table-cell">{t(b.kind==="lab"?"ปฏิบัติการ":"บรรยาย")}</td><td className="block p-2 sm:table-cell"><span className="font-medium sm:hidden">{t("ข้อมูลเดิม")}: </span>{scheduleText(b)}</td><td className="block p-2 sm:table-cell"><span className="font-medium sm:hidden">{t("ข้อมูลที่ขอแก้ไข")}: </span>{r.action==="delete"?t("ขอลบคาบนี้"):scheduleText(r.proposed_blocks.find(p=>p.id===b.id)??b)}</td></tr>)}</tbody></table></div>
  <a href={apiUrl(`/support/attachments/${r.evidence_id}`)} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-medium text-brand underline">{t("เปิดหลักฐาน PDF ตารางเรียนจาก REG")}</a>
  {r.decision_reason&&<p className="whitespace-pre-wrap break-words text-sm">{t("เหตุผลที่พิจารณา")}: {r.decision_reason}</p>}
  {r.status==="pending"&&<>
   {r.change_lock_reason&&<Alert status="warning" title={t("ไม่สามารถยืนยันแก้ไขข้อมูลได้")} description={r.change_lock_reason}/>}
   {desk?<>
    <p className="text-sm text-muted">{t("ตรวจ PDF จาก REG ก่อนยืนยัน ระบบจะพิจารณาสิทธิ์ TA ใหม่ทุกวิชาและตีกลับเวลาที่ผิดเงื่อนไข หากส่งออกเอกสารเบิกจ่ายแล้ว จะแจ้งเจ้าหน้าที่ตรวจสอบเอกสารเดิม")}</p>
    <FieldGroup label={t("เหตุผลการพิจารณา (ต้องระบุเมื่อปฏิเสธ)")}><TextArea aria-label={t("เหตุผลการพิจารณา (ต้องระบุเมื่อปฏิเสธ)")} value={reason} maxLength={2000} disabled={busy} onChange={e=>setReason(e.target.value)}/></FieldGroup>
    <div className="flex flex-wrap gap-2"><Button variant="primary" disabled={busy||!!r.change_lock_reason} onClick={()=>{setError("");setConfirm("approved");}}>{t("ยืนยันแก้ไขข้อมูลตามคำร้อง")}</Button><Button variant="secondary" disabled={busy||!reason.trim()} onClick={()=>{setError("");setConfirm("rejected");}}>{t("ปฏิเสธคำร้อง")}</Button></div>
   </>:<p className="text-sm text-muted">{t("คำร้องอยู่ระหว่างตรวจสอบ ตารางเรียนจะเปลี่ยนเมื่อเจ้าหน้าที่กดยืนยันเท่านั้น")}</p>}
  </>}
  <ConfirmDialog open={!!confirm} onClose={()=>{if(!busy)setConfirm(null);}} title={t(confirm==="rejected"?"ปฏิเสธคำร้อง":"ยืนยันแก้ไขตารางเรียน")} message={<div className="space-y-2"><p>{t(confirm==="rejected"?"คำร้องจะถูกปฏิเสธพร้อมส่งเหตุผลให้ TA โดยไม่เปลี่ยนตารางเรียน":"ยืนยันว่าตรวจหลักฐาน REG แล้ว ให้ระบบเปลี่ยนตารางเรียน ตรวจสิทธิ์ทุกวิชา และตีกลับบันทึกเวลาที่ผิดเงื่อนไขตามคำร้องนี้")}</p>{error&&<p role="alert" className="text-danger-soft-foreground">{error}</p>}</div>} confirmLabel={t("ยืนยัน")} onConfirm={decide} isPending={busy}/>
 </section>;
}
