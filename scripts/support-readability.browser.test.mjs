import {chromium,webkit,expect as baseExpect} from '@playwright/test';
import {mkdtemp,mkdir,writeFile,symlink,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
const expect=baseExpect.configure({timeout:30000});
const root=process.cwd(),fixture=await mkdtemp(path.join(tmpdir(),'support-readability-'));
const origin='http://localhost:3473',output=path.resolve('../outputs/support-readability-20261209',process.env.SUPPORT_VIEW_BROWSER??'chromium');
const ticketId='550e8400-e29b-41d4-a716-446655440001',requester='550e8400-e29b-41d4-a716-446655440002',staff='550e8400-e29b-41d4-a716-446655440003';
const report={message:'อาจารย์ไม่ได้ระบุชั่วโมงปฏิบัติการในคำขอ ลงปฏิบัติการไม่ได้',at:'2026-12-09T07:46:55Z',page:'/ta/courses/:id/worklog',release:'1.2.38',history:[{route:'/me/assignments',method:'GET',status:'200',request_id:'550e8400-e29b-41d4-a716-446655440004'}]};
const body='ลงเวลาปฏิบัติการ sec 2 ไม่ได้ค่ะ\n\n'+JSON.stringify(report,null,2);
const ticket={id:ticketId,requester_id:requester,requester:'นวรัตน์ คนขยัน',title:'รายงานข้อผิดพลาดจากระบบ',status:'new',context_path:'/ta/courses/:id/worklog',assignee_id:null,assignee:'',category:'technical',priority:'normal',updated_at:'2026-12-09T08:00:00Z',preview:body.slice(0,160),unread:1};
const messages=[{id:'550e8400-e29b-41d4-a716-446655440005',ticket_id:ticketId,sender_id:requester,sender:ticket.requester,client_id:'550e8400-e29b-41d4-a716-446655440006',seq:1,body,internal:false,created_at:ticket.updated_at,attachments:[]}];
let server,browser,log='';
try{
 await mkdir(path.join(fixture,'app'));await mkdir(output,{recursive:true});await symlink(path.join(root,'node_modules'),path.join(fixture,'node_modules'));await copyFile(path.join(root,'postcss.config.mjs'),path.join(fixture,'postcss.config.mjs'));
 await writeFile(path.join(fixture,'package.json'),JSON.stringify({name:'support-readability-test',private:true}));
 await writeFile(path.join(fixture,'app/test.css'),`@import ${JSON.stringify(path.join(root,'app/globals.css'))};\n@source ${JSON.stringify(path.join(root,'app'))};`);
 await writeFile(path.join(fixture,'app/layout.tsx'),'import "./test.css";export default function Layout({children}){return <html lang="th"><body>{children}</body></html>}');
 await writeFile(path.join(fixture,'app/view.tsx'),`"use client";
import SupportProvider from ${JSON.stringify(path.join(root,'app/features/support/SupportProvider'))};
import Workspace from ${JSON.stringify(path.join(root,'app/features/support/SupportWorkspace'))};
import {I18nProvider} from ${JSON.stringify(path.join(root,'app/lib/i18n/client'))};
import en from ${JSON.stringify(path.join(root,'messages/en.json'))};
const staff={id:${JSON.stringify(staff)},first_name:'เจ้าหน้าที่',last_name:'ทดสอบ',roles:['staff']};
export default function View({requester=false,english=false}){const me=requester?{...staff,id:${JSON.stringify(requester)},roles:['ta']}:staff;return <I18nProvider locale={english?'en':'th'} messages={english?en:{}}><SupportProvider me={me}><Workspace ticketId=${JSON.stringify(ticketId)}/></SupportProvider></I18nProvider>;}`);
 await writeFile(path.join(fixture,'app/page.tsx'),'import View from "./view";export default function Page(){return <View/>}');
 for(const [route,props]of [['requester','requester'],['english','english']]){await mkdir(path.join(fixture,'app',route));await writeFile(path.join(fixture,'app',route,'page.tsx'),`import View from '../view';export default function Page(){return <View ${props}/>}`);}
 await mkdir(path.join(fixture,'app/support/tickets/[id]'),{recursive:true});await writeFile(path.join(fixture,'app/support/tickets/[id]/page.tsx'),"import View from '../../../view';export default function Page(){return <View/>}");
 server=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'dev',fixture,'--webpack','--port','3473'],{cwd:root,env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
 for(let n=0;;n++){if(n>150||server.exitCode!==null)throw Error(log.slice(-7000));try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,500));}
 for(const p of ['/english','/requester','/support/tickets/'+ticketId])await (await fetch(origin+p)).text();
 browser=process.env.SUPPORT_VIEW_BROWSER==='webkit'?await webkit.launch():await chromium.launch({channel:'chrome'});
 const errors=[];
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:960}});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')console.log(m.text());});page.on('requestfailed',r=>console.log('Failed',r.url(),r.failure()?.errorText));let desk=true;
  await page.route('**/api/v1/**',async route=>{
   const url=new URL(route.request().url()),p=url.pathname;let value={};
   if(p.endsWith('/support/meta'))value={desk,admin:false};
   else if(p.endsWith('/support/incidents'))value=[];
   else if(p.endsWith('/support/cases'))value={tickets:[ticket,...['working','waiting','resolved','closed'].map((status,i)=>({...ticket,id:ticketId.slice(0,-1)+(i+6),requester:['ก้องภพ ใจดี','ศศิธร มีสุข','พัฒนชัย เรียนดี','กิตติคุณ ตั้งใจ'][i],status,preview:'ขอสอบถามวิธีแก้ไขรายการนี้'}))],next:''};
   else if(p.endsWith('/support/tickets'))value=[ticket];
   else if(p.endsWith('/messages'))value={messages:url.searchParams.has('since')?[]:messages,has_more:false,peer_read:0,sync_cursor:1};
   else if(p.endsWith('/support/cases/'+ticketId))value={ticket,revision:1,category:'technical',priority:'normal',cause:'',resolution:'',feedback:'',activity:[]};
   else if(p.includes('schedule-change'))value={request:null};
   else if(p.endsWith('/knowledge'))value={articles:[],next:''};
   await route.fulfill({json:value});
  });
  await page.goto(origin,{waitUntil:'domcontentloaded'});await page.bringToFront();await expect(page.getByRole('button',{name:'มุมมองเจ้าหน้าที่',exact:true})).toHaveAttribute('aria-pressed','true');
  const chat=page.getByLabel('ข้อความสนทนา',{exact:true});await expect(chat.getByText('ลงเวลาปฏิบัติการ sec 2 ไม่ได้ค่ะ',{exact:true})).toBeVisible();await expect(chat.locator('pre')).toHaveCount(0);await expect(page.getByRole('button',{name:'คัดลอกรายละเอียดปัญหา',exact:true})).toHaveCount(0);
  if(width===390)await page.getByRole('button',{name:'รายการเรื่อง',exact:true}).click();
  const first=page.getByLabel('รายการเรื่อง',{exact:true}).getByRole('button').filter({hasText:'นวรัตน์ คนขยัน'});await expect(first.locator('strong')).toHaveText('นวรัตน์ คนขยัน');await expect(first).toContainText('ลงเวลาปฏิบัติการ sec 2 ไม่ได้ค่ะ');
  if(width===1440){const colors=await first.evaluate(el=>({name:getComputedStyle(el.querySelector('strong')).color,preview:getComputedStyle(el.querySelector('span[class*=ticketPreview]')).color,status:getComputedStyle(el.querySelector('small')).color}));expect(new Set(Object.values(colors)).size).toBe(3);}
  if(width===390){await first.click();await expect(chat.getByText('ลงเวลาปฏิบัติการ sec 2 ไม่ได้ค่ะ',{exact:true})).toBeVisible();}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.screenshot({path:path.join(output,`staff-${width}.png`)});
  await page.getByRole('button',{name:'มุมมองผู้พัฒนา',exact:true}).click();await expect(chat.getByLabel('ข้อมูลรายงานแบบ JSON',{exact:true})).toBeVisible();await expect(chat.locator('pre')).toContainText(report.history[0].request_id);
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedReport=text;}}}));await page.getByRole('button',{name:'คัดลอกรายละเอียดปัญหา',exact:true}).click();expect(await page.evaluate(()=>window.copiedReport)).toContain(report.history[0].request_id);
  await chat.getByLabel('ข้อมูลรายงานแบบ JSON',{exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,`developer-${width}.png`)});await page.reload();await expect(page.getByRole('button',{name:'มุมมองผู้พัฒนา',exact:true})).toHaveAttribute('aria-pressed','true');await page.getByRole('button',{name:'มุมมองเจ้าหน้าที่',exact:true}).click();await expect(page.locator('pre')).toHaveCount(0);
  await page.evaluate(()=>document.documentElement.classList.add('dark'));await page.screenshot({path:path.join(output,`dark-${width}.png`)});
  desk=false;await page.goto(origin+'/requester',{waitUntil:'domcontentloaded'});await expect(page.getByRole('button',{name:'มุมมองผู้พัฒนา',exact:true})).toHaveCount(0);await expect(page.getByLabel('ข้อความสนทนา',{exact:true}).getByText('ลงเวลาปฏิบัติการ sec 2 ไม่ได้ค่ะ',{exact:true})).toBeVisible();await expect(page.locator('pre')).toHaveCount(0);
  if(width===1440){desk=true;await page.goto(origin+'/english',{waitUntil:'domcontentloaded'});await expect(page.getByRole('button',{name:'Staff view',exact:true})).toBeVisible();await page.evaluate(()=>document.documentElement.classList.add('dark'));await page.screenshot({path:path.join(output,'english-dark.png')});}
  await context.close();
 }
 expect(errors).toEqual([]);await writeFile(path.join(output,'checks.json'),JSON.stringify({passed:true,checks:['staff default hides JSON','developer view and original report copying','per-account view preference','requester has no staff/developer switch','separate name/preview/status colors','desktop mobile and dark layouts'],errors},null,2));console.log('Help Center readability browser checks passed.');
}catch(e){await mkdir(output,{recursive:true});await writeFile(path.join(output,'server.log'),log);if(browser)for(const c of browser.contexts())for(const p of c.pages()){await p.screenshot({path:path.join(output,'failure.png')}).catch(()=>{});await writeFile(path.join(output,'failure.txt'),await p.locator('body').innerText().catch(()=>''));}throw e;}
finally{await browser?.close();if(server&&server.exitCode===null){server.kill('SIGTERM');await new Promise(resolve=>{server.once('exit',resolve);setTimeout(resolve,5000).unref();});}await rm(fixture,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
