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
function workoutTime(value){
  if(value==null||value==='')return '';
  const match=typeof value==='string'&&/^(\d{1,2}):([0-5]\d)(?::00)?$/.exec(value.normalize('NFKC').trim());
  if(!match||Number(match[1])>23)throw Error('筋トレの時刻は18:30の形式で指定してください。不明な場合は空欄にできます');
  return match[1].padStart(2,'0')+':'+match[2];
}
function workoutNumber(value,unit,min,max,integer,label){
  if(typeof value==='string'){
    const normalized=value.normalize('NFKC').trim();
    const digits=normalized.replace(unit,'').trim();
    if(/^\d+(?:\.\d+)?$/.test(digits))value=Number(digits);
  }
  try{return number(value,min,max,integer);}catch{throw Error(label+'は'+min+'〜'+max+'の'+(integer?'整数':'数値')+'で指定してください');}
}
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
    if(p.habits!==undefined&&(!Array.isArray(p.habits)||p.habits.length!==7||
      p.habits.some(note=>typeof note!=='string'||note.length>200)))throw Error('習慣予定は開始日から7日分、各200文字以内で指定してください。予定のない日は空文字です');
    const values=[];
    p.goals.forEach((v,i)=>{
      const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i);
      const key=d.toISOString().slice(0,10);
      values.push(['dailyGoals',key,number(v,0,10000,true)]);
      if(p.habits?.[i]?.trim())values.push(['habitPlans',key,p.habits[i].trim()]);
    });
    if(p.total!==undefined&&p.total!==p.goals.reduce((sum,v)=>sum+v,0))throw Error('週間予算の合計と7日分の配分が一致しません');
    return values;
  }
  if(table==='workout_logs'){
    if(!/^[a-zA-Z0-9_-]{1,90}$/.test(id)||['constructor','prototype','__proto__'].includes(id))
      throw Error('筋トレの記録IDは90文字以内の英数字・ハイフン・アンダースコアで指定してください');
    const time=workoutTime(p.time);
    if(!Array.isArray(p.exercises)||!p.exercises.length)throw Error('筋トレの exercises に種目を1件以上指定してください');
    const exercises=p.exercises.map((ex,i)=>{
      const label='筋トレ '+(i+1)+'種目目の';
      if(!ex||typeof ex!=='object'||typeof ex.name!=='string'||!ex.name.trim())throw Error(label+'種目名を指定してください');
      const muscle=ex.muscle||'その他';
      if(!muscles.includes(muscle))throw Error(label+'部位を確認してください（未分類は「その他」）');
      return {id:'set-'+(i+1),muscle,name:text(ex.name,60),weight:workoutNumber(ex.weight,/kg$/i,0,1000,false,label+'重量（kg）'),
        reps:workoutNumber(ex.reps,/回$/,1,100,true,label+'回数'),sets:workoutNumber(ex.sets,/セット$/,1,15,true,label+'セット数')};
    });
    const details=p.exercises.map(ex=>{
      if(ex.kind!=null&&!['main','warmup'].includes(ex.kind))throw Error('セット種別を確認してください');
      return {kind:ex.kind??'main',rpe:null,sets:[]};
    });
    return [['workouts',id,{id,date:day,time,gym:p.gym?text(p.gym,90):'',note:p.note?text(p.note,200):'',exercises}],['trainingDetails',id,details]];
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

// The comparison includes the whole write set, not just the field that conflicted.
function weeklyPlanReview(state,record,old,incoming,effectiveGoal){
  const fields=new Map();
  for(const [area,day,,original] of old?.values??[])fields.set(area+'/'+day,[area,day,original]);
  for(const [area,day,value] of incoming)fields.set(area+'/'+day,[area,day,value]);
  const changes=[...fields.values()].map(([area,day,proposed])=>{
    const local=read(state,area,day);
    return {area,day,local,proposed,effective:area==='dailyGoals'&&local===null?(effectiveGoal?.(day)??null):local};
  });
  return {id:record.id,rev:record.rev,priorRev:old?.rev??null,deleted:record.deleted,
    payload:structuredClone(record.payload),changes};
}
function devicePlanWeek(day){
  const d=new Date(day+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  return d.toISOString().slice(0,10);
}
export function applyTracker(state,records,today,{weeklyHolds,weeklyChoice,effectiveGoal,weeklyLocal,devicePreferredPlans}={}){
  const prior=state.trackerReceipts??{};
  const keys=new Set(records.map(r=>r.table+'/'+r.id));
  if(Object.keys(prior).some(key=>!keys.has(key)))throw Error('以前に反映した記録の履歴が欠けています');
  let next=state,appliedChoice=false;
  const staleChoice=()=>Error('週間予算の端末版またはシート版が変わりました。再受信して確認してください');
  for(const record of records){
    const key=record.table+'/'+record.id,old=prior[key],weekly=record.table==='daily_plans';
    const adopting=weekly&&weeklyChoice?.id===record.id;
    if(old&&record.rev<old.rev)throw Error('古い記録を受信しました');
    if(old?.rev===record.rev){
      if(!equal(old.payload,record.payload))throw Error('同じ版の記録内容が異なります');
      if(adopting)throw staleChoice();
      continue;
    }
    const incoming=record.deleted?[]:fields(record,today);
    // Never replay edits or deletions over a week explicitly saved on this device.
    // Include prior fields for sheet deletions and check overlap for legacy non-Monday records.
    if(weekly&&(devicePreferredPlans?.has(record.id)||[...incoming,...(old?.values??[])].some(([area,day])=>
      area==='dailyGoals'&&next.settings.localPlanWeeks?.[devicePlanWeek(day)]===true))){
      if(adopting)throw staleChoice();
      weeklyLocal?.add(record.id);
      continue;
    }
    for(const [area,id] of incoming){
      if(record.table==='workout_logs'&&!old&&read(next,area,id)!==null)throw Error('端末の筋トレと記録IDが重複しています。別の記録IDを指定してください');
      if(Object.entries(next.trackerReceipts??{}).some(([k,r])=>k!==key&&r.values.some(([a,b])=>a===area&&b===id)))
        throw Error('同じ日付の設定が重複しています');
    }
    const conflict=(old?.values??[]).some(([area,id,expected,original])=>{
      const local=read(next,area,id);
      if(equal(local,expected))return false;
      // A matching device edit is already the requested result, not a divergent edit.
      const incomingField=weekly&&incoming.find(([a,b])=>a===area&&b===id);
      const localGoal=incomingField&&area==='dailyGoals'&&local===null?(effectiveGoal?.(id)??local):local;
      return !weekly||!equal(localGoal,incomingField?incomingField[2]:original);
    });
    if(adopting){
      const review=weeklyPlanReview(next,record,old,incoming,effectiveGoal);
      if(!equal(review,weeklyChoice.review))throw staleChoice();
      appliedChoice=true;
    }else if(conflict){
      if(!weekly||!Array.isArray(weeklyHolds))throw Error('端末で変更した'+cloudTypes[record.table]+'記録があります。反映を保留しました');
      weeklyHolds.push(weeklyPlanReview(next,record,old,incoming,effectiveGoal));
      continue;
    }
    if(next===state)next=structuredClone(state);
    for(const [area,id,,original] of old?.values??[])write(next,area,id,original);
    const values=[];
    for(const [area,id,value] of incoming){
      const original=read(next,area,id);
      values.push([area,id,value,structuredClone(original)]);
      write(next,area,id,value);
    }
    (next.trackerReceipts??={})[key]={rev:record.rev,payload:record.payload,values};
  }
  if(weeklyChoice&&!appliedChoice)throw staleChoice();
  return next;
}
