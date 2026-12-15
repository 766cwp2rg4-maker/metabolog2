// tests/weekly-budget-sync.mjs
// Node.js 22+: node --experimental-default-type=module --test tests/weekly-budget-sync.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {applyPhoneArchive as merge} from '../phone.js';
import {reviewFoods} from "../food-review.js";
import {eventColumns} from "../journal.js";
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

test('a locally saved week wins on first receipt, while different weeks and meals still arrive',()=>{
  const local=baseline();
  local.settings.localPlanWeeks={[day]:true};
  const other='2026-12-21';
  const later={...v1,id:'week-'+other,payload:{...v1.payload,date:other}};
  const holds=[];
  const next=merge(local,snap([v1,later],[meal]),today,null,holds);
  assert.deepEqual(holds,[]);
  assert.equal(next.settings.dailyGoals[day],1470);
  assert.equal(next.habitPlans[day],'original phone habit');
  assert.equal(next.trackerReceipts[receipt],undefined);
  assert.equal(next.settings.dailyGoals[other],1800);
  assert.equal(next.entries[day].meals.length,1);
  assert.equal(merge(next,snap([v1,later],[meal]),today),next);
});

test('pinned weeks survive revision, delete, serialized reload and a stale adopt button',()=>{
  const {held,choice}=fromConflict();
  held.settings.localPlanWeeks={[day]:true};
  const local=JSON.parse(JSON.stringify(held));
  const original=structuredClone(local);
  assert.equal(merge(local,snap([v2],[meal]),today),local);
  assert.equal(merge(local,snap([del],[meal]),today),local);
  assert.deepEqual(local,original);
  assert.throws(()=>merge(local,snap([v2],[meal]),today,choice),/変わりました/);
});

test('non-Monday sheet week cannot partially overwrite a pinned Monday week',()=>{
  const local=baseline();
  local.settings.localPlanWeeks={[day]:true};
  const sunday='2026-12-13';
  const overlapping={...v1,id:'week-'+sunday,payload:{...v1.payload,date:sunday}};
  const next=merge(local,snap([overlapping]),today);
  assert.deepEqual(next.settings,local.settings);
  assert.deepEqual(next.habitPlans,local.habitPlans);
  assert.equal(next.trackerReceipts,undefined);
});

test('approval lists food alone when a local week is pinned, without removing source history',async()=>{
  const local=baseline();
  local.settings.localPlanWeeks={[day]:true};
  const stamp='2026-12-15T01:20:00Z';
  const rows=[
    ['op-test-week','daily_plans',id,'0','create','chatgpt',stamp,JSON.stringify(v1.payload)],
    ['op-test-meal','food_logs',meal.id,'0','create','chatgpt',stamp,JSON.stringify(meal.payload)],
  ];
  const memo=new Map(), storage={getItem:k=>memo.get(k)??null,setItem:(k,v)=>memo.set(k,v)};
  let archive=[];
  const client={
    archiveMetadata:async name=>({
      mimeType:'application/vnd.google-apps.spreadsheet',trashed:false,ownedByMe:true,
      shared:false,permissions:[{type:'user',role:'owner'}],
      appProperties:name===source?{}:{metabologInbox:source}
    }),
    read:async()=>structuredClone(rows),
    findArchives:async()=>({files:[{id:'separate-archive'}]}),
    archiveValues:async()=>structuredClone(archive),
    extendArchive:async(name,start,tail)=>{assert.equal(name,'separate-archive');assert.equal(start,archive.length+1);archive.push(...tail);},
  };
  const snapshot=await reviewFoods(client,storage,source,async s=>{
    const pinned=new Set();
    merge(local,s,today,null,[],undefined,pinned);
    return pinned;
  },(details,proposed)=>{
    assert.deepEqual(proposed,[rows[1]]);
    assert.ok(!details.includes('週間予算'));
    return true;
  });
  assert.deepEqual(archive,[eventColumns,...rows]);
  assert.deepEqual(snapshot.devicePreferredPlans,new Set([id]));
  const after=merge(local,snapshot,today);
  assert.equal(after.settings.dailyGoals[day],1470);
  assert.equal(after.entries[day].meals.length,1);
});
