import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const src=await readFile(new URL('../app/lib/graduateCompensation.ts',import.meta.url),'utf8');
const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ES2022}}).outputText;
const {graduateTeachingPerPeriod,graduateSpecialAllowance,graduateWeeklyPaidDuties,graduateSpecialReservation}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
test('CP352003: 3 lecture hours in two periods are 1.5 hours each, not one',()=>{
 assert.deepEqual(graduateTeachingPerPeriod(4,3,0,2,0),{lecture:1.5,lab:0});
});
test('lecture and lab share the declared weekly budget',()=>{
 const d=graduateTeachingPerPeriod(4,3,3,2,1);
 assert.equal(d.lecture*2+d.lab,4);
});
test('no teaching declaration produces no paid teaching',()=>{
 assert.deepEqual(graduateTeachingPerPeriod(0,3,3,2,1),{lecture:0,lab:0});
});
test('the term allowance is separate from the 4000 monthly rate',()=>{
 assert.equal(graduateSpecialAllowance({graduate_special_lumpsum:4000,graduate_special_term_allowance:12000}),12000);
});

test('CP352003 includes preparation and other declared regular duties',()=>{
 const duty=graduateTeachingPerPeriod(4,3,0,2,0);
 const weekly=graduateWeeklyPaidDuties(2,4,4,2);
 const regular=(duty.lecture*32+weekly*16)*50;
 assert.equal(regular,10400);
 assert.equal(regular+graduateSpecialAllowance({graduate_special_term_allowance:12000}),22400);
});

test('CP352003 reserves 12000 for the term and leaves 4200 from 16200',()=>{
 assert.deepEqual(graduateSpecialReservation(12000,1,0,16200),{committed:12000,remaining:4200,over:false});
 assert.deepEqual(graduateSpecialReservation(12000,1,4000,16200),{committed:16000,remaining:200,over:false});
 assert.deepEqual(graduateSpecialReservation(12000,2,0,16200),{committed:24000,remaining:0,over:true});
});
