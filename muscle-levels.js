(() => {
  const names = [
    [/^(レッグプレス)$/, 'quad'], [/^(レッグエクステンション|レッグエクステンションマシン)$/, 'quad','レッグエクステンション'],
    [/^(スクワット|フロントスクワット|ゴブレットスクワット|スプリットスクワット|ブルガリアンスクワット)$/, 'quad'],
    [/^(レッグカール|シーテッドレッグカール|ライイングレッグカール|ルーマニアンデッドリフト)$/, 'ham'],
    [/^(ヒップスラスト|グルートブリッジ|ケーブルキックバック)$/, 'glute'],
    [/^(アブドミナル|アブドミナルクランチ|クランチ)$/, 'abs'],
    [/^(チェストプレス|ベンチプレス|ダンベルプレス|インクラインプレス|ペックフライ|ケーブルクロスオーバー)$/, 'chest'],
    [/^(ラットプルダウン|ラットプル)$/, 'lat','ラットプルダウン'],
    [/^(ロー|シーテッドロー|ケーブルロー|ワンハンドロー|ダンベルロー)$/, 'lat'],
    [/^(アームカール|ダンベルカール|バーベルカール)$/, 'biceps'],
    [/^(ショルダープレス|サイドレイズ)$/, 'shoulder'],
    [/^(シュラッグ|バーベルシュラッグ)$/, 'traps'],
    [/^(リバースフライ|リアレイズ)$/, 'rear'],
    [/^(プッシュダウン|トライセプスプッシュダウン|トライセプスエクステンション)$/, 'triceps'],
    [/^(カーフレイズ|スタンディングカーフレイズ|シーテッドカーフレイズ|片脚カーフレイズ)$/, 'calf'],
    [/^トゥレイズ$/, 'shin'], [/^(サイドベント|ダンベルサイドベント)$/, 'oblique']
  ];
  const normalize = s => String(s ?? '').normalize('NFKC').trim().replace(/\s+/g,'').toLowerCase();
  const step = 2.5;
  function summarize(workouts, details) {
    const days = new Map(), out = Object.create(null);
    for(const w of Array.isArray(workouts)?workouts:[]) {
      if(!/^\d{4}-\d{2}-\d{2}$/.test(w?.date ?? '') || !Array.isArray(w.exercises)) continue;
      const gym = normalize(w.gym);
      w.exercises.forEach((ex,i)=>{
        const raw = normalize(ex?.name);
        // Keep known device variants distinct, including Smith vs free weights.
        const suffix = raw.match(/\((スミス(?:マシン)?|マシン|ダンベル|バーベル)\)$/);
        const label = suffix ? raw.slice(0,suffix.index) : raw;
        const match = names.find(([re]) => re.test(label));
        const d = details?.[w.id]?.[i];
        if(!match || d?.kind==='warmup') return;
        const [,zone,alias] = match;
        const name = (alias ?? label) + (suffix ? '（'+suffix[1]+'）' : '');
        const sets = Array.isArray(d?.sets) && d.sets.length ? d.sets : [ex];
        for(const set of sets) {
          const {weight,reps} = set;
          if(!Number.isFinite(weight) || weight<=0 || weight>1000 || !Number.isInteger(reps) || reps<1 || reps>100) continue;
          const key = JSON.stringify([name,gym,reps]);
          if(!days.has(key)) days.set(key,{name,zone,reps,gym,dates:new Map()});
          const dates=days.get(key).dates;
          dates.set(w.date,Math.max(weight,dates.get(w.date)??0));
        }
      });
    }
    for(const {name,zone,reps,gym,dates} of days.values()) {
      const base=[...dates].sort(([a],[b])=>a.localeCompare(b))[0][1];
      const best=Math.max(...dates.values());
      const delta=Math.round((best-base)*1000)/1000;
      const candidate={name,reps,gym,base,best,delta,level:1+Math.floor(delta/step),samples:dates.size};
      const old=out[zone];
      if(!old || candidate.delta>old.delta || (candidate.delta===old.delta && candidate.samples>old.samples)) out[zone]=candidate;
    }
    return out;
  }
  globalThis.MetaboMuscleLevels = Object.freeze({summarize,step});
})();

