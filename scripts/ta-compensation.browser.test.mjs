import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile, rm, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';

const port = Number(process.env.TA_COMPENSATION_TEST_PORT || 3333);
const routeName = `ta-compensation-regression-${process.pid}`;
const dir = path.resolve('app', routeName);
const courseId = '7a71ae1b-e38a-44ba-bb87-41acd4ca0003';
const termId = '7a71ae1b-e38a-44ba-bb87-41acd4ca0004';
const out = path.resolve(process.env.TA_COMPENSATION_SCREENSHOTS || '/tmp/ta-compensation-screenshots');
const pause = ms => new Promise(r => setTimeout(r, ms));
const amounts = (earned, paid) => ({ earned_baht: earned, claimable_baht: paid, shortfall_baht: Math.round((earned-paid)*100)/100 });
const month = (ym, earned, paid, status='pending') => ({ year_month: ym, committed: amounts(earned,paid), forecast: amounts(earned,paid), status, finalized: ['exported','finance_sent'].includes(status) });
const full = { teaching_course_id: courseId, committed: amounts(3000,2400), forecast: amounts(3000,2400), has_pending: false, months: [month('2026-06',1500,1200),month('2026-07',1500,1200)], calculated_at: '2026-12-23T07:00:00Z' };
let browser, server, log='';
const results=[];
try {
 await mkdir(dir);await mkdir(out,{recursive:true});
 await writeFile(path.join(dir,'page.tsx'),`"use client";
import {Suspense} from 'react';
import {useSearchParams} from 'next/navigation';
import Overview from '../ta/courses/[tcId]/page';
import Home from '../ta/(home)/page';
import Worklog from '../ta/courses/[tcId]/worklog/page';
import {I18nProvider} from '../lib/i18n/client';
import en from '../../messages/en.json';
const params=Promise.resolve({tcId:'${courseId}'});
function Content(){const q=useSearchParams();const content=q.get('view')==='home'?<Home/>:q.get('view')==='worklog'?<Worklog params={params}/>:<Overview params={params}/>;return q.get('lang')==='en'?<I18nProvider locale="en" messages={en}>{content}</I18nProvider>:content;}
export default function Test(){return <Suspense><Content/></Suspense>}`);
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--webpack','--port',String(port)],{env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
 for(let i=0;;i++){
  if(server.exitCode!==null||i>120)throw Error(log);
  try{if((await fetch(`http://localhost:${port}/${routeName}`,{signal:AbortSignal.timeout(4000)})).ok)break;}catch{}
  await pause(500);
 }
 browser=await chromium.launch({channel:process.env.USERS_CHROME_CHANNEL||'chrome'});
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  const mobile=viewport.width<500;
  for(const scenario of ['approved-short','forecast-short','zero-paid','full-budget','loading','error-retry','legacy','frozen','one-cent','long-amount','home-short','home-full','worklog-short','english','dark']){
   const page=await browser.newPage({viewport});const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const data=structuredClone(full);let failed=true,finish;
   const delayed=new Promise(r=>finish=r);
   if(scenario==='forecast-short'){data.committed=amounts(1000,1000);data.forecast=amounts(3000,2400);data.has_pending=true;data.months[0].committed=amounts(1000,1000);data.months[1].committed=amounts(0,0);}
   if(scenario==='zero-paid'){data.committed=amounts(3000,0);data.forecast=amounts(3000,0);data.months=[month('2026-06',3000,0)];}
   if(scenario==='full-budget'||scenario==='home-full'){data.committed=amounts(3000,3000);data.forecast=amounts(3000,3000);data.months=[month('2026-06',3000,3000)];}
   if(scenario==='legacy'){data.committed=null;data.forecast=null;data.unavailable_reason='legacy_statement';data.months=[];}
   if(scenario==='frozen'){data.months=[month('2026-06',1500,1200,'exported'),month('2026-07',1500,1200)];}
   if(scenario==='one-cent'){data.committed=amounts(100,99.99);data.forecast=amounts(100,99.99);data.months=[month('2026-06',100,99.99)];}
   if(scenario==='long-amount'){data.committed=amounts(12345678901.23,12345678000);data.forecast=data.committed;data.months=[];}
   const course={id:courseId,term_id:termId,code:'CC363001',name_th:'รายวิชาทดสอบคำเตือนค่าตอบแทน',num_students:40,num_students_regular:40,num_students_special:0,sections:[]};
   await page.route('**/api/v1/**',async route=>{
    const url=new URL(route.request().url()),pathname=url.pathname.replace('/api/v1','');
    if(pathname===`/me/teaching-courses/${courseId}/compensation`){
     if(scenario==='loading')await delayed;
     if(scenario==='error-retry'&&failed)return route.fulfill({status:500,json:{error:'test read failure'}});
     return route.fulfill({json:data});
    }
    let body=[];
    if(pathname==='/auth/heartbeat')body={ok:true};
    if(pathname==='/me')body={id:'ta-fixture',roles:['ta'],first_name:'ทดสอบ',last_name:'ผู้ช่วยสอน',study_level:'undergrad',profile_completed:true};
    if(pathname==='/terms')body=[{id:termId,academic_year:2569,semester:1,is_active:true}];
    if(pathname==='/me/ta-courses')body=[course];
    if(pathname===`/teaching-courses/${courseId}`)body=course;
    if(pathname==='/me/profile')body={student_id:'690000001-1',status:'approved',nationality:'thai'};
    if(pathname==='/me/schedule')body={locked:false,blocks:[{id:'class',day_of_week:1,start_time:'08:00',end_time:'09:00'}]};
    if(pathname==='/me/documents')body=['national_id','bank_book','creditor_form'].map(kind=>({kind,status:'approved'}));
    if(pathname==='/dashboard/ta/me')body=[{teaching_course_id:courseId,stage:'approved',hours_approved:60,hours_approved_regular:60,hours_approved_special:0,hours_pending:0,estimated_baht:3000,estimated_baht_regular:3000,estimated_baht_special:0}];
    if(pathname==='/me/assignments')body=[{id:'assignment',teaching_course_id:courseId,section_id:'section',sec_no:'1',track:'regular',level:'undergrad'}];
    if(pathname===`/teaching-courses/${courseId}/holiday-impacts`)body={items:[],impacts:[]};
    if(pathname==='/settings/pay-rates')body={undergrad_regular:50,undergrad_special:50};
    return route.fulfill({json:body});
   });
   const view=scenario.startsWith('home-')?'home':scenario==='worklog-short'?'worklog':'overview';
   const compensationResponse=page.waitForResponse(r=>r.url().includes(`/me/teaching-courses/${courseId}/compensation`));
   await page.goto(`http://localhost:${port}/${routeName}?year=2569&term=${termId}&view=${view}${scenario==='english'?'&lang=en':''}`);
   if(scenario!=='loading')await compensationResponse;
   if(scenario==='dark')await page.evaluate(()=>document.documentElement.classList.add('dark'));
   const warning=page.getByTestId('ta-compensation-warning');
   if(scenario==='full-budget'||scenario==='home-full'){
    await expect(page.getByText('กำลังตรวจสอบยอดที่เบิกได้',{exact:true})).toHaveCount(0);await expect(warning).toHaveCount(0);
   }else if(scenario==='loading'){
    await expect(page.getByText('กำลังตรวจสอบยอดที่เบิกได้',{exact:true})).toBeVisible();await expect(warning).toHaveCount(0);finish();await expect(warning).toBeVisible();
   }else if(scenario==='error-retry'){
    await expect(page.getByText('ตรวจสอบยอดที่เบิกได้ไม่สำเร็จ',{exact:true})).toBeVisible();await expect(warning).toHaveCount(0);failed=false;await page.getByRole('button',{name:'ตรวจสอบยอดอีกครั้ง',exact:true}).click();await expect(warning).toBeVisible();
   }else if(scenario==='legacy'){
    await expect(page.getByText('ยอดจากเอกสารเดิมต้องให้เจ้าหน้าที่ตรวจสอบ',{exact:true})).toBeVisible();await expect(warning).toHaveCount(0);
   }else{
    await expect(warning).toBeVisible();
    if(view==='home')await expect(warning).toContainText('คาดเบิกได้ 2,400.00 บาท · ส่วนที่ขาด 600.00 บาท');
    else if(scenario==='long-amount'){await expect(warning).toContainText('12,345,678,901.23');}
    else if(scenario==='one-cent'){await expect(warning.locator('dd').nth(2)).toContainText('0.01');}
    else if(scenario==='english'){await expect(warning).toContainText('The budget does not cover all your compensation');}
    else{
     await expect(warning.locator('dd').nth(0)).toContainText('3,000.00');await expect(warning.locator('dd').nth(1)).toContainText(scenario==='zero-paid'?'0.00':'2,400.00');await expect(warning.locator('dd').nth(2)).toContainText(scenario==='zero-paid'?'3,000.00':'600.00');
    }
    if(scenario==='forecast-short'){await expect(warning).toContainText('มีแนวโน้ม');await expect(warning).toContainText('เฉพาะงานที่อนุมัติแล้ว: คำนวณได้ 1,000.00 บาท คาดเบิกได้ 1,000.00 บาท ส่วนที่ขาด 0.00 บาท');}
    if(scenario==='frozen'){
     await warning.locator('summary').focus();await page.keyboard.press('Enter');await expect(warning.getByText('ยอดตามเอกสารที่ออกแล้ว',{exact:true})).toBeVisible();await expect(warning.getByTestId('compensation-2026-06')).toContainText('เบิกได้ 1,200.00 บาท');await expect(warning).toContainText('ไม่ได้หมายความว่าโอนเงินแล้ว');
    }
    const box=await warning.boundingBox();expect(box.y).toBeLessThan(view==='home'?1600:500);
   }
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   if(['approved-short','forecast-short','frozen','home-short','dark','english','long-amount','worklog-short'].includes(scenario))await page.screenshot({path:path.join(out,`${scenario}-${mobile?'mobile':'desktop'}.png`),fullPage:true});
   expect(errors).toEqual([]);results.push({scenario,viewport:mobile?'mobile':'desktop',status:'passed'});console.log(`PASS ${mobile?'mobile':'desktop'} ${scenario}`);await page.close();
  }
 }
 await writeFile(path.join(out,'results.json'),JSON.stringify(results,null,2)+'\n');
}catch(error){console.error(log.slice(-3500));throw error;}
finally{
 await browser?.close();
 if(server&&server.exitCode===null){const stopped=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await stopped;}
 await rm(dir,{recursive:true,force:true});
 for(const file of [path.resolve('.next/dev/types/validator.ts'),path.resolve('.next/dev/types/app',routeName,'page.ts')])await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
}
