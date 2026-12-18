import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import path from 'node:path';
const port = Number(process.env.TA_REVIEW_TEST_PORT || 3328);
const route = `ta-review-documents-test-${process.pid}`, dir = path.resolve('app', route);
const people = [false, true].map((foreign, i) => ({ user_id: `ta-${i}`, full_name: `ผู้ช่วยสอนทดสอบ ${i+1}`, email: `ta${i}@example.test`, status: 'submitted', foreign }));
await mkdir(dir);
await writeFile(path.join(dir, 'page.tsx'), `"use client";import {ReviewWorkspace} from '../staff/review/ReviewWorkspace';export default function Test(){return <ReviewWorkspace open={true} people={${JSON.stringify(people)}} initialUserId="ta-0" onClose={()=>{}} onChanged={()=>{}}/>;}`);
let log = '', browser;
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--port', String(port)], { env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
try {
  for(let i=0;;i++){
    if(server.exitCode!==null||i>100) throw new Error(log);
    try{if((await fetch(`http://localhost:${port}/${route}`,{signal:AbortSignal.timeout(4000)})).ok)break;}catch{}
    await pause(500);
  }
  browser=await chromium.launch({ channel: process.env.TA_REVIEW_CHROME_CHANNEL || 'chrome' });
  for(const {width,height} of [{width:1440,height:900},{width:1366,height:768},{width:390,height:844}]){
    const page=await browser.newPage({viewport:{width,height}});
    const docs=Object.fromEntries(people.map(p=>[p.user_id,['bank_book',p.foreign?'passport':'national_id','creditor_form'].map(kind=>({id:`${p.user_id}-${kind}`,kind,filename:`${kind}.${kind === 'bank_book' || kind === 'passport' ? 'jpg' : 'pdf'}`,status:'submitted'}))]));
    const decisions=[],errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/api/v1/**',async r=>{
      const url=new URL(r.request().url()),endpoint=url.pathname.replace('/api/v1','');
      if(endpoint==='/ta-review')return r.fulfill({json:url.searchParams.get('status')==='pending'?people:[]});
      const detail=endpoint.match(/^\/ta-review\/(ta-\d)\/docs$/);
      if(detail)return r.fulfill({json:{profile:{status:'submitted'},documents:docs[detail[1]]}});
      if(endpoint.endsWith('/preview')){
        if(/bank_book|passport/.test(endpoint)){
          const landscape=endpoint.includes('passport');
          return r.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="${landscape?900:600}" height="${landscape?600:900}"><rect width="100%" height="100%" fill="white"/><text x="30" y="60" font-size="28">Document preview</text></svg>`});
        }
        return r.fulfill({contentType:'text/html',body:'<p>Test document preview</p>'});
      }
      const approve=endpoint.match(/^\/ta-review\/docs\/(.+)$/);
      if(approve&&r.request().method()==='POST'){
        decisions.push({id:approve[1],...r.request().postDataJSON()});
        Object.values(docs).flat().find(d=>d.id===approve[1]).status='approved';
        return r.fulfill({json:{ok:true}});
      }
      return r.fulfill({json:{}});
    });
    await page.goto(`http://localhost:${port}/${route}`);
    const nav=page.getByRole('navigation',{name:'เอกสาร',exact:true});
    const selected=()=>nav.locator('button[aria-pressed="true"]');
    const preview=()=>page.locator('section[id^="doc-"] iframe, section[id^="doc-"] img');
    await expect(nav.getByRole('button')).toHaveCount(3);
    await expect(selected()).toContainText('1. แบบฟอร์มเจ้าหนี้');
    let readingWidth;
    for(const [label,kind] of [['สำเนาบัตรประชาชน','national_id'],['สำเนาสมุดบัญชีธนาคาร','bank_book'],['แบบฟอร์มเจ้าหนี้','creditor_form']]){
      await nav.getByRole('button',{name:new RegExp(label)}).click();
      await expect(preview()).toHaveCount(1);
      await expect(preview()).toHaveAttribute('src',new RegExp(`/ta-0-${kind}/preview`));
      await expect(selected()).toContainText(label);
      const box=await preview().boundingBox();
      if(readingWidth)expect(Math.abs(box.width-readingWidth)).toBeLessThan(2);
      readingWidth=box.width;
      if(width>1000)expect(box.width).toBeGreaterThan(700);
      if(kind==='bank_book')expect(Math.abs(box.width/box.height-600/900)).toBeLessThan(0.01);
    }
    await nav.getByRole('button',{name:/สำเนาบัตรประชาชน/}).focus();await page.keyboard.press('Enter');
    await page.getByRole('button',{name:'อนุมัติ',exact:true}).click();
    await expect(page.locator('section[id^="doc-"]')).toContainText('อนุมัติแล้ว');
    expect(decisions).toEqual([{id:'ta-0-national_id',approve:true,reason:''}]);
    await expect(selected()).toContainText('สำเนาบัตรประชาชน');
    await page.getByRole('button').filter({hasText:people[1].full_name}).click();
    await expect(selected()).toContainText('แบบฟอร์มเจ้าหนี้');
    await nav.getByRole('button',{name:/สำเนา Passport/}).click();
    await expect(preview()).toHaveCount(1);await expect(preview()).toHaveAttribute('src',/ta-1-passport\/preview/);
    const checkReadingSize = async () => {
      await expect.poll(async()=>(await preview().boundingBox()).height).toBeGreaterThan(100);
      const box=await preview().boundingBox();
      expect(Math.abs(box.width-readingWidth)).toBeLessThan(2);
      expect(Math.abs(box.width/box.height-900/600)).toBeLessThan(0.01);
      // The document scrolls with the person pane, retaining its reading width.
      await preview().evaluate(el=>el.parentElement.parentElement.parentElement.parentElement.scrollTo(0,10000));
      await expect(preview()).toBeInViewport();
    };
    await checkReadingSize();
    await page.setViewportSize({width,height:height-80});
    await checkReadingSize();
    await page.setViewportSize({width,height});
    await checkReadingSize();
    await page.screenshot({path:`/tmp/ta-review-documents-${width}.png`,fullPage:true});
    expect(errors).toEqual([]);await page.close();
    console.log(`PASS ${width}px: one preview, switching, keyboard, approval, person reset, passport, common reading width, original image proportions, scrolling`);
  }
}finally{await browser?.close();server.kill('SIGTERM');await rm(dir,{recursive:true,force:true});}
