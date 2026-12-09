import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { chromium } from '@playwright/test';

const port = 3217;
const routeName = `staff-timetable-check-${process.pid}`;
const dir = path.join('app', routeName);
const fixture = path.join('app/staff/users', `timetable-fixture-${process.pid}.tsx`);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let server, browser, log = '';
try {
  await mkdir(dir, { recursive: true });
  const source = await readFile('app/staff/users/page.tsx', 'utf8');
  await writeFile(fixture, source.replace('function TimetableCorrectionModal(', 'export function TimetableCorrectionModal('));
  await writeFile(path.join(dir, 'page.tsx'), `"use client";\nimport {TimetableCorrectionModal} from '../staff/users/timetable-fixture-${process.pid}';\nexport default function Test(){return <TimetableCorrectionModal user={{id:'ta-check',email:'ta@example.invalid',first_name:'Test',last_name:'TA',roles:['ta']}} onClose={()=>{}}/>}`);
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--port', String(port)], { env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
  for (let n=0;;n++) {
    if (server.exitCode !== null || n > 120) throw Error(log);
    try { if ((await fetch(`http://localhost:${port}/${routeName}`, {signal:AbortSignal.timeout(4000)})).ok) break; } catch {}
    await pause(500);
  }
  browser = await chromium.launch({ channel: 'chrome' });
  for (const viewport of [{width:390,height:844},{width:1440,height:1000}]) {
    const page = await browser.newPage({viewport});
    const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    let saved, locked=false, blocks=[];
    await page.route('**/api/v1/**', async route => {
      const req=route.request(), url=new URL(req.url());
      if (url.pathname === '/api/v1/terms') return route.fulfill({json:[{id:'term-check',academic_year:2569,semester:2,is_active:true}]});
      if (url.pathname === '/api/v1/users/ta-check/schedule') {
        if (req.method()==='PUT') {saved=req.postDataJSON();blocks=saved;return route.fulfill({json:{ok:true}});}
        return route.fulfill({json:{blocks,locked,lock_reason:locked?'Exported payout is locked':''}});
      }
      if (url.pathname==='/api/v1/me') return route.fulfill({json:{id:'staff-check',roles:['staff']}});
      return route.fulfill({json:{items:[],ok:true}});
    });
    await page.goto(`http://localhost:${port}/${routeName}`,{waitUntil:'domcontentloaded',timeout:90000});
    const dialog=page.getByRole('dialog');
    await dialog.getByRole('button',{name:'เพิ่มคาบเรียน',exact:true}).click();
    await dialog.getByLabel('รหัสวิชา',{exact:true}).fill('CP422032');
    await dialog.getByLabel('ชื่อวิชา',{exact:true}).fill('Cloud Computing and Application');
    await dialog.getByLabel('เวลาเริ่ม',{exact:true}).fill('15:00');
    await dialog.getByLabel('เวลาสิ้นสุด',{exact:true}).fill('13:00');
    await dialog.getByRole('button',{name:'บันทึกการแก้ไข',exact:true}).click();
    await dialog.getByText('กรุณาระบุเวลาเริ่มและสิ้นสุดให้ถูกต้องทุกคาบ',{exact:true}).waitFor();
    assert.equal(saved,undefined,'invalid times reached the API');
    await dialog.getByLabel('เวลาเริ่ม',{exact:true}).fill('10:00');
    await dialog.getByLabel('เวลาสิ้นสุด',{exact:true}).fill('12:00');
    await page.screenshot({path:`/tmp/staff-timetable-${viewport.width}.png`,animations:'disabled'});
    await dialog.getByRole('button',{name:'บันทึกการแก้ไข',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('[data-pending="true"]'));
    for(let n=0;!saved&&n<30;n++) await pause(100);
    assert.equal(saved?.[0].start_time,'10:00');assert.equal(saved?.[0].course_code,'CP422032');
    // Existing rows must be editable and removable, including a reset to empty.
    await page.reload({waitUntil:'domcontentloaded'});
    await dialog.getByLabel('เวลาเริ่ม',{exact:true}).fill('09:00');
    await dialog.getByRole('button',{name:'ลบคาบนี้',exact:true}).click();
    saved=undefined;
    await dialog.getByRole('button',{name:'บันทึกการแก้ไข',exact:true}).click();
    for(let n=0;!saved&&n<30;n++) await pause(100);
    assert.deepEqual(saved,[]);
    locked=true;
    await page.reload({waitUntil:'domcontentloaded'});
    await dialog.getByText('Exported payout is locked',{exact:true}).waitFor();
    assert.equal(await dialog.getByRole('button',{name:'เพิ่มคาบเรียน',exact:true}).isDisabled(),true);
    assert.equal(await dialog.getByRole('button',{name:'บันทึกการแก้ไข',exact:true}).isDisabled(),true);
    assert.deepEqual(errors,[]);
    console.log(`PASS ${viewport.width}px: add, edit, validation, delete, save and payout lock`);
    await page.close();
  }
} finally {
  await browser?.close(); server?.kill('SIGTERM');
  if(server) await new Promise(resolve=>{if(server.exitCode!==null)return resolve();server.once('exit',resolve);setTimeout(resolve,5000);});
  await rm(fixture,{force:true});await rm(dir,{recursive:true,force:true});
}
