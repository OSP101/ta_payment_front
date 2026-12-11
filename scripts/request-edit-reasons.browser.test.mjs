import assert from 'node:assert/strict';
import { chromium, expect as baseExpect } from '@playwright/test';
import { lecturer } from './fixtures/request-playground.mjs';
const expect = baseExpect.configure({timeout:30000});
const origin = process.env.REQUEST_FORM_TEST_ORIGIN || 'http://localhost:3330';
assert.ok(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
const browser = await chromium.launch({channel:'chrome'});
try {
 for (const [name,viewport] of [['desktop',{width:1440,height:1000}],['mobile',{width:390,height:844}]]) {
  const page = await browser.newPage({viewport});
  const errors=[]; page.on('pageerror', e=>errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem('ta-payment:request-guide:v1:staff-playground','1'));
  await page.route('**/api/v1/me', route=>route.fulfill({json:{...lecturer,id:'staff-playground',roles:['staff']}}));
  const base={teaching_course_id:'request-playground',status:'approved',ta_count:1,submitted_at:'2026-11-23T04:00:00Z',can_cancel:false,can_staff_edit:false,appointment_issued:true};
  await page.route('**/api/v1/ta-requests',route=>route.fulfill({json:[
   {...base,id:'draft',ta_names:'ปาณนันท์ พันธะศรี',edit_block_reasons:['draft_worklogs']},
   {...base,id:'editable',ta_names:'แก้ไขได้',can_staff_edit:true,edit_block_reasons:[]},
   {...base,id:'sent',ta_names:'เคยส่งเวลา',edit_block_reasons:['worklogs','timetable_progress']},
   {...base,id:'export',ta_names:'มีการเบิกจ่าย',edit_block_reasons:['lump_payment','exported']},
  ]}));
  await page.route('**/api/v1/ta-requests/draft',route=>route.fulfill({json:{...base,id:'draft',course_code:'CP411108',ta_names:'ปาณนันท์ พันธะศรี',reimburse_scope:'both',assignments:[],edit_block_reasons:['draft_worklogs']}}));
  await page.goto(`${origin}/dev/request-preview`,{waitUntil:'domcontentloaded',timeout:120000});
  await expect(page.getByText('มีบันทึกเวลาฉบับร่างแล้ว แม้ยังไม่ส่งเวลา ระบบจะล็อกการแก้ไขคำขอ',{exact:true}).filter({visible:true})).toBeVisible();
  for(const text of ['มีบันทึกเวลาแล้ว ระบบจึงล็อกการแก้ไขคำขอ','TA เคยส่งเวลาในภาคเรียนนี้แล้ว (รวมรายวิชาอื่น)','มีรายการเบิกจ่ายแบบเหมาจ่ายแล้ว','ส่งออกเอกสารเบิกจ่ายหรือส่งการเงินแล้ว']) {
   await expect(page.getByText(text,{exact:true}).filter({visible:true})).toBeVisible();
  }
  await expect(page.getByRole('button',{name:'แก้ไขคำขอ',exact:true}).filter({visible:true})).toHaveCount(1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'horizontal overflow');
  await page.getByText('ปาณนันท์ พันธะศรี',{exact:true}).filter({visible:true}).scrollIntoViewIfNeeded();
  await page.screenshot({path:`/tmp/request-edit-reasons-${name}.png`,fullPage:false});
  await page.getByRole('button',{name:'ดูรายละเอียด',exact:true}).filter({visible:true}).first().click();
  await expect(page.getByRole('dialog').getByText('มีบันทึกเวลาฉบับร่างแล้ว แม้ยังไม่ส่งเวลา ระบบจะล็อกการแก้ไขคำขอ',{exact:true})).toBeVisible();
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(`${name}: draft, submitted, term milestone and payment reasons; editable row preserved`);
 }
} finally {await browser.close();}
