import {inspectHistory,approveHistory} from './history-review.js';
import {syncArchive,verifiedArchive} from './archive.js';
import {eventColumns,replay} from './journal.js';
import {cloudTypes} from './tracker-sync.js';

export function foodSnapshot(source,rows){
  const history=replay(rows);
  if(history.issues.length)throw Error('受付履歴を確認してください（行 '+history.issues[0].row+'）');
  if(rows.some(row=>row[1]==='food_logs'?!/^meal-[a-z0-9][a-z0-9-]{0,59}$/.test(row[2]):!Object.hasOwn(cloudTypes,row[1])))
    throw Error('Ver.8専用の受付シートと記録IDを確認してください');
  const all=[...history.records.values()];
  return {source,rows,records:all.filter(r=>r.table==='food_logs'),tracker:all.filter(r=>r.table!=='food_logs'),stalePhoneEdits:history.stalePhoneEdits};
}

// The owner's primary iPhone is the sole writer of this dedicated archive.
export async function reviewFoods(client,storage,source,preview,accept){
  const file=await client.archiveMetadata(source);
  if(file.ownedByMe!==true||file.trashed!==false||file.mimeType!=='application/vnd.google-apps.spreadsheet'||
    !file.permissions?.length||file.permissions.some(p=>p.type!=='user')||file.appProperties?.metabologInbox)
    throw Error('自分が所有し、指定した個人だけに共有した受付用シートを選んでください');
  const rows=await client.read(source);
  const snapshot=foodSnapshot(source,rows);
  const review=await inspectHistory(storage,source,rows);
  const unreceived=await preview(snapshot);
  const active=new Map(snapshot.tracker.filter(r=>r.table==='daily_plans'&&!r.deleted).map(r=>[r.id,r.rev]));
  const appended=new Set(review.added.map(row=>row[0]));
  // Add only the latest operation of an archived but not yet received schedule.
  // Deduplicate replayed op_ids, keeping intake order.
  const seen=new Set();
  const proposed=rows.filter(row=>{
    const pending=row[1]==='daily_plans'&&unreceived?.has(row[2])&&active.get(row[2])===Number(row[3])+1;
    if(seen.has(row[0])||(!appended.has(row[0])&&!pending))return false;
    seen.add(row[0]);return true;
  });
  if(proposed.length){
    const verbs={create:'追加',replace:'訂正',delete:'削除',restore:'復元'};
    const details=proposed.map(row=>{
      const food=JSON.parse(row[7]);
      if(row[1]==='daily_plans'&&food&&Array.isArray(food.goals)&&food.goals.length===7&&
         /^\d{4}-\d\d-\d\d$/.test(food.date)&&Number.isFinite(Date.parse(food.date))){
        const lines=food.goals.map((goal,i)=>{
          const day=new Date(food.date+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+i);
          return day.toISOString().slice(0,10)+'　'+goal+' kcal'+(food.habits?.[i]?'　'+food.habits[i]:'');
        });
        return 'GPT予定（完了日の実績は変更しない） '+verbs[row[4]]+'　合計 '+food.goals.reduce((sum,v)=>sum+v,0)+' kcal\n'+lines.join('\n');
      }
      if(row[1]!=='food_logs')return cloudTypes[row[1]]+' '+verbs[row[4]]+'　'+row[2]+' '+(food?JSON.stringify(food):'');
      return verbs[row[4]]+'　'+(food?food.date+' '+food.name+(food.grams==null?'':' '+food.grams+' g')+'・'+food.kcal+' kcal　P '+(food.p??'—')+' / F '+(food.f??'—')+' / C '+(food.c??'—'):row[2]);
    });
    if(!accept(details.join('\n'),proposed))throw Error('反映を保留しました。同期ボタンから内容を確認できます');
  }
  if(!review.previous||review.added.length)
    await approveHistory(storage,source,review,await client.read(source));
  const archive=await syncArchive(client,storage,source);
  const saved=await verifiedArchive(client,source,archive.id);
  if(JSON.stringify(saved)!==JSON.stringify([eventColumns,...rows]))throw Error('確認中に履歴が変わりました。再受信してください');
  return snapshot;
}
