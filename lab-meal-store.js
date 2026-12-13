function amount(value,max,optional=false) {
  if(optional && value==null)return null;
  if(!Number.isFinite(value)||value<0||value>max)throw Error('食事の数値を確認してください');
  return value;
}

export function mergeLabMeal(state, sheet, record, today, choice) {
  if(typeof sheet!=='string'||!/^[-\w]+$/.test(sheet)||typeof record?.id!=='string'||!/^(demo|meal)-[a-z0-9][a-z0-9-]{0,59}$/.test(record.id)||
     record.table!=='food_logs'||!Number.isSafeInteger(record.rev)||record.rev<1||
     typeof record.deleted!=='boolean')throw Error('試験記録の形式を確認してください');
  const mealId='v8-lab-'+record.id;
  const old=record.id==='demo-rice'?state.labMealReceipt:state.labOtherReceipts?.[record.id];
  if([state.labMealReceipt,...Object.values(state.labOtherReceipts??{})].some(r=>r && r.sheet!==sheet))
    throw Error('保存済みの記録と接続先のシートが異なります');
  if(old && record.rev<old.rev)throw Error('古い履歴のため保存を保留しました');
  let date=null,meal=null;
  if(!record.deleted){
    const f=record.payload;
    date=f?.date;
    if(typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||date>today||
        !Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||
        typeof f.name!=='string'||!f.name.trim()||f.name.length>120)throw Error('食品名または記録日を確認してください');
    meal={id:mealId,category:'その他',name:f.name+(f.grams==null?'':'（'+amount(f.grams,100000)+' g）'),
      calories:amount(f.kcal,10000),p:amount(f.p,1000,true),f:amount(f.f,1000,true),
      c:amount(f.c,1000,true),alcohol:amount(f.alcohol,500,true),time:/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(f.time)?f.time:''};
  }else if(record.payload!==null)throw Error('削除履歴の形式を確認してください');
  const sameMeal=(a,b)=>a===b || (!!a && !!b && Object.keys(a).length===Object.keys(b).length &&
    Object.keys(a).every(k=>Object.hasOwn(b,k)&&a[k]===b[k]));
  if(old?.rev===record.rev && (old.date!==date||!sameMeal(old.meal,meal)))throw Error('同じ版に異なる訂正があり、保存を保留しました');
  if(old?.rev===record.rev)return state;
  const matches=Object.values(state.entries).flatMap(entry=>
    entry.meals.filter(m=>m.id===mealId).map(m=>({date:entry.date,meal:m})));
  const reviewed=choice?.sheet===sheet&&choice.id===record.id&&choice.rev===record.rev&&
    matches.length===1&&matches[0].date===old?.date&&sameMeal(matches[0].meal,choice.local);
  const alreadyRemoved=record.deleted && matches.length===0;
  if(!alreadyRemoved&&!reviewed&&(matches.length!==(old?.meal?1:0) || (old?.meal &&
     (matches[0].date!==old.date||!sameMeal(matches[0].meal,old.meal)))))throw Object.assign(Error('端末側の食事が編集されています。保存を保留しました'),{mealConflict:true});
  const next=structuredClone(state);
  function update(day,add){
    const entry=next.entries[day]??{date:day,weight:null,complete:false,meals:[],calories:null};
    if(!entry.meals.length && entry.calories!=null)throw Object.assign(Error('日合計のみの記録との統合を保留しました'),{mealConflict:true});
    entry.meals=entry.meals.filter(m=>m.id!==mealId);
    if(add)entry.meals.push(add);
    entry.calories=entry.meals.length?entry.meals.reduce((sum,m)=>sum+m.calories,0):null;
    entry.complete=false;
    next.entries[day]=entry;
  }
  if(old?.meal && old.date!==date && !alreadyRemoved)update(old.date,null);
  if(meal)update(date,meal);
  const receipt={sheet,rev:record.rev,date,meal:meal?{...meal}:null};
  if(record.id==='demo-rice')next.labMealReceipt=receipt;
  else (next.labOtherReceipts??={})[record.id]=receipt;
  return next;
}
