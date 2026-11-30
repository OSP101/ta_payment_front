"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX, MessageCircle, X } from "lucide-react";
import { api, apiUrl } from "../../lib/api";
import { useI18n } from "../../lib/i18n/client";
import styles from "./support.module.css";

type Attention = { ticket_id: string; seq: number; generation: number; unread: boolean };
type AttentionPage = { alerts: Attention[]; sound_leader: boolean };
const SoundContext = createContext({ enabled: true, ready: false, unread: 0, connected: false, sendTyping: (_ticket: string) => {}, toggle: () => {} });
export const useSupportNotifications = () => useContext(SoundContext);

/** Small notification runtime on every signed-in page. Chat history/drafts still
 * belong only to the Help Center; this runtime receives routing metadata. */
export default function SupportNotifications({ userId, children }: { userId?: string; children: React.ReactNode }) {
 const { t } = useI18n();
 const [enabled, setEnabled] = useState(true);
 const [ready, setReady] = useState(false);
 const [connected,setConnected]=useState(false); const socketRef=useRef<WebSocket | null>(null); const lastTyping=useRef(0);
 const sendTyping=useCallback((ticket:string)=>{if(socketRef.current?.readyState===WebSocket.OPEN&&Date.now()-lastTyping.current>2200){lastTyping.current=Date.now();socketRef.current.send(JSON.stringify({type:"typing",ticket_id:ticket}));}},[]);
 const [unread, setUnread] = useState(0);
 const [notice, setNotice] = useState<Attention | null>(null);
 const audio = useRef<AudioContext | null>(null);
 const enabledRef = useRef(true); const readyRef = useRef(false);
 const pollRef = useRef<() => void>(() => {});
 const armRef = useRef<() => void>(() => {});
 const scope = `${userId ?? ""}:${apiUrl("")}`;
 useEffect(() => {
  if (!userId) return;
  try { enabledRef.current = localStorage.getItem(`support-sound:${scope}`) !== "off"; } catch { /* private browser */ }
  setEnabled(enabledRef.current);
  const arm = () => {
   if (!enabledRef.current || (audio.current?.state === "running" && readyRef.current)) return;
   try {
    const context = audio.current ??= new AudioContext();
    const changed = () => { readyRef.current = enabledRef.current && context.state === "running"; setReady(readyRef.current); pollRef.current(); };
    context.onstatechange = changed;
    void context.resume().then(changed).catch(() => { readyRef.current = false; setReady(false); });
   } catch { readyRef.current = false; setReady(false); }
  };
  armRef.current = arm;
  const storage = (event: StorageEvent) => {
   if (event.key !== `support-sound:${scope}`) return;
   enabledRef.current = event.newValue !== "off"; setEnabled(enabledRef.current);
   if (!enabledRef.current) { readyRef.current = false; setReady(false); } else arm();
   pollRef.current();
  };
  const gesture=(event:Event)=>{if(!(event.target instanceof Element)||!event.target.closest("[data-support-sound]"))arm();};
  window.addEventListener("pointerdown", gesture); window.addEventListener("keydown", gesture); window.addEventListener("storage", storage);
  return () => { window.removeEventListener("pointerdown", gesture); window.removeEventListener("keydown", gesture); window.removeEventListener("storage", storage); audio.current?.close().catch(() => {}); audio.current = null; readyRef.current = false; };
 }, [scope, userId]);
 useEffect(() => {
  if (!userId) return;
  const client = crypto.randomUUID();
  let stopped = false, busy = false, baseline = false, queued = false;
  let seen = new Map<string, number>();
  let socket: WebSocket | undefined, retry: ReturnType<typeof setTimeout> | undefined, debounce: ReturnType<typeof setTimeout> | undefined;
  let backoff = 0; let hide: ReturnType<typeof setTimeout> | undefined;
  const chime = (alerts: Attention[]) => {
   const context = audio.current;
   if (!context || context.state !== "running" || !enabledRef.current) return;
   const claim = () => {
    const fresh = alerts.filter(a => {
     try { return Number(localStorage.getItem(`support-heard:${scope}:${a.ticket_id}`) ?? 0) < a.generation; } catch { return true; }
    });
    if (!fresh.length) return;
    try { for (const a of fresh) localStorage.setItem(`support-heard:${scope}:${a.ticket_id}`, String(a.generation)); } catch { /* server also elects one sound tab */ }
    // Original two-note cue; no external audio download or Messenger recording.
    const now = context.currentTime;
    for (const [offset, frequency] of [[0, 784], [.13, 1046]] as const) {
     const tone = context.createOscillator(); const gain = context.createGain(); tone.type = "sine"; tone.frequency.value = frequency;
     gain.gain.setValueAtTime(0, now + offset); gain.gain.linearRampToValueAtTime(.09, now + offset + .012); gain.gain.exponentialRampToValueAtTime(.001, now + offset + .23);
     tone.connect(gain); gain.connect(context.destination); tone.onended = () => { tone.disconnect(); gain.disconnect(); };
     tone.start(now + offset); tone.stop(now + offset + .25);
    }
   };
   if (navigator.locks) void navigator.locks.request(`support-sound:${scope}`, { ifAvailable: true }, lock => { if (lock && !stopped) claim(); }).catch(() => {});
   else claim();
  };
  const poll = async () => {
   if (stopped) return;
   if (busy) { queued = true; return; } busy = true;
   try {
    const page = await api.post<AttentionPage>("/support/attention", { client_id: client, sound_ready: enabledRef.current && readyRef.current });
    if (stopped) return;
    setUnread(page.alerts.filter(a=>a.unread).length);
    const fresh = page.alerts.filter(a => a.generation > (seen.get(a.ticket_id) ?? 0));
    seen = new Map(page.alerts.map(a => [a.ticket_id, a.generation]));
    if (baseline && fresh.length) {
     setNotice(fresh[0]); clearTimeout(hide); hide = setTimeout(() => setNotice(null), 10000);
     if (page.sound_leader) chime(fresh);
    }
    baseline = true;
   } catch { /* existing API handles expired auth; socket/poll will retry network failures */ }
   finally { busy = false; if (queued && !stopped) { queued = false; debounce = setTimeout(() => void poll(), 500); } }
  };
  const requestPoll = () => { clearTimeout(debounce); debounce = setTimeout(() => void poll(), 100); };
  pollRef.current = requestPoll;
  const connect = () => {
   if (stopped) return;
   const url = new URL(apiUrl("/support/events"), location.origin); url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
   socket = new WebSocket(url);socketRef.current=socket;
   socket.onopen = () => { if(stopped)return;setConnected(true);backoff = 0; requestPoll();window.dispatchEvent(new Event("support:changed")); };
   socket.onmessage = event => { if(stopped)return;try {const data=JSON.parse(event.data);if(data.type==="invalidate"){requestPoll();window.dispatchEvent(new Event("support:changed"));}if(data.type==="typing"&&typeof data.ticket_id==="string")window.dispatchEvent(new CustomEvent("support:typing",{detail:data}));}catch { /* invalid frame */ } };
   socket.onclose = () => { if (!stopped) {setConnected(false);retry = setTimeout(connect, Math.min(30000, 1000 * 2 ** Math.min(backoff++, 5)) + Math.random() * 500); } };
   socket.onerror = () => socket?.close();
  };
  const release=()=>{try{navigator.sendBeacon(apiUrl("/support/attention"),new Blob([JSON.stringify({client_id:client,sound_ready:false})],{type:"application/json"}));}catch{/* the 75-second lease is the crash fallback */}};
  window.addEventListener("pagehide",release);window.addEventListener("pageshow",requestPoll);
  void poll(); connect();
  const timer = setInterval(() => void poll(), 20000);
  const online = () => { requestPoll(); if (socket?.readyState !== WebSocket.OPEN && socket?.readyState !== WebSocket.CONNECTING) { clearTimeout(retry); connect(); } };
  window.addEventListener("online", online); window.addEventListener("focus", requestPoll); document.addEventListener("visibilitychange", requestPoll);
  return () => { stopped = true; release();window.removeEventListener("pagehide",release);window.removeEventListener("pageshow",requestPoll); pollRef.current = () => {}; clearInterval(timer); clearTimeout(retry); clearTimeout(debounce); clearTimeout(hide); socket?.close();socketRef.current=null; window.removeEventListener("online", online); window.removeEventListener("focus", requestPoll); document.removeEventListener("visibilitychange", requestPoll); };
 }, [scope, userId]);
 function toggle() {
  if (enabledRef.current && readyRef.current) { enabledRef.current = false; readyRef.current = false; setReady(false); }
  else { enabledRef.current = true; armRef.current(); }
  setEnabled(enabledRef.current);
  try { localStorage.setItem(`support-sound:${scope}`, enabledRef.current ? "on" : "off"); } catch { /* preferences are optional */ }
  pollRef.current();
 }
 return <SoundContext.Provider value={{ enabled, ready, unread, connected,sendTyping, toggle }}>{children}{userId && notice && <div className={styles.chatNotice} role="status"><a href={`/support/tickets/${notice.ticket_id}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={24}/><span><strong>{t("มีข้อความใหม่ในศูนย์ช่วยเหลือ")}</strong><small>{t("เปิดบทสนทนาเพื่ออ่านและตอบกลับ")}</small></span></a><button aria-label={t("ปิดการแจ้งเตือน")} onClick={() => setNotice(null)}><X size={18}/></button></div>}</SoundContext.Provider>;
}
export function SupportSoundToggle() {
 const { enabled, ready, toggle } = useSupportNotifications(); const { t } = useI18n();
 const label = enabled && ready ? t("ปิดเสียงแจ้งเตือนแชต") : t("เปิดเสียงแจ้งเตือนแชต");
 return <button data-support-sound type="button" className={styles.soundToggle} onClick={toggle} aria-label={label} title={label} aria-pressed={enabled && ready}>{enabled && ready ? <Volume2 size={19}/> : <VolumeX size={19}/>}</button>;
}
