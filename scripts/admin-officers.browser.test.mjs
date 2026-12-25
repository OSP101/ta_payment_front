import {chromium,expect} from '@playwright/test';
import {mkdir,writeFile,rm,unlink} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import path from 'node:path';
const port=Number(process.env.ADMIN_OFFICER_TEST_PORT||3348),name=`roster-test-${process.pid}`,dir=path.resolve('app',name),out=path.resolve(process.env.ADMIN_OFFICER_SCREENSHOTS||'/tmp/admin-officers-browser');
let server,browser,log='';const results=[];const pause=ms=>new Promise(r=>setTimeout(r,ms));
try{
 await mkdir(dir);await mkdir(out,{recursive:true});
 await writeFile(path.join(dir,'page.tsx'),`"use client";import {Suspense} from 'react';import Settings from '../staff/settings/page';export default function Page(){return <Suspense><Settings/></Suspense>}`);
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--webpack','--port',String(port)],{env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
 for(let i=0;;i++){if(server.exitCode!==null||i>120)throw Error(log);try{if((await fetch(`http://localhost:${port}/${name}?tab=admins`,{signal:AbortSignal.timeout(4000)})).ok)break}catch{}await pause(500)}
 browser=await chromium.launch({channel:'chrome'});
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000},deviceScaleFactor:2});const errors=[];page.on('pageerror',e=>errors.push(e.message));let rows=[],writes=[],refuse=false;
  await page.route('**/api/v1/**',async route=>{const req=route.request(),p=new URL(req.url()).pathname.replace('/api/v1','');
   if(p.startsWith('/settings/admin-officers')){
    if(req.method()==='POST'){const v=req.postDataJSON();writes.push(v);const row={...v,id:v.id||'81111111-1111-4111-8111-111111111111',full_name:'',academic_prefix:'',user_id:v.user_id||'00000000-0000-0000-0000-000000000000'};rows=rows.filter(r=>r.id!==row.id).concat(row);return route.fulfill({json:row})}
    if(req.method()==='DELETE'){if(refuse)return route.fulfill({status:400,json:{error:'ตำแหน่งนี้มีเอกสารอ้างอิงอยู่ กรุณาปิดใช้งานแทนการลบ'}});rows=[];return route.fulfill({json:{ok:true}})}
    return route.fulfill({json:rows});
   }
   if(p==='/users')return route.fulfill({json:{items:[]}});
   if(p==='/me')return route.fulfill({json:{id:'staff',roles:['staff'],first_name:'Test',last_name:'Staff',profile_completed:true}});
   return route.fulfill({json:[]});
  });
  await page.goto(`http://localhost:${port}/${name}?tab=admins`);
  await page.getByRole('button',{name:'เพิ่มตำแหน่ง',exact:true}).click();let dialog=page.locator('section[role=dialog]');await expect(dialog.getByRole('button',{name:'บันทึก',exact:true})).toBeDisabled();
  await dialog.getByRole('textbox',{name:'ชื่อตำแหน่ง',exact:true}).fill('ผู้ช่วยคณบดีทดสอบ');
  await dialog.getByRole('switch',{name:'สถานะเปิดใช้งาน',exact:true}).focus();await page.keyboard.press('Space');await expect(dialog.getByRole('button',{name:'บันทึก',exact:true})).toBeDisabled();await dialog.getByRole('switch',{name:'สถานะเปิดใช้งาน',exact:true}).focus();await page.keyboard.press('Space');
  await dialog.screenshot({path:path.join(out,`add-${width}.png`)});await dialog.getByRole('button',{name:'บันทึก',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.getByText('ผู้ช่วยคณบดีทดสอบ',{exact:true})).toBeVisible();expect(writes.at(-1).is_active).toBe(false);expect(writes.at(-1).id).toBeUndefined();results.push({width,case:'create vacant position, validate title and active holder',status:'passed'});
  await page.getByRole('button',{name:'แก้ไข',exact:true}).click();dialog=page.locator('section[role=dialog]');await dialog.getByRole('textbox',{name:'ชื่อตำแหน่ง',exact:true}).fill('ผู้ช่วยคณบดีแก้ไข');await dialog.getByRole('button',{name:'บันทึก',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.getByText('ผู้ช่วยคณบดีแก้ไข',{exact:true})).toBeVisible();expect(writes.at(-1).id).toBeTruthy();results.push({width,case:'edit position title',status:'passed'});
  await page.getByRole('button',{name:'ลบ',exact:true}).click();dialog=page.locator('section[role=dialog]');await expect(dialog.getByRole('button',{name:'ลบตำแหน่ง',exact:true})).toBeVisible();await dialog.getByRole('button',{name:'ยกเลิก',exact:true}).click();await expect(page.getByText('ผู้ช่วยคณบดีแก้ไข',{exact:true})).toBeVisible();results.push({width,case:'cancel deletion',status:'passed'});
  refuse=true;await page.getByRole('button',{name:'ลบ',exact:true}).click();dialog=page.locator('section[role=dialog]');await dialog.getByRole('button',{name:'ลบตำแหน่ง',exact:true}).click();await expect(page.getByRole('dialog',{name:'เกิดข้อผิดพลาด',exact:true}).getByText(/ตำแหน่งนี้มีเอกสารอ้างอิงอยู่/)).toBeVisible();await page.getByRole('button',{name:'ปิดโดยไม่ส่ง',exact:true}).click();await expect(dialog).toHaveCount(1);await dialog.screenshot({path:path.join(out,`referenced-${width}.png`)});results.push({width,case:'referenced position deletion error retains row',status:'passed'});
  refuse=false;await dialog.getByRole('button',{name:'ลบตำแหน่ง',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.getByText('ผู้ช่วยคณบดีแก้ไข',{exact:true})).toHaveCount(0);results.push({width,case:'confirm deletion',status:'passed'});
  expect(errors).toEqual([]);await page.close();
 }
 await writeFile(path.join(out,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results));
}catch(e){console.error(log.slice(-4000));throw e}
finally{await browser?.close();if(server&&server.exitCode===null){const exited=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await exited}await rm(dir,{recursive:true,force:true});for(const file of [path.resolve('.next/dev/types/validator.ts'),path.resolve('.next/dev/types/app',name,'page.ts')])await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e})}
