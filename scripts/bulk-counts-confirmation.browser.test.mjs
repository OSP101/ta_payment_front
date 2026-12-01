import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import path from 'node:path';

const port = Number(process.env.BULK_COUNTS_PORT || 3339);
const route = `bulk-counts-regression-${process.pid}`;
const dir = path.resolve('app', route);
await mkdir(dir);
await writeFile(path.join(dir, 'page.tsx'), `"use client";
import BulkCountsModal from '../staff/teaching/BulkCountsModal';
export default function Test(){return <BulkCountsModal open onClose={()=>{}} termId="test-term" termLabel="2/2569" scopeCounts={{requested:1,all:1}} sources={[{source:'legacy',available:true,state:'available',message:'',action:'',checked_at:new Date().toISOString()}]} sourcesChecking={false} sourcesError="" onCheckSources={async()=>{}}/>}`);
let log = '', browser;
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next','dev','--webpack','--port',String(port)], {env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
try {
  for(let i=0;;i++){
    if(server.exitCode!==null || i>120)throw new Error(log);
    try{if((await fetch(`http://localhost:${port}/${route}`,{signal:AbortSignal.timeout(4000)})).ok)break;}catch{}
    await pause(500);
  }
  browser = await chromium.launch(process.env.REG_CHROME_CHANNEL ? {channel:process.env.REG_CHROME_CHANNEL} : {});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    for(const scenario of ['reg','excel','zero','locked']){
      const page = await browser.newPage({viewport});
      const requests=[], errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/api/v1/**', async route=>{
        const req=route.request();
        if(req.url().includes('/num-students/bulk')){
          const body=req.postDataJSON(); requests.push(body);
          const status=scenario==='zero'&&!body.allow_zero?'zero':scenario==='locked'?'locked':body.confirm?'update':'confirm';
          await route.fulfill({json:{items:[{codes:['CP321003'],old_regular:40,old_special:0,new_regular:scenario==='zero'?0:10,new_special:0,status}]}});
        }else if(req.url().includes('/reg-enrolment')){
          await route.fulfill({json:{job:{source:'legacy',academic_year:2569,semester:2,scope:'requested',status:'done',done:1,total:1,rows:[{code:'CP321003',regular:scenario==='zero'?0:10,special:0,section_counts:[{sec_no:'1',special:false,count:scenario==='zero'?0:10}]}],skipped_exported:0,reused:0,started_at:'2026-12-01T10:00:00Z',finished_at:'2026-12-01T10:01:00Z'}}});
        }else await route.fulfill({json:{ok:true}});
      });
      await page.goto(`http://localhost:${port}/${route}`);
      if(scenario==='excel'){
        await page.getByRole('tab',{name:'วางจาก Excel',exact:true}).click();
        await page.getByRole('textbox',{name:'ข้อมูลจำนวนนักศึกษาที่วางจาก Excel'}).fill('CP321003\t10\t0');
      }
      await page.getByRole('button',{name:'ตรวจสอบ (1 แถว)',exact:true}).click();
      const save=()=>page.getByRole('button',{name:/^บันทึก \d+ วิชา$/});
      await expect(save()).toBeVisible();
      expect(requests[0].dry_run).toBe(true);
      expect(requests[0].confirm).toBe(scenario!=='excel');
      if(scenario==='locked'){
        await expect(save()).toBeDisabled();expect(requests).toHaveLength(1);
      }else{
        if(scenario==='excel'||scenario==='zero'){
          await expect(save()).toBeDisabled();
          await page.getByRole('checkbox').check();
        }else{
          await expect(page.getByRole('checkbox')).toHaveCount(0);
          await expect(page.getByText('บันทึกจาก REG ถือเป็นการยืนยันปรับงบ',{exact:true})).toBeVisible();
        }
        await expect(save()).toBeEnabled(); await save().click();
        await expect(page.getByText('บันทึกเสร็จแล้ว',{exact:true})).toBeVisible();
        expect(requests).toHaveLength(2);
        expect(requests[1].confirm).toBe(true);expect(requests[1].dry_run).toBe(false);
        expect(requests[1].allow_zero).toBe(scenario==='zero');
        if(scenario==='reg') expect(requests[1].rows[0].sections).toEqual([{sec_no:'1',special:false,count:10}]);
      }
      expect(errors).toEqual([]);
      console.log(`PASS ${viewport.width}px ${scenario}`);await page.close();
    }
  }
}finally{
  await browser?.close();server.kill('SIGTERM');await rm(dir,{recursive:true,force:true});
}
