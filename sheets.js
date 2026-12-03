import {eventColumns,tables} from './journal.js';

const endpoint='https://sheets.googleapis.com/v4/spreadsheets';
export function makeSheetsClient(token, request=fetch) {
  async function call(url,method,body,operation='試験シートへの接続') {
    const response=await request(url,{method,credentials:'omit',redirect:'error',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      ...(body?{body:JSON.stringify(body)}:{})});
    if (!response.ok) {
      const api=url.startsWith(endpoint)?'Google Sheets API':'Google Drive API';
      const data=await response.json().catch(()=>null);
      const reason=data?.error?.details?.find(detail=>detail.reason)?.reason??data?.error?.errors?.[0]?.reason;
      const disabled=['SERVICE_DISABLED','accessNotConfigured'].includes(reason);
      const hint=disabled?'試験用のGoogle Cloudプロジェクトで'+api+'を有効にして、再度お試しください。':'';
      throw Object.assign(Error(operation+'（'+api+' HTTP '+response.status+'）'+
        (typeof reason==='string'&&/^[a-z0-9_]+$/i.test(reason)?' '+reason:'')+' '+hint),{status:response.status});
    }
    return response.json();
  }
  const cells=values=>({rowData:[{values:values.map(stringValue=>({userEnteredValue:{stringValue}}))}]});
  const path=id=>{
    if(typeof id!=='string'||!/^[-\w]+$/.test(id))throw Error('シートIDを確認してください');
    return endpoint+'/'+id+'/values/change_logs!A:H';
  };
  return {
    async referenceSheets(id){
      const r=await call(endpoint+'/'+encodeURIComponent(id)+'?fields=sheets(properties(title))','GET');
      return r.sheets;
    },
    createReferenceTab(id){return call(endpoint+'/'+encodeURIComponent(id)+':batchUpdate','POST',{requests:[{addSheet:{properties:{title:'app_snapshots'}}}]});},
    async readReference(id){
      const r=await call(endpoint+'/'+encodeURIComponent(id)+'/values/app_snapshots!A:D?valueRenderOption=FORMULA','GET');
      return r.values??[];
    },
    appendReference(id,values){
      return call(endpoint+'/'+encodeURIComponent(id)+'/values/app_snapshots!A:D:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS','POST',{values});
    },
    archiveMetadata(id){
      return call('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+
        '?fields=mimeType,appProperties,trashed,ownedByMe,shared,permissions(type,role)','GET',undefined,'確定用ファイルの共有設定の確認');
    },
    findArchives(source){
      if(!/^[-\w]+$/.test(source))throw Error('受付用ファイルIDを確認してください');
      const query=new URLSearchParams({q:"trashed=false and appProperties has { key='metabologInbox' and value='"+source+"' }",
        fields:'nextPageToken,incompleteSearch,files(id)',spaces:'drive'});
      return call('https://www.googleapis.com/drive/v3/files?'+query,'GET',undefined,'確定用ファイルの検索');
    },
    createArchive(source){
      return call('https://www.googleapis.com/drive/v3/files?fields=id','POST',{
        name:'代謝ログ 確定履歴（接続試験）',mimeType:'application/vnd.google-apps.spreadsheet',
        appProperties:{metabologInbox:source}},'確定用ファイルの作成');
    },
    async archiveValues(id){
      const result=await call(endpoint+'/'+encodeURIComponent(id)+'/values/A:H?valueRenderOption=FORMULA','GET',undefined,'確定履歴の読み取り');
      return result.values??[];
    },
    extendArchive(id,start,rows){
      return call(endpoint+'/'+encodeURIComponent(id)+'/values/A'+start+':H'+(start+rows.length-1)+
        '?valueInputOption=RAW','PUT',{values:rows},'確定履歴の保存');
    },
    create(title='代謝ログ V8 接続試験（架空データ）') {
      const columns=['id','created_at','updated_at','source','rev','deleted','payload_json'];
      return call(endpoint,'POST',{properties:{title,timeZone:'Asia/Tokyo'},
        sheets:[...tables,'change_logs'].map(title=>({properties:{title},
          data:[cells(title==='change_logs'?eventColumns:columns)]}))});
    },
    append(id,row) {
      return call(path(id)+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS','POST',{values:[row]});
    },
    async read(id) {
      const result=await call(path(id),'GET');
      const [header,...rows]=result.values??[];
      if(JSON.stringify(header)!==JSON.stringify(eventColumns))throw Error('変更履歴の見出しが一致しません');
      return rows;
    }
  };
}
