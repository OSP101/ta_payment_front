import { chromium, webkit, expect } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, symlink, rm, copyFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = process.cwd();
const fixture = await mkdtemp(path.join(tmpdir(), 'coco-problem-modal-'));
let server, browser, log = '';
try {
  await mkdir(path.join(fixture, 'app'));
  await copyFile(path.join(root,'postcss.config.mjs'),path.join(fixture,'postcss.config.mjs'));
  await writeFile(path.join(fixture,'app/test.css'), `@import ${JSON.stringify(path.join(root,'app/globals.css'))};\n@source ${JSON.stringify(path.join(root,'app'))};`);
  await symlink(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'));
  await writeFile(path.join(fixture, 'package.json'), JSON.stringify({name:'problem-modal-test',private:true}));
  await writeFile(path.join(fixture, 'app/layout.tsx'), `import ${JSON.stringify('./test.css')}; export default function Layout({children}) {return <html lang="th"><body>{children}</body></html>}`);
  const documentsPath = path.join(root, 'app/ta/(home)/documents/page.tsx');
  const documentsSource = (await readFile(documentsPath, 'utf8'))
    .replace('function CreditorFormStep(', 'export function CreditorFormStep(')
    .replace(/from "(\.[^"]+)"/g, (_, relative) => `from ${JSON.stringify(path.resolve(path.dirname(documentsPath), relative))}`);
  await writeFile(path.join(fixture, 'app/documents-fixture.tsx'), documentsSource);
  await writeFile(path.join(fixture, 'app/page.tsx'), `"use client";
import {useState} from "react";
import {CreditorFormStep} from "./documents-fixture";
import ProblemReportCopy from ${JSON.stringify(path.join(root,'app/features/support/ProblemReportCopy'))};
import Modal from ${JSON.stringify(path.join(root,'app/components/ProblemReportModal'))};
import {ApiError,errMessage} from ${JSON.stringify(path.join(root,'app/lib/api'))};
import {toast} from ${JSON.stringify(path.join(root,'app/lib/toast'))};
import {recordAPI} from ${JSON.stringify(path.join(root,'app/lib/apiTelemetry'))};
const reportMessage={id:'550e8400-e29b-41d4-a716-446655440002',ticket_id:'550e8400-e29b-41d4-a716-446655440001',created_at:'2026-12-01T10:00:00Z',sender:'PRIVATE REQUESTER',body:${JSON.stringify('กดบันทึก person@example.com 1100000000001\n\n'+JSON.stringify({message:'บันทึกไม่สำเร็จ',page:'/claims',at:'2026-12-01T10:00:00Z',release:'test',history:[{route:'/claims',status:'500',request_id:'550e8400-e29b-41d4-a716-446655440000'}]}))}};
export default function Page(){const [creditor,setCreditor]=useState(false);const [active,setActive]=useState(true);const [revision,setRevision]=useState(0);const [desk,setDesk]=useState(false);const [empty,setEmpty]=useState(false);return <><button onClick={()=>setActive(v=>!v)}>Toggle active</button><button onClick={()=>setRevision(v=>v+1)}>Edit form</button><button onClick={()=>setCreditor(v=>!v)}>Toggle creditor</button>{creditor && <CreditorFormStep form={{first_name:'PRIVATE FORM VALUE',account_no:'1234567890',signature_svg:String(revision)}} active={active} profileReady={true} onDone={()=>{}}/>}<button onClick={()=>setDesk(v=>!v)}>Toggle staff</button><button onClick={()=>setEmpty(v=>!v)}>Toggle description</button><ProblemReportCopy message={{...reportMessage,body:empty?reportMessage.body.slice(reportMessage.body.indexOf('{')):reportMessage.body}} enabled={desk}/><ProblemReportCopy message={{...reportMessage,body:'ordinary message'}} enabled={desk}/><ProblemReportCopy message={{...reportMessage,deleted_at:'now'}} enabled={desk}/><button onClick={()=>{recordAPI('/claims/550e8400-e29b-41d4-a716-446655440000?secret=hidden','POST',performance.now(),new Response(null,{status:500,headers:{'x-request-id':'550e8400-e29b-41d4-a716-446655440000'}}));toast.danger('บันทึกไม่สำเร็จ');}}>Trigger error</button><button onClick={()=>errMessage(new ApiError(409,'ข้อมูลถูกแก้ไขแล้ว','edit_conflict'))}>Inline error</button><Modal /></>}`);
  server = spawn(process.execPath, [path.join(root,'node_modules/next/dist/bin/next'),'dev',fixture,'--webpack','--port','3471'], {cwd: root, env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
  server.stdout.on('data',d=>log+=d); server.stderr.on('data',d=>log+=d);
  for(let i=0;;i++) {
    if(i>120 || server.exitCode!==null) throw Error(log.slice(-8000));
    try {if((await fetch('http://localhost:3471',{signal:AbortSignal.timeout(1500)})).ok) break;}catch{}
    await new Promise(r=>setTimeout(r,500));
  }
  browser=process.env.PROBLEM_REPORT_BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch({channel:'chrome'});
  const output=path.resolve('../outputs/problem-report',process.env.PROBLEM_REPORT_BROWSER ?? 'chromium'); await mkdir(output,{recursive:true});
  for(const width of [1440,390]) {
    const context=await browser.newContext({viewport:{width,height:900}});
    const page=await context.newPage();
    let creates=0, sends=0, fail=true; const payloads=[];
    await page.route('**/api/v1/support/**',async route=>{
      const request=route.request(); const data=request.postDataJSON(); payloads.push(data);
      if(request.url().endsWith('/tickets')) {creates++; await route.fulfill({json:{id:'550e8400-e29b-41d4-a716-446655440001'}});}
      else {sends++; if(fail){fail=false;await route.fulfill({status:503,json:{error:'unavailable'}});} else await route.fulfill({json:{id:'saved'}});}
    });
    await page.goto('http://localhost:3471');
    const copyButton=page.getByRole('button',{name:'คัดลอกรายละเอียดปัญหา',exact:true});
    await expect(copyButton).toHaveCount(0);
    await page.getByText('Toggle staff',{exact:true}).click();
    await expect(copyButton).toHaveCount(1);
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedReport=text;}}}));
    await copyButton.click();
    await expect(page.getByRole('status')).toContainText('คัดลอกแล้ว');
    const copied=await page.evaluate(()=>window.copiedReport);
    for(const id of ['550e8400-e29b-41d4-a716-446655440000','550e8400-e29b-41d4-a716-446655440001','550e8400-e29b-41d4-a716-446655440002']) expect(copied).toContain(id);
    for(const secret of ['PRIVATE REQUESTER','person@example.com','1100000000001']) expect(copied).not.toContain(secret);
    await page.getByText('Toggle description',{exact:true}).click();
    await expect(copyButton).toHaveCount(1); await copyButton.click();
    expect(await page.evaluate(()=>window.copiedReport)).toContain('550e8400-e29b-41d4-a716-446655440000');
    await page.getByText('Toggle description',{exact:true}).click();

    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('denied');}}}));
    await copyButton.click();
    await expect(page.getByRole('textbox',{name:'รายละเอียดปัญหาสำหรับคัดลอก'})).toHaveValue(copied);
    await page.screenshot({path:path.join(output,`report-copy-${width}.png`)});
    await page.getByText('Toggle staff',{exact:true}).click();
    await expect(copyButton).toHaveCount(0);

    await page.getByText('Inline error',{exact:true}).click();
    await expect(page.getByRole('dialog')).toContainText('ข้อมูลถูกแก้ไขแล้ว');
    await expect(page.getByRole('dialog').locator('pre,details')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByText('Trigger error',{exact:true}).click();
    const dialog=page.getByRole('dialog'); await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(el=>getComputedStyle(el).position)).not.toBe('static');
    await page.keyboard.press('Escape'); await expect(dialog).toBeHidden(); expect(creates).toBe(0); expect(sends).toBe(0);
    await page.getByText('Trigger error',{exact:true}).click();
    await page.getByRole('button',{name:'ปิดโดยไม่ส่ง',exact:true}).click(); await expect(dialog).toBeHidden(); expect(creates).toBe(0);
    await page.getByText('Trigger error',{exact:true}).click();
    await page.getByRole('textbox').fill('กดบันทึกแล้วพบปัญหา person@example.com 1100000000001');
    await expect(dialog.locator('pre,details')).toHaveCount(0);
    await page.screenshot({path:path.join(output,`modal-${width}.png`)});
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await page.getByRole('button',{name:'ส่งรายงานปัญหา',exact:true}).click();
    await expect(dialog.getByRole('alert')).toContainText('ส่งรายงานไม่สำเร็จ');
    await page.getByRole('button',{name:'ลองส่งอีกครั้ง',exact:true}).click();
    await expect(page.getByRole('heading',{name:'ส่งรายงานปัญหาแล้ว',exact:true})).toBeVisible();
    expect(creates).toBe(1);expect(sends).toBe(2);expect(payloads[1]).toEqual(payloads[2]);
    expect(payloads[1].problem_report).toBe(true);
    const body=payloads[1].body;
    expect(body).toContain('550e8400-e29b-41d4-a716-446655440000'); expect(body).toContain('/claims/:id');
    for(const secret of ['person@example.com','1100000000001','secret=hidden']) expect(body).not.toContain(secret);
    await page.getByRole('button',{name:'ปิด',exact:true}).last().click(); await expect(dialog).toBeHidden();
    // Signature edits must not spend the PDF quota while step 2 is collapsed.
    let previews=0;
    await page.route('**/api/v1/me/creditor-form/preview.pdf', async route=>{
      previews++;
      await route.fulfill({contentType:'application/pdf',body:'%PDF-1.7\nsynthetic preview'});
    });
    await page.getByText('Toggle active',{exact:true}).click();
    await page.getByText('Toggle creditor',{exact:true}).click();
    for(let n=0;n<16;n++) await page.getByText('Edit form',{exact:true}).click();
    await page.waitForTimeout(650);
    expect(previews).toBe(0);
    await page.getByText('Toggle active',{exact:true}).click();
    await expect.poll(()=>previews).toBe(1);
    for(let n=0;n<16;n++) await page.getByText('Edit form',{exact:true}).click();
    await expect.poll(()=>previews).toBe(2);
    await page.waitForTimeout(650);
    expect(previews).toBe(2);
    await page.getByText('Edit form',{exact:true}).click();
    await page.getByText('Toggle active',{exact:true}).click();
    await page.waitForTimeout(650);
    expect(previews).toBe(2);
    await page.getByText('Toggle creditor',{exact:true}).click();
    await page.getByText('Toggle active',{exact:true}).click();
    await page.unroute('**/api/v1/me/creditor-form/preview.pdf');
    // The real creditor component used to catch preview errors without reporting.
    for (const mode of ['network', 'http']) {
      await page.route('**/api/v1/me/creditor-form/preview.pdf', async route => {
        if (mode === 'network') await route.abort('failed');
        else await route.fulfill({status:503, headers:{'x-request-id':'550e8400-e29b-41d4-a716-446655440003'}, json:{error:'unavailable'}});
      });
      const beforeCreates=creates;
      await page.getByText('Toggle creditor',{exact:true}).click();
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(mode === 'network' ? 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้' : 'ระบบขัดข้อง');
      await page.evaluate(() => Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
      await page.screenshot({path:path.join(output,`creditor-${mode}-${width}.png`)});
      await page.getByRole('button',{name:'ส่งรายงานปัญหา',exact:true}).click();
      await expect(page.getByRole('heading',{name:'ส่งรายงานปัญหาแล้ว',exact:true})).toBeVisible();
      expect(creates).toBe(beforeCreates+1);
      const report=payloads.at(-1).body;
      expect(report).toContain('/me/creditor-form/preview.pdf');
      expect(report).not.toContain('PRIVATE FORM VALUE');
      expect(report).not.toContain('1234567890');
      if(mode==='http') expect(report).toContain('550e8400-e29b-41d4-a716-446655440003');
      await page.getByRole('button',{name:'ปิด',exact:true}).last().click();
      await page.getByText('Toggle creditor',{exact:true}).click();
      await page.unroute('**/api/v1/me/creditor-form/preview.pdf');
    }
    await context.close();
  }
  console.log('PASS desktop/mobile creditor network and HTTP error reporting: dismiss without sending, hidden diagnostics with sanitized payload, request correlation, retry without duplicate ticket/message, staff-only copy with privacy filtering and clipboard fallback');
} finally {
  await browser?.close(); server?.kill('SIGTERM');
  if(server && server.exitCode===null) await new Promise(resolve=>server.once('exit',resolve));
  await rm(fixture,{recursive:true,force:true});
}
