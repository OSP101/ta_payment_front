import assert from 'node:assert/strict';
import {mkdir,writeFile,rm,mkdtemp,symlink,copyFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {chromium,expect} from '@playwright/test';
const root=process.cwd(),port=3218,name='',fixture=await mkdtemp('/tmp/ta-schedule-review-browser-'),dir=fixture+'/app';
const pause=ms=>new Promise(r=>setTimeout(r,ms));let server,browser,log='';
const block={id:'b1',term_id:'term1',course_code:'CP422032',course_name:'Cloud Computing and Application',kind:'lecture',sec_no:'1',day_of_week:1,start_time:'09:00:00',end_time:'12:00:00',note:'',is_wba:false};
try{
 await mkdir(dir,{recursive:true});await symlink(root+'/node_modules',fixture+'/node_modules');await copyFile('postcss.config.mjs',fixture+'/postcss.config.mjs');await writeFile(fixture+'/package.json',JSON.stringify({name:'ta-schedule-review-browser',private:true}));await writeFile(dir+'/test.css',`@import ${JSON.stringify(root+'/app/globals.css')};\n@source ${JSON.stringify(root+'/app')};`);await writeFile(dir+'/layout.tsx','import "./test.css";export default function Layout({children}){return <html lang="th"><body>{children}</body></html>}');
 await writeFile(`${dir}/page.tsx`,`"use client";\nimport {useState,useEffect} from 'react';import Request from ${JSON.stringify(root+'/app/features/schedule-change/ScheduleChangeRequests')};import Review from ${JSON.stringify(root+'/app/features/schedule-change/ScheduleChangeReview')};import {SWRConfig} from 'swr';import {fetcher} from ${JSON.stringify(root+'/app/lib/api')};\nexport default function Fixture(){return <SWRConfig value={{fetcher}}><Test/></SWRConfig>}function Test(){const[ready,setReady]=useState(false);useEffect(()=>setReady(true),[]);const[stage,setStage]=useState('appointed');const[desk,setDesk]=useState(false);return <main className="p-5" data-hydrated={ready}><div className="mb-4 flex flex-wrap gap-3"><button onClick={()=>setStage('before')}>Before appointment</button><button onClick={()=>setStage('appointed')}>After appointment</button><button onClick={()=>setStage('submitted')}>After submission</button><button onClick={()=>setDesk(true)}>Staff review</button></div>{desk?<Review ticketId="ticket1" desk/>:<Request termId="term1" blocks={[${JSON.stringify(block)}]} access={{appointment_issued:stage!=='before',can_request_change:stage!=='before',can_cancel_change:stage==='appointed',change_lock_reason:''}}/>}</main>}`);
 server=spawn(process.execPath,[root+'/node_modules/next/dist/bin/next','dev',fixture,'--webpack','--port',String(port)],{env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
 for(let n=0;;n++){if(server.exitCode!==null||n>150)throw Error(log);try{if((await fetch(`http://localhost:${port}/${name}`,{signal:AbortSignal.timeout(4000)})).ok)break;}catch{}await pause(500);}
 browser=await chromium.launch({channel:'chrome'});
 for(const viewport of [{width:390,height:844},{width:1440,height:1000}]){
  const page=await browser.newPage({viewport}),errors=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));let saved=false,decision='',input;
  const r={id:'request1',requester_id:'ta1',term_id:'term1',ticket_id:'ticket1',course_code:block.course_code,action:'delete',reason:'ย้ายกลุ่มเรียนตาม REG',original_blocks:[block],proposed_blocks:[],evidence_id:'file1',status:'pending',decision_reason:''};
  await page.route('**/api/v1/**',async route=>{const req=route.request(),url=new URL(req.url());
   if(url.pathname==='/api/v1/me')return route.fulfill({json:{id:'ta1',roles:['ta']}});
   if(url.pathname==='/api/v1/support/schedule-change-requests'){
    if(req.method()==='POST'){const body=req.postDataBuffer().toString();const match=body.match(/\r\n\r\n({"client_id"[^\r]+})\r\n/);assert.ok(match,'multipart input missing');input=JSON.parse(match[1]);assert.equal(input.course_code,'CP422032');assert.ok(body.includes('reg.pdf'));saved=true;Object.assign(r,{action:input.action,proposed_blocks:input.proposed_blocks});return route.fulfill({status:201,json:r});}
    return route.fulfill({json:saved?[r]:[]});
   }
   if(url.pathname==='/api/v1/support/tickets/ticket1/schedule-change/decision'){decision=req.postDataJSON().decision;r.status=decision;r.decision_reason=req.postDataJSON().reason;return route.fulfill({json:{ok:true}});}
   if(url.pathname==='/api/v1/support/tickets/ticket1/schedule-change')return route.fulfill({json:r});
   return route.fulfill({json:{ok:true,items:[]}});
  });
  await page.goto(`http://localhost:${port}/${name}`,{waitUntil:'domcontentloaded',timeout:90000});
  await page.locator('[data-hydrated="true"]').waitFor();
  await page.getByRole('button',{name:'Before appointment',exact:true}).click();await expect(page.getByRole('button',{name:'ยื่นคำร้องแก้ไขตารางเรียน',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'After submission',exact:true}).click();await expect(page.getByRole('button',{name:'ยื่นคำร้องแก้ไขตารางเรียน',exact:true})).toBeEnabled();await page.getByText('มีการส่งเวลาแล้ว ยื่นคำร้องให้เจ้าหน้าที่ตรวจย้อนหลังได้ แต่ถอนคำร้องเองไม่ได้ ระบบจะตรวจสิทธิ์ TA ทุกวิชาและตีกลับเฉพาะเวลาที่ผิดเงื่อนไข',{exact:true}).waitFor();
  await page.getByRole('button',{name:'After appointment',exact:true}).click();await page.getByRole('button',{name:'ยื่นคำร้องแก้ไขตารางเรียน',exact:true}).click();
  const modal=page.getByRole('dialog');await modal.getByLabel('รหัสวิชาที่ต้องการแก้ไข',{exact:true}).selectOption('CP422032');
  const options=await modal.getByLabel('รหัสวิชาที่ต้องการแก้ไข',{exact:true}).locator('option').allTextContents();assert.equal(options.length,2);
  if(viewport.width>500){await modal.getByLabel('วันเรียนที่ขอแก้ไข',{exact:true}).selectOption('3');}else{await modal.getByLabel('สิ่งที่ต้องการให้เจ้าหน้าที่ดำเนินการ',{exact:true}).selectOption('delete');}
  await modal.getByLabel('เหตุผลที่ขอแก้ไข',{exact:true}).fill(r.reason);await modal.getByRole('button',{name:'ส่งคำร้องให้เจ้าหน้าที่ตรวจสอบ',exact:true}).click();await modal.getByText('กรุณาเลือกวิชา ระบุเหตุผล และแนบ PDF ตารางเรียนจาก REG',{exact:true}).waitFor();assert.equal(saved,false);
  await modal.getByLabel('หลักฐาน PDF ตารางเรียนจากระบบ REG',{exact:true}).setInputFiles({name:'reg.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\n%test')});
  if(!process.env.SKIP_SCREENSHOTS)await page.screenshot({path:`/tmp/schedule-change-form-${viewport.width}.png`,animations:'disabled'});
  await modal.getByRole('button',{name:'ส่งคำร้องให้เจ้าหน้าที่ตรวจสอบ',exact:true}).click();await modal.waitFor({state:'hidden'});assert.equal(saved,true);if(viewport.width>500)assert.equal(input.proposed_blocks[0].day_of_week,3);
  await page.getByRole('button',{name:'After submission',exact:true}).click();await expect(page.getByRole('button',{name:'ถอนคำร้อง',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Staff review',exact:true}).click();const review=page.getByRole('region',{name:'ตรวจคำร้องแก้ไขตารางเรียน',exact:true});await review.getByRole('link',{name:'เปิดหลักฐาน PDF ตารางเรียนจาก REG',exact:true}).waitFor();assert.ok(await review.getByRole('button',{name:'ปฏิเสธคำร้อง',exact:true}).isDisabled());
  await review.getByLabel('เหตุผลการพิจารณา (ต้องระบุเมื่อปฏิเสธ)',{exact:true}).fill('ตรวจ PDF แล้ว');
  if(!process.env.SKIP_SCREENSHOTS)await page.screenshot({path:`/tmp/schedule-change-review-${viewport.width}.png`,animations:'disabled'});
  const action=viewport.width>500?'ยืนยันแก้ไขข้อมูลตามคำร้อง':'ปฏิเสธคำร้อง';await review.getByRole('button',{name:action,exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'ยืนยัน',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(decision,viewport.width>500?'approved':'rejected');assert.deepEqual(errors,[]);
  console.log(`PASS ${viewport.width}px: appointment gating, current-course selector, required PDF, multipart request, staff review and decision`);await page.close();
 }
}catch(e){console.error(log.slice(-5000));throw e;}finally{await browser?.close();server?.kill('SIGTERM');if(server)await new Promise(r=>{if(server.exitCode!==null)return r();server.once('exit',r);setTimeout(r,5000)});await rm(fixture,{recursive:true,force:true});}
