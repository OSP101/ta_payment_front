import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import path from 'node:path';

const port = Number(process.env.SHARED_COURSE_TEST_PORT || 3342);
const route = `shared-course-regression-${process.pid}`;
const dir = path.resolve('app', route);
const output = path.resolve('../outputs/shared-course-20261214');
await mkdir(dir);
await mkdir(output, { recursive: true });
await writeFile(path.join(dir, 'page.tsx'), `"use client";
import { CourseApprovalHistory } from '../components/CourseApprovalHistory';
import { RequestsTable } from '../lecturer/RequestsTable';
export default function Test() { return <main className="mx-auto w-full min-w-0 max-w-5xl space-y-6 p-4">
<CourseApprovalHistory tcId="shared" />
<RequestsTable rows={[{id:'request',status:'approved',course_code:'CP363761',course_name:'SEMINAR IN INFORMATION TECHNOLOGY',lecturer_name:'อาจารย์ผู้ยื่น',ta_names:'ผู้ช่วยสอนทดสอบ',can_cancel:false,ta_count:1}]} onEdit={() => { throw Error('co-teacher edit must not be offered'); }} />
</main>; }`);

const row = (work_date, hours) => ({ work_date, hours, start_time: '09:00:00', end_time: '11:00:00', activity: 'prep', note: 'เตรียมการสอน' });
const history = [
  { id: 2, at: '2026-12-14T15:10:29+07:00', action: 'worklog.approve', assignment_id: 'assignment', ta_name: 'ผู้ช่วยสอนทดสอบ', sec_no: '1', track: 'regular', actor_name: 'อาจารย์ผู้สอนร่วม', actor_role: 'lecturer', rows: [row('2026-12-05', 2), row('2027-01-09', 2)] },
  { id: 1, at: '2026-12-13T16:57:54+07:00', action: 'worklog.approve', assignment_id: 'assignment', ta_name: 'ผู้ช่วยสอนทดสอบ', sec_no: '1', track: 'regular', actor_name: 'อาจารย์ผู้ยื่น', actor_role: 'lecturer', rows: [row('2026-11-21', 2)] },
];
let log = '', browser;
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(port)], {
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', d => { log += d; });
server.stderr.on('data', d => { log += d; });
try {
  for (let i = 0; ; i++) {
    if (server.exitCode !== null || i > 120) throw Error(log);
    try { if ((await fetch(`http://127.0.0.1:${port}/${route}`, { signal: AbortSignal.timeout(4000) })).ok) break; } catch {}
    await pause(500);
  }
  browser = await chromium.launch({ channel: "chrome" });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport, timezoneId: 'America/Los_Angeles' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let mode = 'history';
    await page.route('**/api/v1/auth/heartbeat', r => r.fulfill({ json: { ok: true } }));
    await page.route('**/api/v1/me', r => r.fulfill({ json: { id: 'co-teacher', roles: ['lecturer'] } }));
    await page.route('**/api/v1/teaching-courses/shared/approval-history', r => r.fulfill(mode === 'error'
      ? { status: 503, json: { error: 'unavailable' } }
      : { json: mode === 'empty' ? [] : history }));
    await page.goto(`http://127.0.0.1:${port}/${route}`);
    const panel = page.locator('[data-tour="rep-history"]');
    await expect(panel).toContainText('โดย อาจารย์ผู้สอนร่วม');
    await expect(panel).toContainText('โดย อาจารย์ผู้ยื่น');
    await expect(panel).toContainText('15:10:29'); // Bangkok, even in a US browser timezone.
    await expect(panel).toContainText('ธันวาคม 2569');
    await expect(panel).toContainText('มกราคม 2570');
    await expect(page.getByText('ผู้ยื่น: อาจารย์ผู้ยื่น').filter({ visible: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'แก้ไขคำขอ', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'ยกเลิกคำขอ', exact: true })).toHaveCount(0);
    const decision = panel.getByRole('button').filter({ hasText: 'อาจารย์ผู้สอนร่วม' });
    await decision.focus();
    await page.keyboard.press('Enter');
    await expect(panel.getByRole('table')).toHaveCount(2);
    await expect(panel.getByRole('table').first()).toContainText('เตรียมการสอน');
    await page.screenshot({ path: path.join(output, `history-${viewport.width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    mode = 'error';
    await page.reload();
    await expect(panel.getByRole('alert')).toContainText('โหลดประวัติการอนุมัติไม่สำเร็จ');
    mode = 'history';
    const problem = page.getByRole('dialog', { name: 'เกิดข้อผิดพลาด', exact: true });
    await expect(problem).toBeVisible();
    await problem.getByRole('button', { name: 'ปิดโดยไม่ส่ง', exact: true }).click();
    await panel.getByRole('button', { name: 'ลองใหม่', exact: true }).click();
    await expect(panel).toContainText('โดย อาจารย์ผู้สอนร่วม');
    mode = 'empty';
    await page.reload();
    await panel.getByRole('button', { name: /ประวัติการอนุมัติ/ }).click();
    await expect(panel).toContainText('รายการของทุกคนจะปรากฏที่นี่');
    expect(errors).toEqual([]);
    await page.close();
  }
  console.log('Shared course: attributed decisions, months, Thai timestamps, frozen rows, request filer, action permissions, retry/empty states, desktop/mobile passed.');
} catch (error) {
  console.error(log.slice(-4000));
  throw error;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
  await rm(dir, { recursive: true, force: true });
}
