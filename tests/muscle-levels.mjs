import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
const ctx={};vm.runInNewContext(fs.readFileSync(new URL('../muscle-levels.js',import.meta.url),'utf8'),ctx);
const {summarize}=ctx.MetaboMuscleLevels;
const log=(day,weight,reps=10,gym='A',name='レッグプレス')=>({id:day, date:'2026-12-'+day,gym,exercises:[{name,weight,reps}]});
test('same exercise, reps and gym: 60 to 70 kg gives Lv.5 regardless of order or lighter sessions',()=>{
 const rows=[log('04',65),log('01',60),log('02',70),log('03',55)];
 const a=summarize(rows).quad;
 assert.equal(a.level,5); assert.equal(a.base,60); assert.equal(a.best,70); assert.equal(a.delta,10);
 assert.equal(summarize(rows.filter(x=>x.id!=='02')).quad.level,3);
});
test('reps, gym, assisted work and warmups do not generate false improvement',()=>{
 const a=summarize([log('01',60),log('02',100,5),log('03',90,10,'B'),log('04',110),log('05',35,10,'A','アシストディップス')],{'04':[{kind:'warmup'}]});
 assert.equal(a.quad.level,1);assert.equal(a.triceps,undefined);
});
test('detail sets have priority; same day ramp sets are not a PR and aliases match',()=>{
 const a=summarize([log('02',85,10,'A','ラットプル'),log('01',85,10,'A','ラットプルダウン')],{
  '01':[{kind:'main',sets:[{weight:20,reps:10},{weight:45,reps:10}]}],
  '02':[{kind:'main',sets:[{weight:47.5,reps:10}]}],
 });
 assert.equal(a.lat.base,45); assert.equal(a.lat.best,47.5);assert.equal(a.lat.level,2);
});
