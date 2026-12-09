"use client";
import { useEffect, useRef, useState } from "react";
import useSWR, { mutate } from "swr";
import Link from "next/link";
import { FileText, Plus } from "lucide-react";
import { api, errMessage } from "../../lib/api";
import { notify } from "../../lib/notify";
import { useI18n } from "../../lib/i18n/client";
import { Alert, Button, FieldGroup, Modal, Select, TextArea, TextInput, ConfirmDialog } from "../../components/ui";
import type { Block } from "../../components/ScheduleGrid";
import type { ChangeAccess, ScheduleChange } from "./types";
const days = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const labels = {pending:"รอเจ้าหน้าที่ตรวจสอบ",approved:"อนุมัติและแก้ไขแล้ว",rejected:"ปฏิเสธคำร้อง",cancelled:"ถอนคำร้องแล้ว"};
export default function ScheduleChangeRequests({ termId, blocks, access }: { termId:string; blocks:Block[]; access:ChangeAccess }) {
 const {t}=useI18n(); const key=termId?`/support/schedule-change-requests?term_id=${termId}`:null;
 const {data:history,mutate:refresh}=useSWR<ScheduleChange[]>(key,{refreshInterval:10000});
 const applied=useRef<string|null>(null);
 useEffect(()=>{
  if(!history)return;
  const signature=history.filter(r=>r.status==="approved").map(r=>r.id).sort().join(",");
  if(signature!==applied.current){applied.current=signature;if(signature){void mutate(`/me/schedule?term_id=${termId}`);void mutate(k=>typeof k==="string"&&(k.startsWith("/me/assignments")||k.includes("budget")));}}
 },[history,termId]);
 const [open,setOpen]=useState(false);const [withdraw,setWithdraw]=useState<ScheduleChange|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);
 const codes=[...new Set(blocks.map(b=>b.course_code).filter(Boolean))];
 const canCancel=access.can_cancel_change??access.can_request_change;
 async function cancel(){if(!withdraw)return;setBusy(true);setError(null);try{await api.post(`/support/tickets/${withdraw.ticket_id}/schedule-change/decision`,{decision:"cancelled",reason:""});await refresh();setWithdraw(null);notify.success(t("ถอนคำร้องแล้ว"));}catch(e){setError(errMessage(e));}finally{setBusy(false);}}
 return <section className="mb-4 space-y-3" aria-label={t("คำร้องแก้ไขตารางเรียน")}>
  {access.appointment_issued ? <>
   <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><h2 className="font-semibold">{t("คำร้องแก้ไขตารางเรียน")}</h2><p className="text-sm text-muted">{t("หลังออกใบแต่งตั้ง ให้ยื่นคำร้องพร้อม PDF ตารางเรียนจาก REG เจ้าหน้าที่จะตรวจสอบก่อนแก้ไขหรือลบวิชา")}</p></div>
    <Button variant="secondary" disabled={!access.can_request_change||!codes.length} onClick={()=>setOpen(true)}><Plus size={16}/>{t("ยื่นคำร้องแก้ไขตารางเรียน")}</Button>
   </div>
   {access.can_request_change&&!canCancel&&<p className="text-sm text-muted">{t("มีการส่งเวลาแล้ว ยื่นคำร้องให้เจ้าหน้าที่ตรวจย้อนหลังได้ แต่ถอนคำร้องเองไม่ได้ ระบบจะตรวจสิทธิ์ TA ทุกวิชาและตีกลับเฉพาะเวลาที่ผิดเงื่อนไข")}</p>}
   {access.change_lock_reason&&<Alert status="warning" title={t("ยื่นคำร้องหรือถอนคำร้องไม่ได้")} description={access.change_lock_reason}/>}
   {!codes.length&&access.can_request_change&&<p className="text-sm text-muted">{t("ไม่มีรหัสวิชาในตารางเรียนปัจจุบันให้ยื่นคำร้อง กรุณาติดต่อเจ้าหน้าที่ผ่านศูนย์ช่วยเหลือ")}</p>}
  </>:<p className="text-sm text-muted">{access.change_lock_reason||t("หากยังไม่ออกใบแต่งตั้งและต้องการแก้ข้อมูลที่ล็อกไว้ ให้ติดต่อเจ้าหน้าที่ผ่านช่องทางปกติเพื่อรีเซ็ตข้อมูล")}</p>}
  {!!history?.length&&<ul className="divide-y divide-border rounded-lg border border-border">{history.map(r=><li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-3"><div className="min-w-0"><Link className="font-medium text-brand underline" href={`/support/tickets/${r.ticket_id}`}>{r.course_code} · {t(r.action==="delete"?"ขอลบวิชา":"ขอแก้ไขวันเวลาเรียน")}</Link><p className="text-sm text-muted">{t(labels[r.status])}</p>{r.decision_reason&&<p className="break-words text-sm">{r.decision_reason}</p>}</div>{r.status==="pending"&&<Button size="sm" variant="ghost" disabled={!canCancel} onClick={()=>{setError(null);setWithdraw(r);}}>{t("ถอนคำร้อง")}</Button>}</li>)}</ul>}
  {open&&<RequestForm termId={termId} blocks={blocks} pendingCodes={(history??[]).filter(r=>r.status==="pending").map(r=>r.course_code)} onClose={()=>setOpen(false)} onSaved={async()=>{setOpen(false);await refresh();}}/>}
  <ConfirmDialog open={!!withdraw} onClose={()=>{if(!busy)setWithdraw(null);}} title={t("ถอนคำร้องแก้ไขตารางเรียน")} message={<div>{t("ถอนคำร้องนี้โดยยังไม่เปลี่ยนตารางเรียนหรือไม่?")}{error&&<p role="alert" className="text-danger-soft-foreground">{error}</p>}</div>} confirmLabel={t("ถอนคำร้อง")} isPending={busy} onConfirm={cancel}/>
 </section>;
}
function RequestForm({termId,blocks,pendingCodes,onClose,onSaved}:{termId:string;blocks:Block[];pendingCodes:string[];onClose:()=>void;onSaved:()=>Promise<void>}){
 const {t}=useI18n();const codes=[...new Set(blocks.map(b=>b.course_code).filter(Boolean))];
 const [code,setCode]=useState("");const [action,setAction]=useState<"edit"|"delete">("edit");const [proposed,setProposed]=useState<Block[]>([]);const [reason,setReason]=useState("");const [file,setFile]=useState<File|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [progress,setProgress]=useState("");const client=useRef("");
 function changed(){client.current="";setError("");}
 function choose(value:string){changed();setCode(value);setProposed(blocks.filter(b=>b.course_code===value).map(b=>({...b})));}
 function patch(i:number,p:Partial<Block>){changed();setProposed(rows=>rows.map((b,j)=>j===i?{...b,...p}:b));}
 async function submit(){
  if(!code||!reason.trim()||!file){setError(t("กรุณาเลือกวิชา ระบุเหตุผล และแนบ PDF ตารางเรียนจาก REG"));return;}
  if(!file.name.toLowerCase().endsWith(".pdf")||file.size===0||file.size>10*1024*1024){setError(t("ต้องแนบไฟล์ PDF ขนาดไม่เกิน 10 MB"));return;}
  if(action==="edit"&&proposed.some(b=>!b.start_time||!b.end_time||b.start_time.slice(0,5)>=b.end_time.slice(0,5))){setError(t("กรุณาตรวจเวลาเริ่มและเวลาสิ้นสุดทุกคาบ"));return;}
  client.current ||= crypto.randomUUID();const form=new FormData();form.set("input",JSON.stringify({client_id:client.current,term_id:termId,course_code:code,action,reason:reason.trim(),proposed_blocks:action==="edit"?proposed:[]}));form.set("file",file);
  setBusy(true);setError("");try{await api.uploadWithProgress<ScheduleChange>("/support/schedule-change-requests",form,p=>setProgress(p.phase==="processing"?t("กำลังตรวจไฟล์และบันทึกคำร้อง…"):t("กำลังอัปโหลดหลักฐาน…")));await mutate(key=>typeof key==="string"&&key.startsWith("/support"));notify.success(t("ส่งคำร้องไปยังศูนย์ช่วยเหลือแล้ว"));await onSaved();}catch(e){setError(errMessage(e));}finally{setBusy(false);}
 }
 return <Modal open onClose={busy?()=>{}:onClose} size="lg" title={t("ยื่นคำร้องแก้ไขตารางเรียน")} footer={<><Button variant="ghost" disabled={busy} onClick={onClose}>{t("ยกเลิก")}</Button><Button variant="primary" isPending={busy} disabled={busy||pendingCodes.includes(code)} onClick={submit}>{t("ส่งคำร้องให้เจ้าหน้าที่ตรวจสอบ")}</Button></>}>
  <div className="space-y-4">
   <p className="text-sm text-muted">{t("เลือกได้เฉพาะวิชาที่อยู่ในตารางเรียนปัจจุบัน การยื่นคำร้องยังไม่เปลี่ยนข้อมูล เจ้าหน้าที่ต้องตรวจหลักฐานและกดยืนยันก่อน")}</p>
   <FieldGroup label={t("รหัสวิชาที่ต้องการแก้ไข")}><Select aria-label={t("รหัสวิชาที่ต้องการแก้ไข")} value={code} disabled={busy} onChange={e=>choose(e.target.value)}><option value="">{t("เลือกรหัสวิชา")}</option>{codes.map(c=><option key={c} value={c} disabled={pendingCodes.includes(c)}>{c}{pendingCodes.includes(c)?` · ${t("มีคำร้องรอพิจารณา")}`:""}</option>)}</Select></FieldGroup>
   <FieldGroup label={t("สิ่งที่ต้องการให้เจ้าหน้าที่ดำเนินการ")}><Select aria-label={t("สิ่งที่ต้องการให้เจ้าหน้าที่ดำเนินการ")} value={action} disabled={busy} onChange={e=>{changed();setAction(e.target.value as "edit"|"delete");}}><option value="edit">{t("แก้ไขวันเวลาและกลุ่มเรียน")}</option><option value="delete">{t("ลบวิชานี้ออกจากตารางเรียน")}</option></Select></FieldGroup>
   {code&&action==="delete"&&<Alert status="warning" title={t("ขอลบทุกคาบของวิชานี้")} description={t("เมื่อเจ้าหน้าที่อนุมัติ ระบบจะลบคาบบรรยายและปฏิบัติการของรหัสวิชาที่เลือกออกจากตารางเรียน")}/>}
   {code&&action==="edit"&&proposed.map((b,i)=><fieldset key={b.id} disabled={busy} className="space-y-2 border-t border-border pt-3"><legend className="font-medium">{b.course_code} · {t(b.kind==="lab"?"ปฏิบัติการ":"บรรยาย")}</legend><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><FieldGroup label={t("วันเรียนที่ขอแก้ไข")}><Select aria-label={t("วันเรียนที่ขอแก้ไข")} value={b.day_of_week} disabled={busy} onChange={e=>patch(i,{day_of_week:Number(e.target.value)})}>{days.map((d,j)=><option key={j} value={j}>{t(d)}</option>)}</Select></FieldGroup><FieldGroup label={t("กลุ่มเรียน")}><TextInput aria-label={t("กลุ่มเรียน")} value={b.sec_no} maxLength={8} onChange={e=>patch(i,{sec_no:e.target.value.replace(/\D/g,"")})}/></FieldGroup></div><div className="grid grid-cols-2 gap-3"><FieldGroup label={t("เวลาเริ่ม")}><TextInput aria-label={t("เวลาเริ่ม")} type="time" value={b.start_time.slice(0,5)} onChange={e=>patch(i,{start_time:e.target.value})}/></FieldGroup><FieldGroup label={t("เวลาสิ้นสุด")}><TextInput aria-label={t("เวลาสิ้นสุด")} type="time" value={b.end_time.slice(0,5)} onChange={e=>patch(i,{end_time:e.target.value})}/></FieldGroup></div></fieldset>)}
   <FieldGroup label={t("เหตุผลที่ขอแก้ไข")}><TextArea aria-label={t("เหตุผลที่ขอแก้ไข")} value={reason} maxLength={2000} rows={3} disabled={busy} onChange={e=>{changed();setReason(e.target.value);}}/></FieldGroup>
   <FieldGroup label={t("หลักฐาน PDF ตารางเรียนจากระบบ REG")}><input type="file" aria-label={t("หลักฐาน PDF ตารางเรียนจากระบบ REG")} accept="application/pdf,.pdf" disabled={busy} onChange={e=>{changed();setFile(e.target.files?.[0]??null);}} className="w-full min-w-0 text-sm"/><p className="mt-1 text-sm text-muted">{t("แนบตารางเรียนฉบับปัจจุบันจาก REG เป็น PDF ขนาดไม่เกิน 10 MB เจ้าหน้าที่จะตรวจความถูกต้องก่อนอนุมัติ")}</p></FieldGroup>
   {busy&&<p role="status" className="text-sm text-muted"><FileText className="mr-1 inline" size={16}/>{progress}</p>}
   {error&&<Alert status="danger" title={t("ส่งคำร้องไม่สำเร็จ")} description={error}/>}
  </div>
 </Modal>;
}
