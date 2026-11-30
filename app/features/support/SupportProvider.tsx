"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { api, apiUrl, type Me } from "../../lib/api";
import { useSupportNotifications } from "./SupportNotifications";
import type { Draft, PendingMessage, SupportMeta, Ticket } from "./types";

interface SupportContextValue {
 me: Me; meta?: SupportMeta; tickets: Ticket[]; queue: Ticket[]; loading: boolean; error: unknown;
 selected: string | null; select: (id: string) => void;
 refresh: () => void; version: number; connected: boolean;
 drafts: Record<string, Draft>; saveDraft: (key: string, draft: Draft | ((current: Draft) => Draft)) => void;
 pending: Record<string, PendingMessage[]>; setPending: (ticket: string, update: (current: PendingMessage[]) => PendingMessage[]) => void;
 typing: Record<string, number>; sendTyping: (ticket: string) => void;
}
const SupportContext = createContext<SupportContextValue | null>(null);
export function useSupport() { const value = useContext(SupportContext); if (!value) throw new Error("SupportProvider missing"); return value; }
export default function SupportProvider({ me, children }: { me: Me; children: React.ReactNode }) {
 const scope = `${me.id}:${apiUrl("")}`;
 const [selected, setSelected] = useState<string | null>(null);
 const {connected,sendTyping}=useSupportNotifications();
 const [version, setVersion] = useState(0);
 const [drafts, setDrafts] = useState<Record<string, Draft>>({});
 const [pending, updatePending] = useState<Record<string, PendingMessage[]>>({});
 const [typing, setTyping] = useState<Record<string, number>>({});
 const [restoredScope,setRestoredScope]=useState("");
 useEffect(()=>{
  setDrafts({});updatePending({});
  try { const saved=JSON.parse(sessionStorage.getItem(`support-drafts:${scope}`) ?? "null");
   if(saved?.expires>Date.now()&&saved.drafts&&typeof saved.drafts==="object"){
    const valid:Record<string,Draft>={};
    for(const [key,value] of Object.entries(saved.drafts).slice(-30)){const d=value as Draft;if(d&&typeof d.body==="string"&&d.body.length<=16000&&Array.isArray(d.attachments)&&d.attachments.length<=5&&d.attachments.every(a=>a&&typeof a.id==="string"&&typeof a.filename==="string"&&typeof a.mime==="string"&&typeof a.size==="number")){valid[key]={body:d.body,attachments:d.attachments};}}
    setDrafts(valid);
   }
  }catch{/* Storage may be unavailable in a private browser. */}setRestoredScope(scope);
 },[scope]);
 useEffect(()=>{if(restoredScope!==scope)return;try{const nonempty=Object.fromEntries(Object.entries(drafts).filter(([,d])=>d.body||d.attachments.length).slice(-30).map(([key,d])=>[key,{body:d.body,attachments:d.attachments}]));if(Object.keys(nonempty).length)sessionStorage.setItem(`support-drafts:${scope}`,JSON.stringify({expires:Date.now()+30*60000,drafts:nonempty}));else sessionStorage.removeItem(`support-drafts:${scope}`);}catch{/* Chat still works when storage is full or blocked. */}},[drafts,scope,restoredScope]);
 const meta = useSWR<SupportMeta>(["support-meta", scope], () => api.get("/support/meta"), { errorRetryCount: 1, onError: () => {} });
 const own = useSWR<Ticket[]>(meta.data ? ["support-own", scope] : null, () => api.get("/support/tickets"), { refreshInterval: connected ? 30000 : 5000, errorRetryCount: 1, onError: () => {} });
 const desk = useSWR<Ticket[]>(meta.data?.desk ? ["support-desk", scope] : null, () => api.get("/support/tickets?desk=1"), { refreshInterval: connected ? 30000 : 5000, errorRetryCount: 1, onError: () => {} });
 const refreshRef = useRef(() => {});
 const refresh = useCallback(() => { void own.mutate(); void desk.mutate(); void meta.mutate(); setVersion(v => v + 1); }, [own.mutate, desk.mutate, meta.mutate]);
 useEffect(() => { refreshRef.current = refresh; }, [refresh]);
 useEffect(()=>{
  let cancelled=false;
  const changed=()=>refreshRef.current();
  const typing=(event:Event)=>{const id=(event as CustomEvent<{ticket_id:string}>).detail.ticket_id;const until=Date.now()+4500;setTyping(current=>({...current,[id]:until}));setTimeout(()=>{if(!cancelled)setTyping(current=>current[id]===until?{...current,[id]:0}:current);},4500);};
  window.addEventListener("support:changed",changed);window.addEventListener("support:typing",typing);
  return()=>{cancelled=true;window.removeEventListener("support:changed",changed);window.removeEventListener("support:typing",typing);};
 },[scope]);
 const saveDraft = useCallback((key: string, draft: Draft | ((current: Draft) => Draft)) => setDrafts(current => ({ ...current, [key]: typeof draft === "function" ? draft(current[key] ?? {body:"",attachments:[]}) : draft })), []);
 const setPending = useCallback((ticket: string, update: (current: PendingMessage[]) => PendingMessage[]) => updatePending(current => ({ ...current, [ticket]: update(current[ticket] ?? []) })), []);
 const select = useCallback((id: string) => { setSelected(id); }, []);
 const value = useMemo(() => ({ me, meta: meta.data, tickets: own.data ?? [], queue: desk.data ?? [], loading: meta.isLoading || own.isLoading, error: meta.error || own.error, selected, select, refresh, version, connected, drafts, saveDraft, pending, setPending, typing, sendTyping }), [me, meta.data, own.data, desk.data, meta.isLoading, own.isLoading, meta.error, own.error, selected, select, refresh, version, connected, drafts, saveDraft, pending, setPending, typing, sendTyping]);
 return <SupportContext.Provider value={value}>{children}</SupportContext.Provider>;
}
