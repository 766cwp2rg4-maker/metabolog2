import {replay} from './journal.js';

// Only a count and a digest of approved rows stay on this browser.
const key=sheet=>'v8.synthetic.history-review.'+sheet;
async function digest(rows){
  const bytes=new TextEncoder().encode(JSON.stringify(rows));
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return [...hash].map(value=>value.toString(16).padStart(2,'0')).join('');
}
export function hasAnchor(storage,sheet){return storage.getItem(key(sheet))!==null;}
export async function inspectHistory(storage,sheet,rows){
  const previous=storage.getItem(key(sheet));
  const anchor=previous===null?null:JSON.parse(previous);
  const count=anchor?.count??0;
  if(previous!==null && (!Number.isSafeInteger(anchor?.count)||count<0||count>rows.length||
    await digest(rows.slice(0,count))!==anchor.digest))
    throw Error('確定済みの履歴が変更されています。受信と送信を停止しました。');
  const {issues,stalePhoneEdits}=replay(rows);
  if(issues.length)throw Error('履歴に競合または入力エラーがあります（行 '+issues[0].row+'）');
  return {previous,count:rows.length,digest:await digest(rows),added:rows.slice(count),stalePhoneEdits};
}
export async function approveHistory(storage,sheet,review,rows){
  const current=await inspectHistory(storage,sheet,rows);
  if(current.previous!==review.previous||current.digest!==review.digest||
     storage.getItem(key(sheet))!==current.previous)throw Error('確認中に履歴が変わりました。再確認してください。');
  const value=JSON.stringify({count:current.count,digest:current.digest});
  storage.setItem(key(sheet),value);
  if(storage.getItem(key(sheet))!==value)throw Error('確定履歴の保存を確認できません');
}
export function guardedClient(client,storage){
  async function read(sheet){
    const rows=await client.read(sheet);
    if(hasAnchor(storage,sheet)){
      const result=await inspectHistory(storage,sheet,rows);
      if(result.added.length)throw Error('未確定の追記があります。「履歴を確認」で内容を確認してください。');
    }
    return rows;
  }
  return {read,create:()=>client.create(),async append(sheet,row){
    if(hasAnchor(storage,sheet))await read(sheet);
    return client.append(sheet,row);
  }};
}
