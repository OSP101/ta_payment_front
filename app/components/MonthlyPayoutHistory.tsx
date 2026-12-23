"use client";
import { useState } from "react";
import useSWR from "swr";
import { Download, History } from "lucide-react";
import { apiFetch, apiUrl, errMessage } from "../lib/api";
import { notify } from "../lib/notify";
import { Button } from "./ui";
import { useI18n } from "../lib/i18n/client";
import { filenameFromCD } from "./ExportPreviewBody";
import { exportFormatQuery, type ExportFormat } from "./ExportFormatPicker";

interface Batch { id:string; version:number; file_name:string; course_count:number; total_baht:number; generated_by_name:string; generated_at:string; downloadable:boolean }
interface Event { id:number; at:string; actor_name:string; action:string; version:number; formats:string }
interface HistoryData { batches:Batch[]; events:Event[]; has_more:boolean }
export default function MonthlyPayoutHistory({termId,month,formats,issuing}:{termId:string;month:string;formats:ExportFormat[];issuing:boolean}) {
 const {t,intl}=useI18n();const [offset,setOffset]=useState(0);const [downloading,setDownloading]=useState<string|null>(null);
 const {data,error,mutate}=useSWR<HistoryData>(`/exports/terms/${termId}/monthly-payout/history?months=${month}&offset=${offset}`,{onError:()=>{},shouldRetryOnError:false});
 const date=(v:string)=>new Date(v).toLocaleString(intl,{year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",timeZone:"Asia/Bangkok"});
 const action=(v:string)=>v==="export.month"?t("ออกชุดเบิกประจำเดือน"):v==="export.month_revision"?t("ออกฉบับแก้ไขชุดเบิกประจำเดือน"):v==="export.month_reprint"?t("ดาวน์โหลดชุดเบิกประจำเดือนซ้ำ"):v;
 async function download(batch:Batch){if(!formats.length)return;setDownloading(batch.id);try{
  const res=await apiFetch(apiUrl(`/exports/monthly-payout/${batch.id}/download?${exportFormatQuery(formats)}`),{method:"POST",credentials:"include"});
  if(!res.ok){const body=await res.json().catch(()=>null);throw new Error(body?.error??t("ดาวน์โหลดไม่สำเร็จ"));}
  const blob=await res.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=filenameFromCD(res.headers.get("Content-Disposition"))??batch.file_name;a.click();URL.revokeObjectURL(url);await mutate();
 }catch(e){notify.error(errMessage(e));}finally{setDownloading(null)}}
 return <section className="space-y-3 border-t border-border pt-4" aria-label={t("ประวัติชุดเบิกของเดือนที่เลือก")}>
  <h3 className="flex items-center gap-2 text-sm font-semibold"><History size={16}/>{t("ประวัติชุดเบิกของเดือนที่เลือก")}</h3>
  {error?<div role="alert" className="flex flex-wrap items-center gap-2 text-sm"><span>{t("โหลดประวัติไม่สำเร็จ")}</span><Button size="sm" variant="secondary" onClick={()=>void mutate().catch(()=>undefined)}>{t("ลองใหม่")}</Button></div>:!data?<p role="status" className="text-sm text-muted">{t("กำลังโหลดประวัติ…")}</p>:<>
   <p className="text-xs text-muted">{t("ดาวน์โหลดแต่ละฉบับจากข้อมูลที่ออกเอกสารไว้ โดยไม่เปลี่ยนยอดหรือล็อกเดือนอื่น")}</p>
   <ul className="space-y-2">{data.batches.map(b=><li key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
    <div className="min-w-0 text-sm"><p className="font-medium">{t("ฉบับที่ {version}",{version:b.version})} · {b.total_baht.toLocaleString(intl,{minimumFractionDigits:2,maximumFractionDigits:2})} {t("บาท")}</p><p className="break-words text-xs text-muted">{b.generated_by_name} · <time dateTime={b.generated_at}>{date(b.generated_at)}</time> {t("(เวลาไทย)")}</p></div>
    <Button size="sm" variant="secondary" disabled={issuing||!!downloading||!formats.length||!b.downloadable} onClick={()=>void download(b)} aria-label={t("ดาวน์โหลดฉบับที่ {version}",{version:b.version})}><Download size={14}/>{downloading===b.id?t("กำลังดาวน์โหลด…"):t("ดาวน์โหลด")}</Button>
   </li>)}</ul>
   {!data.batches.length&&!data.events.length&&<p className="text-sm text-muted">{offset===0?t("เดือนนี้ยังไม่มีประวัติการส่งออก"):t("ไม่มีเอกสารในหน้าประวัตินี้")}</p>}
   {!!data.events.length&&<ol className="space-y-3" aria-label={t("กิจกรรมการส่งออก")}>
    {data.events.map(e=><li key={e.id} className="break-words text-sm"><p><span className="font-medium">{e.actor_name}</span> — {action(e.action)}{e.version>0&&<> · {t("ฉบับที่ {version}",{version:e.version})}</>}{e.formats?` (${e.formats})`:""}</p><time className="text-xs text-muted" dateTime={e.at}>{date(e.at)} {t("(เวลาไทย)")}</time></li>)}
   </ol>}
   {(offset>0||data.has_more)&&<div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="secondary" disabled={!offset||!!downloading} onClick={()=>setOffset(Math.max(0,offset-50))}>{t("ก่อนหน้า")}</Button><span className="text-xs text-muted">{t("หน้าประวัติ {page}",{page:offset/50+1})}</span><Button size="sm" variant="secondary" disabled={!data.has_more||!!downloading} onClick={()=>setOffset(offset+50)}>{t("ถัดไป")}</Button></div>}
  </>}
 </section>;
}
