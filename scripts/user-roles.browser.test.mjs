import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile, rm, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';

// Exercise the real users screen and modal with isolated HTTP fixtures.
// No production accounts or database are touched.
const port = Number(process.env.USER_ROLES_TEST_PORT || 3328);
const routeName = `user-roles-regression-${process.pid}`;
const dir = path.resolve('app', routeName);
const actor = '7a71ae1b-e38a-44ba-bb87-41acd4ca0001';
const target = '7a71ae1b-e38a-44ba-bb87-41acd4ca0002';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser, server, log = '';
try {
  await mkdir(dir);
  await writeFile(path.join(dir, 'page.tsx'), `"use client";
import UsersPage from '../staff/users/page';
export default function Test(){return <UsersPage/>}`);
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--port', String(port)], {
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
  for (let i = 0; ; i++) {
    if (server.exitCode !== null || i > 120) throw Error(log);
    try { if ((await fetch(`http://localhost:${port}/${routeName}`, { signal: AbortSignal.timeout(4000) })).ok) break; } catch {}
    await pause(500);
  }
  browser = await chromium.launch({ channel: process.env.USERS_CHROME_CHANNEL || 'chrome' });
  for (const scenario of ['success', 'pending-work', 'last-admin', 'stale', 'invalid-totp', 'load-failure', 'staff', 'self']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const user = { id: scenario === 'self' ? actor : target, email: 'target@example.test', first_name: 'Target', last_name: 'User',
      roles: scenario === 'last-admin' || scenario === 'self' ? ['admin'] : ['ta'], is_active: true };
    const requests = [];
    await page.route('**/api/v1/**', async route => {
      const req = route.request(), url = new URL(req.url());
      const pathname = url.pathname.replace('/api/v1', '');
      if (pathname === '/me') return route.fulfill({ json: { id: actor, roles: [scenario === 'staff' ? 'staff' : 'admin'], first_name: 'Actor', last_name: 'Admin', is_active: true } });
      if (pathname === '/auth/heartbeat') return route.fulfill({ json: { ok: true } });
      if (pathname === '/users') return route.fulfill({ json: { items: [user], total: 1 } });
      if (pathname === `/users/${user.id}/role-change`) {
        if (scenario === 'load-failure') return route.fulfill({ status: 500, json: { error: 'Cannot load role context' } });
        return route.fulfill({ json: { roles: user.roles, is_active: true, active_admin_count: scenario === 'last-admin' ? 1 : 2,
          blockers: scenario === 'pending-work' ? { ta: ['ยังมีงานผู้ช่วยสอนหรือรายการเบิกจ่ายค้าง กรุณาปิดงานหรือถอนการมอบหมายให้เรียบร้อยก่อนถอดสิทธิ์'] } : {} },
          headers: { 'X-Edit-Views': JSON.stringify({ [`user:${user.id}`]: 'role-view' }) } });
      }
      if (pathname === `/users/${user.id}/roles`) {
        requests.push(req.postDataJSON());
        expect(JSON.parse(req.headers()['x-edit-views'] || '{}')[`user:${user.id}`]).toBe('role-view');
        if (scenario === 'stale') return route.fulfill({ status: 409, json: { error: 'สิทธิ์ของบัญชีเปลี่ยนไปแล้ว กรุณาปิดหน้าต่างและโหลดข้อมูลใหม่' } });
        if (scenario === 'invalid-totp') return route.fulfill({ status: 401, json: { error: 'รหัส TOTP ไม่ถูกต้อง หมดอายุ หรือใช้ไปแล้ว กรุณารอรหัสใหม่จากแอป Authenticator' } });
        user.roles = req.postDataJSON().roles;
        return route.fulfill({ json: user });
      }
      return route.fulfill({ json: {} });
    });
    await page.goto(`http://localhost:${port}/${routeName}`);
    await page.getByRole('button', { name: /การจัดการเพิ่มเติมของ/ }).click();
    const change = page.getByRole('menuitem', { name: 'เปลี่ยนสิทธิ์การใช้งาน', exact: true });
    if (scenario === 'staff' || scenario === 'self') {
      await expect(change).toHaveCount(0);
    } else {
      await change.click();
      const dialog = page.getByRole('dialog');
      const confirm = dialog.getByRole('button', { name: 'ยืนยันเปลี่ยนสิทธิ์', exact: true });
      await expect(confirm).toBeDisabled();
      if (scenario === 'load-failure') {
        await expect(dialog.getByText('โหลดสิทธิ์ไม่สำเร็จ', { exact: true })).toBeVisible();
      } else if (scenario === 'last-admin') {
        await expect(dialog.getByText('บัญชีนี้เป็นผู้ดูแลระบบที่ใช้งานอยู่คนสุดท้าย', { exact: true })).toBeVisible();
        await expect(dialog.getByRole('checkbox', { name: /^ผู้ดูแลระบบ/ })).toBeDisabled();
        await expect(dialog.getByRole('checkbox', { name: /^ผู้ดูแลระบบ/ })).toBeChecked();
        await dialog.getByRole('button', { name: 'ยกเลิก', exact: true }).click();
        await page.getByRole('button', { name: /การจัดการเพิ่มเติมของ/ }).click();
        await page.getByRole('menuitem', { name: 'ปิดใช้งานบัญชี', exact: true }).click();
        await expect(page.getByRole('dialog').getByText('บัญชีนี้เป็นผู้ดูแลระบบที่ใช้งานอยู่คนสุดท้าย', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'ยืนยันการปิดใช้งาน', exact: true })).toBeDisabled();
      } else {
        await dialog.getByRole('checkbox', { name: /^เจ้าหน้าที่/ }).check();
        await dialog.getByRole('checkbox', { name: /^ผู้ช่วยสอน/ }).uncheck();
        await dialog.getByRole('textbox', { name: 'เหตุผลในการเปลี่ยนสิทธิ์', exact: true }).fill('เปลี่ยนหน้าที่ตามคำสั่ง');
        await dialog.getByRole('textbox', { name: /รหัส TOTP 6 หลักของผู้ดูแลระบบ/ }).fill('123456');
        if (scenario === 'pending-work') {
          await expect(dialog.getByText(/ยังมีงานผู้ช่วยสอนหรือรายการเบิกจ่ายค้าง/)).toBeVisible();
          await expect(confirm).toBeDisabled();
        } else {
          await expect(confirm).toBeEnabled();
          await confirm.click();
          if (scenario === 'stale' || scenario === 'invalid-totp') {
            const message = scenario === 'stale' ? 'สิทธิ์ของบัญชีเปลี่ยนไปแล้ว กรุณาปิดหน้าต่างและโหลดข้อมูลใหม่' : 'รหัส TOTP ไม่ถูกต้อง หมดอายุ หรือใช้ไปแล้ว กรุณารอรหัสใหม่จากแอป Authenticator';
            await expect(dialog.getByText(message, { exact: true })).toBeVisible();
            expect(new URL(page.url()).pathname).toBe(`/${routeName}`);
            await expect(dialog.getByRole('textbox', { name: /รหัส TOTP 6 หลักของผู้ดูแลระบบ/ })).toHaveValue('');
            await expect(confirm).toBeDisabled();
          } else await expect(dialog).toHaveCount(0);
          expect(requests).toEqual([{ roles: ['staff'], expected_roles: ['ta'], reason: 'เปลี่ยนหน้าที่ตามคำสั่ง', code: '123456' }]);
        }
      }
    }
    if (!['success', 'stale', 'invalid-totp'].includes(scenario)) expect(requests).toHaveLength(0);
    expect(errors).toEqual([]);
    console.log(`PASS ${scenario}`);
    await page.close();
  }
} catch (error) {
  console.error(log.slice(-5000));
  throw error;
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const exited = new Promise(resolve => server.once('exit', resolve));
    server.kill('SIGTERM'); await exited;
  }
  await rm(dir, { recursive: true, force: true });
  for (const file of [path.resolve('.next/dev/types/validator.ts'), path.resolve('.next/dev/types/app', routeName, 'page.ts')]) {
    await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}
