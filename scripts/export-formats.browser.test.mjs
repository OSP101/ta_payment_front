import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile, rm, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
const port=3334,routeName=`export-formats-test-${process.pid}`,dir=path.resolve('app',routeName),out='/tmp/item5-browser';
const term='71111111-1111-1111-1111-111111111111';let server,browser,log='';const results=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
try{
 await mkdir(dir);await mkdir(out,{recursive:true});
 await writeFile(path.join(dir,'page.tsx'),`"use client";import {MonthlyPayoutPanel} from '../components/MonthlyPayoutPanel';export default function Test(){return <main className="p-4"><MonthlyPayoutPanel termId="${term}"/></main>}`);
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--webpack','--port',String(port)],{env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
 for(let i=0;;i++){if(server.exitCode!==null||i>100)throw Error(log);try{if((await fetch(`http://localhost:${port}/${routeName}`,{signal:AbortSignal.timeout(4000)})).ok)break;}catch{}await pause(500)}
 browser=await chromium.launch({channel:'chrome'});
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  const page=await browser.newPage({viewport}),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/v1/**',async route=>{const url=new URL(route.request().url());
   if(url.pathname.includes('monthly-payout.zip')){requests.push(url.searchParams.get('formats'));return route.fulfill({contentType:'application/zip',headers:{'Content-Disposition':'attachment; filename="TA-payout-docx.zip"'},body:Buffer.from('PK-format-selection-test')})}
   let body=[];if(url.pathname.endsWith('/monthly-payout/preview'))body={year_month:'2026-06',ready:true,period_closed:true,reprint:false,course_count:2,blockers:[]};if(url.pathname.endsWith('/monthly-payout/history'))body={batches:[],events:[],has_more:false};if(url.pathname.endsWith('/me'))body={id:'staff',roles:['staff'],first_name:'เจ้าหน้าที่',last_name:'ทดสอบ',profile_completed:true};
   if(url.pathname.endsWith('/document-progress'))body={term_id:term,rounds:[{round:202606,year_month:'2026-06',round_label:'มิถุนายน 2569',period_closed:true,total_courses:2,exported_courses:0,all_exported:false,unexported_courses:[]}]};
   await route.fulfill({json:body});
  });
  await page.goto(`http://localhost:${port}/${routeName}`);
  const excel=page.getByRole('checkbox',{name:'Excel (.xlsx)',exact:true}),word=page.getByRole('checkbox',{name:'Word (.docx)',exact:true}),button=page.getByRole('button',{name:'ออกชุดเบิกรวมของเดือน',exact:true});
  await expect(excel).toBeChecked();await expect(word).not.toBeChecked();await expect(button).toBeEnabled();
  for(const [name,selected] of [['xlsx',['xlsx']],['both',['xlsx','docx']],['docx',['docx']]]){
   await excel.setChecked(selected.includes('xlsx'));await word.setChecked(selected.includes('docx'));
   const downloadEvent=page.waitForEvent('download');await button.click();const download=await downloadEvent;expect(download.suggestedFilename()).toBe('TA-payout-docx.zip');
   expect(requests.at(-1).split(',').sort()).toEqual([...selected].sort());await expect(button).toBeEnabled();results.push({viewport:viewport.width,case:name,status:'passed'});
  }
  await word.uncheck();await expect(button).toBeDisabled();await expect(page.getByRole('alert').filter({hasText:'กรุณาเลือกรูปแบบเอกสารอย่างน้อยหนึ่งแบบ'})).toBeVisible();expect(requests.length).toBe(3);results.push({viewport:viewport.width,case:'empty-selection-blocked',status:'passed'});
  await word.focus();await page.keyboard.press('Space');await expect(word).toBeChecked();await expect(button).toBeEnabled();results.push({viewport:viewport.width,case:'keyboard',status:'passed'});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
  await page.screenshot({path:path.join(out,`formats-${viewport.width}.png`),fullPage:true});await page.close();
 }
 await writeFile(path.join(out,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results));
}catch(e){console.error(log.slice(-3000));throw e}
finally{await browser?.close();if(server&&server.exitCode===null){const exited=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await exited}await rm(dir,{recursive:true,force:true});for(const file of [path.resolve('.next/dev/types/validator.ts'),path.resolve('.next/dev/types/app',routeName,'page.ts')])await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e})}
