import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseProblemReport,readablePreview} from '../app/features/support/problemReportView.ts';
const report={message:'บันทึกไม่ได้',page:'/ta/courses/:id/worklog',at:'2026-12-09T07:46:55Z',release:'1.2.38',history:[{request_id:'keep-reference'}]};
test('generated reports preserve description and complete diagnostics',()=>{
 const body='ลงเวลาปฏิบัติการ sec 2 ไม่ได้ค่ะ\n\n'+JSON.stringify(report,null,2);
 assert.deepEqual(parseProblemReport(body),{description:'ลงเวลาปฏิบัติการ sec 2 ไม่ได้ค่ะ',report});
 assert.equal(readablePreview(body.slice(0,160)),'ลงเวลาปฏิบัติการ sec 2 ไม่ได้ค่ะ');
 assert.equal(readablePreview(JSON.stringify(report).slice(0,120)),'บันทึกไม่ได้');
 assert.equal(parseProblemReport(JSON.stringify(report)).description,'');
});
test('ordinary, withdrawn and malformed text is never reinterpreted as a report',()=>{
 for(const body of ['ข้อความทั่วไป','{not-json}',JSON.stringify({message:'normal JSON'}),'ข้อความนี้ถูกถอนแล้ว'])assert.equal(parseProblemReport(body),null);
 assert.equal(readablePreview('ข้อความทั่วไป'),'ข้อความทั่วไป');
 assert.equal(readablePreview('{"message":"unfinished'),'');
});
