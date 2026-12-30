import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';

const port = 3357, routeName = `worklog-status-regression-${process.pid}`;
const dir = path.resolve('app', routeName), out = path.resolve('../outputs/worklog-status-20261230');
const params = {tcId:'status-course'};
const empty = {regular:{people:[]},special:{people:[]},over_budget:false,dropped_baht:0};
const forecast = {...empty,regular:{people:[{ta_id:'ta',name:'ธีรภัทร เสริมศรี',level:'undergrad',months:[{year_month:'2026-11',baht:120,paid_baht:120},{year_month:'2026-12',baht:1000,paid_baht:1000}],baht:1120,paid_baht:1120}]}};
const base = {period_id:'nov',period_label:'พฤศจิกายน 2569',year_month:'2569-11',due_date:'2027-01-17',is_closed:false,ta_id:'ta',ta_name:'ธีรภัทร เสริมศรี',status:'pending',worklog_total:2,worklog_unapproved:2,worklog_counts:{draft:2,submitted:0,rejected:0,approved:0,forfeited:0}};
await mkdir(dir); await mkdir(out,{recursive:true});
await writeFile(path.join(dir,'page.tsx'),`"use client";
import {Suspense} from 'react';
import {useSearchParams} from 'next/navigation';
import {CourseSubmissionPanel} from '../components/CourseSubmissionPanel';
import Reports from '../lecturer/courses/[tcId]/reports/page';
import Reminders from '../ta/(home)/reminders/page';
import {I18nProvider} from '../lib/i18n/client';
import en from '../../messages/en.json';
const params=Promise.resolve(${JSON.stringify(params)});
function Content(){const q=useSearchParams();return <I18nProvider locale={q.get('lang')==='en'?'en':'th'} messages={q.get('lang')==='en'?en:{}}><main className="mx-auto w-full max-w-6xl min-w-0 p-4"><>{q.get('view')==='reminders'?<Reminders/>:<><CourseSubmissionPanel tcId="status-course" role={q.get('role')==='staff'?'staff':'lecturer'}/><Reports params={params}/></>}</></main></I18nProvider>}
export default function Test(){return <Suspense><Content/></Suspense>}`);
let log='', browser;
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--webpack','--hostname','127.0.0.1','--port',String(port)],{env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
const results=[];
try{
 for(let i=0;;i++){
  if(server.exitCode!==null||i>120)throw Error(log);
  try{if((await fetch(`http://127.0.0.1:${port}/${routeName}`,{signal:AbortSignal.timeout(4000)})).ok)break}catch{}
  await new Promise(r=>setTimeout(r,500));
 }
 browser=await chromium.launch({channel:'chrome'});
 for(const width of (process.env.STATUS_WIDTHS||'1440,390').split(',').map(Number))for(const scenario of (process.env.STATUS_SCENARIOS||'draft,mixed,closed,approved,exported,finance,empty,legacy,english,staff,ta-reminders').split(',')){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const row=structuredClone(base);
  if(scenario==='mixed'){row.worklog_total=10;row.worklog_unapproved=6;row.worklog_counts={draft:2,submitted:3,rejected:1,approved:4,forfeited:0}}
  if(scenario==='closed'){row.is_closed=true;row.worklog_counts={draft:0,submitted:0,rejected:0,approved:0,forfeited:2}}
  if(['approved','exported','finance'].includes(scenario)){row.worklog_unapproved=0;row.worklog_counts={draft:0,submitted:0,rejected:0,approved:2,forfeited:0}}
  if(scenario==='exported')row.status='exported';
  if(scenario==='finance')row.status='finance_sent';
  if(scenario==='empty'){row.worklog_total=0;row.worklog_unapproved=0;row.worklog_counts={draft:0,submitted:0,rejected:0,approved:0,forfeited:0}}
  if(scenario==='legacy')delete row.worklog_counts;
  await page.route('**/api/v1/**',async route=>{
   const p=new URL(route.request().url()).pathname.replace('/api/v1','');let data=[];
   if(p==='/auth/heartbeat')data={ok:true};
   if(p==='/me')data={id:'lecturer',roles:['lecturer']};
   if(p==='/teaching-courses/status-course')data={id:'status-course',code:'CP321003',name_th:'OBJECT ORIENTED CONCEPTS AND PROGRAMMING',lecturers:[],can_manage_ta:true};
   if(p.endsWith('/submission-timeline'))data=[row];
   if(p==='/me/submission-periods')data=[{...base,label:base.period_label,starts_on:'2026-01-01',due_date:'2099-01-17',teaching_course_id:'status-course',course_code:'CP321003',course_name_th:'OBJECT ORIENTED CONCEPTS AND PROGRAMMING',worklog_total:10,worklog_unapproved:6,worklog_waiting_ta:3,worklog_waiting_lecturer:3,worklog_rejected:1,worklog_approved_hrs:4}];
   if(p.endsWith('/timeline'))data={...base,worklog_counts:{draft:2,submitted:3,rejected:1,approved:4,forfeited:0}};
   if(p.endsWith('/budget-settlement'))data={committed:empty,forecast,settlement_mode:'chronological',can_change_mode:false};
   return route.fulfill({json:data});
  });
  await page.goto(`http://127.0.0.1:${port}/${routeName}?lang=${scenario==='english'?'en':'th'}&role=${scenario==='staff'?'staff':'lecturer'}&view=${scenario==='ta-reminders'?'reminders':'reports'}`);
  if(scenario==='ta-reminders'){
   for(const label of ['TA ยังไม่ส่งอนุมัติ 2 รายการ','รออาจารย์ตรวจ 3 รายการ','ส่งกลับให้ TA แก้ไข 1 รายการ','อาจารย์อนุมัติแล้ว 4 รายการ'])await expect(page.getByText(label,{exact:true})).toBeVisible();
   await page.getByRole('button',{name:'ดูขั้นตอน',exact:true}).click();
   await expect(page.getByText('รายการที่ TA ยังไม่ส่งจะยังไม่ปรากฏในคิวอนุมัติของอาจารย์')).toBeVisible();
   await expect(page.getByText('TA ต้องแก้ไขและส่งอนุมัติอีกครั้ง รายการจึงจะกลับเข้าคิวอาจารย์')).toBeVisible();
   await page.screenshot({path:path.join(out,`ta-reminders-${width}.png`),fullPage:true});
   expect(errors).toEqual([]);results.push({width,scenario,status:'passed'});console.log('PASS',width,scenario);await page.close();continue;
  }
  await page.getByRole('button',{name:/ธีรภัทร เสริมศรี/}).click();
  const statuses=page.getByRole('row').filter({hasText:'พฤศจิกายน 2569'});
  if(['draft','staff'].includes(scenario)){
   await expect(statuses).toContainText('TA ยังไม่ส่งอนุมัติ 2 รายการ');
   await expect(statuses).not.toContainText('รออาจารย์');
  }
  if(scenario==='mixed')for(const label of ['TA ยังไม่ส่งอนุมัติ 2 รายการ','รออาจารย์ตรวจ 3 รายการ','ส่งกลับให้ TA แก้ไข 1 รายการ','อาจารย์อนุมัติแล้ว 4 รายการ'])await expect(statuses).toContainText(label);
  if(scenario==='closed'){await expect(statuses).toContainText('ไม่ได้ส่งภายในกำหนด 2 รายการ');await expect(statuses).not.toContainText('รออาจารย์');await expect(statuses).not.toContainText('รอเจ้าหน้าที่')}
  if(scenario==='approved')await expect(statuses).toContainText('รอเจ้าหน้าที่ตรวจสอบและส่งออกเอกสาร');
  if(scenario==='exported')await expect(statuses).toContainText('ส่งออกเอกสารแล้ว รอส่งให้การเงิน');
  if(scenario==='finance')await expect(statuses).toContainText('ส่งเอกสารให้การเงินแล้ว');
  if(scenario==='empty')await expect(statuses).toContainText('ไม่มีรายการเดือนนี้');
  if(scenario==='legacy'){await expect(statuses).toContainText('ยังอนุมัติไม่ครบ 2 รายการ');await expect(statuses).not.toContainText('รออาจารย์')}
  if(scenario==='english')await expect(statuses).toContainText('TA has not submitted: 2 entries');
  if(scenario!=='english'){
   const approved=page.getByRole('button',{name:'เฉพาะที่อนุมัติแล้ว',exact:true});
   await expect(approved).toHaveAttribute('aria-pressed','true');
   await expect(page.getByText('ยังไม่มียอดจากรายการที่อนุมัติแล้ว เลือกประมาณการรวมฉบับร่างเพื่อดูยอดที่อาจเบิกได้')).toBeVisible();
   await expect(page.getByText('฿1,120',{exact:true})).toHaveCount(0);
   await page.getByRole('button',{name:'ประมาณการรวมฉบับร่าง',exact:true}).click();
   await expect(page.getByText('฿1,120',{exact:true}).first()).toBeVisible();
   await expect(page.getByText('ยอดประมาณการ รวมบันทึกเวลาที่อนุมัติแล้ว', {exact:false})).toBeVisible();
   await approved.click();await expect(page.getByText('฿1,120',{exact:true})).toHaveCount(0);
  }
  if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)){
   await page.screenshot({path:path.join(out,`overflow-${scenario}-${width}.png`),fullPage:true});
   console.log(await page.evaluate(()=>[...document.querySelectorAll('main *')].filter(e=>e.getBoundingClientRect().right>innerWidth+2).slice(0,16).map(e=>({tag:e.tagName,cls:e.className,width:e.getBoundingClientRect().width,text:e.textContent?.slice(0,80)}))));
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
  if(['draft','mixed','closed','english'].includes(scenario))await page.screenshot({path:path.join(out,`${scenario}-${width}.png`),fullPage:true});
  results.push({width,scenario,status:'passed'});console.log('PASS',width,scenario);await page.close();
 }
 await writeFile(path.join(out,process.env.STATUS_SCENARIOS?'browser-extra-results.json':'browser-results.json'),JSON.stringify(results,null,2));
}catch(e){console.error(log.slice(-2500));throw e}
finally{await browser?.close();server.kill('SIGTERM');await new Promise(r=>server.exitCode===null?server.once('exit',r):r());await rm(dir,{recursive:true,force:true});await rm(path.resolve('.next/dev/types/app',routeName),{recursive:true,force:true});await rm(path.resolve('.next/dev/types/validator.ts'),{force:true})}
