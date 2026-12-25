import {chromium,expect} from '@playwright/test';
import {mkdir,writeFile,rm,unlink} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import path from 'node:path';
const port=3337,name=`course-monthly-test-${process.pid}`,dir=path.resolve('app',name),out=path.resolve('../docs/course-monthly-export/screenshots');
const term='71111111-1111-1111-1111-111111111111',course='72222222-2222-2222-2222-222222222222';
let browser,server,log='';const results=[],pause=ms=>new Promise(r=>setTimeout(r,ms));
try {
 await mkdir(dir);await mkdir(out,{recursive:true});
 await writeFile(path.join(dir,'page.tsx'),`"use client";import {Suspense} from 'react';import {useSearchParams} from 'next/navigation';import {TermProvider} from '../staff/TermContext';import List from '../staff/payouts/page';import Course from '../staff/payouts/[tcId]/page';const params=Promise.resolve({tcId:'${course}'});function Body(){return useSearchParams().get('view')==='list'?<List/>:<Course params={params}/>};export default function Test(){return <Suspense><TermProvider><main className="p-4"><Body/></main></TermProvider></Suspense>}`);
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--webpack','--port',String(port)],{env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
 for(let i=0;;i++){if(server.exitCode!==null||i>120)throw Error(log);try{if((await fetch(`http://localhost:${port}/${name}`,{signal:AbortSignal.timeout(4000)})).ok)break}catch{}await pause(500)}
 browser=await chromium.launch({channel:'chrome'});
 for(const width of [1440,390])for(const scenario of ['course-list','export','other-month','stale-loading','preview-error','coverage-error','history','empty-formats']){
  const page=await browser.newPage({viewport:{width,height:1000},deviceScaleFactor:2});let issued=false,release,failed=true;const delayed=new Promise(r=>release=r),requests=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/v1/**',async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname.replace('/api/v1','');requests.push({p,method:req.method(),month:u.searchParams.get('months'),formats:u.searchParams.get('formats')});let body=[];
   if(p==='/me')body={id:'staff',roles:['staff'],first_name:'เจ้าหน้าที่',last_name:'ทดสอบ',profile_completed:true};
   if(p==='/terms')body=[{id:term,academic_year:2569,semester:1,is_active:true}];
   if(p==='/exports/summary')body={courses:[{teaching_course_id:course,course_code:'CC363001',course_name_th:'วิชาทดสอบรายเดือน',lecturer_names:'อาจารย์ ทดสอบ',per_course_max_baht:10000,used_baht:80,ta_count:1,export_eligible:true},{teaching_course_id:'73333333-3333-3333-3333-333333333333',course_code:'CC363002',course_name_th:'วิชารอเดือนอื่น',lecturer_names:'อาจารย์ ทดสอบ',per_course_max_baht:10000,used_baht:0,ta_count:1,export_eligible:false}],fiscal_split:{crosses:false,before:[],after:[]}};
   if(p==='/document-progress')body={term_id:term,rounds:[{year_month:'2026-06',round:202606,round_label:'มิถุนายน 2569'}]};
   if(p==='/submission-periods')body=[{id:'period'}];
   if(p==='/submission-periods/review-queue')body={items:[]};
   if(p===`/teaching-courses/${course}`)body={id:course,term_id:term,code:'CC363001',name_th:'วิชาทดสอบรายเดือน'};
   if(p===`/exports/course/${course}/coverage`){if(scenario==='coverage-error'&&failed)return route.fulfill({status:500,json:{error:'coverage unavailable'}});body={months:[{year_month:'2026-06',label:'มิถุนายน 2569',issued},{year_month:'2026-07',label:'กรกฎาคม 2569',issued:false}],fiscal_split:{crosses:false,before:[],after:[]}}}
   if(p===`/exports/course/${course}/preview`){const ym=u.searchParams.get('months');if(scenario==='stale-loading'&&ym==='2026-07')await delayed;if(scenario==='preview-error'&&ym==='2026-07')return route.fulfill({status:500,json:{error:'preview unavailable'}});body={teaching_course_id:course,selected_months:[ym],period_closed:true,course_code:'CC363001',course_name_th:'วิชาทดสอบรายเดือน',budget_max:10000,total_pay:ym==='2026-06'?80:120,total_actual:ym==='2026-06'?80:120,all_ready:true,can_export:ym==='2026-06',blockers:ym==='2026-07'?[{kind:'waiting_lecturer',ta_name:'ผู้ช่วยสอนเดือนกรกฎาคม',months:['กรกฎาคม 2569'],rows:1}]:[],rows:[{ta_id:'ta',full_name:'ผู้ช่วยสอน ทดสอบ',level_th:'ป.ตรี',track_th:'ภาคปกติ',hours_total:2,pay_baht:80,actual_paid:80,profile_ready:true}],archived:issued&&ym==='2026-06'?{batch_id:'v1',version:1,total_baht:80,file_available:true}:null}}
   if(p===`/exports/course/${course}/history`)body=[{id:'v1',version:1,months:['2026-06'],ta_count:1,total_baht:80,generated_at:'2026-06-30T18:30:00Z',generated_by_name:'เจ้าหน้าที่ ประวัติ',file_name:'June.zip'}];
   if(p===`/exports/course/${course}.zip`||p==='/exports/batch/v1/download'){issued=true;return route.fulfill({contentType:'application/zip',headers:{'Content-Disposition':'attachment; filename="CC363001-June.zip"'},body:Buffer.from('PK-course-month-test')})}
   return route.fulfill({json:body});
  });
  await page.goto(`http://localhost:${port}/${name}?view=${scenario==='course-list'?'list':'course'}&term=${term}`);
  if(scenario==='course-list'){
   await expect(page.getByText('CC363001',{exact:false}).first()).toBeVisible();await expect(page.getByText('CC363002',{exact:false}).first()).toBeVisible();await expect(page.getByText('ชุดเบิกประจำเดือน',{exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'มิถุนายน 2569',exact:true})).toHaveCount(0);expect(requests.some(r=>r.p.includes('/monthly-payout'))).toBe(false);
  }else if(scenario==='coverage-error'){
   await expect(page.getByText('โหลดเดือนสำหรับส่งออกไม่สำเร็จ',{exact:true})).toBeVisible();expect(requests.some(r=>r.p.endsWith('/preview'))).toBe(false);failed=false;await page.getByRole('button',{name:'ลองใหม่',exact:true}).click();await expect(page.getByRole('button',{name:'ส่งออกเอกสารของเดือนที่เลือก',exact:true})).toBeVisible();
  }else{
   const issue=page.getByRole('button',{name:'ส่งออกเอกสารของเดือนที่เลือก',exact:true}),ack=page.getByRole('checkbox',{name:'ยืนยันตรวจสอบยอดของวิชาและเดือนที่เลือกแล้ว',exact:true}),july=page.getByRole('button',{name:'กรกฎาคม 2569',exact:true});
   await expect(issue).toBeDisabled();await ack.check();await expect(issue).toBeEnabled();
   if(scenario==='export'){
    await page.getByRole('checkbox',{name:'Word (.docx)',exact:true}).check();const event=page.waitForEvent('download');await issue.click();await event;await expect(page.getByRole('button',{name:'ดาวน์โหลดฉบับเดิม',exact:true})).toBeEnabled();expect(requests.filter(r=>r.method==='POST'&&r.p.endsWith('.zip'))).toEqual([{p:`/exports/course/${course}.zip`,method:'POST',month:'2026-06',formats:'xlsx,docx'}]);await expect(page.getByRole('button',{name:'มิถุนายน 2569',exact:false}).first()).toBeVisible();
   }else if(scenario==='other-month'){
    await july.click();await expect(page.getByText('ผู้ช่วยสอนเดือนกรกฎาคม',{exact:false})).toBeVisible();await expect(ack).not.toBeChecked();await ack.check();await expect(issue).toBeDisabled();await page.getByRole('button',{name:'มิถุนายน 2569',exact:true}).click();await expect(ack).not.toBeChecked();await ack.check();await expect(issue).toBeEnabled();
   }else if(scenario==='stale-loading'||scenario==='preview-error'){
    await july.click();await expect(issue).toBeDisabled();if(scenario==='stale-loading'){await expect(ack).toBeDisabled();release();await expect(page.getByText('ผู้ช่วยสอนเดือนกรกฎาคม',{exact:false})).toBeVisible()}else await expect(page.getByText('อัปเดตข้อมูลไม่สำเร็จ',{exact:false})).toBeVisible();await expect(issue).toBeDisabled();expect(requests.filter(r=>r.method==='POST'&&r.p.endsWith('.zip'))).toHaveLength(0);
   }else if(scenario==='empty-formats'){
    await page.getByRole('checkbox',{name:'Excel (.xlsx)',exact:true}).uncheck();await expect(issue).toBeDisabled();await page.getByRole('checkbox',{name:'Word (.docx)',exact:true}).check();await expect(issue).toBeEnabled();
   }else if(scenario==='history'){
    await page.getByRole('button',{name:'ประวัติการส่งออก',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog).toContainText('เจ้าหน้าที่ ประวัติ');await expect(dialog).toContainText('มิถุนายน 2569');await expect(dialog).toContainText('1 ก.ค. 2569');const event=page.waitForEvent('download');await dialog.getByRole('button',{name:'ดาวน์โหลด',exact:true}).click();await event;expect(requests.some(r=>r.p==='/exports/batch/v1/download')).toBe(true);
   }
  }
  expect(requests.filter(r=>r.p.endsWith('/preview')).every(r=>r.month==='2026-06'||r.month==='2026-07')).toBe(true);expect(errors).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(['course-list','export','other-month','history'].includes(scenario))await page.screenshot({path:path.join(out,`${scenario}-${width}.png`),fullPage:true});results.push({width,scenario,status:'passed'});console.log(`PASS ${width} ${scenario}`);release?.();await page.close();
 }
 await writeFile(path.join(out,'results.json'),JSON.stringify(results,null,2));
}catch(e){console.error(log.slice(-3000));throw e}
finally{await browser?.close();if(server&&server.exitCode===null){const exited=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await exited}await rm(dir,{recursive:true,force:true});for(const file of [path.resolve('.next/dev/types/validator.ts'),path.resolve('.next/dev/types/app',name,'page.ts')])await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e})}
