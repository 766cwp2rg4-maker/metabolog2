'use strict';
window.V7 = (() => {
  // RFC-style quoting, including delimiters and newlines in food names.
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', quoted = false, closed = false;
    const finish = () => { row.push(field); field = ''; closed = false; };
    const input = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (quoted) {
        if (ch !== '"') field += ch;
        else if (input[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (ch === ',') finish();
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && input[i + 1] === '\n') i++;
        finish(); rows.push(row); row = [];
      } else if (ch === '"' && !field && !closed) quoted = true;
      else if (closed || ch === '"') throw Error('CSVの引用符を確認してください（行 '+(rows.length+1)+'）');
      else field += ch;
    }
    if (quoted) throw Error('CSVの引用符が閉じていません');
    if (row.length || field || closed) { finish(); rows.push(row); }
    return rows;
  }
  function importCSV(text) {
    const [header, ...rows] = parseCSV(text);
    const expected = 'date,weight_kg,complete,category,name,calories,p_g,f_g,c_g,alcohol_g,daily_target_kcal';
    const extended=header?.join(',')===expected+',meal_id,time';
    if ((!extended && header?.join(',') !== expected) || !rows.length) throw Error('設定の「CSV出力」で作成した食事・体重CSVを選んでください');
    const entries = Object.create(null), dailyGoals = Object.create(null);
    const num = (s,line) => {if (s==='')return null;const n=Number(s);if (!s.trim()||!Number.isFinite(n))throw Error(line+'行目の数値を確認してください');return n;};
    rows.forEach((r,i) => {
      const line=i+2, day=r[0];
      if (r.length!==(extended?13:11) || !/^\d{4}-\d{2}-\d{2}$/.test(day)||!['true','false'].includes(r[2]))throw Error(line+'行目の日付・完了状態・列数を確認してください');
      const weight=num(r[1],line), complete=r[2]==='true', goal=num(r[10],line);
      if (goal!==null && (!Number.isInteger(goal)||goal<0||goal>10000))throw Error(line+'行目の日別目標が範囲外です');
      const entry=entries[day]??={date:day,weight,complete,meals:[],calories:null};
      if(entry.weight!==weight||entry.complete!==complete||(day in dailyGoals && dailyGoals[day]!==goal))throw Error(line+'行目の日別データが他の行と一致しません');
      if(goal!==null)dailyGoals[day]=goal;
      if(r[5]!==''){
        const meal={id:r[11]||'csv-'+day+'-'+entry.meals.length,name:r[4],category:r[3]||'その他',calories:num(r[5],line),p:num(r[6],line),f:num(r[7],line),c:num(r[8],line),alcohol:num(r[9],line),time:r[12]||''};
        entry.meals.push(meal);entry.calories=(entry.calories??0)+meal.calories;
      } else if(r.slice(3,10).some(Boolean))throw Error(line+'行目のカロリーが未入力です');
    });
    return {version:4,entries,settings:{dailyGoals}};
  }
  return {parseCSV,importCSV};
})();
