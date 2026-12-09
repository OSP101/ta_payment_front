"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import { CasePanel, IncidentBanner, categories, priorities, type CaseDetails } from "./SupportOperations";
import Link from "next/link";
import { ArrowLeft, BookOpen, CheckCheck, FileText, LoaderCircle, MessageCircle, Send, ShieldCheck, X, Search, SquarePen, Info, Reply, Smile, MoreHorizontal, Pencil, Trash2, Download, ZoomIn, ImagePlus, CircleCheck, MessagesSquare, Users, Code2 } from "lucide-react";
import { api, apiUrl, errMessage } from "../../lib/api";
import { useI18n } from "../../lib/i18n/client";
import { useSupport } from "./SupportProvider";
import type { Attachment, Draft, Message, MessagePage, PendingMessage, Ticket } from "./types";
import { statuses } from "./types";
import styles from "./support.module.css";
import ScheduleChangeReview from "../schedule-change/ScheduleChangeReview";
import SupportHeader from "./SupportHeader";
import ProblemReportCopy from "./ProblemReportCopy";
import ProblemReportMessage from "./ProblemReportMessage";
import { readablePreview } from "./problemReportView";
import SupportImageEditor from "./SupportImageEditor";
import VirtualMessages from "./VirtualMessages";
import { AdviceCard, AdvicePicker, KnowledgeSuggestions } from "./SupportKnowledge";
import { defaultAudience } from "../../lib/docs/audience";

export default function SupportWorkspace({ ticketId }: { ticketId?: string }) {
 const s = useSupport(); const { t } = useI18n();
 const [developerView,setDeveloperView]=useState(false);
 const viewKey=`support-reading-view:${s.me.id}:${apiUrl("")}`;
 useEffect(()=>{setDeveloperView(false);try{setDeveloperView(sessionStorage.getItem(viewKey)==="developer");}catch{/* The staff view remains available without storage. */}},[viewKey]);
 const changeView=(developer:boolean)=>{setDeveloperView(developer);try{sessionStorage.setItem(viewKey,developer?"developer":"staff");}catch{/* The choice still applies to this page. */}};
 const [tab, setTab] = useState<"own" | "desk">("own"); const [creating, setCreating] = useState(false); const [filter, setFilter] = useState("");
 useEffect(() => { if (ticketId) s.select(ticketId); }, [ticketId, s.select]);
 useEffect(() => { if (s.meta?.desk) setTab("desk"); }, [s.meta?.desk]);
 const [statusFilter,setStatusFilter]=useState("");const [ownerFilter,setOwnerFilter]=useState("");const [categoryFilter,setCategoryFilter]=useState("");const [priorityFilter,setPriorityFilter]=useState("");const [search,setSearch]=useState("");
 useEffect(()=>{const timer=setTimeout(()=>setSearch(filter),250);return()=>clearTimeout(timer);},[filter]);
 const params=new URLSearchParams({desk:tab==="desk"?"1":"0",q:search,status:statusFilter,owner:ownerFilter,category:categoryFilter,priority:priorityFilter});
 const pages=useSWRInfinite<{tickets:Ticket[];next:string}>((index,previous)=>s.meta&&!(index&& !previous?.next)?["support-pages",s.me.id,apiUrl(""),params.toString(),index?previous.next:""]:null,([,,,query,cursor]:string[])=>api.get(`/support/cases?${query}&cursor=${encodeURIComponent(cursor)}`),{refreshInterval:5000,onError:()=>{}});
 const list=[...new Map((pages.data??[]).flatMap(p=>p.tickets).map(v=>[v.id,v])).values()];
 const selectedTicket = [...list,...s.queue, ...s.tickets].find(item => item.id === s.selected);
 return <main className={styles.workspace}>
  <SupportHeader/><IncidentBanner/>
  {s.meta?.desk&&<div className={styles.readingToolbar}><div className={styles.readingSwitch} role="group" aria-label={t("มุมมองการอ่าน")}><button aria-pressed={!developerView} onClick={()=>changeView(false)}><Users size={17} aria-hidden/>{t("มุมมองเจ้าหน้าที่")}</button><button aria-pressed={developerView} onClick={()=>changeView(true)}><Code2 size={17} aria-hidden/>{t("มุมมองผู้พัฒนา")}</button></div><p>{developerView?t("ดูข้อมูลเทคนิคและคัดลอกรายงานเพื่อตรวจสอบ"):t("อ่านคำอธิบายและข้อความแจ้งเตือน โดยซ่อนข้อมูลเทคนิค")}</p></div>}
  <div className={`${styles.inbox} ${s.selected || creating ? styles.hasThread : ""}`}>
   <aside className={styles.rail} aria-label={t("ศูนย์ช่วยเหลือ")}><button className={styles.railActive} title={t("บทสนทนา")} onClick={() => { s.select(""); setCreating(false); window.history.replaceState(null,"","/support"); }}><MessagesSquare size={24}/></button><button title={t("เริ่มสอบถาม")} onClick={() => setCreating(true)}><SquarePen size={23}/></button><Link href={`/docs/${defaultAudience(s.me)}`} target="_blank" rel="noopener noreferrer" title={t("เปิดคู่มือในแท็บใหม่")}><BookOpen size={23}/></Link><Link href="/support/knowledge" title={t("ค้นหาวิธีแก้ปัญหา")}><Search size={23}/></Link>{s.meta?.desk&&<Link href="/support/runbooks" title={t("คู่มือเจ้าหน้าที่")}><ShieldCheck size={23}/></Link>}<span className={styles.railProfile}>{s.me.first_name?.slice(0,1)}</span></aside>
   <aside className={styles.sidebar} aria-label={t("รายการเรื่อง")}>
    <div className={styles.listHeading}><h2>{t("แชต")}</h2><button className={styles.iconButton} aria-label={t("สอบถาม / แจ้งปัญหา")} title={t("สอบถาม / แจ้งปัญหา")} onClick={() => setCreating(true)}><SquarePen size={22}/></button></div>
    {s.meta?.desk && <div className={styles.tabs}><button aria-pressed={tab === "own"} onClick={() => setTab("own")}>{t("เรื่องของฉัน")}</button><button aria-pressed={tab === "desk"} onClick={() => setTab("desk")}>{t("คิวเจ้าหน้าที่")}</button></div>}
    <input className={styles.search} aria-label={t("ค้นหาเรื่อง")} placeholder={t("ค้นหาเรื่อง…")} value={filter} onChange={e => setFilter(e.target.value)} />
    <div className={styles.queueFilters}><select aria-label={t("กรองสถานะ")} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">{t("ทุกสถานะ")}</option>{Object.entries(statuses).map(([k,v])=><option key={k} value={k}>{t(v)}</option>)}</select><select aria-label={t("กรองหมวดปัญหา")} value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="">{t("ทุกหมวด")}</option>{Object.entries(categories).map(([k,v])=><option key={k} value={k}>{t(v)}</option>)}</select>{s.meta?.desk&&<><select aria-label={t("กรองผู้รับผิดชอบ")} value={ownerFilter} onChange={e=>setOwnerFilter(e.target.value)}><option value="">{t("เจ้าหน้าที่ทั้งหมด")}</option><option value="mine">{t("รับผิดชอบโดยฉัน")}</option><option value="unassigned">{t("ยังไม่มอบหมาย")}</option></select><select aria-label={t("กรองความเร่งด่วน")} value={priorityFilter} onChange={e=>setPriorityFilter(e.target.value)}><option value="">{t("ทุกความเร่งด่วน")}</option>{Object.entries(priorities).map(([k,v])=><option key={k} value={k}>{t(v)}</option>)}</select></>}</div>
    {pages.error&&<p role="alert" className={styles.error}>{errMessage(pages.error)}<button onClick={()=>void pages.mutate()}>{t("ลองใหม่")}</button></p>}
    {s.loading && <p role="status" className={styles.empty}>{t("กำลังโหลดเรื่อง…")}</p>}
    {!!s.error && <div className={styles.error} role="alert">{t("โหลดเรื่องไม่สำเร็จ")} <button onClick={s.refresh}>{t("ลองใหม่")}</button></div>}
    <div className={styles.ticketList}>{list.map(ticket => <button key={ticket.id} className={`${styles.ticketRow} ${ticket.id === s.selected ? styles.active : ""}`} onClick={() => { s.select(ticket.id); setCreating(false); window.history.replaceState(null, "", `/support/tickets/${ticket.id}`); }}>
     <span className={styles.avatar} aria-hidden>{ticket.requester.slice(0,1)}</span><div className={styles.ticketCopy}><div className={styles.row}><strong className={tab==="desk"?styles.requesterName:undefined}>{tab==="desk"?ticket.requester:ticket.title}</strong>{ticket.unread>0&&<b className={styles.badge} aria-label={t("มีข้อความที่ยังไม่อ่าน")}/>}</div>{tab==="desk"&&<span className={styles.ticketSubject}>{ticket.title}</span>}<span className={styles.ticketPreview}>{readablePreview(ticket.preview)||(ticket.preview?t("เปิดอ่านรายละเอียดข้อความ"):t("ยังไม่มีข้อความ"))}</span><small className={styles.statusChip} data-status={ticket.status}>{t(statuses[ticket.status])}</small></div>
    </button>)}</div>
    {pages.data?.at(-1)?.next&&<button className={styles.loadMore} disabled={pages.isValidating} onClick={()=>void pages.setSize(pages.size+1)}>{t("โหลดเรื่องเพิ่มเติม")}</button>}
    {s.meta?.admin && <Agents />}
   </aside>
   <section className={styles.threadArea}>
    {(s.selected || creating) && <button className={styles.mobileBack} onClick={() => { setCreating(false); s.select(""); window.history.replaceState(null, "", "/support"); }}><ArrowLeft size={17} />{t("รายการเรื่อง")}</button>}
    {creating ? <NewTicket done={id => { s.select(id); setCreating(false); window.history.replaceState(null, "", `/support/tickets/${id}`); }} /> : s.selected ? <ChatThread key={s.selected} ticketId={s.selected} ticket={selectedTicket} developerView={!!s.meta?.desk&&developerView} /> : <div className={styles.welcome}><MessageCircle size={38} /><h2>{t("ให้เราช่วยตรงไหนดี?")}</h2><p>{t("เลือกเรื่องเดิมเพื่อคุยต่อ หรือเริ่มสอบถามเรื่องใหม่")}</p><button className={styles.primary} onClick={() => setCreating(true)}>{t("เริ่มสอบถาม")}</button><p className={styles.muted}>{t("คุณแนบภาพและส่งลิงก์หน้าที่พบปัญหาให้เจ้าหน้าที่ได้")}</p></div>}
   </section>
  </div>
 </main>;
}

export function NewTicket({ done }: { done: (id: string) => void }) {
 const s = useSupport(); const { t } = useI18n(); const [title, setTitle] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
 const [context, setContext] = useState(() => { if (typeof window === "undefined") return ""; const path = new URLSearchParams(window.location.search).get("from") ?? ""; return path.startsWith("/") && !path.startsWith("//") && !/[?#\\\r\n]/.test(path) && path.length <= 300 ? path : ""; });
 const client = useRef("");
 async function create(e: React.FormEvent) { e.preventDefault(); if (busy || !title.trim()) return; setBusy(true); setError(""); client.current ||= crypto.randomUUID(); try { const ticket = await api.post<{ id: string }>("/support/tickets", { client_id: client.current, title: title.trim(), context_path: context }); s.refresh(); done(ticket.id); } catch (e) { setError(errMessage(e)); } finally { setBusy(false); } }
 return <form className={styles.newTicket} onSubmit={create}><h2>{t("เริ่มสอบถาม")}</h2><p className={styles.muted}>{t("บอกหัวข้อสั้น ๆ แล้วพิมพ์รายละเอียดหรือแนบภาพในแชตได้เลย")}</p><label>{t("ต้องการให้ช่วยเรื่องอะไร")}<input autoFocus value={title} maxLength={160} onChange={e => { setTitle(e.target.value); client.current = ""; }} placeholder={t("เช่น ส่งบันทึกเวลาไม่ได้")} required /></label>
  <KnowledgeSuggestions query={title}/>
  {context && <label className={styles.context}><input type="checkbox" checked={!!context} onChange={() => { setContext(""); client.current = ""; }} />{t("แนบหน้าที่พบปัญหา")}: {context}</label>}
  <p className={styles.muted}>{t("อย่าส่งรหัสผ่าน รหัส OTP หรือภาพเอกสารส่วนตัวที่ไม่จำเป็น")}</p>{error && <p className={styles.error} role="alert">{error}</p>}<button disabled={busy || !title.trim()} className={styles.primary}>{busy ? t("กำลังเปิดเรื่อง…") : t("เปิดเรื่องและเริ่มแชต")}</button></form>;
}

const emptyDraft: Draft = { body: "", attachments: [] };
export function ChatThread({ ticketId, ticket, compact = false, developerView = false }: { ticketId: string; ticket?: Ticket; compact?: boolean; developerView?: boolean }) {
 const s = useSupport(); const { t } = useI18n(); const [internal, setInternal] = useState(false); const adviceDialog=useRef<HTMLDialogElement>(null);
 const [editingImage,setEditingImage]=useState<File|null>(null);const editInput=useRef<HTMLInputElement>(null);
 const draftKey = `${ticketId}:${internal ? "internal" : "public"}`; const draft = s.drafts[draftKey] ?? emptyDraft;
 const [older, setOlder] = useState<Message[]>([]); const [details, setDetails] = useState(false); const [searching,setSearching]=useState(false); const [query,setQuery]=useState(""); const [results,setResults]=useState<Message[] | null>(null); const [searchBusy,setSearchBusy]=useState(false); const [searchMore,setSearchMore]=useState(false); const [emojiOpen,setEmojiOpen]=useState(false); const [more, setMore] = useState<boolean | undefined>(); const [loadingOld, setLoadingOld] = useState(false);
 const [upload, setUpload] = useState<number | null>(null); const [error, setError] = useState(""); const [newBelow, setNewBelow] = useState(false); const [atBottom, setAtBottom] = useState(true);
 const scroll = useRef<HTMLDivElement>(null); const nearBottom = useRef(true); const initial = useRef(true); const restoring = useRef<{ height: number; top: number } | null>(null); const fileInput = useRef<HTMLInputElement>(null); const composing = useRef(false); const readSent = useRef(0); const uploadBusy = useRef(false); const uploadAbort=useRef<AbortController | null>(null); const [uploadName,setUploadName]=useState(""); const [processing,setProcessing]=useState(false); const [retryFiles,setRetryFiles]=useState<File[]>([]);
 useEffect(()=>()=>uploadAbort.current?.abort(),[]);
 const cacheRef=useRef<MessagePage | null>(null);
 const key = ["support-messages", s.me.id, apiUrl(""), ticketId];
 const { data, error: loadError, mutate } = useSWR<MessagePage>(key, async () => {
  const current = cacheRef.current;
  if (!current) { const page=await api.get<MessagePage>(`/support/tickets/${ticketId}/messages`); cacheRef.current=page; return page; }
  let cursor=current.sync_cursor ?? 0; const merged=new Map(current.messages.map(m=>[m.id,m])); let page:MessagePage;
  do { page=await api.get<MessagePage>(`/support/tickets/${ticketId}/messages?since=${cursor}`); for(const m of page.messages) merged.set(m.id,m); cursor=page.sync_cursor ?? cursor; } while(page.has_more);
  // A changed target also updates all visible reply previews.
  const messages=[...merged.values()].map(m=>{const target=m.reply_to_id ? merged.get(m.reply_to_id):undefined;return target&&m.reply?{...m,reply:{id:target.id,sender:target.sender,body:target.body.slice(0,240),deleted:!!target.deleted_at}}:m;}).sort((a,b)=>a.seq-b.seq);
  const next={...current,messages,peer_read:page.peer_read,sync_cursor:cursor}; cacheRef.current=next;return next;
 }, { refreshInterval: 5000, dedupingInterval:0, errorRetryCount: 1, onError: () => {} });
 const mutateRef = useRef(mutate); useEffect(() => { mutateRef.current = mutate; cacheRef.current=data ?? null; }, [mutate,data]);
 const syncing=useRef(false);const syncAgain=useRef(false);
 useEffect(()=>{syncAgain.current=true;if(syncing.current)return;syncing.current=true;void(async()=>{try{do{syncAgain.current=false;await mutateRef.current();}while(syncAgain.current);}catch{/* polling retries a failed reconciliation */}finally{syncing.current=false;}})();},[s.version]);
 const canonical = new Map<string, Message>(); for (const m of [...older, ...(data?.messages ?? [])]) canonical.set(m.id, m);
 const messages = [...canonical.values()].filter(m => !m.internal || s.meta?.desk).sort((a, b) => a.seq - b.seq);
 const queued = (s.pending[ticketId] ?? []).filter(item => (!item.internal || s.meta?.desk) && !messages.some(m => m.client_id === item.client_id && m.sender_id === item.sender_id));
 const lastSeq = messages.at(-1)?.seq ?? 0;
 useLayoutEffect(() => {
  const el = scroll.current; if (!el) return;
  if (restoring.current) { el.scrollTop = restoring.current.top + el.scrollHeight - restoring.current.height; restoring.current = null; }
  else if (initial.current || nearBottom.current) { el.scrollTop = el.scrollHeight; if (messages.length) initial.current = false; }
  else setNewBelow(true);
 }, [lastSeq, queued.length, older.length, messages.length]);
 useEffect(() => {
  const acknowledge = () => { if (!lastSeq || !atBottom || document.visibilityState !== "visible" || !document.hasFocus() || readSent.current >= lastSeq) return; readSent.current = lastSeq; void api.post(`/support/tickets/${ticketId}/read`, { seq: lastSeq }).then(() => s.refresh()).catch(() => { readSent.current = 0; }); };
  acknowledge(); window.addEventListener("focus", acknowledge); document.addEventListener("visibilitychange", acknowledge);
  return () => { window.removeEventListener("focus", acknowledge); document.removeEventListener("visibilitychange", acknowledge); };
 }, [lastSeq, atBottom, ticketId, s.refresh]);
 const caseDetail=useSWR<CaseDetails>(["support-case",s.me.id,apiUrl(""),ticketId],()=>api.get(`/support/cases/${ticketId}`),{refreshInterval:5000,onError:()=>{}});
 useEffect(()=>{void caseDetail.mutate();},[s.version,caseDetail.mutate]);
 const item = caseDetail.data?.ticket ?? ticket ?? [...s.queue, ...s.tickets].find(v => v.id === ticketId);
 const updateDraft = (next: Partial<Draft>) => { s.saveDraft(draftKey, { ...draft, ...next }); if (!internal && next.body) s.sendTyping(ticketId); };
 const deliver = useCallback(async (pending: PendingMessage) => {
  s.setPending(ticketId, list => list.map(m => m.client_id === pending.client_id ? { ...m, delivery: "sending", error: undefined } : m));
  try { const saved = await api.post<Message>(`/support/tickets/${ticketId}/messages`, { client_id: pending.client_id, body: pending.body, internal: pending.internal, reply_to_id:pending.reply_to_id, article_id:pending.advice?.article_id,article_version:pending.advice?.version, attachments: pending.attachments.map(a => a.id) });
   // Keep the optimistic item until its canonical row is in cache: no disappearing bubble.
   await mutate(current => ({ messages: [...(current?.messages ?? []).filter(m => m.id !== saved.id), { ...saved, attachments: pending.attachments }].sort((a, b) => a.seq - b.seq), has_more: current?.has_more ?? false, peer_read: current?.peer_read ?? 0, sync_cursor: current?.sync_cursor }), { revalidate: false });
   s.setPending(ticketId, list => list.filter(m => m.client_id !== pending.client_id)); s.refresh();
  } catch (e) { s.setPending(ticketId, list => list.map(m => m.client_id === pending.client_id ? { ...m, delivery: "failed", error: pending.advice && e && typeof e==="object" && "status" in e && e.status===409 ? t("บทความมีการเปลี่ยนแปลง ให้นำข้อความออกจากคิวส่งแล้วเลือกคำแนะนำฉบับล่าสุด") : errMessage(e) } : m)); }
 }, [ticketId, s.me.id, s.setPending, s.refresh, mutate]);
 function send() { if ((!draft.body.trim() && !draft.attachments.length && !draft.advice) || uploadBusy.current) return; const id = crypto.randomUUID(); const pending: PendingMessage = { id, client_id: id, ticket_id: ticketId, sender_id: s.me.id, sender: `${s.me.first_name} ${s.me.last_name}`, seq: 0, body: draft.body.trim() || (draft.advice?t("คำแนะนำการแก้ปัญหา"):t("ไฟล์แนบ")), advice:draft.advice,internal, created_at: new Date().toISOString(), attachments: draft.attachments, reply_to_id:draft.reply?.id, reply:draft.reply ? {id:draft.reply.id,sender:draft.reply.sender,body:draft.reply.body,deleted:!!draft.reply.deleted_at}:undefined, delivery: "sending" }; s.setPending(ticketId, list => [...list, pending]); s.saveDraft(draftKey, { body: "", attachments: [] }); nearBottom.current = true; setAtBottom(true); void deliver(pending); }
 async function attach(files: File[]) {
  if (uploadBusy.current || files.length === 0) return; const available = 5 - draft.attachments.length; if (files.length > available) { setError(t("แนบได้ไม่เกิน 5 ไฟล์ต่อข้อความ")); return; }
  if (files.some(file=>file.size<=0 || file.size>10*1024*1024 || !["image/jpeg","image/png","image/webp","application/pdf"].includes(file.type))) { setError(t("รองรับ JPG, PNG, WebP และ PDF ขนาดไม่เกิน 10 MB")); return; }
  if(files.reduce((n,f)=>n+f.size,0)+draft.attachments.reduce((n,f)=>n+f.size,0)>25*1024*1024){setError(t("ไฟล์แนบรวมต่อข้อความต้องไม่เกิน 25 MB"));return;}
  const remaining=[...files];setRetryFiles([]); const targetKey = draftKey; uploadBusy.current = true; setUpload(0); setError("");
  try { for (const file of files) { setUploadName(file.name); setProcessing(false); uploadAbort.current=new AbortController(); const form = new FormData(); form.set("file", file); const a = await api.uploadWithProgress<Attachment>(`/support/tickets/${ticketId}/attachments`, form, progress => {setUpload(progress.percent ?? 0);setProcessing(progress.phase==="processing");},uploadAbort.current.signal); s.saveDraft(targetKey, current => ({ ...current, attachments: [...current.attachments, a] })); remaining.shift(); } }
  catch (e) { if(!uploadAbort.current?.signal.aborted){setError(errMessage(e));setRetryFiles(remaining);} } finally { uploadBusy.current = false; setUpload(null); if (fileInput.current) fileInput.current.value = ""; }
 }
 async function loadOlder() { if (loadingOld || !messages.length) return; setLoadingOld(true); setError(""); try { const page = await api.get<MessagePage>(`/support/tickets/${ticketId}/messages?before=${messages[0].seq}`); const el = scroll.current; if (el) restoring.current = { height: el.scrollHeight, top: el.scrollTop }; setOlder(current => [...page.messages, ...current]); setMore(page.has_more); } catch (e) { setError(errMessage(e)); } finally { setLoadingOld(false); } }
 async function action(m:Message, action:string, body?:string, emoji?:string){try{const saved=await api.post<Message>(`/support/tickets/${ticketId}/messages/${m.id}/action`,{action,body,emoji,revision:m.revision});setOlder(list=>list.map(v=>v.id===saved.id?saved:v));await mutate(current=>current?{...current,messages:current.messages.map(v=>v.id===saved.id?saved:v)}:current,{revalidate:false});s.refresh();}catch(e){setError(errMessage(e));}}
 async function searchMessages(e:React.FormEvent){e.preventDefault();if(!query.trim()) {setResults(null);return;}setSearchBusy(true);try{const page=await api.get<MessagePage>(`/support/tickets/${ticketId}/messages?q=${encodeURIComponent(query.trim())}`);setResults(page.messages);setSearchMore(page.has_more);}catch(e){setError(errMessage(e));}finally{setSearchBusy(false);}}
 async function moreSearch(){if(searchBusy||!results?.length)return;setSearchBusy(true);try{const page=await api.get<MessagePage>(`/support/tickets/${ticketId}/messages?q=${encodeURIComponent(query.trim())}&before=${results[0].seq}`);setResults(current=>[...page.messages,...(current??[])]);setSearchMore(page.has_more);}catch(e){setError(errMessage(e));}finally{setSearchBusy(false);}}
 async function state(status: string, claim = false) { try { await api.post(`/support/tickets/${ticketId}/state`, { status, claim }); s.refresh(); } catch (e) { setError(errMessage(e)); } }
 if (loadError && (loadError.status===401 || loadError.status===403)) return <div className={styles.empty} role="alert"><ShieldCheck size={30}/><p>{t("ไม่มีสิทธิ์เข้าถึงเรื่องนี้")}</p></div>;
 return <div className={`${styles.thread} ${compact ? styles.compact : ""}`}>
  <header className={styles.threadHeader}><span className={styles.avatar} aria-hidden>{item?.requester?.slice(0,1) ?? "?"}</span><div className={styles.threadTitle}><h2>{item?.title ?? t("บทสนทนา")}</h2>{s.meta?.desk&&item&&<span className={styles.threadRequester}>{t("ผู้แจ้ง")}: {item.requester}</span>}<p><span className={styles.statusChip} data-status={item?.status}>{item ? t(statuses[item.status]) : t("กำลังโหลด…")}</span><span className={styles.assigneeLabel}>{item?.assignee || t("รอเจ้าหน้าที่รับเรื่อง")}</span></p></div>
   {!compact && <div className={styles.threadActions}><button className={styles.iconButton} title={t("ค้นหาในบทสนทนา")} aria-label={t("ค้นหาในบทสนทนา")} onClick={()=>setSearching(v=>!v)}><Search size={22}/></button><button className={styles.iconButton} title={t("รายละเอียดเรื่อง")} aria-label={t("รายละเอียดเรื่อง")} aria-pressed={details} onClick={()=>setDetails(v=>!v)}><Info size={22}/></button>{s.meta?.desk && <><button className={styles.secondary} onClick={() => void state("", true)}>{item?.assignee_id === s.me.id ? t("รับเรื่องแล้ว") : t("รับเรื่องนี้")}</button><select aria-label={t("สถานะเรื่อง")} value={item?.status ?? "new"} onChange={e => void state(e.target.value)}>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></>}{!s.meta?.desk && item && <button className={styles.secondary} onClick={() => void state(item.status === "closed" || item.status === "resolved" ? "working" : "closed")}>{item.status === "closed" || item.status === "resolved" ? t("ยังพบปัญหา") : t("แก้ได้แล้ว")}</button>}</div>}
  </header>
  {(details||(!s.meta?.desk&&item&&["closed","resolved"].includes(item.status)))&&caseDetail.data&&<CasePanel value={caseDetail.data} refresh={()=>void caseDetail.mutate()}/>}

  {searching && <form className={styles.threadSearch} onSubmit={searchMessages}><Search size={18}/><input autoFocus value={query} maxLength={120} onChange={e=>setQuery(e.target.value)} placeholder={t("ค้นหาในบทสนทนา")} aria-label={t("ค้นหาข้อความ")}/><button disabled={searchBusy}>{t("ค้นหา")}</button><button type="button" aria-label={t("ปิดการค้นหา")} onClick={()=>{setSearching(false);setResults(null);}}><X size={18}/></button></form>}
  {item?.context_path && <div className={styles.context}>{t("หน้าที่แจ้งปัญหา")}: <Link href={item.context_path} target="_blank" rel="noopener noreferrer">{item.context_path}</Link></div>}
  {!s.connected && <div className={styles.connection} role="status">{t("กำลังเชื่อมต่อแชตสดใหม่ · ยังส่งข้อความได้ ระบบจะตรวจข้อความใหม่เป็นระยะ")}</div>}
  <div ref={scroll} className={styles.messages} aria-label={t("ข้อความสนทนา")} onScroll={() => { const el = scroll.current; if (!el) return; nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70; setAtBottom(nearBottom.current); if (nearBottom.current) setNewBelow(false); }}>
   <ScheduleChangeReview ticketId={ticketId} desk={!!s.meta?.desk}/>
   {!results && (more ?? data?.has_more) && <button className={styles.loadMore} disabled={loadingOld} onClick={() => void loadOlder()}>{loadingOld ? t("กำลังโหลด…") : t("โหลดข้อความก่อนหน้า")}</button>}
   {!data && !loadError && <div className={styles.empty} role="status"><LoaderCircle size={20} />{t("กำลังโหลดบทสนทนา…")}</div>}
   {loadError && <div className={styles.error} role="alert">{t("โหลดบทสนทนาไม่ได้")} <button onClick={() => void mutate()}>{t("ลองใหม่")}</button></div>}
   {data && !messages.length && !queued.length && <div className={styles.empty}><MessageCircle size={28} /><p>{t("เล่าปัญหาที่พบ หรือแนบภาพเพื่อให้เจ้าหน้าที่ช่วยตรวจสอบ")}</p></div>}
   {results && searchMore && <button className={styles.loadMore} disabled={searchBusy} onClick={()=>void moreSearch()}>{t("โหลดผลการค้นหาก่อนหน้า")}</button>}
   {results && <div className={styles.searchNotice} role="status">{t("ผลการค้นหา")} · {results.length} {t("ข้อความ")}<button onClick={()=>{setResults(null);setQuery("");}}>{t("กลับสู่บทสนทนา")}</button></div>}
   {<VirtualMessages messages={results ?? messages} scroll={scroll} render={m => <MessageBubble key={m.id} message={m} canCopyReport={!!s.meta?.desk&&developerView} developerView={!!s.meta?.desk&&developerView} own={m.sender_id === s.me.id} peerRead={data?.peer_read ?? 0} reply={()=>{if(m.internal){setInternal(true);s.saveDraft(`${ticketId}:internal`,current=>({...current,reply:m}));}else updateDraft({reply:m});}} action={(a,b,e)=>action(m,a,b,e)} />}/>}
   {!results && queued.map(m => <MessageBubble key={m.client_id} message={m} own peerRead={0} retry={() => void deliver(m)} discard={()=>s.setPending(ticketId,list=>list.filter(v=>v.client_id!==m.client_id))} />)}
  </div>
  {newBelow && <button className={styles.newBelow} onClick={() => { const el = scroll.current; if (el) el.scrollTop = el.scrollHeight; nearBottom.current = true; setAtBottom(true); setNewBelow(false); }}>{t("ข้อความใหม่ ↓")}</button>}
  {(s.typing[ticketId] ?? 0) > Date.now() && <div className={styles.connection} role="status">{t("อีกฝ่ายกำลังพิมพ์…")}</div>}
  <div className={`${styles.composer} ${internal ? styles.internalComposer : ""}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void attach(Array.from(e.dataTransfer.files)); }}>
   {s.meta?.desk && <div className={styles.tabs}><button aria-pressed={!internal} onClick={() => setInternal(false)}>{t("ตอบผู้แจ้ง")}</button><button aria-pressed={internal} onClick={() => setInternal(true)}><ShieldCheck size={13} />{t("บันทึกภายใน")}</button></div>}
   {internal && <p className={styles.internalLabel}>{t("เฉพาะเจ้าหน้าที่ · ผู้แจ้งจะไม่เห็นข้อความนี้")}</p>}
   {s.meta?.desk&&<div className={styles.adviceToolbar}><button className={styles.secondary} onClick={()=>adviceDialog.current?.showModal()}><BookOpen size={16}/>{t("เลือกคำแนะนำ")}</button><span>{t("เลือกฉบับเผยแพร่เพื่อแนบขั้นตอนในข้อความ")}</span></div>}
   {draft.advice&&<div className={styles.adviceDraft}><div><BookOpen size={16}/><strong>{draft.advice.title}</strong><span>{t("ฉบับที่ {n}",{n:draft.advice.version})}</span></div><button className={styles.iconButton} aria-label={t("นำคำแนะนำออก")} onClick={()=>updateDraft({advice:undefined})}><X size={17}/></button></div>}
   {draft.reply && <div className={styles.replyDraft}><Reply size={17}/><div><strong>{t("ตอบกลับ")} {draft.reply.sender}</strong><p>{draft.reply.body.slice(0,180)}</p></div><button className={styles.iconButton} aria-label={t("ยกเลิกการตอบกลับ")} onClick={()=>updateDraft({reply:undefined})}><X size={18}/></button></div>}
   {draft.attachments.length > 0 && <div className={styles.attachments}>{draft.attachments.map(a => <div key={a.id} className={styles.attachmentDraft}><AttachmentView attachment={a} /><button className={styles.iconButton} title={t("นำไฟล์ออก")} onClick={() => {updateDraft({ attachments: draft.attachments.filter(v => v.id !== a.id) });void api.del(`/support/attachments/${a.id}`).catch(e=>setError(errMessage(e)));}}><X size={14} /></button></div>)}</div>}
   {upload !== null && <div className={styles.uploadStatus} role="status"><span>{uploadName} · {processing?t("กำลังตรวจไฟล์…"):t("กำลังอัปโหลด…")} {upload}%</span><progress value={upload} max={100}/><button onClick={()=>{uploadAbort.current?.abort();setRetryFiles([]);}}>{t("ยกเลิก")}</button></div>}
   {retryFiles.length>0 && <button className={styles.loadMore} onClick={()=>void attach(retryFiles)}>{t("ลองอัปโหลดใหม่")}</button>}
   {error && <p className={styles.error} role="alert">{error}</p>}
   {emojiOpen&&<div className={styles.composerEmoji}>{["😀","😊","👍","🙏","❤️","🎉","😢","🤔"].map(emoji=><button key={emoji} aria-label={emoji} onClick={()=>{updateDraft({body:draft.body+emoji});setEmojiOpen(false);}}>{emoji}</button>)}</div>}
   <input ref={editInput} type="file" accept="image/jpeg,image/png,image/webp" className={styles.fileInput} onChange={e=>{const file=e.target.files?.[0];if(file)setEditingImage(file);e.target.value="";}}/><button className={styles.prepareImage} type="button" disabled={upload!==null} onClick={()=>editInput.current?.click()}><Pencil size={14}/>{t("แก้ไขภาพก่อนส่ง")}</button>
   {editingImage&&<SupportImageEditor file={editingImage} cancel={()=>setEditingImage(null)} done={file=>{setEditingImage(null);void attach([file]);}}/>}
   <div className={styles.composeRow}><input ref={fileInput} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" className={styles.fileInput} onChange={e => void attach(Array.from(e.target.files ?? []))} /><button className={styles.iconButton} title={t("แนบภาพหรือ PDF")} disabled={upload !== null} onClick={() => fileInput.current?.click()}><ImagePlus size={23} /></button>
    <textarea aria-label={internal ? t("เขียนบันทึกภายใน") : t("พิมพ์ข้อความ")} placeholder={internal ? t("เขียนบันทึกสำหรับเจ้าหน้าที่…") : t("พิมพ์ข้อความ…")} value={draft.body} maxLength={8000} rows={1} onChange={e => {updateDraft({ body: e.target.value });e.target.style.height="auto";e.target.style.height=`${Math.min(140,e.target.scrollHeight)}px`;}} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !composing.current) { e.preventDefault(); send(); } }} onPaste={e => { const files = Array.from(e.clipboardData.files); if (files.length) { e.preventDefault(); void attach(files); } }} />
    <button className={styles.iconButton} aria-label={t("เลือกอีโมจิ")} title={t("เลือกอีโมจิ")} aria-expanded={emojiOpen} onClick={()=>setEmojiOpen(v=>!v)}><Smile size={22}/></button>
    <button className={styles.sendButton} disabled={upload !== null || (!draft.body.trim() && !draft.attachments.length && !draft.advice)} title={internal ? t("ส่งบันทึกภายใน") : t("ส่งข้อความ")} onClick={send}><Send size={20} /></button>
   </div><small className={styles.composerHint}>{t("Enter ส่ง · Shift+Enter ขึ้นบรรทัดใหม่")}</small>
  </div>
  <dialog ref={adviceDialog} className={styles.knowledgeDialog} aria-label={t("เลือกคำแนะนำ")}><div className={styles.editorToolbar}><h2>{t("เลือกคำแนะนำ")}</h2><button className={styles.iconButton} aria-label={t("ปิดคำแนะนำ")} onClick={()=>adviceDialog.current?.close()}><X size={20}/></button></div><AdvicePicker internal={internal} choose={advice=>{updateDraft({advice});adviceDialog.current?.close();}}/></dialog>
 </div>;
}

function MessageBubble({ message: m, own, peerRead, retry, reply, action, discard, canCopyReport = false, developerView = false }: { developerView?: boolean; canCopyReport?: boolean; message: Message | PendingMessage; own: boolean; peerRead: number; retry?: () => void; discard?:()=>void; reply?:()=>void; action?:(action:string,body?:string,emoji?:string)=>Promise<void> }) {
 const { t, intl } = useI18n(); const pending = "delivery" in m ? m : null;
 const [menu,setMenu]=useState(false);const [reacting,setReacting]=useState(false); const [editing,setEditing]=useState(false);const [body,setBody]=useState(m.body);const [busy,setBusy]=useState(false);
 const editable=own&&!pending&&!m.deleted_at&&Date.now()-new Date(m.created_at).getTime()<15*60000;
 async function run(a:string,b?:string,e?:string){if(busy)return;setBusy(true);try{await action?.(a,b,e);setEditing(false);setMenu(false);setReacting(false);}finally{setBusy(false);}}
 return <article className={`${styles.message} ${own ? styles.own : ""} ${m.internal ? styles.internalMessage : ""}`}>
  {(!own || m.internal) && <small className={styles.sender}>{m.internal ? t("บันทึกภายใน") + " · " : ""}{m.sender}</small>}
  {!pending && <ProblemReportCopy message={m} enabled={canCopyReport} />}
  {m.reply && !m.deleted_at && <div className={styles.quoted}><Reply size={13}/><span>{m.reply.sender}<br/>{m.reply.deleted?t("ข้อความนี้ถูกถอนแล้ว"):(readablePreview(m.reply.body)||t("เปิดอ่านรายละเอียดข้อความ"))}</span></div>}
  <div className={styles.bubbleLine}>
  <div className={`${styles.bubble} ${m.deleted_at?styles.withdrawn:""}`}>{editing?<form onSubmit={e=>{e.preventDefault();void run("edit",body);}}><textarea autoFocus aria-label={t("แก้ไขข้อความ")} value={body} maxLength={8000} onChange={e=>setBody(e.target.value)}/><div className={styles.editActions}><button type="button" onClick={()=>setEditing(false)}>{t("ยกเลิก")}</button><button disabled={busy||!body.trim()}>{t("บันทึก")}</button></div></form>:<div className={styles.messageBody}>{m.deleted_at?t("ข้อความนี้ถูกถอนแล้ว"):<ProblemReportMessage body={m.body} developer={developerView} fallback={<MessageText body={m.body}/>}/>}</div>}{!m.deleted_at&&m.advice&&<AdviceCard advice={m.advice}/>}
  {!m.deleted_at&&m.attachments?.map(a => <AttachmentView key={a.id} attachment={a} />)}</div>
  {!pending&&!m.deleted_at&&<div className={styles.messageTools}><button title={t("ตอบกลับ")} aria-label={t("ตอบกลับ")} onClick={reply}><Reply size={17}/></button><button title={t("ส่งรีแอ็กชัน")} aria-label={t("ส่งรีแอ็กชัน")} aria-expanded={reacting} onClick={()=>setReacting(v=>!v)}><Smile size={17}/></button>{editable&&<button title={t("ตัวเลือกข้อความ")} aria-label={t("ตัวเลือกข้อความ")} aria-expanded={menu} onClick={()=>setMenu(v=>!v)}><MoreHorizontal size={18}/></button>}</div>}
  </div>
  {reacting&&<div className={styles.reactionPicker} aria-label={t("ส่งรีแอ็กชัน")}>{["👍","❤️","😂","😮","😢","🙏"].map(emoji=><button key={emoji} disabled={busy} aria-label={emoji} onClick={()=>void run("react",undefined,m.reactions?.some(r=>r.emoji===emoji&&r.mine)?"":emoji)}>{emoji}</button>)}</div>}
  {menu&&<div className={styles.messageMenu}><button onClick={()=>{setBody(m.body);setEditing(true);setMenu(false);}}><Pencil size={15}/>{t("แก้ไขข้อความ")}</button><button disabled={busy} onClick={()=>{if(window.confirm(t("ถอนข้อความนี้สำหรับทุกคนหรือไม่?")))void run("withdraw");}}><Trash2 size={15}/>{t("ถอนข้อความ")}</button></div>}
  {!!m.reactions?.length&&<div className={styles.reactions}>{m.reactions.map(r=><button key={r.emoji} aria-pressed={r.mine} disabled={busy} onClick={()=>void run("react",undefined,r.mine?"":r.emoji)}>{r.emoji} {r.count}</button>)}</div>}
  <small className={styles.messageMeta}><time dateTime={m.created_at}>{new Intl.DateTimeFormat(intl, { hour: "2-digit", minute: "2-digit" }).format(new Date(m.created_at))}</time>{m.edited_at&&!m.deleted_at&&<span>{t("แก้ไขแล้ว")}</span>}{own && <span>{pending ? pending.delivery === "failed" ? t("ส่งไม่สำเร็จ") : t("กำลังส่ง…") : !m.internal && peerRead >= m.seq ? <><CheckCheck size={13} />{t("อ่านแล้ว")}</> : <><CircleCheck size={12}/>{t("ส่งแล้ว")}</>}</span>}</small>
  {pending?.delivery === "failed" && <div className={styles.failed}><span>{pending.error}</span><button onClick={retry}>{t("ลองส่งใหม่")}</button>{discard&&<button onClick={discard}>{t("นำออกจากคิวส่ง")}</button>}</div>}
 </article>;
}
function MessageText({body}:{body:string}){return <>{body.split(/(https?:\/\/[^\s<>]+)/g).map((part,i)=>/^https?:\/\//.test(part)?<a key={i} href={part} target="_blank" rel="noopener noreferrer" className={styles.messageLink}>{part}</a>:part)}</>;}
function AttachmentView({ attachment: a }: { attachment: Attachment }) {
 const href = apiUrl(`/support/attachments/${a.id}`);const dialog=useRef<HTMLDialogElement>(null); const {t}=useI18n();const [zoom,setZoom]=useState(false);
 if(!a.mime.startsWith("image/"))return <a className={styles.attachment} href={href} target="_blank" rel="noopener noreferrer"><FileText size={24}/><span>{a.filename}</span><small>{(a.size/1024).toFixed(0)} KB · PDF</small><Download size={16}/></a>;
 return <><button className={styles.imageAttachment} aria-label={t("ดูภาพ")+" "+a.filename} onClick={()=>{setZoom(false);dialog.current?.showModal();}}><img src={href} width={240} height={160} alt={a.filename} loading="lazy"/></button><dialog ref={dialog} className={styles.lightbox} onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close();}}><div className={styles.lightboxToolbar}><span>{a.filename}</span><button aria-label={t("ขยายภาพ")} onClick={()=>setZoom(v=>!v)}><ZoomIn size={22}/></button><a href={href} download={a.filename} aria-label={t("ดาวน์โหลด")}><Download size={22}/></a><button aria-label={t("ปิดภาพ")} onClick={()=>dialog.current?.close()}><X size={24}/></button></div><div className={styles.lightboxImage}><img src={href} className={zoom?styles.zoomed:""} alt={a.filename}/></div></dialog></>;
}
function Agents() {
 const { t } = useI18n(); const s = useSupport(); const [error, setError] = useState(""); const [busy, setBusy] = useState("");
 const { data, mutate } = useSWR<Array<{ id: string; name: string; enabled: boolean }>>(["support-agents", s.me.id, apiUrl("")], () => api.get("/support/agents"));
 async function toggle(id: string, enabled: boolean) { setBusy(id); setError(""); try { await api.put(`/support/agents/${id}`, { enabled }); await mutate(); s.refresh(); } catch (e) { setError(errMessage(e)); } finally { setBusy(""); } }
 return <details className={styles.agents}><summary>{t("กำหนดเจ้าหน้าที่รับเรื่อง")}</summary><p>{t("ผู้ที่ได้รับสิทธิ์จะเห็นคิวและบทสนทนาในศูนย์ช่วยเหลือ")}</p>{data?.map(a => <label key={a.id}><input type="checkbox" checked={a.enabled} disabled={!!busy} onChange={e => void toggle(a.id, e.target.checked)} />{a.name}</label>)}{error && <p role="alert">{error}</p>}</details>;
}
