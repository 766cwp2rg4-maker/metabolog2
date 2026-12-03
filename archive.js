import {eventColumns} from './journal.js';
import {inspectHistory} from './history-review.js';

const key=source=>'v8.synthetic.archive.'+source;
export const archiveId=(storage,source)=>storage.getItem(key(source));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export async function verifiedArchive(client,source,id){
  if(!id||id===source)throw Error('確定用ファイルの識別に失敗しました');
  const file=await client.archiveMetadata(id);
  if(file.appProperties?.metabologInbox!==source||file.trashed!==false||
     file.mimeType!=='application/vnd.google-apps.spreadsheet'||file.ownedByMe!==true||
     file.shared!==false||file.permissions?.length!==1||
     file.permissions[0].type!=='user'||file.permissions[0].role!=='owner')
    throw Error('確定用ファイルの所有者・共有設定を確認できません。同期を停止しました');
  return client.archiveValues(id);
}

// Called under a per-inbox Web Lock. This lab uses one PC as the confirming writer.
export async function syncArchive(client,storage,source){
  const rows=await client.read(source);
  const review=await inspectHistory(storage,source,rows);
  if(!review.previous||review.added.length)throw Error('先に受付用シートの履歴を確認して確定してください');
  let id=archiveId(storage,source);
  if(!id){
    const listing=await client.findArchives(source);
    if(listing.nextPageToken||listing.incompleteSearch||listing.files?.length>1)
      throw Error('確定用ファイルを一意に特定できません');
    id=listing.files[0]?.id??(await client.createArchive(source)).id;
    if(!id||id===source)throw Error('確定用ファイルを特定できません');
    storage.setItem(key(source),id);
  }
  const expected=[eventColumns,...rows];
  const existing=await verifiedArchive(client,source,id);
  const countKey=key(source)+'.verifiedLength';
  if(existing.length<Number(storage.getItem(countKey)??0)||
     !equal(existing,expected.slice(0,existing.length))||existing.length>expected.length)
    throw Error('確定用ファイルの既存履歴が一致しません。上書きを停止しました');
  if(existing.length<expected.length)
    await client.extendArchive(id,existing.length+1,expected.slice(existing.length));
  if(!equal(await verifiedArchive(client,source,id),expected))
    throw Error('確定用ファイルの再読み取りが一致しません');
  storage.setItem(countKey,String(expected.length));
  return {id,count:rows.length};
}
