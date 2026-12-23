"use client";
import ExportFormatPicker, { exportFormatQuery, type ExportFormat } from "./ExportFormatPicker";
import MonthlyPayoutHistory from "./MonthlyPayoutHistory";
import { useState } from "react";
import Link from "next/link";
import useSWR, { mutate } from "swr";
import { filenameFromCD } from "./ExportPreviewBody";
import { Download, CalendarRange } from "lucide-react";
import { apiFetch, apiUrl, errMessage } from "../lib/api";
import { notify } from "../lib/notify";
import { Panel, Button, Chip, EmptyState } from "./ui";
import { useI18n } from "../lib/i18n/client";
import type { TermProgressOverview } from "./DocumentProgressBoard";

interface Blocker {kind:string;course_code?:string;ta_name:string;issue?:string;months?:string[];rows?:number}
interface Readiness {year_month:string;ready:boolean;period_closed:boolean;reprint:boolean;legacy:boolean;course_count:number;blockers:Blocker[]}
export function MonthlyPayoutPanel({termId}:{termId:string}) {return <MonthlyPayoutContent key={termId} termId={termId}/>}
function MonthlyPayoutContent({termId}:{termId:string}) {
 const {t}=useI18n();const key=`/document-progress?term_id=${termId}`;
 const {data,error}=useSWR<TermProgressOverview>(key);
 const [picked,setPicked]=useState<number|null>(null),[busy,setBusy]=useState(false),[formats,setFormats]=useState<ExportFormat[]>(["xlsx"]);
 const months=(data?.rounds??[]).filter(r=>r.year_month);
 const current=months.find(r=>r.round===picked)??months.find(r=>r.period_closed&&!r.all_exported)??months[0];
 const {data:preview,error:previewError,mutate:refreshPreview}=useSWR<Readiness>(current?.year_month?`/exports/terms/${termId}/monthly-payout/preview?months=${current.year_month}`:null,{onError:()=>{},shouldRetryOnError:false});
 const scoped=preview?.year_month===current?.year_month?preview:undefined;
 const ready=!!scoped?.ready&&!previewError;
 const revising=(current?.issued_version??0)>0&&!scoped?.reprint;
 const reason=(b:Blocker)=>b.kind==="waiting_ta"?t("ยังไม่ส่งบันทึกเวลา"):b.kind==="waiting_lecturer"?t("รออาจารย์อนุมัติ"):b.kind==="not_appointed"?t("ยังไม่อยู่ในคำสั่งแต่งตั้ง"):b.kind==="class_clash"?t("เวลาปฏิบัติงานตรงกับตารางเรียน"):b.kind==="profile"||b.kind==="student_count"?b.issue:t("ยังไม่ได้ตรวจสอบเบิกจ่าย");
 async function download(){
  if(!current?.year_month||!formats.length||!ready)return;
  setPicked(current.round);setBusy(true);
  try{
   const response=await apiFetch(apiUrl(`/exports/terms/${termId}/monthly-payout.zip?months=${current.year_month}&${exportFormatQuery(formats)}`),{method:"POST",credentials:"include"});
   if(!response.ok){const result=await response.json().catch(()=>null);throw new Error(result?.error??result?.message??t("ออกชุดเบิกไม่สำเร็จ"));}
   const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=filenameFromCD(response.headers.get("Content-Disposition"))??`TA-payout-${current.year_month}.zip`;a.click();URL.revokeObjectURL(url);
   await mutate(key);await refreshPreview();void mutate(k=>typeof k==="string"&&(k.includes("/exports/")||k.includes("/submission-periods/")));
   notify.success(t("ดาวน์โหลดชุดเบิกประจำเดือนแล้ว"));
  }catch(e){notify.error(errMessage(e));void refreshPreview().catch(()=>undefined);}finally{setBusy(false)}
 }
 return <Panel title={t("ชุดเบิกประจำเดือน")} description={t("เลือกเดือนที่ตรวจครบเพื่อออกเอกสารได้ โดยไม่ต้องรอตรวจเดือนอื่น") }>
  {error?<p role="alert" className="text-danger-soft-foreground">{errMessage(error)}</p>:!data?<p role="status">{t("กำลังโหลดข้อมูล…")}</p>:!current?<EmptyState title={t("ยังไม่มีเดือนสำหรับชุดเบิกใหม่")} description={t("ตั้งรอบส่งเวลารายเดือนก่อน เอกสารที่เคยออกแล้วให้ดำเนินการผ่านประวัติเดิม")} />:<div className="space-y-4">
   <div className="flex flex-wrap gap-2" role="group" aria-label={t("เลือกเดือนที่จะเบิก")}>{months.map(m=><Button key={m.round} size="sm" disabled={busy} aria-pressed={m.round===current.round} variant={m.round===current.round?"primary":"secondary"} onClick={()=>setPicked(m.round)}><CalendarRange size={14}/>{m.round_label}</Button>)}</div>
   <div className="flex flex-wrap items-center gap-3"><strong>{current.round_label}</strong><Chip tone={scoped?.reprint?"success":"warn"}>{scoped?.reprint?t("ออกชุดเบิกแล้ว"):current.period_closed?t("ปิดรับเวลาแล้ว"):t("ยังอยู่ในกรอบส่งเวลา")}</Chip><span className="text-sm text-muted">{t("ส่งออกแล้ว {done} / {total} วิชา",{done:current.exported_courses,total:current.total_courses})}</span></div>
   {previewError?<div role="alert" className="flex flex-wrap items-center gap-2 text-sm"><span>{t("ตรวจความพร้อมของเดือนนี้ไม่สำเร็จ")}</span><Button size="sm" variant="secondary" onClick={()=>void refreshPreview().catch(()=>undefined)}>{t("ลองใหม่")}</Button></div>:!scoped?<p role="status" className="text-sm text-muted">{t("กำลังตรวจความพร้อมของเดือนที่เลือก…")}</p>:!ready?<div role="status" className="space-y-2 rounded-lg border border-border bg-surface-secondary p-3 text-sm">
    {!scoped.period_closed&&<p>{t("ยังไม่สิ้นสุดกรอบส่งเวลาของเดือนที่เลือก")}</p>}
    {scoped.course_count===0&&!scoped.blockers.length&&<p>{t("เดือนนี้ไม่มีรายการเบิกจ่าย")}</p>}
    {!!scoped.blockers.length&&<><p className="font-medium">{t("รายการที่ต้องตรวจให้ครบเฉพาะเดือนนี้")}</p><ul className="list-disc space-y-1 pl-5">{scoped.blockers.map((b,i)=><li key={i}>{b.course_code?`${b.course_code} · `:""}{b.ta_name?`${b.ta_name} · `:""}{reason(b)}</li>)}</ul></>}
   </div>:<p role="status" className="text-sm text-success-soft-foreground">{scoped.reprint?t("ดาวน์โหลดเอกสารฉบับเดิมของเดือนนี้ได้"):t("เดือนนี้พร้อมส่งออก โดยไม่ต้องรอเดือนอื่น")}</p>}
   <p className="text-xs text-muted">{t("รายชั่วโมงใช้เวลาที่ผ่านอนุมัติ ส่วนบัณฑิตศึกษาภาคพิเศษแบบเหมาจ่ายเบิกได้แม้ไม่มีบันทึกเวลา ระบบตรวจทุกวิชาอีกครั้งก่อนออกชุดรวม")}</p>
   {revising&&<p className="text-sm text-warning-soft-foreground">{t("เดือนนี้เคยออกเอกสารแล้ว การส่งออกใหม่จะเป็นฉบับแก้ไขและต้องลงนามใหม่")}</p>}
   <ExportFormatPicker value={formats} onChange={setFormats} disabled={busy}/>
   <div className="flex flex-wrap items-center gap-3"><Button variant="primary" isPending={busy} disabled={!formats.length||busy||!ready} onClick={download}><Download size={16}/>{scoped?.reprint?t("ดาวน์โหลดชุดเดิม"):revising?t("ออกฉบับแก้ไขของเดือน"):t("ออกชุดเบิกรวมของเดือน")}</Button><Link href="/staff/progress" className="text-sm text-brand underline">{t("อัปเดตความคืบหน้าเอกสาร")}</Link></div>
   <MonthlyPayoutHistory key={`${termId}/${current.year_month}`} termId={termId} month={current.year_month!} formats={formats} issuing={busy}/>
  </div>}
 </Panel>;
}
