/** Replay synthetic protocol events in append order. No access to the v4 vault. */
export const tables = ['food_logs', 'food_library', 'body_logs', 'workout_logs',
  'activity_logs', 'nutrition_goals', 'daily_plans', 'diet_plans', 'weekly_reports', 'settings'];
export const eventColumns = ['op_id','entity','record_id','base_rev','action','source','occurred_at','payload_json'];
const identifier = /^[a-zA-Z0-9_-]{1,128}$/;
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

export function replay(rows) {
  const records = new Map(), receipts = new Map(), issues = [], stalePhoneEdits=new Set();
  for (const [index,row] of rows.entries()) {
    const reject = reason => issues.push({row:index+2, reason});
    if (!Array.isArray(row) || row.length !== eventColumns.length) { reject('columns'); continue; }
    const [operation,table,id,base,action,source,time,json] = row;
    if (![operation,id].every(v=>typeof v==='string' && identifier.test(v)) ||
        !tables.includes(table) || !['create','replace','delete','restore'].includes(action) ||
        !['pwa','chatgpt','migration'].includes(source) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(time) ||
        !Number.isFinite(Date.parse(time)) || !/^(0|[1-9]\d*)$/.test(String(base)) ||
        !Number.isSafeInteger(Number(base)) || typeof json!=='string') { reject('metadata'); continue; }
    let payload;
    try { payload=JSON.parse(json); } catch { reject('json'); continue; }
    if (action==='delete' ? payload!==null : !payload || typeof payload!=='object' || Array.isArray(payload)) {
      reject('payload'); continue;
    }
    const signature=JSON.stringify([table,id,Number(base),action,source,time,canonical(payload)]);
    if (receipts.has(operation)) {
      if (receipts.get(operation)!==signature) reject('op_id_reused');
      continue;
    }
    receipts.set(operation,signature);
    const key=table+'/'+id, old=records.get(key);
    // A phone edit can lose the race between its last read and the Sheets append.
    // Retain the row for audit, without applying it or blocking later resolutions.
    if(table==='food_logs' && source==='pwa' && (action==='replace'||action==='delete') &&
       /^phone-edit-[a-f0-9-]{36}$/.test(operation) && old && old.rev>Number(base)){
      stalePhoneEdits.add(operation);continue;
    }
    if ((old?.rev??0)!==Number(base)) { reject('revision_conflict'); continue; }
    if ((!old && action!=='create') || (old && action==='create') ||
        (old && old.deleted!==(action==='restore'))) { reject('invalid_transition'); continue; }
    records.set(key,{id,table,rev:Number(base)+1,created_at:old?.created_at??time,
      updated_at:time,source,deleted:action==='delete',payload});
  }
  return {records,issues,stalePhoneEdits};
}
