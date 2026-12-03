// A reference copy for the chat. Writes to this tab never alter the device journal.
export function referenceRows(state){
  const rows=[];
  const add=(entity,id,payload)=>rows.push([entity,id,JSON.stringify(payload)]);
  for(const [day,entry] of Object.entries(state.entries)){
    add('daily_logs',day,{date:day,complete:entry.complete,calories:entry.calories,weight:entry.weight});
    for(const m of entry.meals)add('food_logs',m.id,{date:day,name:m.name,kcal:m.calories,p:m.p,f:m.f,c:m.c,alcohol:m.alcohol,time:m.time});
  }
  for(const [date,m] of Object.entries(state.health?.metrics??{}))add('body_logs',date,{date,bodyFat:m.bodyFat,steps:m.steps});
  for(const w of state.workouts??[])add('workout_logs',w.id,{date:w.date,time:w.time,gym:w.gym,
    exercises:w.exercises.map(({muscle,name,weight,reps,sets},i)=>({muscle,name,weight,reps,sets,
      kind:state.v6?.trainingDetails?.[w.id]?.[i]?.kind,details:state.v6?.trainingDetails?.[w.id]?.[i]?.sets?.map(({weight,reps})=>({weight,reps}))}))});
  for(const [date,goal] of Object.entries(state.settings.dailyGoals??{}))add('daily_plans',date,{date,goal});
  for(const [date,plan] of Object.entries(state.settings.weekPlans??{}))add('weekly_plans',date,{date,goals:plan.goals,total:plan.total});
  add('nutrition_goals','pfc-current',{p:state.settings.proteinGoalG,f:state.settings.dietaryFatGoalG,c:state.settings.carbGoalG});
  return rows.sort((a,b)=>a[0].localeCompare(b[0])||String(a[1]).localeCompare(String(b[1])));
}

export async function shareReference(client,source,rows,ready){
  const signature=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(rows))));
  const id=Array.from(signature,b=>b.toString(16).padStart(2,'0')).join('');
  const sheets=await client.referenceSheets(source);
  if(!ready())throw Error('再認証してください');
  if(!sheets.some(s=>s.properties.title==='app_snapshots'))await client.createReferenceTab(source);
  const previous=await client.readReference(source);
  // Keep the last complete snapshot readable if the response or connection is lost.
  const isCurrent=values=>{
    const marker=values.at(-1);
    if(marker?.[0]!==id||marker[1]!=='complete'||marker[2]!==String(rows.length))return false;
    const batch=values.slice(-rows.length-1,-1);
    return batch.length===rows.length&&batch.every((r,i)=>r[0]===id&&JSON.stringify(r.slice(1))===JSON.stringify(rows[i]));
  };
  if(isCurrent(previous))return;
  const batch=[...rows.map(r=>[id,...r]),[id,'complete',String(rows.length),new Date().toISOString()]];
  if(new TextEncoder().encode(JSON.stringify(batch)).length>1800000)throw Error('一括送信できるサイズを超えています。参照用の記録は保留しました');
  if(!ready())throw Error('再認証してください');
  await client.appendReference(source,batch);
  if(!isCurrent(await client.readReference(source)))throw Error('参照用データの件数・内容を照合できません');
}
