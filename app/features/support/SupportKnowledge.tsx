"use client";
import { SUPPORT_CHAT_URL } from "../../lib/support-contact";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { ArrowLeft, BookOpen, Check, ExternalLink, Pencil, Plus, Search, ShieldCheck, X } from "lucide-react";
import { api, apiUrl, errMessage } from "../../lib/api";
import { useI18n } from "../../lib/i18n/client";
import { defaultAudience } from "../../lib/docs/audience";
import { useSupport } from "./SupportProvider";
import SupportHeader from "./SupportHeader";
import type { Advice, Article, ArticleContent, ArticlePage } from "./types";
import styles from "./support.module.css";

type Mode = "public" | "desk" | "manage";
const empty: ArticleContent={title:"",summary:"",category:"",audience:"public",steps:[{title:"",body:"",path:""}],guide_path:"",owner:"",review_on:"",causes:"",verification:"",escalation:""};
const asAdvice=(a:Article):Advice=>({...a.content,article_id:a.id,version:a.revision});
function useDebounced(value:string){const [result,setResult]=useState(value);useEffect(()=>{const timer=setTimeout(()=>setResult(value),250);return()=>clearTimeout(timer);},[value]);return result;}

export default function SupportKnowledgeWorkspace({mode="public",articleId}:{mode?:Mode;articleId?:string}){
 const {t}=useI18n();const s=useSupport();
 return <main className={styles.workspace}><SupportHeader/><div className={styles.knowledgeShell}><div className={styles.knowledgeNav}><Link href={SUPPORT_CHAT_URL} target="_blank" rel="noopener noreferrer"><ArrowLeft size={16}/>{t("กลับไปแชต")}</Link><Link aria-current={mode==="public"?"page":undefined} href="/support/knowledge">{t("วิธีแก้ปัญหา")}</Link>{s.meta?.desk&&<><Link aria-current={mode==="desk"?"page":undefined} href="/support/runbooks">{t("คู่มือเจ้าหน้าที่")}</Link><Link aria-current={mode==="manage"?"page":undefined} href="/support/knowledge?manage=1">{t("จัดการบทความ")}</Link></>}</div><KnowledgeBrowser mode={mode} articleId={articleId}/></div></main>;
}

export function KnowledgeBrowser({mode="public",articleId,onChoose}:{mode?:Mode;articleId?:string;onChoose?:(a:Advice)=>void}){
 const s=useSupport();const {t}=useI18n();const [query,setQuery]=useState("");const search=useDebounced(query);const [selected,setSelected]=useState(articleId??"");
 const [extra,setExtra]=useState<Article[]>([]);const [next,setNext]=useState<string|undefined>();const [loadingMore,setLoadingMore]=useState(false);const [error,setError]=useState("");
 const [editor,setEditor]=useState<Article|null|undefined>();const [dirty,setDirty]=useState(false);
 const scope=`${s.me.id}:${apiUrl("")}:${s.meta?.desk}`;
 const params=new URLSearchParams({q:search,...(mode==="manage"?{manage:"1"}:{audience:mode})});
 const endpoint=`/support/knowledge?${params}`;
 const {data,error:loadError,isLoading,mutate}=useSWR<ArticlePage>(["support-knowledge",scope,mode,search],()=>api.get(endpoint),{onError:()=>{},revalidateOnFocus:true});
 const detail=useSWR<Article>(selected?["support-article",scope,selected,mode]:null,()=>api.get(`/support/knowledge/${selected}${mode==="manage"?"?manage=1":""}`),{onError:()=>{}});
 useEffect(()=>{setExtra([]);setNext(undefined);},[search,mode]);
 const list=[...new Map([...(data?.articles??[]),...extra].map(a=>[a.id,a])).values()];
 const canLeave=()=>!dirty||window.confirm(t("ยังมีการแก้ไขที่ไม่ได้บันทึก ต้องการออกจากร่างนี้หรือไม่?"));
 function select(id:string){if(!canLeave())return;setEditor(undefined);setDirty(false);setSelected(id);setError("");}
 async function more(){if(loadingMore)return;setLoadingMore(true);try{const page=await api.get<ArticlePage>(endpoint+"&cursor="+encodeURIComponent(next??data?.next??""));setExtra(current=>[...current,...page.articles]);setNext(page.next);}catch(e){setError(errMessage(e));}finally{setLoadingMore(false);}}
 async function state(action:string){if(!detail.data)return;setError("");try{await api.post(`/support/knowledge/${selected}/state`,{action,revision:detail.data.revision});await detail.mutate();setExtra([]);setNext(undefined);await mutate();}catch(e){setError(errMessage(e));}}
 if(loadError && (loadError.status===401 || loadError.status===403))return <div className={styles.empty} role="alert">{t("บทความนี้ยังไม่เผยแพร่ ถูกเก็บเข้าคลัง หรือคุณไม่มีสิทธิ์อ่าน")}</div>;
 if(mode!=="public"&&!s.meta?.desk){return <div className={styles.empty} role="status">{s.meta?t("ไม่มีสิทธิ์เข้าถึงคู่มือเจ้าหน้าที่"):t("กำลังโหลด…")}</div>;}
 return <div className={`${styles.knowledgeBrowser} ${selected||editor!==undefined?styles.knowledgeSelected:""}`}>
  <aside className={styles.knowledgeList}><div className={styles.knowledgeHeading}><h2>{mode==="manage"?t("จัดการบทความ"):mode==="desk"?t("คู่มือเจ้าหน้าที่"):t("ค้นหาวิธีแก้ปัญหา")}</h2>{mode==="manage"&&<button className={styles.iconButton} aria-label={t("เขียนบทความ")} title={t("เขียนบทความ")} onClick={()=>{if(canLeave()){setEditor(null);setDirty(false);setSelected("");}}}><Plus size={21}/></button>}</div>
   <label className={styles.knowledgeSearch}><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} maxLength={120} aria-label={t("ค้นหาบทความ")} placeholder={t("ค้นหาอาการหรือวิธีแก้…")}/></label>
   {mode==="manage"&&<p className={styles.knowledgeHint}>{t("เจ้าหน้าที่เขียนร่าง ผู้ดูแลตรวจและเผยแพร่")}</p>}
   {isLoading&&<p className={styles.empty} role="status">{t("กำลังโหลดบทความ…")}</p>}
   {loadError&&<p className={styles.error} role="alert">{t("โหลดบทความไม่สำเร็จ")} <button onClick={()=>void mutate()}>{t("ลองใหม่")}</button></p>}
   {!loadError&&data&&!list.length&&<div className={styles.empty}><BookOpen size={28}/><p>{search?t("ไม่พบบทความ ลองคำอื่นหรือสอบถามเจ้าหน้าที่ได้เลย"):t("ยังไม่มีบทความที่เผยแพร่ อ่านคู่มือเดิมหรือเริ่มสอบถามได้เลย")}</p><Link className={styles.textLink} href={`/docs/${defaultAudience(s.me)}`} target="_blank" rel="noopener noreferrer">{t("เปิดคู่มือในแท็บใหม่")}</Link></div>}
   <div className={styles.knowledgeRows}>{list.map(a=><button key={a.id} className={`${styles.knowledgeRow} ${selected===a.id?styles.active:""}`} onClick={()=>select(a.id)}><span>{a.content.category||t("ทั่วไป")}{a.content.audience==="desk"&&<> · <ShieldCheck size={12}/>{t("เฉพาะเจ้าหน้าที่")}</>}</span><strong>{a.content.title}</strong><p>{a.content.summary}</p>{mode==="manage"&&<small>{a.archived_at?t("เก็บเข้าคลังแล้ว"):a.has_draft?t("มีร่างรอตรวจ"):t("เผยแพร่แล้ว")}</small>}</button>)}</div>
   {(next??data?.next)&&<button className={styles.loadMore} disabled={loadingMore} onClick={()=>void more()}>{loadingMore?t("กำลังโหลด…"):t("โหลดบทความเพิ่มเติม")}</button>}
  </aside>
  <section className={styles.knowledgeDetail} aria-label={t("เนื้อหาบทความ")}>
   {(selected||editor!==undefined)&&<button className={styles.knowledgeBack} onClick={()=>{if(canLeave()){setSelected("");setEditor(undefined);setDirty(false);}}}><ArrowLeft size={16}/>{t("รายการบทความ")}</button>}
   {error&&<p className={styles.error} role="alert">{error}</p>}
   {editor!==undefined?<ArticleEditor key={editor?.id??"new"} initial={editor} dirty={setDirty} cancel={()=>{if(canLeave()){setEditor(undefined);setDirty(false);}}} saved={async a=>{setDirty(false);setEditor(undefined);setSelected(a.id);setExtra([]);setNext(undefined);await mutate();await detail.mutate();}}/>:selected?<>
    {detail.error?<div className={styles.empty} role="alert"><p>{t("บทความนี้ยังไม่เผยแพร่ ถูกเก็บเข้าคลัง หรือคุณไม่มีสิทธิ์อ่าน")}</p><button className={styles.secondary} onClick={()=>void detail.mutate()}>{t("ลองใหม่")}</button></div>:!detail.data?<p className={styles.empty} role="status">{t("กำลังโหลดบทความ…")}</p>:<>
     {mode==="manage"&&<div className={styles.editorToolbar}><span>{detail.data.archived_at?t("เก็บเข้าคลังแล้ว"):detail.data.has_draft?t("มีร่างรอตรวจ"):t("เผยแพร่แล้ว")}</span>{!detail.data.archived_at&&<button className={styles.secondary} onClick={()=>setEditor(detail.data)}><Pencil size={15}/>{t("แก้ไขร่างบทความ")}</button>}{s.meta?.admin&&<button className={styles.secondary} onClick={()=>void state(detail.data?.archived_at?"restore":"archive")}>{detail.data.archived_at?t("นำกลับมาใช้งาน"):t("เก็บเข้าคลัง")}</button>}</div>}
     <ArticleBody content={detail.data.content} version={detail.data.revision}/>
     {onChoose&&<button className={styles.primary} onClick={()=>onChoose(asAdvice(detail.data!))}><Check size={17}/>{t("แนบคำแนะนำนี้ในแชต")}</button>}
     {mode==="manage"&&<p className={styles.knowledgeHint}>{t("ฉบับร่างยังไม่เปลี่ยนคำตอบที่เผยแพร่อยู่ การ์ดในแชตเก็บฉบับที่ส่งไว้")}</p>}
    </>}
   </>:<div className={styles.welcome}><BookOpen size={36}/><h2>{t("หาคำตอบ แล้วคุยต่อได้ทันที")}</h2><p>{t("เลือกบทความเพื่อดูขั้นตอนและหน้าที่ต้องไปทำ หากยังแก้ไม่ได้ให้กลับไปคุยในแชต")}</p><Link className={styles.primary} href={SUPPORT_CHAT_URL} target="_blank" rel="noopener noreferrer">{t("กลับไปแชต")}</Link></div>}
  </section>
 </div>;
}

function ArticleBody({content:c,version}:{content:ArticleContent;version:number}){
 const {t}=useI18n();const overdue=c.review_on&&c.review_on<new Date().toISOString().slice(0,10);
 return <article className={styles.articleBody}><h2>{c.title}</h2><p className={styles.articleSummary}>{c.summary}</p><div className={styles.articleMetadata}><div className={styles.articleCategory}>{c.category||t("ทั่วไป")}{c.audience==="desk"&&<span><ShieldCheck size={14}/>{t("เฉพาะเจ้าหน้าที่")}</span>}</div><span>{t("ฉบับที่ {n}",{n:version})}</span>{c.owner&&<span>{t("ผู้ดูแลเนื้อหา")}: {c.owner}</span>}{c.review_on&&<span>{t("ทบทวนภายใน")}: {c.review_on}</span>}</div>{overdue&&<p className={styles.reviewNotice}>{t("ถึงกำหนดทบทวนแล้ว ตรวจข้อมูลในระบบล่าสุดก่อนทำตามคำแนะนำ")}</p>}
  {c.causes&&<section><h3>{t("จุดที่ควรตรวจ")}</h3><p>{c.causes}</p></section>}
  <ol className={styles.adviceSteps}>{c.steps.map((step,i)=><li key={i}><h3>{step.title}</h3><p>{step.body}</p>{step.path&&<Link className={styles.stepLink} href={step.path} target="_blank" rel="noopener noreferrer">{t("เปิดหน้าที่ต้องดำเนินการ")}<ExternalLink size={14}/></Link>}</li>)}</ol>
  {c.verification&&<section><h3>{t("ตรวจหลังแก้ไข")}</h3><p>{c.verification}</p></section>}{c.escalation&&<section><h3>{t("ส่งต่อเมื่อ")}</h3><p>{c.escalation}</p></section>}
  {c.guide_path&&<Link className={styles.stepLink} href={c.guide_path} target="_blank" rel="noopener noreferrer"><BookOpen size={16}/>{t("อ่านคู่มือที่เกี่ยวข้อง")}</Link>}
 </article>;
}
export function AdviceCard({advice:a}:{advice:Advice}){
 const {t}=useI18n();return <div className={styles.adviceCard}><div><BookOpen size={17}/><strong>{a.title}</strong></div><p>{a.summary}</p><small>{t("ฉบับที่ {n}",{n:a.version})}{a.audience==="desk"?" · "+t("เฉพาะเจ้าหน้าที่"):""}</small><p className={styles.snapshotHint}>{t("นี่คือฉบับที่ส่งในแชต ตรวจบทความล่าสุดก่อนทำตาม")}</p><details><summary>{t("ดูขั้นตอนการแก้ปัญหา")}</summary><ArticleBody content={a} version={a.version}/></details><Link href={`/support/knowledge/${a.article_id}`} target="_blank" rel="noopener noreferrer" className={styles.stepLink}>{t("เปิดบทความล่าสุด")}<ExternalLink size={13}/></Link></div>;
}
export function KnowledgeSuggestions({query}:{query:string}){
 const s=useSupport();const {t}=useI18n();const search=useDebounced(query.trim());
 const {data}=useSWR<ArticlePage>(search.length>=2?["support-suggestions",s.me.id,apiUrl(""),search]:null,()=>api.get(`/support/knowledge?audience=public&q=${encodeURIComponent(search)}`),{onError:()=>{},errorRetryCount:0});
 if(!data?.articles.length)return null;
 return <div className={styles.suggestions}><strong>{t("คำตอบที่อาจช่วยได้")}</strong>{data.articles.slice(0,3).map(a=><Link key={a.id} href={`/support/knowledge/${a.id}`} target="_blank" rel="noopener noreferrer"><BookOpen size={15}/>{a.content.title}<ExternalLink size={13}/></Link>)}<small>{t("อ่านในแท็บใหม่ได้ และเปิดเรื่องสอบถามต่อได้เสมอ")}</small></div>;
}

function ArticleEditor({initial,dirty,cancel,saved}:{initial:Article|null;dirty:(value:boolean)=>void;cancel:()=>void;saved:(a:Article)=>void|Promise<void>}){
 const s=useSupport();const {t}=useI18n();const [base,setBase]=useState(initial);const [value,setValue]=useState<ArticleContent>(initial?.content??{...empty,steps:[{title:"",body:"",path:""}]});const [busy,setBusy]=useState(false);const [error,setError]=useState("");const edited=useRef(false);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(edited.current){e.preventDefault();}};const leave=(event:MouseEvent)=>{const link=event.target instanceof Element?event.target.closest<HTMLAnchorElement>("a[href]"):null;if(edited.current&&link&&link.target!=="_blank"&&!event.ctrlKey&&!event.metaKey&&!window.confirm(t("ยังมีการแก้ไขที่ไม่ได้บันทึก ต้องการออกจากร่างนี้หรือไม่?"))){event.preventDefault();event.stopPropagation();}};window.addEventListener("beforeunload",warn);document.addEventListener("click",leave,true);return()=>{window.removeEventListener("beforeunload",warn);document.removeEventListener("click",leave,true);};},[]);
 function update(patch:Partial<ArticleContent>){edited.current=true;dirty(true);setValue(current=>({...current,...patch}));}
 async function save(publish:boolean){if(busy)return;if(publish&&(!value.summary.trim()||!value.owner.trim()||!value.review_on||!value.steps.length||value.steps.some(step=>!step.title.trim()||!step.body.trim()))){setError(t("ก่อนเผยแพร่ ต้องมีคำอธิบาย ขั้นตอน ผู้ดูแลเนื้อหา และวันทบทวน"));return;}setBusy(true);setError("");try{const a=base?await api.put<Article>(`/support/knowledge/${base.id}`,{revision:base.revision,content:value}):await api.post<Article>("/support/knowledge",{revision:0,content:value});setBase(a);edited.current=false;dirty(false);const result=publish?await api.post<Article>(`/support/knowledge/${a.id}/state`,{action:"publish",revision:a.revision}):a;await saved(result);}catch(e){setError(errMessage(e));}finally{setBusy(false);}}
 return <form className={styles.articleEditor} onSubmit={e=>{e.preventDefault();void save(false);}}><div className={styles.editorToolbar}><h2>{base?t("แก้ไขร่างบทความ"):t("เขียนบทความ")}</h2><button type="button" className={styles.iconButton} aria-label={t("ยกเลิก")} onClick={cancel}><X size={19}/></button></div><p className={styles.knowledgeHint}>{t("เขียนจากวิธีที่ตรวจสอบแล้ว ไม่คัดลอกข้อมูลส่วนบุคคลจากบทสนทนา")}</p>
  <label>{t("ชื่อบทความ")}<input value={value.title} maxLength={160} required onChange={e=>update({title:e.target.value})}/></label><label>{t("อาการและสิ่งที่จะช่วยแก้")}<textarea value={value.summary} maxLength={700} rows={3} onChange={e=>update({summary:e.target.value})}/></label>
  <div className={styles.editorColumns}><label>{t("หมวดบทความ")}<input value={value.category} maxLength={60} onChange={e=>update({category:e.target.value})}/></label><label>{t("ผู้ที่อ่านได้")}<select aria-label={t("ผู้ที่อ่านได้")} value={value.audience} onChange={e=>update({audience:e.target.value as ArticleContent["audience"]})}><option value="public">{t("ผู้ใช้งานที่เข้าสู่ระบบ")}</option><option value="desk">{t("เฉพาะเจ้าหน้าที่")}</option></select></label></div>
  <label>{t("จุดที่ควรตรวจ")}<textarea value={value.causes} maxLength={1200} rows={3} onChange={e=>update({causes:e.target.value})}/></label>
  <fieldset className={styles.stepEditor}><legend>{t("ขั้นตอนการแก้ปัญหา")}</legend>{value.steps.map((step,i)=><div key={i}><div className={styles.editorToolbar}><strong>{t("ขั้นตอนที่ {n}",{n:i+1})}</strong><button type="button" className={styles.iconButton} aria-label={t("ลบขั้นตอนที่ {n}",{n:i+1})} onClick={()=>update({steps:value.steps.filter((_,index)=>index!==i)})}><X size={16}/></button></div><label>{t("ชื่อขั้นตอน")}<input value={step.title} maxLength={160} onChange={e=>update({steps:value.steps.map((v,index)=>index===i?{...v,title:e.target.value}:v)})}/></label><label>{t("วิธีดำเนินการ")}<textarea value={step.body} maxLength={1200} rows={3} onChange={e=>update({steps:value.steps.map((v,index)=>index===i?{...v,body:e.target.value}:v)})}/></label><label>{t("ลิงก์หน้าในระบบ (ถ้ามี)")}<input placeholder="/ta" value={step.path} maxLength={300} onChange={e=>update({steps:value.steps.map((v,index)=>index===i?{...v,path:e.target.value}:v)})}/></label></div>)}<button type="button" className={styles.secondary} disabled={value.steps.length>=12} onClick={()=>update({steps:[...value.steps,{title:"",body:"",path:""}]})}><Plus size={16}/>{t("เพิ่มขั้นตอน")}</button></fieldset>
  <label>{t("ตรวจหลังแก้ไข")}<textarea value={value.verification} maxLength={1200} rows={3} onChange={e=>update({verification:e.target.value})}/></label><label>{t("ส่งต่อเมื่อ")}<textarea value={value.escalation} maxLength={1200} rows={3} onChange={e=>update({escalation:e.target.value})}/></label><label>{t("ลิงก์คู่มือเดิม (ถ้ามี)")}<input placeholder="/docs/ta" value={value.guide_path} maxLength={300} onChange={e=>update({guide_path:e.target.value})}/></label>
  <div className={styles.editorColumns}><label>{t("ผู้ดูแลเนื้อหา")}<input value={value.owner} maxLength={120} onChange={e=>update({owner:e.target.value})}/></label><label>{t("ทบทวนภายใน")}<input type="date" value={value.review_on} onChange={e=>update({review_on:e.target.value})}/></label></div><p className={styles.knowledgeHint}>{t("ก่อนเผยแพร่ ต้องมีคำอธิบาย ขั้นตอน ผู้ดูแลเนื้อหา และวันทบทวน")}</p>
  {error&&<p className={styles.error} role="alert">{error}</p>}<div className={styles.editorToolbar}><button className={styles.secondary} disabled={busy||!value.title.trim()}>{busy?t("กำลังบันทึก…"):t("บันทึกฉบับร่าง")}</button>{s.meta?.admin&&<button type="button" className={styles.primary} disabled={busy||!value.title.trim()} onClick={()=>void save(true)}>{t("บันทึกและเผยแพร่")}</button>}</div>
 </form>;
}

export function AdvicePicker({internal,choose}:{internal:boolean;choose:(a:Advice)=>void}){
 const {t}=useI18n();const [mode,setMode]=useState<"public"|"desk">("public");const selected=internal?mode:"public";
 return <><div className={styles.tabs}><button aria-pressed={selected==="public"} onClick={()=>setMode("public")}>{t("คำแนะนำผู้ใช้งาน")}</button>{internal&&<button aria-pressed={selected==="desk"} onClick={()=>setMode("desk")}><ShieldCheck size={14}/>{t("คู่มือเจ้าหน้าที่")}</button>}</div><KnowledgeBrowser key={selected} mode={selected} onChoose={choose}/></>;
}
