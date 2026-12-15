import {makeSheetsClient} from './sheets.js';
import {verifiedArchive} from './archive.js';
import {eventColumns,replay} from './journal.js';
import {labFoodRecords} from './meal-preview.js';
import {mergeLabMeal} from './lab-meal-store.js';
import {deliverPhoneMeal,originalMeal,resolvePhoneEdit,queuePhoneDelete} from './phone-outbox.js';
import {reviewFoods} from './food-review.js';
import {applyTracker} from './tracker-sync.js';
import {referenceRows,shareReference,referenceDestination,publishManualReference,referencePrompt} from './app-snapshot.js';
export {queuePhoneMeal,queuePhoneEdit} from './phone-outbox.js';

export async function readPhoneArchive(client,id){
  const file=await client.archiveMetadata(id);
  const source=file.appProperties?.metabologInbox;
  if(typeof source!=='string'||!/^[-\w]+$/.test(source))throw Error('確定用シートのURLを確認してください');
  const [header,...rows]=await verifiedArchive(client,source,id);
  if(JSON.stringify(header)!==JSON.stringify(eventColumns))throw Error('確定履歴の見出しが一致しません');
  const history=replay(rows);
  if(history.issues.length)throw Error('確定履歴に競合があります');
  return {source,rows,records:labFoodRecords(history.records),stalePhoneEdits:history.stalePhoneEdits};
}

export function applyPhoneArchive(state,{source,rows,records,tracker,stalePhoneEdits,devicePreferredPlans},today,choice,weeklyHolds=[],effectiveGoal,weeklyLocal){
  const weeklyChoice=choice?.kind==='weekly-plan'?choice:null;
  if(weeklyChoice&&(weeklyChoice.sheet!==source||!tracker))throw Error('週間予算の受付先を再確認してください');
  if(state.foodSyncInbox && state.foodSyncInbox!==source)throw Error('登録済みの受付用シートと異なります');
  const receipts=Object.keys(state.labOtherReceipts??{});
  if(state.labMealReceipt)receipts.push('demo-rice');
  const ids=new Set(records.map(r=>r.id));
  if(receipts.some(id=>!ids.has(id)))throw Error('以前に保存した食事の履歴が欠けています');
  let next=tracker?applyTracker(state,tracker,today,{weeklyHolds,weeklyChoice,effectiveGoal,weeklyLocal,devicePreferredPlans}):state;
  const outbox=state.phoneOutbox??[];
  if(outbox.some(item=>item.source!==source))throw Error('送信待ちの受付先が一致しません');
  const bases={...next.phoneMealBases},pending={};
  for(const record of records){
    let candidate=next;
    try{
      for(const item of outbox.filter(item=>item.row[2]===record.id)){
        const confirmed=rows.some(row=>row[0]===item.row[0]&&JSON.stringify(row)===JSON.stringify(item.row));
        if(item.row[4]!=='create'&&(!confirmed||stalePhoneEdits?.has(item.row[0])))continue;
        if(!confirmed)throw Error('確定した食事が送信内容と異なります');
        if(candidate===next)candidate=structuredClone(next);
        if(item.row[4]==='create'){
          originalMeal(candidate,item);
          const entry=candidate.entries[item.date];
          entry.meals=entry.meals.filter(m=>m.id!==item.meal.id);
          entry.calories=entry.meals.length?entry.meals.reduce((sum,m)=>sum+m.calories,0):null;
          if(!entry.meals.length)entry.complete=false;
        }
        candidate.phoneOutbox=candidate.phoneOutbox.filter(p=>p.row[0]!==item.row[0]);
      }
      next=mergeLabMeal(candidate,source,record,today,choice);
      bases[record.id]={rev:record.rev,deleted:record.deleted,payload:record.payload};
    }catch(error){
      if(!error.mealConflict)throw error;
      pending[record.id]={rev:record.rev,deleted:record.deleted,name:record.payload?.name??bases[record.id]?.payload?.name??record.id,reason:error.message};
    }
  }
  if(JSON.stringify(bases)!==JSON.stringify(next.phoneMealBases))next={...next,phoneMealBases:bases};
  if(JSON.stringify(pending)!==JSON.stringify(next.phoneMealPending??{}))next={...next,phoneMealPending:pending};
  return next;
}

export function setupPhone({session,apply,current,readSaved,commit,preview,nextWeekPlan,weeklyGoal}){
  const release=document.querySelector('meta[name="metabolog-phone-stage"]')?.content==='release';
  const panel=document.createElement('details');
  panel.className='card';
  panel.innerHTML='<summary>iPhone試験版・確定した食事を受信</summary><label>ウェブ用OAuthクライアントID<input id="phone-client"></label><label>確定用シートのURL<input id="phone-file" type="url"></label><button class="btn" id="phone-sync">Googleで認証して受信</button><p role="status" id="phone-status"></p>';
  if(release){
    panel.querySelector('summary').textContent='AI管理・ChatGPTの記録を反映';
    panel.querySelector('#phone-file').previousSibling.textContent='Ver.8専用の受付用シートURL（初回は空欄で作成）';
  }
  document.querySelector('#app-root header').after(panel);
  const clientId=panel.querySelector('#phone-client'),file=panel.querySelector('#phone-file'),
    button=panel.querySelector('button'),status=panel.querySelector('[role=status]');
  clientId.value=localStorage.getItem('phone.client')??'';
  file.value=localStorage.getItem('phone.file')??'';
  const fileKey=release?'foodSync.file':'phone.file';
  file.value=localStorage.getItem(fileKey)??'';
  const auto=document.createElement('input'),notes=document.createElement('p'),syncTime=document.createElement('small');
  const planHelp=document.createElement('details'),planText=document.createElement('textarea');
  const share=document.createElement('input');
  function refreshNotes(){
    if(!release)return;
    const latest=Object.values(current().aiNotes??{}).sort((a,b)=>b.date.localeCompare(a.date));
    notes.style.whiteSpace='pre-wrap';
    notes.textContent=latest.map(n=>n.date+' '+n.type+'\n'+n.summary).join('\n\n');
  }
  if(release){
    const autoLabel=document.createElement('label');auto.type='checkbox';
    auto.checked=localStorage.getItem('foodSync.auto')==='1';
    auto.onchange=()=>localStorage.setItem('foodSync.auto',auto.checked?'1':'0');
    autoLabel.append(auto,' アプリを開いている間、新しい食事を自動反映');
    const privacy=document.createElement('p');
    privacy.textContent='同期した項目はGoogle Driveの受付シートに保存され、共有したアカウントから読めます。確認と確定は普段使う1台で行ってください。';
    const shareLabel=document.createElement('label');share.type='checkbox';
    shareLabel.append(share,' 同期時に端末の食事・身体・筋トレ・目標の全履歴をChatGPTにも共有');
    share.checked=!!file.value&&file.value===localStorage.getItem('foodSync.shareReference');
    file.addEventListener('input',()=>{share.checked=false;});
    share.onchange=()=>{
      if(share.checked&&(!file.value||!confirm('全日付の食事・体重・体脂肪・歩数・筋トレ・店舗・目標の参照用コピーを受付シートに追加します。シートを共有した相手が読めます。続けますか？')))share.checked=false;
      localStorage.setItem('foodSync.shareReference',share.checked?file.value:'');
    };
    panel.append(privacy,autoLabel,shareLabel,syncTime,notes);panel.addEventListener('toggle',refreshNotes);
    syncTime.textContent=localStorage.getItem('foodSync.last')??'未同期';
    const help=document.createElement('details'),title=document.createElement('summary'),prompt=document.createElement('textarea');
    title.textContent='通常のChatGPTに送る文章';
    prompt.readOnly=true;prompt.rows=7;prompt.style.width='100%';prompt.setAttribute('aria-label',title.textContent);
    help.append(title,prompt);panel.append(help);
    const refresh=()=>{
      prompt.value=file.value.trim()?
        '代謝ログの食事受付シート '+file.value.trim()+' の change_logs を使ってください。食べたと明言した食事だけを記録し、相談や見積もりは記録しません。重量は任意です。重量不明の場合はgramsをnullとし、合計カロリーが分かる食事はグラム数を尋ねず記録してください。食品または合計カロリーが特定できない場合は確認してください。操作前に履歴を読み、既存行を保持し、A:Hに op_id（新規UUID）, food_logs, record_id（新規はmeal-と小文字UUID、訂正は同じID）, base_rev（新規0、訂正は現在版）, action（create/replace/delete/restore）, chatgpt, UTCのISO日時, payload_json を1行追記してください。payloadはdate（YYYY-MM-DD）, name, grams, kcal, p, f, c, alcohol（不明な任意栄養値はnull）, timeを含むJSON、deleteはnullです。訂正では指定された項目だけを変え、再取得して重複と反映値を確認してください。':
        '初回のGoogle認証とシート作成が済むと、ここに送信用の文章が表示されます。';
      if(file.value.trim())prompt.value+='\n身体記録はentity=body_logs、ID=body-YYYY-MM-DD、payload={date,weight,bodyFat}（測った項目のみ）。筋トレはworkout_logs、ID=workout-と小文字UUID、{date,time,gym,note,exercises:[{name,muscle,weight,reps,sets,kind}]}。muscleは胸、背中、肩、脚（前）、脚（後）・臀部、腕（二頭）、腕（三頭）、腹筋・体幹、ふくらはぎ、その他。kindはmainかwarmup。時刻不明はtimeを空文字にし、時刻を推測しない。exercisesは配列。例 [{"name":"プレス","muscle":"胸","weight":30,"reps":8,"sets":3,"kind":"main"}]。重量・回数が異なるセットは別要素にする。訂正は同じrecord_idの最新版へreplaceを追記する。週間予算はdaily_plans、ID=week-と開始日、{date,goals:[開始日から順に7日分のkcal]}。PFC目標はnutrition_goals、ID=pfc-current、{p,f,c}。計画と週間分析はdiet_plansまたはweekly_reports、ID=plan-またはreport-と日付、{date,summary}。既存の最新版を読み、明示された変更だけを追記する。';
    };
    const updatePrompt=()=>{refresh();if(file.value.trim())prompt.value+='\nアプリから共有された全履歴はapp_snapshotsの最後のcomplete行直前の指定件数を参照してください。これは参照専用です。受付履歴と重なる食事を合算せず、変更はchange_logsで管理してください。';};
    help.ontoggle=updatePrompt;file.addEventListener('input',updatePrompt);refresh();
    const planTitle=document.createElement('summary'),copy=document.createElement('button');
    planTitle.textContent='来週の習慣と予算をGPTに相談';
    planText.readOnly=true;planText.rows=7;planText.style.width='100%';planText.setAttribute('aria-label',planTitle.textContent);
    copy.type='button';copy.className='btn';copy.textContent='相談文をコピー';
    planHelp.append(planTitle,planText,copy);
    document.querySelector('#v7-budget-total').before(planHelp);
    const preparePlan=()=>{
      const days=nextWeekPlan(),sheet=current().foodSyncInbox;
      copy.disabled=!sheet||!session();
      if(copy.disabled){planText.value='先に「AI管理・ChatGPTの記録を反映」で受付用シートを接続してください。';return;}
      const start=days[0].day,id='week-'+start;
      planText.value=[
        '来週（'+start+'〜'+days[6].day+'）の習慣予定とカロリー予算を一緒に計画してください。まず外食・運動・仕事などの予定と希望を聞いてください。',
        '現在の日別予算は次のとおりです。週合計は'+days.reduce((sum,d)=>sum+d.goal,0)+' kcalです。',
        ...days.map(d=>d.day+' '+d.goal+' kcal'+(d.habit?'　'+d.habit:'')),
        '日付・予定・配分を7日分と週合計で提案し、私が反映を指示するまで相談だけにしてください。未来の食事や筋トレの実績は登録しません。',
        '反映先 https://docs.google.com/spreadsheets/d/'+sheet+'/edit の change_logs を再読込してください。entity=daily_plans、record_id='+id+'。payload_jsonはdate="'+start+'"、goalsは開始日順の7整数（各0〜10000 kcal）、habitsは同じ順の7文字列（各200文字以内、予定なしは空文字）、totalはgoalsの合計です。',
        '既存行を保持し、同じ案なら追記不要です。A:H に新規UUID、daily_plans、'+id+'、現在版（新規0）、create/replace/restore、chatgpt、UTCのISO日時、payload_jsonを1行だけ追記して再読込で確認してください。'
      ].join('\n');
    };
    planHelp.ontoggle=()=>{if(planHelp.open)preparePlan();};
    copy.onclick=async()=>{preparePlan();if(copy.disabled)return;
      try{await navigator.clipboard.writeText(planText.value);copy.textContent='コピーしました';}
      catch{planText.focus();planText.select();copy.textContent='選択した相談文をコピーしてください';}
    };
  }
  const gptShare=document.createElement('section');
  gptShare.innerHTML='<h3>代謝ログ → GPT</h3><p>全期間の保存済みデータ（食事・体重・体脂肪・歩数・筋トレと店舗名・日別/週別カロリー予算・PFC目標）を、上の登録済みシートの参照タブへ送ります。シートを共有した相手も読めます。ChatGPTの会話には自動送信されません。</p><button class="btn" type="button" id="phone-share-gpt">GPTに反映</button><p role="status" id="phone-share-status"></p><div id="phone-share-result" hidden><label>ChatGPTに貼り付ける文章<textarea id="phone-gpt-prompt" rows="5" readonly></textarea></label><button class="btn" type="button" id="phone-copy-gpt">文章をコピー</button> <a id="phone-open-chatgpt" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">ChatGPTを開く</a><p>Google Driveに接続しているChatGPTの会話に文章を貼り付けて送信してください。</p></div>';
  const gptButton=gptShare.querySelector('#phone-share-gpt'),gptStatus=gptShare.querySelector('#phone-share-status'),
    gptResult=gptShare.querySelector('#phone-share-result'),gptPrompt=gptShare.querySelector('#phone-gpt-prompt');
  function clearGptResult(){gptResult.hidden=true;gptPrompt.value='';}
  if(release){
    panel.append(gptShare);
    for(const control of [file,clientId])control.addEventListener('input',()=>{clearGptResult();gptStatus.textContent='';});
    gptShare.querySelector('#phone-copy-gpt').onclick=async()=>{
      const key=session(),value=gptPrompt.value;
      if(!key||gptResult.hidden||!value)return;
      try{await navigator.clipboard.writeText(value);if(key===session()&&value===gptPrompt.value)gptStatus.textContent='コピーしました。ChatGPTに貼り付けて送信してください。';}
      catch{if(key===session()&&value===gptPrompt.value){gptPrompt.focus();gptPrompt.select();gptStatus.textContent='選択した文章をコピーしてください。';}}
    };
    gptButton.onclick=sendToGpt;
  }
  let busy=false,credentials=null,queuedDuringSync=false,authGeneration=0;
  function setBusy(value){busy=value;button.disabled=value;gptButton.disabled=value;}
  function finishBusy(){
    setBusy(false);
    if(queuedDuringSync){queuedDuringSync=false;queueMicrotask(()=>receive(false));}
  }
  async function authorize(key,cid,manual,report,buttonLabel){
    const generation=authGeneration;
    if(credentials?.key!==key||credentials.cid!==cid||credentials.expires<=Date.now())credentials=null;
    if(credentials)return credentials;
    if(!manual){report('再接続しました。認証して最新の記録を受信してください。');return null;}
    if(!window.google?.accounts?.oauth2){
      await new Promise((resolve,reject)=>{
        const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';
        script.onload=resolve;script.onerror=()=>{script.remove();reject(Error('Google認証を読み込めません'));};document.head.append(script);
      });
      if(session()===key&&generation===authGeneration)report('準備できました。もう一度「'+buttonLabel+'」を押してください。');
      return null;
    }
    const token=await new Promise((resolve,reject)=>window.google.accounts.oauth2.initTokenClient({
      client_id:cid,scope:'https://www.googleapis.com/auth/drive.file',include_granted_scopes:false,
      callback:r=>r.access_token?resolve(r):reject(Error('認証が完了しませんでした')),
      error_callback:()=>reject(Error('認証画面を閉じました'))
    }).requestAccessToken());
    if(session()!==key||generation!==authGeneration)return null;
    return credentials={key,cid,client:makeSheetsClient(token.access_token),expires:Date.now()+Number(token.expires_in)*1000-30000};
  }
  async function sendToGpt(){
    const key=session(),generation=authGeneration;
    if(!key||busy)return;
    clearGptResult();
    if(!navigator.onLine){gptStatus.textContent='オフラインです。接続してからもう一度お試しください。';return;}
    const cid=clientId.value.trim(),url=file.value.trim();
    let destination;
    try{
      destination=referenceDestination(url,current().foodSyncInbox);
      if(!/^[-\w]+\.apps\.googleusercontent\.com$/.test(cid))throw Error('ウェブ用OAuthクライアントIDを入力してください。');
    }catch(error){gptStatus.textContent=error.message;return;}
    setBusy(true);gptStatus.textContent='送信先を確認中…';
    try{
      const auth=await authorize(key,cid,true,info=>{gptStatus.textContent=info;},'GPTに反映');
      if(!auth)return;
      const ready=()=>session()===key&&generation===authGeneration&&credentials===auth&&auth.expires>Date.now()&&clientId.value.trim()===cid&&
        file.value.trim()===url&&current().foodSyncInbox===destination.id;
      const result=await navigator.locks.request('reference-'+destination.id,async()=>{
        if(!ready())throw Error('送信先または認証が変わりました。もう一度お試しください。');
        const state=await readSaved(key);
        return publishManualReference(auth.client,destination,referenceRows(state),{
          ready,approve:message=>window.confirm(message)
        });
      });
      if(!ready())return;
      if(!result){gptStatus.textContent='キャンセルしました。送信していません。';return;}
      gptStatus.textContent='シートに保存し、参照データ '+result.count+' 行を確認しました。ChatGPTの会話にはまだ送信されていません。';
      gptPrompt.value=referencePrompt(destination,result);gptResult.hidden=false;
    }catch(error){
      if(error.status===401)credentials=null;
      if(session()===key&&generation===authGeneration&&file.value.trim()===url)gptStatus.textContent=error.message;
    }finally{finishBusy();}
  }
  const comparison=document.createElement('section');
  const holds=document.createElement('section');
  panel.append(comparison,holds);
  async function requestDeletion(id,rev,key,expectAbsent=false){
    if(!key||key!==session()||busy)throw Error('同期の終了後にもう一度お試しください');
    await commit(state=>{
      if(expectAbsent&&Object.values(state.entries).some(entry=>entry.meals.some(meal=>meal.id==='v8-lab-'+id)))
        throw Error('端末に食事が復元されています。再受信して確認してください');
      const next=structuredClone(state);
      queuePhoneDelete(next,id,rev);
      return next;
    },key);
    status.textContent='削除を送信待ちに保存しました。「Googleで認証して受信」で送信・確定できます。';
    window.dispatchEvent(new Event('phone-meal-queued'));
  }
  window.addEventListener('phone-delete-request',async event=>{
    const {id,rev,done}=event.detail;
    try{await requestDeletion(id,rev,session());done(status.textContent);}catch(error){done(error.message);}
  });
  function showPending(snapshot,weeklyHolds){
    holds.replaceChildren();
    for(const review of weeklyHolds){
      const line=document.createElement('p'),table=document.createElement('table'),retry=document.createElement('button');
      line.textContent=review.id.slice(5)+'開始の週間予算（第'+review.rev+'版）だけ反映を保留しました。食事の同期は続けます。';
      for(const cells of [['日付・項目','今の端末','シート反映後'],
        ...review.changes.map(({area,day,effective,proposed})=>area==='dailyGoals'
          ?[day,effective===null?'日別未設定':effective+' kcal',proposed===null?'日別指定を解除':proposed+' kcal']
          :[day+' 習慣',effective??'なし',proposed??'なし'])]){
        const tr=table.insertRow();for(const value of cells)tr.insertCell().textContent=value;
      }
      const key=session();
      retry.className='btn';retry.type='button';
      retry.textContent='端末版をバックアップしてシート版を採用';
      retry.onclick=()=>{
        if(busy||key!==session())return;
        if(confirm(review.id.slice(5)+'開始の週間予算にシートの第'+review.rev+'版（'+(review.deleted?'削除':'更新')+'）を反映しますか？変更前の端末版は暗号化バックアップに残します。'))
          receive(true,{kind:'weekly-plan',sheet:snapshot.source,id:review.id,review});
      };
      holds.append(line,table,retry);
    }
    const state=current();
    const localIds=new Set(Object.values(state.entries).flatMap(entry=>entry.meals.map(meal=>meal.id)));
    for(const record of snapshot.records){
      const receipt=record.id==='demo-rice'?state.labMealReceipt:state.labOtherReceipts?.[record.id];
      if(record.deleted||!receipt?.meal||state.phoneOutbox?.some(i=>i.row[2]===record.id)||
         localIds.has(receipt.meal.id))continue;
      const retry=document.createElement('button'),key=session();
      retry.className='btn';
      retry.textContent=record.payload.date+' '+record.payload.name+'（端末で削除済み）をシートでも削除';
      retry.onclick=async()=>{
        if(!confirm(retry.textContent+'しますか？（第'+record.rev+'版）'))return;
        try{await requestDeletion(record.id,record.rev,key,true);retry.disabled=true;}catch(error){status.textContent=error.message;}
      };
      holds.append(retry);
    }
    for(const [id,hold] of Object.entries(state.phoneMealPending??{})){
      const line=document.createElement('p');
      line.textContent=hold.name+'（'+id+'・第'+hold.rev+'版） '+hold.reason+' 次回の受信で再試行します。';
      holds.append(line);
      const receipt=id==='demo-rice'?state.labMealReceipt:state.labOtherReceipts?.[id];
      const local=state.entries[receipt?.date]?.meals.find(m=>m.id===receipt?.meal?.id);
      if(!local||state.phoneOutbox?.some(item=>item.row[2]===id))continue;
      const choice={sheet:receipt.sheet,id,rev:hold.rev,local:structuredClone(local)};
      const retry=document.createElement('button');retry.className='btn';
      retry.textContent='端末版をバックアップして、この食事の'+(hold.deleted?'削除':'訂正')+'を反映';
      retry.onclick=()=>{if(!busy&&confirm(line.textContent+'\n端末版をバックアップして、シートの第'+hold.rev+'版を採用しますか？'))receive(true,choice);};
      holds.append(retry);
    }
  }
  function showConflict(item,remote,key){
    comparison.replaceChildren();panel.open=true;
    const labels={date:'記録日',name:'食品',grams:'重量（g）',kcal:'カロリー',p:'P',f:'F',c:'C',alcohol:'アルコール',time:'時刻'};
    const draft=JSON.parse(item.row[7]);
    const table=document.createElement('table');
    for(const cells of [['項目','iPhoneの訂正案','シートの最新'],...Object.entries(labels).map(([k,label])=>
      [label,item.row[4]==='delete'?'削除依頼':draft[k]??'—',remote.deleted?'削除済み':remote.payload[k]??'—'])]){
      const tr=table.insertRow();for(const value of cells)tr.insertCell().textContent=value;
    }
    comparison.append(table);
    for(const keep of [false,true]){
      if(keep&&remote.deleted)continue;
      const choice=document.createElement('button');choice.className='btn';
      choice.textContent=keep?(item.row[4]==='delete'?'シートの最新版を削除':'iPhoneで変更した項目を最新版に適用'):'シートの更新を採用';
      choice.onclick=async()=>{
        if(busy||key!==session())return;
        try{
          await commit(state=>resolvePhoneEdit(state,item,remote,keep),key);
          comparison.replaceChildren();status.textContent=keep?'訂正案を更新しました':'端末の訂正案を取り下げました。PCでの確定後に反映されます。';
          await receive(false);
        }catch(error){status.textContent=error.message;}
      };
      comparison.append(choice);
    }
  }
  const fields=document.createElement('fieldset');
  fields.innerHTML='<legend>試験用シートへの送信</legend><label><input id="phone-send-meal" type="checkbox"> この食事を受付用シートに送る</label><label>重量（g・任意）<input id="phone-grams" type="number" inputmode="decimal" min="0.1" step="any"></label>';
  if(release)fields.querySelector('legend').textContent='ChatGPTとの食事同期';
  document.querySelector('#meal-save').before(fields);
  async function receive(manual,choice){
    const key=session();
    if(!key||busy)return;
    if(!navigator.onLine){status.textContent='オフラインです。保存済みの食事は食事タブで確認できます。';return;}
    let id=/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([-\w]+)(?:\/|$)/.exec(file.value.trim())?.[1];
    const cid=clientId.value.trim();
    if((!id&&(!release||file.value.trim()||!manual))||!/^[-\w]+\.apps\.googleusercontent\.com$/.test(cid)){
      if(manual)status.textContent='クライアントIDと確定用シートのURLを入力してください。';return;
    }
    setBusy(true);
    try{
      const auth=await authorize(key,cid,manual,info=>{status.textContent=info;},'Googleで認証して受信');
      if(!auth)return;
      if(!id){
        if(current().foodSyncInbox)throw Error('設定済みの受付用シートのURLを入力してください');
        if(!confirm('Google Driveに食事同期用のシートを新規作成しますか？'))return;
        id=(await credentials.client.create('代謝ログ Ver.8 記録受付')).spreadsheetId;
        file.value='https://docs.google.com/spreadsheets/d/'+id+'/edit';
        localStorage.setItem(fileKey,file.value);
      }
      const snapshot=release?await navigator.locks.request('food-sync-'+id,()=>reviewFoods(credentials.client,localStorage,id,
        candidate=>{if(session()!==key)throw Error('ロックを解除してください');return preview(candidate,key);},
        (details,rows)=>(auto.checked&&rows.every(r=>r[1]==='food_logs'&&r[4]==='create'))||
          (manual&&confirm('代謝ログに反映しますか？\n'+details)))):await readPhoneArchive(credentials.client,id);
      if(session()!==key)return;
      const weeklyHolds=[];
      await apply(snapshot,key,choice,weeklyHolds,weeklyGoal);
      if(session()!==key)return;
      showPending(snapshot,weeklyHolds);
      const items=current().phoneOutbox??[];
      let sent=0,firstConflict=null;
      const heldSends=[];
      if(items.length){
        await navigator.locks.request('phone-outbox-'+snapshot.source,async()=>{
          for(const item of items){
            if(current().phoneMealPending?.[item.row[2]]&&item.row[4]!=='delete')continue;
            const ready=()=>session()===key && item.source===snapshot.source &&
              current().phoneOutbox?.some(p=>p.row[0]===item.row[0]) &&
              (item.row[4]!=='create'||!!originalMeal(current(),item));
            try{
              if(!ready())throw Error('送信先またはロック状態を確認してください');
              await deliverPhoneMeal(credentials.client,item,ready,snapshot.rows);
              sent++;
            }catch(error){
              if(!error.mealConflict&&!(error.remote&&error.item))throw error;
              heldSends.push(item.row[2]);if(error.remote)firstConflict??=error;
            }
          }
        });
      }
      if(session()!==key)return;
      if(release&&share.checked&&localStorage.getItem('foodSync.shareReference')===file.value){
        await navigator.locks.request('reference-'+id,()=>shareReference(credentials.client,id,referenceRows(current()),()=>session()===key&&share.checked));
      }
      if(session()!==key)return;
      localStorage.setItem('phone.client',cid);localStorage.setItem(fileKey,file.value.trim());
      if(release){
        refreshNotes();syncTime.textContent='最終同期 '+new Date().toLocaleString('ja-JP');
        localStorage.setItem('foodSync.last',syncTime.textContent);
      }
      const pending=current().phoneMealPending??{};
      status.textContent='受信済み：食事 '+snapshot.records.filter(r=>!r.deleted&&!pending[r.id]).length+'件'+(release?'、その他の記録 '+snapshot.tracker.filter(r=>!r.deleted&&current().trackerReceipts?.[r.table+'/'+r.id]?.rev===r.rev).length+'件':'')+(sent?(release?'。送信済み。「Googleで認証して受信」で確定 ':'。受付済み・PCでの確定待ち ')+sent+'件':'')+
        (Object.keys(pending).length?'。食事の反映保留 '+Object.keys(pending).length+'件':'')+(weeklyHolds.length?'。週間予算の反映保留 '+weeklyHolds.length+'件':'')+(heldSends.length?'。送信保留 '+heldSends.join('、'):'');
      comparison.replaceChildren();
      if(firstConflict){status.textContent+='。'+firstConflict.message;showConflict(firstConflict.item,firstConflict.remote,key);}
    }catch(error){if(error.status===401)credentials=null;if(key===session()){
      status.textContent=error.message;if(error.item&&error.remote)showConflict(error.item,error.remote,key);
    }}
    finally{finishBusy();}
  }
  button.onclick=()=>receive(true);
  if(release){
    const refresh=()=>{if(!document.hidden&&auto.checked&&credentials&&session()&&!comparison.childElementCount)receive(false);};
    document.addEventListener('visibilitychange',refresh);setInterval(refresh,60000);
  }
  window.addEventListener('online',()=>receive(false));
  window.addEventListener('phone-meal-queued',()=>{
    if(busy)queuedDuringSync=true;
    else receive(false);
  });
  return ()=>{authGeneration++;credentials=null;status.textContent='';notes.textContent='';gptStatus.textContent='';clearGptResult();planHelp.open=false;planText.value='';holds.replaceChildren();comparison.replaceChildren();};
}
