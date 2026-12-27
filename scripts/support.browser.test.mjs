import { chromium, webkit, expect as baseExpect } from '@playwright/test';
const expect = baseExpect.configure({timeout:15000});
import { readFile, mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import path from 'node:path';
import https from 'node:https';
import {tmpdir} from 'node:os';

const supportVersion=JSON.parse(await readFile(new URL('../app/features/support/manifest.json',import.meta.url),'utf8')).version;
const fixture = JSON.parse(await readFile(process.env.SUPPORT_FIXTURE, 'utf8'));
const secure=process.env.SUPPORT_BROWSER_ENGINE==='webkit';
const origin = `${secure?'https':'http'}://localhost:3457`;
const fetchPage=secure?(url,options={})=>new Promise((resolve,reject)=>{https.get(url,{rejectUnauthorized:false,headers:options.headers},response=>{const chunks=[];response.on('data',c=>chunks.push(c));response.on('end',()=>resolve({ok:response.statusCode>=200&&response.statusCode<300,text:async()=>Buffer.concat(chunks).toString()}));}).on('error',reject);}):fetch;
const output = path.resolve('../outputs/support-mini-app');
await mkdir(output, { recursive: true });
let log = '', browser, server, tlsDirectory;
const errors = []; const attentionTrace=[];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
 const tlsArgs=[];if(secure){tlsDirectory=await mkdtemp(path.join(tmpdir(),'support-browser-tls-'));execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-keyout',path.join(tlsDirectory,'key.pem'),'-out',path.join(tlsDirectory,'cert.pem')],{stdio:'ignore'});tlsArgs.push('--experimental-https','--experimental-https-key',path.join(tlsDirectory,'key.pem'),'--experimental-https-cert',path.join(tlsDirectory,'cert.pem'));}
 server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--port', '3457',...tlsArgs], { env: { ...process.env, API_URL: fixture.backend, NEXT_PUBLIC_API_ORIGIN: '', NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
 server.stdout.on('data', data => { log += data; }); server.stderr.on('data', data => { log += data; });
 for (let i = 0; ; i++) { if (server.exitCode !== null || i > 180) throw Error(log.slice(-9000)); try { if ((await fetchPage(`${origin}/login`, { signal: AbortSignal.timeout(5000) })).ok) break; } catch {} await pause(700); }
 // Compile all shared routes before opening interactive tabs. A dev compiler
 // can otherwise reload an already unlocked audio document while adding routes.
 for(const route of ['/docs/ta','/support','/support/tickets/00000000-0000-0000-0000-000000000001','/support/knowledge','/support/knowledge/00000000-0000-0000-0000-000000000001','/support/runbooks','/support/operations','/support/guides','/support/guides/ta-documents',...(process.env.SUPPORT_OPERATIONS_ONLY==='1'?['/ta/documents']:[])]){const response=await fetchPage(origin+route,{headers:{Cookie:`access_token=${fixture.actors.ta.token}`}});await response.text();}
 browser = process.env.SUPPORT_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({ channel: 'chrome' });
 const actor = async (role, viewport = { width: 1440, height: 1000 }) => {
  const context = await browser.newContext({ viewport,ignoreHTTPSErrors:secure,...(process.env.SUPPORT_BROWSER_ENGINE==='webkit'&&viewport.width<600?{isMobile:true,hasTouch:true,deviceScaleFactor:2}:{}) });context.setDefaultNavigationTimeout(90000);let closing=false;const close=context.close.bind(context);context.close=async(...args)=>{closing=true;return close(...args);};
  await context.addCookies([{ name: 'access_token', value: fixture.actors[role].token, url: origin, httpOnly: true, sameSite: 'Lax' }]);
  await context.addInitScript(() => { const RealAudioContext=window.AudioContext;window.__supportToneCount=0;window.AudioContext=class extends RealAudioContext{constructor(...args){super(...args);(window.__supportAudioContexts??=[]).push(this);}createOscillator(){const tone=super.createOscillator();const start=tone.start.bind(tone);tone.start=(...args)=>{window.__supportToneCount++;return start(...args);};return tone;}}; });
  await context.addInitScript(() => { try { localStorage.setItem('ta-payment:beta-notice-seen:v1', '1'); } catch { /* initial about:blank of a new tab has no storage */ } });
  context.on('response',async response=>{if(new URL(response.url()).pathname.endsWith('/support/attention')){try{const data=await response.json();attentionTrace.push({role,url:response.request().frame().url(),request:response.request().postDataJSON(),...data});}catch{}}});
  const page = await context.newPage(); page.on('pageerror', e => {if(!closing)errors.push(e.message);});page.on('console',m=>{if(m.type()==='error')console.log('Browser console:',role,m.text().slice(0,1200));});page.on('requestfailed',r=>console.log('Browser request failed:',role,new URL(r.url()).pathname,r.failure()?.errorText));
  return { page, context };
 };
 const ta = await actor('ta'); const admin = await actor('admin');
 async function verifyKnowledge(ticket,lecturer){
 const adminKB=await admin.context.newPage();adminKB.on('pageerror',e=>errors.push(e.message));
 await adminKB.goto(`${origin}/support/knowledge?manage=1`,{waitUntil:"domcontentloaded"});
 await adminKB.bringToFront();
 await expect(adminKB.getByRole('heading',{name:'จัดการบทความ',exact:true})).toBeVisible({timeout:60000});
 async function writeArticle(title,audience){
  await adminKB.getByRole('button',{name:'เขียนบทความ',exact:true}).click();
  await adminKB.getByLabel('ชื่อบทความ',{exact:true}).fill(title);
  await adminKB.getByLabel('อาการและสิ่งที่จะช่วยแก้',{exact:true}).fill('ตัวอย่างขั้นตอนสำหรับชุดทดสอบ ไม่ใช่คำแนะนำใช้งานจริง');
  await adminKB.getByLabel('หมวดบทความ',{exact:true}).fill('ทดสอบ');
  await adminKB.getByLabel('ผู้ที่อ่านได้',{exact:true}).selectOption(audience);
  await adminKB.getByLabel('ชื่อขั้นตอน',{exact:true}).fill('ตรวจรายการก่อนส่ง');
  await adminKB.getByLabel('วิธีดำเนินการ',{exact:true}).fill('ตรวจวัน เวลา และข้อความแจ้งเตือนในรายการทดสอบ');
  await adminKB.getByLabel('ลิงก์หน้าในระบบ (ถ้ามี)',{exact:true}).fill(audience==='desk'?'/staff':'/ta');
  await adminKB.getByLabel('ลิงก์คู่มือเดิม (ถ้ามี)',{exact:true}).fill(audience==='desk'?'/docs/staff':'/docs/ta');
  await adminKB.getByLabel('ผู้ดูแลเนื้อหา',{exact:true}).fill('ทีมทดสอบ');
  await adminKB.getByLabel('ทบทวนภายใน',{exact:true}).fill('2027-12-31');
 }
 const articleTitle='ทดสอบวิธีแก้บันทึกเวลา';
 await writeArticle(articleTitle,'public');await adminKB.getByRole('button',{name:'บันทึกฉบับร่าง',exact:true}).click();
 await expect(adminKB.getByRole('heading',{name:articleTitle,exact:true})).toBeVisible();
 let management=await (await admin.context.request.get(`${origin}/api/v1/support/knowledge?manage=1&q=${encodeURIComponent(articleTitle)}`)).json();
 const articleId=management.articles[0].id;
 const draftDenied=await ta.context.request.get(`${origin}/api/v1/support/knowledge/${articleId}`);if(draftDenied.status()!==403)throw Error('unpublished draft leaked');
 await adminKB.getByRole('button',{name:'แก้ไขร่างบทความ',exact:true}).click();await adminKB.getByRole('button',{name:'บันทึกและเผยแพร่',exact:true}).click();
 await expect(adminKB.getByText('เผยแพร่แล้ว',{exact:true}).first()).toBeVisible();
 const publicArticle=await (await admin.context.request.get(`${origin}/api/v1/support/knowledge/${articleId}`)).json();
 const taKB=await ta.context.newPage();taKB.on('pageerror',e=>errors.push(e.message));await taKB.goto(`${origin}/support/knowledge`,{waitUntil:"domcontentloaded"});await taKB.bringToFront();
 await taKB.getByRole('textbox',{name:'ค้นหาบทความ',exact:true}).fill('บันทึกเวลา');
 await taKB.getByRole('button').filter({hasText:articleTitle}).click();
 await expect(taKB.getByRole('heading',{name:articleTitle,exact:true})).toBeVisible();
 await expect(taKB.getByRole('link',{name:'เปิดหน้าที่ต้องดำเนินการ',exact:true})).toHaveAttribute('href','/ta');
 await expect(taKB.locator('footer')).toHaveCount(0);
 await taKB.screenshot({path:path.join(output,'knowledge-desktop.png'),fullPage:true});
 const knowledgeMobile=await actor('ta',{width:390,height:844});await knowledgeMobile.page.goto(`${origin}/support/knowledge/${articleId}`,{waitUntil:"domcontentloaded"});await knowledgeMobile.page.bringToFront();
 await expect(knowledgeMobile.page.getByRole('heading',{name:articleTitle,exact:true})).toBeVisible({timeout:60000});
 if(await knowledgeMobile.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight))throw Error('knowledge mobile overflow');
 await knowledgeMobile.page.screenshot({path:path.join(output,'knowledge-mobile.png'),fullPage:true});await knowledgeMobile.context.close();await taKB.close();
 await writeArticle('PRIVATE_RUNBOOK_ONLY','desk');await adminKB.getByRole('button',{name:'บันทึกและเผยแพร่',exact:true}).click();
 await expect(adminKB.getByRole('heading',{name:'PRIVATE_RUNBOOK_ONLY',exact:true})).toBeVisible();
 const privateList=await (await admin.context.request.get(`${origin}/api/v1/support/knowledge?audience=desk`)).json();const privateArticle=privateList.articles[0];await adminKB.close();
 if((await ta.context.request.get(`${origin}/api/v1/support/knowledge/${privateArticle.id}`)).status()!==403)throw Error('private runbook leaked');
 if((await ta.context.request.get(`${origin}/api/v1/support/knowledge?manage=1`)).status()!==403)throw Error('management exposed to requester');
 const hiddenSearch=await (await ta.context.request.get(`${origin}/api/v1/support/knowledge?q=PRIVATE_RUNBOOK_ONLY`)).json();if(hiddenSearch.articles.length)throw Error('private runbook leaked through search');
 await admin.page.goto(`${origin}/support/tickets/${ticket.id}`,{waitUntil:"domcontentloaded"});await admin.page.bringToFront();await expect(admin.page.getByRole('textbox',{name:'พิมพ์ข้อความ',exact:true})).toBeVisible({timeout:60000});
 await admin.page.getByRole('button',{name:'เลือกคำแนะนำ',exact:true}).click();
 const picker=admin.page.getByRole('dialog');await picker.getByRole('textbox',{name:'ค้นหาบทความ',exact:true}).fill(articleTitle);await picker.getByRole('button').filter({hasText:articleTitle}).click();
 await picker.getByRole('button',{name:'แนบคำแนะนำนี้ในแชต',exact:true}).click();await expect(picker).not.toBeVisible();
 await admin.page.getByRole('textbox',{name:'พิมพ์ข้อความ',exact:true}).fill('ลองตรวจตามการ์ดคำแนะนำนี้');await admin.page.getByRole('button',{name:'ส่งข้อความ',exact:true}).click();
 await ta.page.bringToFront();
 const adviceMessage=ta.page.locator('article').filter({has:ta.page.getByText('ลองตรวจตามการ์ดคำแนะนำนี้',{exact:true})});
 await expect(adviceMessage.getByText(articleTitle,{exact:true}).first()).toBeVisible({timeout:15000});
 await adviceMessage.getByText('ดูขั้นตอนการแก้ปัญหา',{exact:true}).click();await expect(adviceMessage.getByText('ตรวจวัน เวลา และข้อความแจ้งเตือนในรายการทดสอบ',{exact:true})).toBeVisible();
 await ta.page.screenshot({path:path.join(output,'advice-chat-user.png'),fullPage:true});
 const savedEdit=await (await admin.context.request.put(`${origin}/api/v1/support/knowledge/${articleId}`,{data:{revision:publicArticle.revision,content:{...publicArticle.content,steps:[{title:'ขั้นตอนใหม่',body:'NEW_APPROVED_INSTRUCTIONS',path:'/ta'}]}}})).json();
 const republish=await admin.context.request.post(`${origin}/api/v1/support/knowledge/${articleId}/state`,{data:{action:'publish',revision:savedEdit.revision}});if(!republish.ok())throw Error('republish failed');
 await ta.page.reload();const historical=ta.page.locator('article').filter({has:ta.page.getByText('ลองตรวจตามการ์ดคำแนะนำนี้',{exact:true})});await historical.getByText('ดูขั้นตอนการแก้ปัญหา',{exact:true}).click();await expect(historical.getByText('ตรวจวัน เวลา และข้อความแจ้งเตือนในรายการทดสอบ',{exact:true})).toBeVisible({timeout:15000});await expect(historical.getByText('NEW_APPROVED_INSTRUCTIONS',{exact:true})).toHaveCount(0);
 const privateSend=await admin.context.request.post(`${origin}/api/v1/support/tickets/${ticket.id}/messages`,{data:{client_id:crypto.randomUUID(),body:'must reject',internal:false,article_id:privateArticle.id,article_version:privateArticle.revision}});if(privateSend.status()!==403)throw Error('private advice sent publicly');
 await admin.page.bringToFront();await admin.page.getByRole('button',{name:'บันทึกภายใน',exact:true}).click();await admin.page.getByRole('button',{name:'เลือกคำแนะนำ',exact:true}).click();await picker.getByRole('button',{name:'คู่มือเจ้าหน้าที่',exact:true}).click();await picker.getByRole('button').filter({hasText:'PRIVATE_RUNBOOK_ONLY'}).click();await picker.getByRole('button',{name:'แนบคำแนะนำนี้ในแชต',exact:true}).click();await admin.page.getByRole('button',{name:'ส่งบันทึกภายใน',exact:true}).click();
 await expect(admin.page.locator('article').filter({hasText:'PRIVATE_RUNBOOK_ONLY'}).first()).toBeVisible();
 const requesterMessages=await (await ta.context.request.get(`${origin}/api/v1/support/tickets/${ticket.id}/messages`)).json();if(JSON.stringify(requesterMessages).includes('PRIVATE_RUNBOOK_ONLY'))throw Error('private advice leaked to requester');
 await ta.page.bringToFront();await ta.page.getByRole('button',{name:'สอบถาม / แจ้งปัญหา',exact:true}).click();await ta.page.getByPlaceholder('เช่น ส่งบันทึกเวลาไม่ได้').fill(articleTitle);await expect(ta.page.getByText('คำตอบที่อาจช่วยได้',{exact:true})).toBeVisible();await expect(ta.page.getByRole('link',{name:articleTitle,exact:true})).toHaveAttribute('target','_blank');
 await lecturer.page.goto(`${origin}/support/knowledge/${articleId}`,{waitUntil:"domcontentloaded"});await lecturer.page.bringToFront();await expect(lecturer.page.getByRole('heading',{name:articleTitle,exact:true})).toBeVisible({timeout:60000});await expect(lecturer.page.getByRole('link',{name:'Open page to continue',exact:true})).toBeVisible();await lecturer.page.screenshot({path:path.join(output,'knowledge-dark-english.png'),fullPage:true});
 }
 if(process.env.SUPPORT_OPERATIONS_ONLY==='1'){
  actor.fixtureStaff=fixture.actors.staff.id;actor.longTicket=fixture.long_ticket;const {verifyOperations}=await import('./support.operations.browser.mjs');await verifyOperations({ta,admin,actor,origin,output,expect,errors});console.log('Support operations browser checks passed.');
 }else if(process.env.SUPPORT_KNOWLEDGE_ONLY==='1'){
  const created=await ta.context.request.post(`${origin}/api/v1/support/tickets`,{data:{client_id:crypto.randomUUID(),title:'ทดสอบการ์ดคำแนะนำ',context_path:''}});if(!created.ok())throw Error('could not create synthetic support case');const ticket=await created.json();
  await ta.page.goto(`${origin}/support/tickets/${ticket.id}`,{waitUntil:'domcontentloaded'});await expect(ta.page.getByRole('textbox',{name:'พิมพ์ข้อความ',exact:true})).toBeVisible({timeout:60000});
  const lecturer=await actor('lecturer');await verifyKnowledge(ticket,lecturer);if(errors.length)throw Error(errors.join('\n'));
  await writeFile(path.join(output,'knowledge-checks.json'),JSON.stringify({passed:true,checks:['draft review and publication','public knowledge search','self-service suggestions before opening a request','private runbook API and search isolation','public/private advice card enforcement','historical advice retained after republish','internal card invisible to requester','desktop and mobile layout','English and dark theme'],errors},null,2));console.log('Support knowledge browser checks passed.');
 }else{
 const hostPage = ta.page;
 await hostPage.goto(`${origin}/docs/ta`,{waitUntil:"domcontentloaded"});
 const helpLink = hostPage.getByRole('link', {name:'เปิดศูนย์ช่วยเหลือในแท็บใหม่',exact:true});
 await expect(helpLink).toHaveAttribute('href', 'https://mail.google.com/mail/u/0/#chat/dm/o0TZFKAAAAE');
 await expect(helpLink).toHaveAttribute('target', '_blank');
 await expect(helpLink).toHaveAttribute('rel', 'noopener noreferrer');
 // Legacy cases remain accessible directly for existing reports and requests.
 ta.page = await ta.context.newPage();
 ta.page.on('pageerror', error => errors.push(error.message));
 await ta.page.goto(`${origin}/support`, {waitUntil:'domcontentloaded'});
 await expect(hostPage).toHaveURL(`${origin}/docs/ta`);
 await expect(ta.page.getByRole('heading', { name: 'ศูนย์ช่วยเหลือ', exact: true })).toBeVisible({ timeout: 90000 });
 await expect(ta.page.getByRole('textbox', { name: 'ค้นหาเรื่อง', exact: true })).toBeVisible();
 await expect(ta.page.getByText(`v.${supportVersion}`, {exact:true})).toBeVisible();
 await expect(ta.page.locator('footer')).toHaveCount(0);
 await expect(ta.page.getByRole('navigation')).toHaveCount(0);
 await expect(ta.page).toHaveTitle(`ศูนย์ช่วยเหลือ v.${supportVersion}`);
 const bounds = await ta.page.getByRole('main').boundingBox();
 if (!bounds || bounds.x !== 0 || bounds.y !== 0 || bounds.width !== 1440 || bounds.height !== 1000) throw Error('Help Center does not fill the viewport');
 await ta.page.getByRole('button', { name: 'สอบถาม / แจ้งปัญหา', exact: true }).click();
 await ta.page.getByPlaceholder('เช่น ส่งบันทึกเวลาไม่ได้').fill('ส่งบันทึกเวลาไม่ได้ — ทดสอบแชต');
 await ta.page.getByRole('button', { name: 'เปิดเรื่องและเริ่มแชต' }).click();
 await expect(ta.page).toHaveURL(/\/support\/tickets\//, {timeout:60000});
 const input = ta.page.getByRole('textbox', { name: 'พิมพ์ข้อความ', exact: true });
 await input.fill('ส่งรายการแล้วพบปัญหา ช่วยตรวจสอบด้วยครับ'); await input.press('Enter');
 await expect(ta.page.getByRole('article').getByText('ส่งรายการแล้วพบปัญหา ช่วยตรวจสอบด้วยครับ', { exact: true })).toBeVisible();
 await expect(ta.page.getByText('กำลังส่ง…', { exact: true })).toHaveCount(0, { timeout: 15000 });
 const tickets = await ta.context.request.get(`${origin}/api/v1/support/tickets`); const ticket = (await tickets.json())[0];
 await admin.page.goto(`${origin}/support/tickets/${ticket.id}`,{waitUntil:"domcontentloaded"});
 const ack = admin.page.getByRole('button', { name: /เข้าใจแล้ว|รับทราบ/ }); if (await ack.count()) await ack.first().click();
 await expect(admin.page.getByRole('article').getByText('ส่งรายการแล้วพบปัญหา ช่วยตรวจสอบด้วยครับ', { exact: true })).toBeVisible({ timeout: 90000 });
 await expect(admin.page.getByText('กำลังเชื่อมต่อแชตสดใหม่', { exact: false })).toHaveCount(0, { timeout: 12000 });
 // User activation must happen in the current document after any reload.
 for(const page of [hostPage,ta.page]){await expect(page.locator('[data-support-sound]')).toHaveCount(0);await page.locator('body').click({position:{x:8,y:8}});await expect.poll(()=>page.evaluate(()=>window.__supportAudioContexts?.some(c=>c.state==='running')??false)).toBe(true); }
 await admin.page.getByRole('button', { name: 'รับเรื่องนี้', exact: true }).click();
 await admin.page.getByRole('textbox', { name: 'พิมพ์ข้อความ', exact: true }).fill('รับเรื่องแล้วค่ะ กำลังตรวจสอบรายการให้');
 await admin.page.getByRole('button', { name: 'ส่งข้อความ', exact: true }).click();
 await expect(ta.page.getByRole('article').getByText('รับเรื่องแล้วค่ะ กำลังตรวจสอบรายการให้', { exact: true })).toBeVisible({ timeout: 15000 });
 // One audible cue across both the host and Help Center tabs.
 const tones=async()=> (await Promise.all(ta.context.pages().map(p=>p.evaluate(()=>window.__supportToneCount??0)))).reduce((a,b)=>a+b,0);
 await expect.poll(tones,{timeout:15000}).toBe(2);
 await expect(hostPage.getByRole('status').filter({hasText:'มีข้อความใหม่ในศูนย์ช่วยเหลือ'})).toBeVisible({timeout:15000});
 // Offline send remains visible and can be retried after reconnect.
 await ta.context.setOffline(true);
 await input.fill('ข้อความหลังเน็ตกลับ'); await input.press('Enter');
 await expect(ta.page.getByRole('button', { name: 'ลองส่งใหม่', exact: true })).toBeVisible({ timeout: 15000 });
 await ta.context.setOffline(false);
 await ta.page.getByRole('button', { name: 'ลองส่งใหม่', exact: true }).click();
 await expect(admin.page.getByRole('article').getByText('ข้อความหลังเน็ตกลับ', { exact: true })).toBeVisible({ timeout: 15000 });
 const beforeNoteTones=await tones();
 await admin.page.getByRole('button', { name: 'บันทึกภายใน', exact: true }).click();
 await admin.page.getByRole('textbox', { name: 'เขียนบันทึกภายใน' }).fill('INTERNAL ONLY — ห้ามผู้แจ้งเห็น');
 await admin.page.getByRole('button', { name: 'ส่งบันทึกภายใน', exact: true }).click();
 await expect(admin.page.getByRole('article').getByText('INTERNAL ONLY — ห้ามผู้แจ้งเห็น', { exact: true })).toBeVisible();
 await pause(1200);
 await expect(ta.page.getByText('INTERNAL ONLY — ห้ามผู้แจ้งเห็น', { exact: true })).toHaveCount(0);
 if(await tones()!==beforeNoteTones)throw Error('internal note played requester sound');
 const publicPage = await ta.context.request.get(`${origin}/api/v1/support/tickets/${ticket.id}/messages`);
 if (JSON.stringify(await publicPage.json()).includes('INTERNAL ONLY')) throw Error('internal note leaked through API');
 // Upload actual bytes through storage, then fetch the private attachment as recipient.
 await ta.page.locator('input[type=file][multiple]').setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: await ta.page.screenshot() });
 await expect(ta.page.getByRole('img', { name: 'proof.png' })).toBeVisible({ timeout: 15000 });
 await input.fill('แนบภาพปัญหาครับ'); await input.press('Enter');
 await expect(ta.page.getByRole('article').getByText('แนบภาพปัญหาครับ', { exact: true })).toBeVisible();
 await expect(admin.page.getByRole('img', { name: 'proof.png' })).toBeVisible({timeout:15000});
 await expect.poll(() => admin.page.getByRole('img', { name: 'proof.png' }).evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
 // Exercise actions against both live principals, including canonical updates.
 const first=ta.page.getByRole('article').filter({hasText:'ส่งรายการแล้วพบปัญหา ช่วยตรวจสอบด้วยครับ'});
 await first.hover(); await first.getByRole('button',{name:'ตัวเลือกข้อความ',exact:true}).click();
 await first.getByRole('button',{name:'แก้ไขข้อความ',exact:true}).click();
 await first.getByRole('textbox',{name:'แก้ไขข้อความ',exact:true}).fill('ส่งรายการแล้วพบปัญหา ช่วยตรวจสอบด้วยครับ (แก้ไข)');
 await first.getByRole('button',{name:'บันทึก',exact:true}).click();
 await expect(admin.page.getByRole('article').getByText('ส่งรายการแล้วพบปัญหา ช่วยตรวจสอบด้วยครับ (แก้ไข)',{exact:true})).toBeVisible({timeout:15000});
 const incoming=admin.page.getByRole('article').filter({hasText:'ส่งรายการแล้วพบปัญหา ช่วยตรวจสอบด้วยครับ (แก้ไข)'});
 await incoming.hover(); await incoming.getByRole('button',{name:'ส่งรีแอ็กชัน',exact:true}).click(); await incoming.getByRole('button',{name:'👍',exact:true}).click();
 await expect(first.getByRole('button',{name:'👍 1',exact:true})).toBeVisible({timeout:15000});
 await incoming.getByRole('button',{name:'ตอบกลับ',exact:true}).click();
 await admin.page.getByRole('textbox',{name:'เขียนบันทึกภายใน'}).fill('อ้างอิงข้อความนี้เพื่อตรวจสอบ');
 await admin.page.getByRole('button',{name:'ส่งบันทึกภายใน',exact:true}).click();
 await expect(admin.page.getByRole('article').filter({hasText:'อ้างอิงข้อความนี้เพื่อตรวจสอบ'})).toBeVisible();
 // Lightbox traps focus and supports Escape without changing the active tab.
 await ta.page.getByRole('button',{name:'ดูภาพ proof.png',exact:true}).click();
 await expect(ta.page.getByRole('dialog')).toBeVisible(); await ta.page.keyboard.press('Escape'); await expect(ta.page.getByRole('dialog')).not.toBeVisible();
 // Server validation does not trust a browser-declared MIME or extension.
 const disguised=await ta.context.request.post(`${origin}/api/v1/support/tickets/${ticket.id}/attachments`,{multipart:{file:{name:'fake.pdf',mimeType:'application/pdf',buffer:Buffer.from('<html>not a PDF</html>')}}});
 if(disguised.status()!==400)throw Error('disguised attachment accepted');
 await ta.page.getByRole('button',{name:'ค้นหาในบทสนทนา',exact:true}).click();
 await ta.page.getByRole('textbox',{name:'ค้นหาข้อความ',exact:true}).fill('แก้ไข'); await ta.page.getByRole('button',{name:'ค้นหา',exact:true}).click();
 await expect(ta.page.getByText('ผลการค้นหา',{exact:false})).toBeVisible(); await ta.page.getByRole('button',{name:'ปิดการค้นหา',exact:true}).click();
 const doomedText='ข้อความที่จะถอน';await input.fill(doomedText);await input.press('Enter');
 const doomed=ta.page.getByRole('article').filter({hasText:doomedText});await expect(doomed.getByText('กำลังส่ง…',{exact:true})).toHaveCount(0);await doomed.hover();await doomed.getByRole('button',{name:'ตัวเลือกข้อความ',exact:true}).click();
 ta.page.once('dialog',dialog=>dialog.accept());await doomed.getByRole('button',{name:'ถอนข้อความ',exact:true}).click();
 await expect(admin.page.getByRole('article').getByText('ข้อความนี้ถูกถอนแล้ว',{exact:true})).toBeVisible({timeout:15000});
 // Existing app-wide offline toasts expire independently of the chat's inline state.
 await expect(ta.page.getByRole('alert').filter({hasText:'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้'})).toHaveCount(0, {timeout:15000});
 await ta.page.screenshot({ path: path.join(output, 'desktop-user.png'), fullPage: true });
 await admin.page.screenshot({ path: path.join(output, 'desktop-desk.png'), fullPage: true });
 // Reference material opens in another tab while the chat and draft remain.
 await input.fill('ร่างข้อความที่ต้องอยู่ต่อ');
 const manualOpened = ta.context.waitForEvent('page');
 await ta.page.getByRole('link', { name: 'คู่มือการใช้งาน', exact: true }).click();
 const manual = await manualOpened;
 await expect(manual).toHaveURL(`${origin}/docs/ta`, {timeout:60000});
 await expect(input).toHaveValue('ร่างข้อความที่ต้องอยู่ต่อ');
 await ta.page.reload();
 await expect(input).toHaveValue('ร่างข้อความที่ต้องอยู่ต่อ',{timeout:60000});
 await expect(ta.page).toHaveURL(new RegExp('/support/tickets/' + ticket.id));
 await hostPage.screenshot({path:path.join(output,'desktop-entry.png'),fullPage:true});
 const mobile = await actor('ta', { width: 390, height: 844 });
 await mobile.page.goto(`${origin}/support/tickets/${ticket.id}`,{waitUntil:"domcontentloaded"});
 const mobileAck = mobile.page.getByRole('button', { name: /เข้าใจแล้ว|รับทราบ/ }); if (await mobileAck.count()) await mobileAck.first().click();
 await expect(mobile.page.getByRole('textbox', { name: 'พิมพ์ข้อความ', exact: true })).toBeVisible({ timeout: 60000 });
 await expect(mobile.page.getByRole('article').getByText('แนบภาพปัญหาครับ', {exact:true})).toBeVisible({timeout:30000});
 await expect(mobile.page.getByText('กำลังเชื่อมต่อแชตสดใหม่', {exact:false})).toHaveCount(0, {timeout:15000});
 if (await mobile.page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight)) throw Error('mobile viewport overflow');
 await expect(mobile.page.locator('footer')).toHaveCount(0);
 await expect(mobile.page.getByText(`v.${supportVersion}`, {exact:true})).toBeVisible();
 await mobile.page.screenshot({ path: path.join(output, 'mobile-user.png'), fullPage: true });
 const lecturer = await actor('lecturer');
 const denied = await lecturer.context.request.get(`${origin}/api/v1/support/tickets/${ticket.id}/messages`);
 if (denied.status() !== 403) throw Error('uninvited lecturer read another requester ticket');
 const lecturerInbox = lecturer.page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/support/tickets');
 await lecturer.page.goto(`${origin}/support`,{waitUntil:"domcontentloaded"});
 await lecturerInbox;
 await expect(lecturer.page.getByText('Loading conversations…', {exact:true})).toHaveCount(0);
 await expect(lecturer.page.getByRole('heading', {name:'Help Center',exact:true})).toBeVisible({timeout:60000});
 await lecturer.page.getByRole('button', {name:'Ask for help / report an issue',exact:true}).click();
 await lecturer.page.getByPlaceholder('For example: I cannot submit my work log').fill('I need help with a course');
 await lecturer.page.getByRole('button', {name:'Open request and start chatting',exact:true}).click();
 await expect(lecturer.page).toHaveURL(/\/support\/tickets\//, {timeout:60000});
 await lecturer.page.getByRole('textbox', {name:'Message',exact:true}).fill('This is an English conversation.');
 await lecturer.page.getByRole('button', {name:'Send message',exact:true}).click();
 await expect(lecturer.page.getByRole('article').getByText('This is an English conversation.', {exact:true})).toBeVisible();
 await expect(lecturer.page.getByText('Sending…',{exact:true})).toHaveCount(0,{timeout:15000});
 await expect(lecturer.page.getByText('Loading conversation…',{exact:true})).toHaveCount(0,{timeout:15000});
 await expect.poll(() => lecturer.page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true);
 await lecturer.page.screenshot({path:path.join(output,'desktop-dark-english.png'),fullPage:true});
 // Knowledge authoring, review, self-service, and immutable advice cards.
 await mobile.context.close(); await manual.close(); await hostPage.close();
 await verifyKnowledge(ticket,lecturer);
 if (errors.length) throw Error(errors.join('\n'));
 await writeFile(path.join(output, 'browser-checks.json'), JSON.stringify({ passed: true, checks: ['real API and DB chat', 'live websocket connection', 'staff claim and reply', 'offline retry and reconnect', 'internal message isolation', 'private image upload', 'new tab from host with preserved source page', 'own layout with no host navigation or footer', 'version next to app name', 'manual opens in another tab without losing draft', 'draft restored after reload', 'mobile layout', 'uninvited lecturer denied', 'English and dark theme', 'live message edits and reactions', 'reply quotes', 'unsending', 'message search', 'image lightbox and Escape', 'server rejects disguised file', 'sound on host and Help Center with one cue across tabs', 'automatic sound without toggle buttons', 'internal notes never alert requester', 'knowledge draft review and publication', 'public self-service search and suggestions', 'private runbook permission checks', 'approved advice cards preserve historical instructions', 'knowledge desktop mobile and English dark theme'], errors }, null, 2));
 console.log(`Support browser checks passed. Screenshots: ${output}`);
 }
} catch (error) {
 await writeFile(path.join(output, 'server.log'), log);
 await writeFile(path.join(output,'attention-trace.json'),JSON.stringify(attentionTrace.slice(-30),null,2));
 if (browser) { let index = 0; for (const context of browser.contexts()) for (const page of context.pages()) { try { await page.screenshot({path:path.join(output, `failure-${index}.png`),fullPage:true,timeout:5000}); await writeFile(path.join(output, `failure-${index}.audio.json`),JSON.stringify(await page.evaluate(()=>({contexts:window.__supportAudioContexts?.map(c=>({state:c.state,time:c.currentTime})),tones:window.__supportToneCount,buttons:[...document.querySelectorAll("[data-support-sound]")].map(e=>e.getAttribute("aria-label"))})),null,2));await writeFile(path.join(output, `failure-${index}.txt`), `URL: ${page.url()}\nErrors: ${JSON.stringify(errors)}\n${await page.locator('body').innerText({timeout:3000})}`); } catch {} index++; } }
 throw error;
}
finally { await browser?.close(); server?.kill('SIGTERM');if(tlsDirectory)await rm(tlsDirectory,{recursive:true,force:true}); }
