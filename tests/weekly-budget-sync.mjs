import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {applyPhoneArchive as merge} from '../phone.js';
import {reviewFoods} from '../food-review.js';
import {eventColumns, replay} from '../journal.js';
const dates=Array.from({length:7},(_,i)=>'2026-12-'+(14+i)), [mon,tue,wed]=dates, today=wed, source='synthetic';
const id='week-'+mon, key='daily_plans/'+id;
const deviceGoals=() => Object.fromEntries(dates.map((d,i)=>[d,1800+i]));
const original=()=>({entries:{[mon]:{date:mon,complete:true,calories:1267,weight:56,meals:[]},[tue]:{date:tue,complete:true,calories:2437,meals:[]},
  [wed]:{date:wed,complete:false,calories:500,meals:[]}},
 settings:{dailyGoals:deviceGoals(),localPlanWeeks:{[mon]:true}},habitPlans:{[mon]:'端末のメモ'},workouts:[],health:{metrics:{}},v6:{}});
const week=(rev,goals,habit='シートのメモ',day=mon)=>({table:'daily_plans',id:'week-'+day,rev,deleted:goals===null,
 payload:goals===null?null:{date:day,goals,total:goals.reduce((a,b)=>a+b,0),habits:[habit,'','','','','','']}});
const v1=week(1,[1260,2450,1600,1900,2000,1700,3090]);
const v2=week(2,[1900,1800,1681,1831,2131,1521,3132]);
const snap=(tracker,records=[],sheet=source,rows=[])=>({source:sheet,rows,records,tracker});
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
function view(state){
 const script=html.slice(html.indexOf('function receivedCaloriePlan('),html.indexOf('function getLocalWeekBudget('));
 const global={state,iso:()=>today,Core:{shift:(day,i)=>new Date(Date.parse(day)+i*864e5).toISOString().slice(0,10)},
  getEntry:day=>state.entries[day]??{calories:null,complete:false}, getLocalDayGoal:day=>({value:state.settings.dailyGoals[day]??2000,custom:true})};
 vm.runInNewContext(script,global);
 return dates.map(d=>JSON.parse(JSON.stringify(global.dayBudgetStatus(d))));
}
test('Monday/Tuesday actuals stay; incomplete and future days use exact un-redistributed GPT values',()=>{
 const state=original(), next=merge(state,snap([v2]),today), days=view(next);
 assert.deepEqual(next.entries,state.entries);
 assert.deepEqual(next.settings,state.settings);
 assert.deepEqual(days.map(x=>x.source),['実績','実績','GPT予定','GPT予定','GPT予定','GPT予定','GPT予定']);
 assert.deepEqual(days.map(x=>x.applied),[1267,2437,1681,1831,2131,1521,3132]);
 assert.equal(days[0].goal.value,1800);assert.equal(days[0].planned,1900);
 assert.equal(next.habitPlans[mon],'端末のメモ');
});
test('saved local plans no longer pin a whole week; revisions and repeat sync are idempotent',()=>{
 const first=merge(original(),snap([v1]),today);
 first.settings.dailyGoals[wed]=999;
 const next=merge(first,snap([v2]),today);
 assert.equal(view(next)[2].applied,1681);
 assert.equal(next.settings.dailyGoals[wed],999);
 const reopened=JSON.parse(JSON.stringify(next));
 assert.strictEqual(merge(reopened,snap([v2]),today),reopened);
 assert.deepEqual(view(reopened),view(next));
 assert.throws(()=>merge(next,snap([v1]),today),/古い/);
 assert.throws(()=>merge(next,snap([{...v2,payload:v1.payload}]),today),/同じ版/);
});
test('zero GPT goal and completed zero actual are values; deletion restores device fallback only',()=>{
 const state=original(); state.entries[mon].calories=0;
 const next=merge(state,snap([week(1,[100,200,0,400,500,600,700])]),today);
 assert.equal(view(next)[0].applied,0);
 assert.equal(view(next)[2].applied,0);
 const del=week(2,null);
 const reverted=merge(next,snap([del]),today);
 assert.equal(view(reverted)[2].source,'端末予定');
 assert.equal(view(reverted)[2].applied,1802);
 assert.deepEqual(reverted.settings,state.settings);
 assert.strictEqual(merge(reverted,snap([del]),today),reverted);
 const restore=week(3,[100,200,300,400,500,600,700]);
 assert.equal(view(merge(reverted,snap([restore]),today))[2].applied,300);
});
test('legacy receipts migrate even at same revision, preserving local edits and neutral fallback',()=>{
 const state=original();delete state.settings.localPlanWeeks;
 state.settings.dailyGoals[tue]=999;
 state.settings.dailyGoals[wed]=1600;
 state.trackerReceipts={[key]:{rev:1,payload:v1.payload,values:[
  ['dailyGoals',tue,2450,1801],['dailyGoals',wed,1600,1802]]}};
 const migrated=merge(state,snap([v1]),today);
 assert.equal(migrated.settings.dailyGoals[tue],999);
 assert.equal(migrated.settings.dailyGoals[wed],1802);
 assert.equal(view(migrated)[2].applied,1600);
 assert.equal(state.settings.dailyGoals[wed],1600);
 assert.strictEqual(merge(migrated,snap([v1]),today),migrated);
 // If legacy data had explicitly been saved on-device, even a coincident equal value stays.
 state.settings.localPlanWeeks={[mon]:true};
 assert.equal(merge(state,snap([v1]),today).settings.dailyGoals[wed],1600);
});
test('completion toggles projection without recalculating records; a future flag has no priority',()=>{
 const next=merge(original(),snap([v2]),today);
 next.entries[mon].complete=false;
 next.entries[dates[3]]={complete:true,calories:11};
 assert.equal(view(next)[0].applied,1900);
 assert.equal(view(next)[3].applied,1831);
 next.entries[wed].complete=true;
 assert.equal(view(next)[2].applied,500);
});
test('nutrition, weight, workout and meal intake remain active alongside a week revision',()=>{
 const state=original();
 const body={table:'body_logs',id:'body-'+wed,rev:1,payload:{date:wed,weight:57,bodyFat:19}};
 const workout={table:'workout_logs',id:'synthetic-workout',rev:1,payload:{date:wed,time:'14:00',exercises:[{name:'レッグプレス',muscle:'脚（前）',weight:70,reps:10,sets:3}]}};
 const food={table:'food_logs',id:'meal-test',rev:1,deleted:false,payload:{date:'2026-12-13',name:'Synthetic',grams:100,kcal:100,p:8,f:0,c:10,time:'12:00'}};
 const pfc={table:'nutrition_goals',id:'pfc-current',rev:1,payload:{p:100,f:45,c:200}};
 // With and without an incoming plan, unrelated mutations and receipts must match.
 const groups=[body,workout,pfc];
 const after=merge(state,snap([...groups,v1],[food]),today);
 const control=merge(state,snap(groups,[food]),today);
 for(const k of ['entries','health','workouts','v6','settings','phoneMealBases','phoneMealPending'])
   assert.deepEqual(after[k],control[k]);
 assert.equal(after.workouts.length,1);
 assert.equal(after.entries[wed].weight,57);
 assert.equal(after.entries['2026-12-13'].meals.length,1);
 assert.equal(after.settings.proteinGoalG,100);
});
test('legacy overlap, missing history, invalid payload and stale manual overrides are still rejected',()=>{
 const first=merge(original(),snap([v1]),today);
 assert.throws(()=>merge(first,snap([v1,week(1,[1,2,3,4,5,6,7],'',tue)]),today),/重複/);
 assert.throws(()=>merge(first,snap([]),today),/履歴が欠け/);
 assert.throws(()=>merge(original(),snap([week(1,[1,2,3,4,5,6,-7])]),today),/範囲/);
 assert.throws(()=>merge(first,snap([v1]),today,{kind:'weekly-plan',sheet:source}),/同期方式/);
});
test('receipt history previews and approves the actual incoming GPT row even with a pinned week',async()=>{
 const stamp='2026-12-15T01:00:00Z', row=['op-test-week','daily_plans',id,'0','create','chatgpt',stamp,JSON.stringify(v1.payload)];
 const memo=new Map(),storage={getItem:k=>memo.get(k)??null,setItem:(k,v)=>memo.set(k,v)};
 let archive=[];
 const client={archiveMetadata:async name=>({mimeType:'application/vnd.google-apps.spreadsheet',trashed:false,ownedByMe:true,
  shared:false,permissions:[{type:'user',role:'owner'}],appProperties:name===source?{}:{metabologInbox:source}}),
  read:async()=>[structuredClone(row)],findArchives:async()=>({files:[{id:'archive'}]}),archiveValues:async()=>structuredClone(archive),
  extendArchive:async(_name,start,tail)=>{assert.equal(start,archive.length+1);archive.push(...tail);}};
 const state=original();
 const snapshot=await reviewFoods(client,storage,source,async s=>{merge(state,s,today);},(prompt,rows)=>{
   assert.deepEqual(rows,[row]);assert.match(prompt,/完了日の実績は変更しない/);return true;
 });
 assert.deepEqual(archive,[eventColumns,row]);assert.equal(replay([row,row]).issues.length,0);
 assert.equal(view(merge(state,snapshot,today))[2].applied,1600);
 // Upgrade from a client that approved/archive-stored the row, but held the week.
 await assert.rejects(reviewFoods(client,storage,source,async()=>new Set([id]),(_prompt,rows)=>{
   assert.deepEqual(rows,[row]);return false;
 }),/保留/);
 assert.deepEqual(archive,[eventColumns,row]);
 let prompted=false;
 const existing=merge(state,snapshot,today);
 await reviewFoods(client,storage,source,async candidate=>{
   assert.strictEqual(merge(existing,candidate,today),existing);
   return new Set();
 },()=>{prompted=true;return false;});
 assert.equal(prompted,false);

});
