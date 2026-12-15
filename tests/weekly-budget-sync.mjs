// tests/weekly-budget-sync.mjs
// Node.js 22+: node --experimental-default-type=module --test tests/weekly-budget-sync.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {applyPhoneArchive as merge} from '../phone.js';
const day='2026-12-14', today='2026-12-15', id='week-'+day, source='synthetic-sheet';
const receipt='daily_plans/'+id;
const snap=(tracker,records=[],sheet=source)=>({source:sheet,rows:[],records,tracker,stalePhoneEdits:new Set()});
const week=(rev,goals,habit,deleted=false)=>({table:'daily_plans',id,rev,deleted,payload:deleted?null:{
  date:day,goals,total:goals.reduce((a,b)=>a+b,0),habits:[habit,'','','','','','']
}});
const v1=week(1,[1800,1700,2000,1800,2100,2500,2500],'prior sheet habit');
const v2=week(2,[1400,1700,2000,1800,2100,2500,2500],'current sheet habit');
const del=week(3,null,null,true);
const meal={table:'food_logs',id:'meal-synthetic-test',rev:1,deleted:false,payload:{
  date:day,name:'Test food',grams:100,kcal:180,p:8,f:0,c:20,time:'12:00'
}};
const baseline=()=>({entries:{},settings:{dailyGoals:{[day]:1470},weekPlans:{[day]:{goals:[1270,1700,2000,1800,2100,2500,2500]}}},
  habitPlans:{[day]:'original phone habit'},v6:{},workouts:[],health:{metrics:{}}});
const device=(value=1500)=>{
  const next=merge(baseline(),snap([v1]),today);
  if(value!==null)next.settings.dailyGoals[day]=value;
  else delete next.settings.dailyGoals[day];
  return next;
};
function fromConflict(state=device(),effectiveGoal){
  const holds=[];
  const held=merge(state,snap([v2],[meal]),today,null,holds,effectiveGoal);
  assert.equal(holds.length,1);
  return {held,hold:holds[0],choice:{kind:'weekly-plan',sheet:source,id,review:holds[0]}};
}
test('converged device edit applies the new week and keeps the original rollback baseline',()=>{
  const holds=[];
  const actual=merge(device(1400),snap([v2],[meal]),today,null,holds);
  assert.equal(holds.length,0);
  assert.equal(actual.settings.dailyGoals[day],1400);
  assert.equal(actual.trackerReceipts[receipt].rev,2);
  assert.equal(actual.entries[day].calories,180);
  const reverted=merge(actual,snap([del],[meal]),today);
  assert.equal(reverted.settings.dailyGoals[day],1470);
  assert.equal(reverted.habitPlans[day],'original phone habit');
});
test('true conflict holds whole week, yet applies meals, and can be adopted and retried',()=>{
  const original=device(), clean=structuredClone(original), {held,choice}=fromConflict(original);
  assert.deepEqual(original,clean);
  assert.equal(held.trackerReceipts[receipt].rev,1);
  assert.equal(held.settings.dailyGoals[day],1500);
  assert.equal(held.habitPlans[day],'prior sheet habit');
  assert.equal(held.entries[day].meals.length,1);
  const future=merge(held,snap([v2],[meal]),today,choice);
  assert.equal(future.settings.dailyGoals[day],1400);
  assert.equal(future.habitPlans[day],'current sheet habit');
  assert.equal(future.trackerReceipts[receipt].rev,2);
  assert.equal(merge(future,snap([v2],[meal]),today),future);
  assert.equal(future.entries[day].meals.length,1);
});
test('adoption rejects changed local values, revision, exact payload and source',()=>{
  const {held,choice}=fromConflict();
  assert.throws(()=>merge(held,snap([{...v2,rev:3}],[meal]),today,choice),/変わりました/);
  assert.throws(()=>merge(held,snap([{...v2,payload:{...v2.payload,habits:['changed','','','','','','']}}],[meal]),today,choice),/変わりました/);
  assert.throws(()=>merge(held,snap([v2],[meal],'another-sheet'),today,choice),/受付先/);
  const modified=structuredClone(held);
  modified.settings.dailyGoals['2026-12-15']=1900;
  assert.throws(()=>merge(modified,snap([v2],[meal]),today,choice),/変わりました/);
});
test('comparison includes fallback effective goals, binds them to adoption, and checks invalid input',()=>{
  const {held,hold,choice}=fromConflict(device(null),()=>1270);
  assert.deepEqual(hold.changes[0],{area:'dailyGoals',day,local:null,proposed:1400,effective:1270});
  assert.throws(()=>merge(held,snap([v2],[meal]),today,choice,[],()=>1280),/変わりました/);
  assert.throws(()=>merge(held,snap([{...v2,payload:{...v2.payload,total:13500}}],[meal]),today),/配分が一致しません/);
});
test('other tracker types proceed next to held plans, without relaxing their conflict checks',()=>{
  const body={table:'body_logs',id:'body-'+day,rev:1,deleted:false,payload:{date:day,weight:58}};
  const holds=[];
  const future=merge(device(),snap([v2,body],[meal]),today,null,holds);
  assert.equal(holds.length,1);
  assert.equal(future.entries[day].weight,58);
  assert.equal(future.entries[day].meals.length,1);
  future.entries[day].weight=59;
  assert.throws(()=>merge(future,snap([v2,{...body,rev:2,payload:{date:day,weight:57}}],[meal]),today),/身体記録/);
});

test('legacy weekly editor already matches the incoming targets after clearing overrides',()=>{
  const local=merge(baseline(),snap([v1]),today);
  local.settings.dailyGoals={};
  local.settings.weekPlans[day]={goals:[...v2.payload.goals]};
  const effective=(date)=>local.settings.weekPlans[day].goals[Number(date.slice(-2))-14];
  const holds=[];
  const next=merge(local,snap([v2],[meal]),today,null,holds,effective);
  assert.equal(holds.length,0);
  assert.equal(next.trackerReceipts[receipt].rev,2);
  assert.equal(next.settings.weekPlans[day].goals[0],1400);
  assert.equal(next.entries[day].meals.length,1);
});
