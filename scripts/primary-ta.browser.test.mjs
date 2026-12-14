import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import path from 'node:path';

const port = Number(process.env.PRIMARY_TA_TEST_PORT || 3343);
const route = `primary-ta-regression-${process.pid}`;
const dir = path.resolve('app', route);
const output = path.resolve('../outputs/primary-ta-20261214');
await mkdir(dir);
await mkdir(output, { recursive: true });
const reviewers = [{ id: 'primary', name: 'อาจารย์หลัก', first_name: 'อาจารย์', last_name: 'หลัก', is_primary: true }, { id: 'co', name: 'ผู้สอนร่วม', first_name: 'ผู้สอน', last_name: 'ร่วม', is_primary: false }];
const review = { courses: [{ code: 'CP363761', name: 'SEMINAR IN INFORMATION TECHNOLOGY', source_cells: [], source_row: 1, officer_raw: 'อาจารย์หลัก ผู้สอนร่วม', lecturer_ids: ['primary', 'co'], unassigned_reason: '', sections: [], unit: '1 (1-0-2)', level: 'undergrad', skip: false, skip_reason: '', existing_id: '', existing_version: '', merge_into: '' }], lecturers: reviewers, acknowledged: [], issues: [], confirmed: false, ready: false, validation_hash: '', file_sha256: '' };
await writeFile(path.join(dir, 'page.tsx'), `"use client";
import { Suspense, useState } from 'react';
import Reports from '../lecturer/courses/[tcId]/reports/page';
import Request from '../lecturer/courses/[tcId]/request/page';
import REGReviewEditor, {type REGReview} from '../staff/teaching/REGReviewEditor';
import '../staff/teaching/reg-review.css';
const params = Promise.resolve({tcId:'shared'});
const initial = ${JSON.stringify(review)};
export default function Test(){ const [view,setView]=useState('reports'); const [review,setReview]=useState<REGReview>(initial as REGReview); return <main className="mx-auto w-full min-w-0 max-w-6xl p-4">
<nav className="mb-4 flex gap-3"><button onClick={()=>setView('reports')}>รายงานทดสอบ</button><button onClick={()=>setView('request')}>คำขอทดสอบ</button><button onClick={()=>setView('import')}>นำเข้าทดสอบ</button></nav>
<Suspense>{view==='reports'?<Reports params={params}/>:view==='request'?<Request params={params}/>:<><REGReviewEditor review={review} onChange={setReview} disabled={false}/><output data-testid="selected-primary">{review.courses[0].primary_lecturer_id || 'none'}</output></>}</Suspense>
</main> }`);
let log = '', browser, activePage;
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(port)], { env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
server.stdout.on('data', d => { log += d; }); server.stderr.on('data', d => { log += d; });
try {
  for (let i = 0; ; i++) {
    if (server.exitCode !== null || i > 120) throw Error(log);
    try { if ((await fetch(`http://127.0.0.1:${port}/${route}`, { signal: AbortSignal.timeout(4000) })).ok) break; } catch {}
    await pause(500);
  }
  browser = await chromium.launch({ channel: 'chrome' });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport }); activePage = page;
    const errors = [], sent = [];
    let role = 'co';
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/api/v1/**', async r => {
      const url = new URL(r.request().url()), p = url.pathname.replace('/api/v1', '');
      if (p === '/auth/heartbeat') return r.fulfill({ json: { ok: true } });
      if (p === '/me') return r.fulfill({ json: { id: role, roles: [role === 'staff' ? 'staff' : 'lecturer'] } });
      if (p === '/teaching-courses/shared') return r.fulfill({ json: { id: 'shared', term_id: 'term', code: 'CP363761', name_th: 'SEMINAR IN INFORMATION TECHNOLOGY', can_manage_ta: role !== 'co', lecturers: reviewers, sections: [{ id: 'sec', sec_no: '1', track: 'regular', schedules: [] }] } });
      if (p === '/reports/pending') return r.fulfill({ json: [{ id: 'assignment', ta_id: 'ta', ta_name: 'ผู้ช่วยสอนทดสอบ', study_level: 'undergrad', teaching_course_id: 'shared', course_code: 'CP363761', sec_no: '1', track: 'regular', total_hours: 2, first_date: '2026-11-16', last_date: '2026-11-16' }] });
      if (p === '/worklog/read-batch') return r.fulfill({ json: [{ assignment_id: 'assignment', entries: [{ id:'worklog', assignment_id:'assignment', work_date:'2026-11-16', start_time:'09:00', end_time:'11:00', hours:2, activity:'prep', status:'submitted' }], changes: [] }] });
      if (p === '/assignments/assignment/worklog') return r.fulfill({ json: [{ id: 'worklog', assignment_id: 'assignment', work_date: '2026-11-16', start_time: '09:00', end_time: '11:00', hours: 2, activity: 'prep', status: 'submitted' }] });
      if (p === '/worklog/approve-batch') { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); }
      if (p === '/ta-requests') return r.fulfill({ json: [{ id: 'existing', teaching_course_id: 'shared', course_code: 'CP363761', course_name: 'SEMINAR', status: 'approved', lecturer_name: 'อาจารย์หลัก', ta_names: 'ผู้ช่วยสอนทดสอบ', can_cancel: role === 'primary' }] });
      if (p === '/ta-request/windows') return r.fulfill({ json: [] });
      if (p === '/curricula') return r.fulfill({ json: [{ code: 'IT', name: 'Information Technology', is_active: true }] });
      if (p.includes('approval-history') || p.includes('changes')) return r.fulfill({ json: [] });
      return r.fulfill({ json: null });
    });
    await page.goto(`http://127.0.0.1:${port}/${route}`);
    await expect(page.getByText('ผู้รับผิดชอบอนุมัติ TA: อาจารย์ หลัก')).toBeVisible();
    await expect(page.getByRole('button', { name: 'อนุมัติทุกเดือน', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'ส่งกลับ', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'แก้ไขเวลา', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'คำขอทดสอบ', exact: true }).click();
    await expect(page.getByText('ผู้ยื่น: อาจารย์หลัก').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('คุณดูคำขอ TA บันทึกเวลา และประวัติได้ กรุณาติดต่ออาจารย์หลักเพื่อดำเนินการ หรือเจ้าหน้าที่หากต้องเปลี่ยนผู้รับผิดชอบ')).toBeVisible();
    await expect(page.getByRole('button', { name: 'ยกเลิกคำขอ', exact: true })).toHaveCount(0);
    await page.screenshot({ path: path.join(output, `co-teacher-${viewport.width}.png`), fullPage: true });

    role = 'primary'; await page.reload();
    await page.getByRole('button', { name: 'อนุมัติทุกเดือน', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'อนุมัติทั้งหมด', exact: true }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].reason).toBeUndefined();

    role = 'staff'; await page.reload();
    await page.getByRole('button', { name: 'อนุมัติทุกเดือน', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'อนุมัติทั้งหมด', exact: true }).click();
    const override = page.getByRole('dialog', { name: 'เจ้าหน้าที่อนุมัติแทนอาจารย์หลัก', exact: true });
    await expect(override).toBeVisible();
    const confirm = override.getByRole('button', { name: 'อนุมัติพร้อมบันทึกเหตุผล', exact: true });
    await expect(confirm).toBeDisabled();
    await override.getByRole('textbox').fill('ตรวจสอบเอกสารและอนุมัติแทนอาจารย์หลัก');
    await confirm.click(); await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].reason).toBe('ตรวจสอบเอกสารและอนุมัติแทนอาจารย์หลัก');

    await page.getByRole('button', { name: 'นำเข้าทดสอบ', exact: true }).click();
    const primary = page.getByLabel('ผู้รับผิดชอบอนุมัติ TA', { exact: true });
    await expect(primary).toHaveValue('');
    await primary.selectOption('co');
    await expect(page.getByTestId('selected-primary')).toHaveText('co');
    await page.screenshot({ path: path.join(output, `import-primary-${viewport.width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  }
  console.log('Primary TA: co-teacher read-only request/report screens, primary approval, staff reason requirement, explicit import primary, desktop/mobile passed.');
} catch (e) { if(activePage){ await activePage.screenshot({path:path.join(output,'failure.png'),fullPage:true}); console.error('DIALOGS:',await activePage.getByRole('dialog').allTextContents()); console.error('PAGE:',(await activePage.locator('body').innerText()).slice(-4000)); } console.error(log.slice(-5000)); throw e; }
finally { await browser?.close(); server.kill('SIGTERM'); await rm(dir, { recursive: true, force: true }); }
