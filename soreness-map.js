(() => {
  'use strict';
  const host = document.querySelector('#soreness-map');
  if (!host) return;
  const id = (s) => host.querySelector(s);
  const base = 'M92 48 Q70 47 58 59 Q51 68 49 88 L42 116 30 149 Q25 165 31 169 Q40 172 47 156 L64 127 70 102 Q73 127 66 145 Q63 165 67 190 L72 220 70 257 74 294 86 295 91 254 96 220 100 193 104 220 109 254 114 295 126 294 130 257 128 220 133 190 Q137 165 134 145 Q127 127 130 102 L136 127 153 156 Q160 172 169 169 Q175 165 170 149 L158 116 151 88 Q149 68 142 59 Q130 47 108 48 L106 41 Q118 35 118 22 Q118 5 100 5 Q82 5 82 22 Q82 35 94 41 Z';
  // Original schematic, not a diagnostic or precise anatomical drawing.
  const zones = {
    front: [
      ['shoulder','肩','三角筋','ショルダープレス','M60 62 Q71 56 78 61 L72 83 60 92 53 88 Q54 71 60 62',true],
      ['chest','胸','大胸筋','チェストプレス・ベンチプレス','M82 60 97 63 97 89 Q82 94 73 84 Z',true],
      ['biceps','腕の前','上腕二頭筋','アームカール','M57 92 67 87 64 108 57 124 47 121 Z',true],
      ['abs','お腹の中央','腹直筋','アブドミナル・クランチ','M90 93 Q100 97 110 93 L108 137 100 147 92 137 Z',false],
      ['oblique','脇腹','腹斜筋群','サイドプランク','M75 93 87 94 89 137 73 130 Z',true],
      ['quad','前もも','大腿四頭筋','レッグエクステンション・レッグプレス','M71 149 Q83 143 97 155 L91 193 88 215 77 215 70 184 Z',true],
      ['shin','すねの前','前脛骨筋','トゥレイズ','M81 226 90 225 88 251 83 280 77 279 Z',true],
    ],
    back: [
      ['traps','首〜背中の上','僧帽筋','シュラッグ・ロー','M95 49 105 49 125 59 100 103 75 59 Z',false],
      ['rear','肩の後ろ','三角筋後部','リバースフライ','M60 62 73 59 79 73 69 92 54 88 Q54 72 60 62',true],
      ['lat','背中の外側','広背筋','ラットプルダウン・ロー','M73 87 80 76 96 105 95 138 73 123 Z',true],
      ['triceps','二の腕の裏','上腕三頭筋','ディップス・プッシュダウン','M55 92 67 91 62 113 55 125 46 121 Z',true],
      ['glute','お尻','大殿筋','ヒップスラスト・レッグプレス','M72 135 97 143 97 167 Q83 181 69 165 Z',true],
      ['ham','裏もも','ハムストリングス','レッグカール','M72 174 Q84 181 96 173 L89 214 77 214 Z',true],
      ['calf','ふくらはぎ','下腿三頭筋（腓腹筋・ヒラメ筋）','カーフレイズ','M78 224 Q86 218 91 226 L88 248 83 272 75 269 74 249 Z',true],
    ]
  };
  const svg = id('svg'), list = id('.sm-zones'), result = id('.sm-result'), switches = [...host.querySelectorAll('[data-sm-view]')];
  const ns = 'http://www.w3.org/2000/svg';
  let current = 'front', selected = null, levels = Object.create(null);
  const format = n => new Intl.NumberFormat('ja-JP',{maximumFractionDigits:2}).format(n);
  function drawLevel() {
    const target = id('.sm-level');
    if (!target) return;
    if (!selected) { target.textContent = ''; return; }
    const r=levels[selected];
    target.textContent = r ? 'Lv.' + r.level + ' ｜ ' + r.name + ' ' + r.reps + '回：' + format(r.base) + ' → ' + format(r.best) + ' kg' + (r.delta ? '（+' + format(r.delta) + ' kg）' : '（基準記録）') : '未計測 ｜ 対象種目の重量記録がまだありません。';
  }
  function badges() {
    for (const b of list.children) {
      const zone = zones[current].find(z=>z[0]===b.dataset.smZone);
      const level = levels[b.dataset.smZone];
      b.textContent = zone[1] + (level ? ' Lv.' + level.level : '');
    }
  }
  host.addEventListener('metabo:training-source', e => {
    if (!globalThis.MetaboMuscleLevels) return;
    levels = globalThis.MetaboMuscleLevels.summarize(e.detail?.workouts,e.detail?.details);
    badges(); drawLevel();
  });
  function path(d) { const p = document.createElementNS(ns,'path'); p.setAttribute('d',d); return p; }
  function pick(key) {
    const z = zones[current].find(x => x[0] === key);
    if (!z) return;
    for (const n of host.querySelectorAll('[data-sm-zone]')) {
      const active = n.dataset.smZone === key;
      n.classList.toggle('sm-selected',active);
      if (n.tagName === 'BUTTON') n.setAttribute('aria-pressed',String(active));
    }
    selected = key;
    result.querySelector('strong').textContent = z[1] + ' · ' + z[2];
    result.querySelector('span').textContent = '使う種目の例：' + z[3];
    drawLevel();
  }
  function render(view) {
    if (!Object.hasOwn(zones,view)) return;
    current = view;
    selected = null;
    for (const b of switches) b.setAttribute('aria-pressed',String(b.dataset.smView === view));
    const body = path(base); body.setAttribute('class','sm-body');
    svg.replaceChildren(body);
    list.replaceChildren();
    for (const [key,plain,muscle,,shape,mirror] of zones[view]) {
      for (const flip of mirror ? [false,true] : [false]) {
        const p = path(shape);
        if (flip) p.setAttribute('transform','translate(200 0) scale(-1 1)');
        p.setAttribute('data-sm-zone',key);
        p.setAttribute('class','sm-region');
        const title = document.createElementNS(ns,'title'); title.textContent = muscle; p.append(title);
        p.addEventListener('click',() => pick(key));
        svg.append(p);
      }
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.smZone = key; b.textContent = plain;
      b.setAttribute('aria-pressed','false'); b.addEventListener('click',() => pick(key)); list.append(b);
    }
    result.querySelector('strong').textContent = '気になる場所をタップ';
    result.querySelector('span').textContent = '図と部位ボタン、どちらからでも選べます。';
    badges(); drawLevel();
  }
  for (const b of switches) b.addEventListener('click',()=>{ if(current !== b.dataset.smView) render(b.dataset.smView); });
  render(current);
})();
