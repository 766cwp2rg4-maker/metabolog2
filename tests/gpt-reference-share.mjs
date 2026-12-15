import test from 'node:test';
import assert from 'node:assert/strict';
import {publishManualReference,referenceDestination,referencePrompt} from '../app-snapshot.js';

const source='synthetic-inbox';
const destination=referenceDestination('https://docs.google.com/spreadsheets/d/'+source+'/edit?gid=42',source);
const rows=[['food_logs','synthetic-meal','{"name":"Example"}']];
const metadata={mimeType:'application/vnd.google-apps.spreadsheet',ownedByMe:true,trashed:false,
  permissions:[{type:'user',role:'owner'},{type:'user',role:'writer'}]};
function fake(meta=metadata){
  let hasTab=false,values=[];
  const calls=[];
  const op=(name,impl)=>(id,...args)=>{assert.equal(id,source);calls.push(name);return impl(...args);};
  return {calls,client:{
    archiveMetadata:op('metadata',()=>meta),
    read:()=>assert.fail('change_logs read'), append:()=>assert.fail('change_logs write'),
    referenceSheets:op('list-tabs',()=>hasTab?[{properties:{title:'app_snapshots'}}]:[]),
    createReferenceTab:op('create-reference-tab',()=>{hasTab=true;}),
    appendReference:op('append-reference',batch=>{values=[...values,...batch];}),
    readReference:op('read-reference',()=>structuredClone(values))
  }};
}
const options={ready:()=>true,approve:()=>true};

test('only an already-bound Google Sheet URL can receive a snapshot',()=>{
  assert.deepEqual(destination,{id:source,url:'https://docs.google.com/spreadsheets/d/synthetic-inbox/edit'});
  for(const url of ['https://example.com/spreadsheets/d/'+source+'/edit','https://docs.google.com/spreadsheets/d/other/edit','']) {
    assert.throws(()=>referenceDestination(url,source),/登録済み/);
  }
  assert.throws(()=>referenceDestination(destination.url,undefined),/登録済み/);
});

test('consent precedes any tab or data write; cancel leaves all tabs untouched',async()=>{
  const {client,calls}=fake();
  const result=await publishManualReference(client,destination,rows,{...options,approve:message=>{
    assert.match(message,/全期間/);
    assert.match(message,/店舗名/);
    assert.ok(message.includes(destination.url));
    assert.match(message,/app_snapshots/);
    return false;
  }});
  assert.equal(result,null);
  assert.deepEqual(calls,['metadata']);
});

test('invalid sharing or archive destination does not reach consent or write',async()=>{
  for(const change of [{permissions:[...metadata.permissions,{type:'anyone'}]},
    {permissions:[...metadata.permissions,{type:'domain'}]},{ownedByMe:false},{trashed:true},
    {appProperties:{metabologInbox:'other'}},{permissions:[]}]){
    const {client,calls}=fake({...metadata,...change});
    await assert.rejects(publishManualReference(client,destination,rows,{...options,approve:()=>assert.fail('unsafe consent')}),/所有/);
    assert.deepEqual(calls,['metadata']);
  }
});

test('loss of auth / destination after confirmation cannot create a tab or append',async()=>{
  let valid=true;
  const {client,calls}=fake();
  await assert.rejects(publishManualReference(client,destination,rows,{approve:()=>{valid=false;return true;},ready:()=>valid}),/認証/);
  assert.ok(!calls.some(c=>['create-reference-tab','append-reference'].includes(c)));
});

test('manual share verifies exactly one reference batch and suppresses an identical retry',async()=>{
  const {client,calls}=fake();
  const a=await publishManualReference(client,destination,rows,options);
  const b=await publishManualReference(client,destination,rows,options);
  assert.deepEqual(a,b);
  assert.equal(a.count,1);
  assert.match(a.id,/^[a-f0-9]{64}$/);
  assert.equal(calls.filter(x=>x==='create-reference-tab').length,1);
  assert.equal(calls.filter(x=>x==='append-reference').length,1);
  const prompt=referencePrompt(destination,a);
  for(const expect of [destination.url,a.id,'complete','1 行','シートに追記・修正したりしない']){
    assert.ok(prompt.includes(expect),expect);
  }
});

test('failed provider read-back is not reported as successful',async()=>{
  const {client}=fake();
  client.readReference=async()=>[];
  await assert.rejects(publishManualReference(client,destination,rows,options),/照合できません/);
});

test('sheet sharing changed while consent is open is rejected before tab creation',async()=>{
  const {client,calls}=fake();
  const initial=client.archiveMetadata;
  await assert.rejects(publishManualReference(client,destination,rows,{...options,approve:()=>{
    client.archiveMetadata=async id=>({...await initial(id),permissions:[...metadata.permissions,{type:'anyone'}]});
    return true;
  }}),/リンク公開/);
  assert.deepEqual(calls,['metadata','metadata']);
});
