// Only these record types and fields can change the local tracker.
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function number(value,min,max,integer=false){
  if(!Number.isFinite(value)||value<min||value>max||(integer&&!Number.isInteger(value)))throw Error('数値の範囲を確認してください');
  return value;
}
function text(value,max){
  if(typeof value!=='string'||!value.trim()||value.length>max||/[<>]/.test(value))throw Error('記録の文字列を確認してください');
  return value;
}
function date(value){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d$/.test(value)||!Number.isFinite(Date.parse(value))||
     new Date(value).toISOString().slice(0,10)!==value)throw Error('日付を確認してください');
  return value;
}
const muscles=['胸','背中','肩','脚（前）','脚（後）・臀部','腕（二頭）','腕（三頭）','腹筋・体幹','ふくらはぎ','その他'];
export const cloudTypes={body_logs:'身体',workout_logs:'筋トレ',daily_plans:'週間予算',nutrition_goals:'PFC目標',diet_plans:'計画',weekly_reports:'週間分析'};

function fields(record,today){
  const p=record.payload,id=record.id,table=record.table;
  if(!Object.hasOwn(cloudTypes,table))throw Error('未対応の記録です');
  if(table==='nutrition_goals'){
    if(id!=='pfc-current')throw Error('PFC目標のIDを確認してください');
    return [['settings','proteinGoalG',number(p.p,0,400)],['settings','dietaryFatGoalG',number(p.f,0,250)],['settings','carbGoalG',number(p.c,0,800)]];
  }
  const day=date(p.date);
  if(['body_logs','workout_logs'].includes(table)&&day>today)throw Error('実測記録に未来日を指定できません');
  if(table==='body_logs'){
    if(id!=='body-'+day)throw Error('身体記録の日付とIDが一致しません');
    const result=[];
    if(p.weight!=null)result.push(['weight',day,number(p.weight,20,400)]);
    if(p.bodyFat!=null)result.push(['bodyFat',day,number(p.bodyFat,2,80)]);
    if(!result.length)throw Error('体重または体脂肪率が必要です');
    return result;
  }
  if(table==='daily_plans'){
    if(id!=='week-'+day||!Array.isArray(p.goals)||p.goals.length!==7)throw Error('週開始日と7日分の予算を確認してください');
    return p.goals.map((v,i)=>{
      const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i);
      return ['dailyGoals',d.toISOString().slice(0,10),number(v,0,10000,true)];
    });
  }
  if(table==='workout_logs'){
    if(!/^workout-[a-z0-9-]{1,60}$/.test(id)||!Array.isArray(p.exercises)||!p.exercises.length||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time))throw Error('筋トレのID・時刻・種目を確認してください');
    const exercises=p.exercises.map((ex,i)=>{
      if(!muscles.includes(ex.muscle))throw Error('筋トレの部位を確認してください');
      return {id:'set-'+(i+1),muscle:ex.muscle,name:text(ex.name,60),weight:number(ex.weight,0,1000),
        reps:number(ex.reps,1,100,true),sets:number(ex.sets,1,15,true)};
    });
    const details=p.exercises.map(ex=>{
      if(ex.kind!=null&&!['main','warmup'].includes(ex.kind))throw Error('セット種別を確認してください');
      return {kind:ex.kind??'main',rpe:null,sets:[]};
    });
    return [['workouts',id,{id,date:day,time:p.time,gym:p.gym?text(p.gym,90):'',note:p.note?text(p.note,200):'',exercises}],['trainingDetails',id,details]];
  }
  if(id!==(table==='diet_plans'?'plan-':'report-')+day)throw Error('計画・分析の日付とIDを確認してください');
  return [['aiNotes',id,{date:day,type:cloudTypes[table],summary:text(p.summary,10000)}]];
}

function read(state,area,key){
  if(area==='workouts')return state.workouts.find(w=>w.id===key)??null;
  if(area==='weight')return state.entries[key]?.weight??null;
  if(area==='bodyFat')return state.health.metrics[key]?.bodyFat??null;
  if(area==='dailyGoals')return state.settings.dailyGoals?.[key]??null;
  if(area==='trainingDetails')return state.v6.trainingDetails?.[key]??null;
  return state[area]?.[key]??null;
}
function write(state,area,key,value){
  if(area==='workouts'){
    state.workouts=state.workouts.filter(w=>w.id!==key);
    if(value)state.workouts.push(value);
    state.workouts.sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));return;
  }
  if(area==='weight'){
    const entry=state.entries[key]??={date:key,weight:null,meals:[],complete:false,calories:null};
    entry.weight=value;return;
  }
  let target;
  if(area==='bodyFat'){target=state.health.metrics[key]??={};key='bodyFat';}
  else if(area==='dailyGoals')target=state.settings.dailyGoals??={};
  else if(area==='trainingDetails')target=state.v6.trainingDetails??={};
  else target=state[area]??={};
  if(value===null)delete target[key];else target[key]=structuredClone(value);
}

export function applyTracker(state,records,today){
  const prior=state.trackerReceipts??{};
  const keys=new Set(records.map(r=>r.table+'/'+r.id));
  if(Object.keys(prior).some(key=>!keys.has(key)))throw Error('以前に反映した記録の履歴が欠けています');
  let next=state;
  for(const record of records){
    const key=record.table+'/'+record.id,old=prior[key];
    if(old&&record.rev<old.rev)throw Error('古い記録を受信しました');
    if(old?.rev===record.rev){
      if(!equal(old.payload,record.payload))throw Error('同じ版の記録内容が異なります');
      continue;
    }
    if(next===state)next=structuredClone(state);
    for(const [area,id,expected,original] of old?.values??[]){
      if(!equal(read(next,area,id),expected))throw Error('端末で変更した'+cloudTypes[record.table]+'記録があります。反映を保留しました');
      write(next,area,id,original);
    }
    const values=[];
    for(const [area,id,value] of record.deleted?[]:fields(record,today)){
      const original=read(next,area,id);
      if(Object.entries(next.trackerReceipts??{}).some(([k,r])=>k!==key&&r.values.some(([a,b])=>a===area&&b===id)))
        throw Error('同じ日付の設定が重複しています');
      values.push([area,id,value,structuredClone(original)]);
      write(next,area,id,value);
    }
    (next.trackerReceipts??={})[key]={rev:record.rev,payload:record.payload,values};
  }
  return next;
}
