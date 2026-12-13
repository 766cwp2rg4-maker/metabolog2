import {replay} from './journal.js';

function optionalGrams(value){
  if(value==null)return null;
  if(!Number.isFinite(value)||value<=0||value>100000)throw Error('重量を入力する場合は0より大きく100000 g以下にしてください');
  return value;
}

export function queuePhoneDelete(state,id,rev){
  const receipt=id==='demo-rice'?state.labMealReceipt:state.labOtherReceipts?.[id];
  if(!receipt?.meal||!Number.isSafeInteger(rev)||rev<receipt.rev)throw Error('先に食事を受信してください');
  if(state.phoneOutbox?.some(item=>item.row[2]===id))throw Error('この食事は送信待ちです。先に同期してください');
  const row=['phone-edit-'+crypto.randomUUID(),'food_logs',id,String(rev),'delete','pwa',new Date().toISOString(),'null'];
  (state.phoneOutbox??=[]).push({source:receipt.sheet,date:receipt.date,row});
}

export function queuePhoneEdit(state,date,meal,grams){
  const id=meal.id.slice('v8-lab-'.length);
  const base=state.phoneMealBases?.[id];
  if(!base||base.deleted||meal.id!=='v8-lab-'+id||base.payload.date!==date)
    throw Error('先に確定済みの食事を受信してください');
  if(state.phoneOutbox?.some(item=>item.row[2]===id))throw Error('この食事は訂正の確定待ちです');
  if(!meal.name.trim())throw Error('食事名を入力してください');
  grams=grams==null?base.payload.grams??null:optionalGrams(grams);
  const receipt=id==='demo-rice'?state.labMealReceipt:state.labOtherReceipts[id];
  const name=meal.name===receipt.meal.name?base.payload.name:meal.name;
  const values={name,grams,kcal:meal.calories,p:meal.p,f:meal.f,c:meal.c,alcohol:meal.alcohol,time:meal.time};
  const patch=Object.fromEntries(Object.entries(values).filter(([k,v])=>v!==(base.payload[k]??(k==='time'?'':null))));
  if(!Object.keys(patch).length)throw Error('訂正する値を変更してください');
  const source=receipt.sheet;
  const row=['phone-edit-'+crypto.randomUUID(),'food_logs',id,String(base.rev),'replace','pwa',new Date().toISOString(),
    JSON.stringify({...base.payload,...patch})];
  (state.phoneOutbox??=[]).push({source,date,row,patch});
}

export function resolvePhoneEdit(state,item,remote,keep){
  const index=state.phoneOutbox?.findIndex(p=>p.row[0]===item.row[0])??-1;
  if(index<0||!['replace','delete'].includes(item.row[4])||remote.id!==item.row[2])throw Error('訂正内容を再取得してください');
  const next=structuredClone(state);
  if(keep){
    if(remote.deleted)throw Error('削除された食事への訂正は保留します');
    const revised=next.phoneOutbox[index];
    revised.row=['phone-edit-'+crypto.randomUUID(),'food_logs',remote.id,String(remote.rev),item.row[4],'pwa',new Date().toISOString(),
      item.row[4]==='delete'?'null':JSON.stringify({...remote.payload,...revised.patch})];
  }else next.phoneOutbox.splice(index,1);
  return next;
}

export function queuePhoneMeal(state,date,meal,grams){
  const source=state.foodSyncInbox??state.labMealReceipt?.sheet??Object.values(state.labOtherReceipts??{})[0]?.sheet;
  if(!source)throw Error('送信先を確認するため、先に確定用シートを一度受信してください');
  if(!meal.name.trim())throw Error('食事名を入力してください');
  grams=optionalGrams(grams);
  const id=(state.foodSyncInbox?'meal-':'demo-')+crypto.randomUUID();
  const row=[crypto.randomUUID(),'food_logs',id,'0','create','pwa',new Date().toISOString(),
    JSON.stringify({date,name:meal.name,grams,kcal:meal.calories,p:meal.p,f:meal.f,c:meal.c,
      alcohol:meal.alcohol,time:meal.time,nutrition_source:'manual'})];
  (state.phoneOutbox??=[]).push({source,date,meal:{...meal},row});
}

export function originalMeal(state,item){
  const meal=state.entries[item.date]?.meals.find(m=>m.id===item.meal.id);
  if(!meal||Object.keys(item.meal).some(k=>meal[k]!==item.meal[k])||
      Object.keys(meal).length!==Object.keys(item.meal).length)
    throw Object.assign(Error('送信対象が端末で編集・移動・削除されています。元の記録を確認してください'),{mealConflict:true});
  return meal;
}

export async function deliverPhoneMeal(client,item,ready,approved){
  const row=item.row;
  let rows=await client.read(item.source);
  if(JSON.stringify(rows.slice(0,approved.length))!==JSON.stringify(approved))
    throw Error('受付用の過去行が確定履歴と一致しません。送信を保留しました');
  if(!rows.some(value=>value[0]===row[0])){
    const history=replay(rows);
    if(history.issues.length)throw Error('受付履歴に競合があります');
    const remote=history.records.get('food_logs/'+row[2]);
    if(row[4]!=='create' && remote && (remote.deleted||remote.rev!==Number(row[3])))
      throw Object.assign(Error('同じ食事に別の更新があります。内容を比較してください。'),{item,remote});
    if(row[4]==='create'?!!remote:!remote)throw Error('受付履歴と食事IDが一致しません');
    if(!ready())throw Error('送信を保留しました');
    await client.append(item.source,row);
    if(!ready())throw Error('再認証後に受付結果を照合します');
    rows=await client.read(item.source);
  }
  const matching=rows.filter(value=>value[0]===row[0]);
  const result=replay(rows);
  if(!matching.length||matching.some(value=>JSON.stringify(value)!==JSON.stringify(row))||
    result.issues.length)throw Error('受付履歴を照合できません。送信待ちを保持します');
  if(result.stalePhoneEdits.has(row[0]))throw Object.assign(Error('同時更新のため、先に届いた訂正と比較してください'),{
    item,remote:result.records.get('food_logs/'+row[2])});
}
