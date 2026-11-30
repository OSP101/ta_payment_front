"use client";
import {useLayoutEffect,useRef,useState,type RefObject,type ReactNode} from "react";
import type {Message} from "./types";
import styles from "./support.module.css";
// Measured rows keep the DOM bounded while preserving variable-height images,
// advice cards and edits. Small conversations retain ordinary document layout.
export default function VirtualMessages({messages,scroll,render}:{messages:Message[];scroll:RefObject<HTMLDivElement|null>;render:(message:Message)=>ReactNode}){
 const root=useRef<HTMLDivElement>(null);const heights=useRef(new Map<string,number>());const [range,setRange]=useState({first:0,last:80});const [measureVersion,setMeasureVersion]=useState(0);const virtual=messages.length>150;
 const sizes=messages.map(m=>heights.current.get(m.id)??130);const offsets=[0];for(const h of sizes)offsets.push(offsets.at(-1)!+h);
 const total=offsets.at(-1)!;
 useLayoutEffect(()=>{if(!virtual)return;const el=scroll.current,node=root.current;if(!el||!node)return;let frame=0;const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const origin=node.getBoundingClientRect().top-el.getBoundingClientRect().top+el.scrollTop;const top=Math.max(0,el.scrollTop-origin-800),bottom=el.scrollTop-origin+el.clientHeight+800;let first=0;while(first<messages.length&&offsets[first+1]<top)first++;let last=first;while(last<messages.length&&offsets[last]<bottom)last++;setRange(r=>r.first===first&&r.last===last?r:{first,last});});};update();el.addEventListener("scroll",update,{passive:true});const observer=new ResizeObserver(update);observer.observe(el);return()=>{cancelAnimationFrame(frame);observer.disconnect();el.removeEventListener("scroll",update);};},[virtual,messages.length,total,measureVersion,scroll]);
 useLayoutEffect(()=>{if(!virtual||!root.current)return;const el=scroll.current;let frame=0;const observer=new ResizeObserver(entries=>{const atBottom=!!el&&el.scrollHeight-el.scrollTop-el.clientHeight<90;let changed=false;for(const entry of entries){const id=(entry.target as HTMLElement).dataset.messageId!;const height=(entry.target as HTMLElement).offsetHeight;if(Math.abs((heights.current.get(id)??130)-height)>1){heights.current.set(id,height);changed=true;}}if(changed){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{setMeasureVersion(v=>v+1);if(atBottom&&el)el.scrollTop=el.scrollHeight;});}});root.current.querySelectorAll<HTMLElement>("[data-message-id]").forEach(n=>observer.observe(n));return()=>{cancelAnimationFrame(frame);observer.disconnect();};},[virtual,range.first,range.last,messages,scroll]);
 if(!virtual)return <>{messages.map(render)}</>;
 const first=Math.min(range.first,messages.length-1),last=Math.max(first+1,Math.min(range.last,messages.length));
 return <div ref={root} className={styles.virtualMessages}><div aria-hidden style={{height:offsets[first],flexShrink:0}}/>{messages.slice(first,last).map(m=><div className={styles.virtualRow} key={m.id} data-message-id={m.id}>{render(m)}</div>)}<div aria-hidden style={{height:Math.max(0,total-offsets[last]),flexShrink:0}}/></div>;
}
