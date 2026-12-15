(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.DataSafety = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const MAX_BYTES = 24 * 1024 * 1024;
  const MAX_NODES = 300000;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const clone = value => JSON.parse(JSON.stringify(value));
  const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
  const muscles = ['胸', '背中', '肩', '脚（前）', '脚（後）・臀部', '腕（二頭）', '腕（三頭）', '腹筋・体幹', 'ふくらはぎ', 'その他'];
  const categories = ['朝食', '昼食', '夕食', '間食', '飲み物', 'その他'];
  function failure(issues, code = 'INVALID_DATA') {
    const error = new Error('データを変更せずに中止しました。検証結果を確認してください。');
    error.name = 'DataSafetyError'; error.code = code; error.issues = issues;
    return error;
  }
  function equal(a, b) {
    if (a === b) return true;
    if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]));
    if (!object(a) || !object(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => own(b, key) && equal(a[key], b[key]));
  }
  function assertJSON(value) {
    const issues = [], ancestors = new Set(); let nodes = 0;
    function walk(item, path, depth) {
      if (++nodes > MAX_NODES || depth > 64) throw failure([{ path, message: 'データ量または階層が上限を超えています。分割または内容の確認が必要です。' }]);
      if (item === null || ['string', 'boolean'].includes(typeof item)) return;
      if (typeof item === 'number' && Number.isFinite(item)) return;
      if (typeof item !== 'object') { issues.push({ path, message: 'JSONで保存できない値です。' }); return; }
      if (ancestors.has(item)) throw failure([{ path, message: '循環参照は保存できません。' }]);
      ancestors.add(item);
      if (Array.isArray(item) && item.length > MAX_NODES) throw failure([{ path, message: '配列の件数が検証上限を超えています。元データを保持して分割してください。' }]);
      const keys = Array.isArray(item) ? Array.from({ length: item.length }, (_, index) => String(index)) : Object.keys(item);
      for (const key of keys) {
        if (forbidden.has(key)) issues.push({ path: path + '.[保護キー]', message: '安全に扱えないプロパティ名です。' });
        else walk(item[key], `${path}.${key}`, depth + 1);
      }
      ancestors.delete(item);
    }
    walk(value, '$', 0);
    if (issues.length) throw failure(issues.slice(0, 100));
    if (JSON.stringify(value).length > MAX_BYTES) throw failure([{ path: '$', message: '入力は24MB相当の文字数上限を超えています。元ファイルを保持して分割してください。' }]);
  }
  function isDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T12:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  function validate(raw, today) {
    const issues = [];
    const issue = (path, message) => { if (issues.length < 100) issues.push({ path, message }); };
    const dict = (value, path) => { if (!object(value)) { issue(path, 'オブジェクト形式が必要です。'); return false; } return true; };
    const list = (value, path) => { if (!Array.isArray(value)) { issue(path, '配列形式が必要です。'); return false; } return true; };
    const num = (value, min, max, path, required = false) => {
      if (value === undefined || value === null) { if (required) issue(path, '数値が必要です。'); return; }
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) issue(path, `数値の範囲は${min}〜${max}です。`);
    };
    const text = (value, max, path, required = false) => {
      if (value === undefined) { if (required) issue(path, '文字列が必要です。'); return; }
      if (typeof value !== 'string' || value.length > max || (required && !value.trim())) issue(path, `文字列の形式または${max}文字の上限を確認してください。`);
    };
    const bool = (value, path) => { if (value !== undefined && typeof value !== 'boolean') issue(path, 'true/falseの値が必要です。'); };
    const choice = (value, choices, path) => { if (value !== undefined && !choices.includes(value)) issue(path, '対応していない選択値です。'); };
    const dateKey = (value, path, future = false) => { if (!isDay(value) || (!future && today && value > today)) issue(path, '実在する日付を確認してください。記録日には未来日を指定できません。'); };
    const ids = (values, path) => {
      const seen = new Set();
      values.forEach((value, index) => { if (value && value.id !== undefined) { text(value.id, 90, `${path}[${index}].id`, true); if (seen.has(value.id)) issue(`${path}[${index}].id`, 'IDが重複しています。'); seen.add(value.id); } });
    };
    function meal(value, path) {
      if (!dict(value, path)) return;
      text(value.id, 90, path + '.id'); text(value.name, 10000, path + '.name');
      choice(value.category, categories, path + '.category');
      num(value.calories, 0, 10000, path + '.calories', true);
      for (const key of ['p', 'f', 'c']) num(value[key], 0, 1000, path + '.' + key);
      num(value.alcohol, 0, 500, path + '.alcohol'); text(value.time, 5, path + '.time');
    }
    function exercise(value, path) {
      if (!dict(value, path)) return;
      text(value.id, 90, path + '.id'); text(value.name, 10000, path + '.name'); choice(value.muscle, muscles, path + '.muscle');
      if (value.muscle === undefined) issue(path + '.muscle', '部位が必要です。');
      num(value.weight, 0, 1000, path + '.weight', true); num(value.reps, 1, 100, path + '.reps', true); num(value.sets, 1, 15, path + '.sets', true);
    }
    if (!dict(raw, '$')) return issues;
    if (![1, 2, 3, 4].includes(raw.version)) issue('$.version', '対応するデータ形式はversion 1〜4です。');
    if (!dict(raw.entries, '$.entries')) return issues;
    for (const [day, entry] of Object.entries(raw.entries)) {
      const path = '$.entries.' + day; dateKey(day, path);
      if (!dict(entry, path)) continue;
      if (entry.date !== undefined && entry.date !== day) issue(path + '.date', '日付キーと記録日が一致しません。');
      num(entry.weight, 20, 400, path + '.weight'); num(entry.calories, 0, 10000000, path + '.calories'); bool(entry.complete, path + '.complete');
      if (entry.meals !== undefined && list(entry.meals, path + '.meals')) {
        ids(entry.meals, path + '.meals'); entry.meals.forEach((value, index) => meal(value, `${path}.meals[${index}]`));
        if (entry.meals.length && entry.calories !== undefined && entry.calories !== null && Math.abs(entry.meals.reduce((sum, value) => sum + (value?.calories || 0), 0) - entry.calories) > 1e-7) issue(path + '.calories', '食事の合計カロリーと一致しません。');
      }
      if (entry.complete === true && !entry.meals?.length && entry.calories == null) issue(path + '.complete', '食事がない日は完了にできません。');
    }
    if (raw.settings !== undefined && dict(raw.settings, '$.settings')) {
      const s = raw.settings, path = '$.settings';
      if (s.weekStartDay !== undefined && (!Number.isInteger(s.weekStartDay)||s.weekStartDay<0||s.weekStartDay>6)) issue(path+'.weekStartDay','週開始曜日を確認してください。');
      if (s.trainingDays !== undefined && list(s.trainingDays,path+'.trainingDays') && s.trainingDays.some(n=>!Number.isInteger(n)||n<0||n>6)) issue(path+'.trainingDays','提案する曜日を確認してください。');
      choice(s.appearance,['auto','light','dark'],path+'.appearance');
      if(s.dailyGoals!==undefined && dict(s.dailyGoals,path+'.dailyGoals')) for(const [day, goal] of Object.entries(s.dailyGoals)){
        dateKey(day,path+'.dailyGoals.'+day,true);
        if(!Number.isInteger(goal)||goal<0||goal>10000)issue(path+'.dailyGoals.'+day,'日別予算は0〜10,000の整数にしてください。');
      }
      if(s.localPlanWeeks!==undefined && dict(s.localPlanWeeks,path+'.localPlanWeeks')) for(const [week, keep] of Object.entries(s.localPlanWeeks)){
        const p=path+'.localPlanWeeks.'+week;
        dateKey(week,p,true);
        if(keep!==true||(isDay(week)&&new Date(week+'T12:00:00Z').getUTCDay()!==1))issue(p,'端末を優先する週の設定を確認してください。');
      }
      for (const [key, min, max] of [['baseline', 900, 5000], ['dailyOffset', -4000, 4000], ['offset', -4000, 4000], ['heightCm', 100, 230], ['fatGoalMin', 2, 80], ['fatGoalMax', 2, 80], ['muscleGoal', 1, 150], ['proteinGoalG', 0, 400], ['dietaryFatGoalG', 0, 250], ['carbGoalG', 0, 800]]) num(s[key], min, max, path + '.' + key);
      choice(s.theme, ['green', 'blue', 'red', 'dark'], path + '.theme');
      if (s.fatGoalMin != null && s.fatGoalMax != null && s.fatGoalMin > s.fatGoalMax) issue(path + '.fatGoalMin', '目標の下限が上限を超えています。');
      if (s.weeklyGoals !== undefined && list(s.weeklyGoals, path + '.weeklyGoals')) { if (s.weeklyGoals.length !== 7) issue(path + '.weeklyGoals', '7日分の目標が必要です。'); s.weeklyGoals.forEach((v, i) => num(v, 0, 10000, `${path}.weeklyGoals[${i}]`, true)); }
      if (s.overrides !== undefined && dict(s.overrides, path + '.overrides')) for (const [day, value] of Object.entries(s.overrides)) { dateKey(day, path + '.overrides.' + day, true); num(value, 0, 10000, path + '.overrides.' + day, true); }
      if (s.weekPlans !== undefined && dict(s.weekPlans, path + '.weekPlans')) for (const [day, plan] of Object.entries(s.weekPlans)) {
        const p = path + '.weekPlans.' + day; dateKey(day, p, true);
        if (isDay(day) && new Date(day + 'T12:00:00Z').getUTCDay() !== 1) issue(p, '週目標のキーは月曜日にしてください。');
        if (!dict(plan, p)) continue;
        if (list(plan.goals, p + '.goals')) { if (plan.goals.length !== 7) issue(p + '.goals', '7日分の目標が必要です。'); plan.goals.forEach((v, i) => num(v, 0, 10000, `${p}.goals[${i}]`, true)); if (plan.total !== undefined && plan.total !== plan.goals.reduce((sum, v) => sum + v, 0)) issue(p + '.total', '日別目標の合計と一致しません。'); }
        num(plan.autoIndex, 0, 6, p + '.autoIndex'); num(plan.basis, 900, 5000, p + '.basis'); num(plan.offset, -4000, 4000, p + '.offset');
      }
    }
    if (raw.foods !== undefined && list(raw.foods, '$.foods')) {
      ids(raw.foods, '$.foods'); const sourceKeys = new Set();
      raw.foods.forEach((food, index) => {
        const path = `$.foods[${index}]`; if (!dict(food, path)) return;
        text(food.name, 10000, path + '.name', true); choice(food.sourceKind, ['manual', 'recipe', 'food', 'missing'], path + '.sourceKind');
        num(food.calories, 0, 10000, path + '.calories', food.sourceKind !== 'missing');
        for (const key of ['p', 'f', 'c']) num(food[key], 0, 1000, path + '.' + key);
        num(food.alcohol, 0, 500, path + '.alcohol'); num(food.servings, 1, 500, path + '.servings');
        text(food.sourceKey, 10000, path + '.sourceKey'); text(food.ingredients, 100000, path + '.ingredients'); bool(food.edited, path + '.edited');
        if (food.sourceKey) { if (sourceKeys.has(food.sourceKey)) issue(path + '.sourceKey', '食品の出典キーが重複しています。'); sourceKeys.add(food.sourceKey); }
      });
    }
    for (const [area, fields] of [['health', [['steps', 0, 150000], ['bodyFat', 2, 80], ['muscleMass', 1, 150]]], ['macroFactor', [['expenditure', 700, 7000], ['trend', 20, 400], ['steps', 0, 150000], ['bodyFat', 0, 100]]]]) {
      if (raw[area] === undefined || !dict(raw[area], '$.' + area)) continue;
      if (raw[area].metrics === undefined || !dict(raw[area].metrics, '$.' + area + '.metrics')) continue;
      for (const [day, values] of Object.entries(raw[area].metrics)) {
        const path = `$.${area}.metrics.${day}`; dateKey(day, path);
        if (dict(values, path)) for (const [key, min, max] of fields) num(values[key], min, max, path + '.' + key);
      }
      if (area === 'macroFactor') text(raw[area].importedAt, 100, '$.macroFactor.importedAt');
    }
    if (raw.workouts !== undefined && list(raw.workouts, '$.workouts')) {
      ids(raw.workouts, '$.workouts');
      raw.workouts.forEach((workout, index) => {
        const path = `$.workouts[${index}]`; if (!dict(workout, path)) return;
        dateKey(workout.date, path + '.date');
        if (workout.time !== undefined && workout.time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(workout.time)) issue(path + '.time', '時刻はHH:MM形式で指定してください。');
        text(workout.gym, 10000, path + '.gym'); text(workout.note, 100000, path + '.note');
        if (list(workout.exercises, path + '.exercises')) { if (!workout.exercises.length) issue(path + '.exercises', '1種目以上必要です。'); ids(workout.exercises, path + '.exercises'); workout.exercises.forEach((v, i) => exercise(v, `${path}.exercises[${i}]`)); }
      });
    }
    if (raw.trainingPlans !== undefined && dict(raw.trainingPlans, '$.trainingPlans')) for (const [day, plan] of Object.entries(raw.trainingPlans)) {
      const path = '$.trainingPlans.' + day; dateKey(day, path, true);
      if (!dict(plan, path)) continue;
      if (plan.sourceWeek !== day) issue(path + '.sourceWeek', '元の週とキーが一致しません。');
      dateKey(plan.nextWeek, path + '.nextWeek', true);
      if (isDay(day) && isDay(plan.nextWeek) && Date.parse(plan.nextWeek) - Date.parse(day) !== 7 * 86400000) issue(path + '.nextWeek', '翌週の日付が一致しません。');
      if (list(plan.days, path + '.days')) plan.days.forEach((dayPlan, i) => { const p = `${path}.days[${i}]`; if (!dict(dayPlan, p)) return; dateKey(dayPlan.date, p + '.date', true); text(dayPlan.label, 10000, p + '.label'); if (list(dayPlan.exercises, p + '.exercises')) dayPlan.exercises.forEach((v, j) => exercise(v, `${p}.exercises[${j}]`)); });
    }
    if (raw.v6 !== undefined && dict(raw.v6, '$.v6')) {
      const v = raw.v6, path = '$.v6';
      num(v.goalWeight, 20, 200, path + '.goalWeight'); choice(v.trendDays, [7, 14, 30], path + '.trendDays');
      for (const key of ['reportDate', 'monthlyDate', 'backupAt']) text(v[key], 100, path + '.' + key);
      if (v.reportDate && !isDay(v.reportDate)) issue(path + '.reportDate', '実在する日付が必要です。');
      if (v.monthlyDate && !/^\d{4}-(0[1-9]|1[0-2])$/.test(v.monthlyDate)) issue(path + '.monthlyDate', '月はYYYY-MM形式で指定してください。');
      if (v.favoriteIds !== undefined && list(v.favoriteIds, path + '.favoriteIds')) v.favoriteIds.forEach((id, i) => text(id, 90, `${path}.favoriteIds[${i}]`, true));
      if (v.presets !== undefined && list(v.presets, path + '.presets')) { ids(v.presets, path + '.presets'); v.presets.forEach((preset, i) => { const p = `${path}.presets[${i}]`; if (!dict(preset, p)) return; text(preset.name, 10000, p + '.name', true); if (list(preset.meals, p + '.meals')) { if (!preset.meals.length) issue(p + '.meals', '1食以上必要です。'); ids(preset.meals, p + '.meals'); preset.meals.forEach((m, j) => meal(m, `${p}.meals[${j}]`)); } }); }
      if (v.trash !== undefined && list(v.trash, path + '.trash')) v.trash.forEach((item, i) => { const p = `${path}.trash[${i}]`; if (!dict(item, p)) return; choice(item.type, ['meal', 'food', 'workout'], p + '.type'); if (item.type === undefined) issue(p + '.type', '削除記録の種類が必要です。'); dict(item.data, p + '.data'); text(item.at, 100, p + '.at'); });
      if (v.planned !== undefined && dict(v.planned, path + '.planned')) for (const [day, plan] of Object.entries(v.planned)) { const p = path + '.planned.' + day; dateKey(day, p, true); if (dict(plan, p)) { num(plan.calories, 0, 10000, p + '.calories', true); text(plan.note, 10000, p + '.note'); } }
      for (const [key, max] of [['sleep', 24], ['heart', 200], ['rolloverApplied', 1500]]) if (v[key] !== undefined && dict(v[key], path + '.' + key)) for (const [day, value] of Object.entries(v[key])) { const p = `${path}.${key}.${day}`; dateKey(day, p, key === 'rolloverApplied'); num(value, key === 'rolloverApplied' ? -1500 : 0, max, p, true); }
      if (v.activity !== undefined && dict(v.activity, path + '.activity')) for (const [day, value] of Object.entries(v.activity)) { const p = path + '.activity.' + day; dateKey(day, p); if (dict(value, p)) { num(value.workouts, 0, 50, p + '.workouts'); num(value.minutes, 0, 1440, p + '.minutes'); } }
      if (v.gymMachines !== undefined && dict(v.gymMachines, path + '.gymMachines')) for (const [gym, values] of Object.entries(v.gymMachines)) { const p = path + '.gymMachines.' + gym; if (list(values, p)) values.forEach((value, i) => text(value, 10000, `${p}[${i}]`, true)); }
      if (v.trainingDetails !== undefined && dict(v.trainingDetails, path + '.trainingDetails')) for (const [id, values] of Object.entries(v.trainingDetails)) {
        const p = path + '.trainingDetails.' + id;
        if (list(values, p)) values.forEach((detail, i) => { const d = `${p}[${i}]`; if (!dict(detail, d)) return; num(detail.rpe, 1, 10, d + '.rpe'); if (detail.sets !== undefined && list(detail.sets, d + '.sets')) detail.sets.forEach((set, j) => { const s = `${d}.sets[${j}]`; if (dict(set, s)) { num(set.weight, 0, 1000, s + '.weight', true); num(set.reps, 1, 100, s + '.reps', true); } }); });
      }
      if (v.mealPhotos !== undefined && dict(v.mealPhotos, path + '.mealPhotos')) for (const [id, src] of Object.entries(v.mealPhotos)) if (typeof src !== 'string' || !/^data:image\/jpeg;base64,[a-zA-Z0-9+/=\s]+$/.test(src) || src.length > 2000000) issue(path + '.mealPhotos.' + id, 'JPEG画像データの形式・サイズを確認してください。');
      if (v.ui !== undefined && dict(v.ui, path + '.ui')) {
        bool(v.ui.simple, path + '.ui.simple'); if (v.ui.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(v.ui.color)) issue(path + '.ui.color', '色は#RRGGBB形式で指定してください。');
        for (const [key, values] of [['hidden', ['composition-card', 'calibration', 'v48-today-summary', 'today-progress', 'v6-home-short']], ['order', ['composition-card', 'calibration', 'v48-today-summary', 'v6-home-short']], ['navOrder', ['dashboard', 'log', 'targets', 'foods', 'training', 'analytics', 'settings']]]) if (v.ui[key] !== undefined && list(v.ui[key], `${path}.ui.${key}`)) v.ui[key].forEach((value, i) => choice(value, values, `${path}.ui.${key}[${i}]`));
      }
    }
    return issues;
  }
  function overlay(base, supplied) {
    if (Array.isArray(supplied)) return supplied.map((value, index) => overlay(Array.isArray(base) ? base[index] : undefined, value));
    if (!object(supplied)) return clone(supplied);
    const result = object(base) ? clone(base) : {};
    for (const key of Object.keys(supplied)) result[key] = overlay(result[key], supplied[key]);
    return result;
  }
  function summarize(state) {
    const entries = Object.values(state.entries || {}), foods = state.foods || [], workouts = state.workouts || [];
    const metrics = state.health?.metrics || {}, mf = state.macroFactor?.metrics || {};
    return {
      days: entries.length, meals: entries.reduce((sum, entry) => sum + (entry.meals?.length || 0), 0),
      foods: foods.length, recipes: foods.filter(food => food.sourceKind === 'recipe').length,
      bodyDays: Object.keys(metrics).length, bodyMetrics: Object.values(metrics).reduce((sum, record) => sum + Object.keys(record).length, 0),
      macroFactorDays: Object.keys(mf).length, workouts: workouts.length,
      exercises: workouts.reduce((sum, workout) => sum + (workout.exercises?.length || 0), 0),
      sets: workouts.reduce((sum, workout) => sum + (workout.exercises || []).reduce((count, exercise) => count + (exercise.sets || 0), 0), 0),
      detailSets: Object.values(state.v6?.trainingDetails || {}).reduce((sum, values) => sum + values.reduce((count, detail) => count + (detail.sets?.length || 0), 0), 0),
      presets: state.v6?.presets?.length || 0, photos: Object.keys(state.v6?.mealPhotos || {}).length,
      weekPlans: Object.keys(state.settings?.weekPlans || {}).length
    };
  }
  function prepare(raw, options = {}) {
    assertJSON(raw);
    const issues = validate(raw, options.today);
    if (issues.length) throw failure(issues);
    if (typeof options.sanitize !== 'function') throw failure([{ path: '$', message: '旧形式の変換処理が利用できません。' }]);
    const original = clone(raw), normalized = options.sanitize(clone(raw));
    const state = overlay(normalized, original), changes = [];
    state.version = 4;
    // IDs for records predating stable IDs are repeatable, making repeated import idempotent.
    const fixedId = (prefix, index) => `legacy-${prefix}-${index}`;
    for (const [day, entry] of Object.entries(state.entries)) {
      const source = original.entries[day], defaults = normalized.entries?.[day] || {};
      if (!source.meals?.length && source.calories != null) {
        const imported = defaults.meals?.[0] || { category: 'その他', name: '旧版からの1日分の記録', calories: source.calories, p: null, f: null, c: null, alcohol: null };
        entry.meals = [{ ...imported, id: fixedId(day, 'daily'), calories: source.calories, time: imported.time ?? '' }];
        entry.complete = source.complete ?? true;
        changes.push({ path: '$.entries.' + day, message: '旧日単位カロリーを1件の食事として保持しました。' });
      } else entry.meals = (entry.meals || []).map((meal, i) => ({ ...meal, id: source.meals?.[i]?.id || fixedId(day, i) }));
      entry.date = day; entry.weight = source.weight ?? null;
      entry.calories = entry.meals.length ? entry.meals.reduce((sum, meal) => sum + meal.calories, 0) : null;
      entry.complete = entry.meals.length ? (source.complete ?? (!source.meals?.length && source.calories != null ? true : defaults.complete ?? false)) : false;
    }
    for (const [key, prefix] of [['foods', 'food'], ['workouts', 'workout']]) state[key] = (state[key] || []).map((record, i) => ({ ...record, id: original[key]?.[i]?.id || fixedId(prefix, i) }));
    state.workouts.forEach((workout, i) => { workout.exercises = workout.exercises.map((exercise, j) => ({ ...exercise, id: original.workouts?.[i]?.exercises?.[j]?.id || fixedId(`exercise-${workout.id}`, j) })); });
    state.v6.presets = state.v6.presets.map((preset, i) => ({ ...preset, id: original.v6?.presets?.[i]?.id || fixedId('preset', i), meals: preset.meals.map((meal, j) => ({ ...meal, id: original.v6?.presets?.[i]?.meals?.[j]?.id || fixedId(`preset-${i}`, j) })) }));
    if (raw.version < 3) {
      state.settings.dailyOffset = normalized.settings.dailyOffset;
      state.settings.weekPlans = overlay(normalized.settings.weekPlans, original.settings?.weekPlans || {});
    }
    if (raw.version !== 4) changes.push({ path: '$.version', message: '旧データ形式をversion 4へ変換しました。元のフィールドも保持します。' });
    const finalIssues = validate(state, options.today);
    if (finalIssues.length) throw failure(finalIssues);
    return { state, sourceCounts: summarize(original), counts: summarize(state), changes };
  }
  function merge(current, incoming) {
    assertJSON(current); assertJSON(incoming);
    const issues = [...validate(current), ...validate(incoming)]; if (issues.length) throw failure(issues);
    const conflicts = [];
    function combine(a, b, path) {
      if (a === undefined || a === null) return clone(b);
      if (b === undefined || b === null || equal(a, b)) return clone(a);
      if (object(a) && object(b)) { const out = clone(a); for (const key of Object.keys(b)) out[key] = combine(out[key], b[key], path + '.' + key); return out; }
      if (Array.isArray(a) && Array.isArray(b)) return [...clone(a), ...b.filter(item => !a.some(existing => equal(existing, item))).map(clone)];
      conflicts.push({ path, message: '既存値と取込値が異なります。追加取込では上書きしません。完全復元または元ファイルの確認が必要です。' }); return clone(a);
    }
    function rows(a, b, path) {
      const out = clone(a || []);
      for (const value of b || []) {
        const found = out.find(item => item.id === value.id);
        if (!found) out.push(clone(value));
        else if (!equal(found, value)) conflicts.push({ path: path + '.[ID一致]', message: '同じIDの記録に異なる内容があります。追加取込を中止しました。' });
      }
      return out;
    }
    const out = clone(current), source = clone(incoming), foodAliases = new Map();
    out.foods = clone(current.foods || []);
    for (const food of incoming.foods || []) {
      const found = out.foods.find(item => item.id === food.id || (food.sourceKey && item.sourceKey === food.sourceKey));
      if (!found) out.foods.push(clone(food));
      else {
        const first = { ...found }, second = { ...food }; delete first.id; delete second.id;
        if (equal(first, second)) foodAliases.set(food.id, found.id);
        else conflicts.push({ path: '$.foods.[ID/出典一致]', message: '同じ食品IDまたは出典キーに異なる内容があります。' });
      }
    }
    if (source.v6?.favoriteIds) source.v6.favoriteIds = source.v6.favoriteIds.map(id => foodAliases.get(id) || id);
    out.entries = clone(current.entries || {});
    for (const [day, entry] of Object.entries(incoming.entries || {})) {
      if (!own(out.entries, day)) { out.entries[day] = clone(entry); continue; }
      const old = out.entries[day], meals = rows(old.meals, entry.meals, '$.entries.' + day + '.meals');
      const next = clone(old);
      for (const key of Object.keys(entry)) if (!['calories', 'complete', 'meals'].includes(key)) next[key] = combine(next[key], entry[key], '$.entries.' + day + '.' + key);
      next.meals = meals; next.calories = meals.length ? meals.reduce((sum, meal) => sum + meal.calories, 0) : null;
      next.complete = meals.length === (old.meals?.length || 0) ? old.complete : false;
      out.entries[day] = next;
    }
    out.workouts = rows(current.workouts, incoming.workouts, '$.workouts');
    out.settings = { ...clone(source.settings || {}), ...clone(current.settings || {}), weekPlans: combine(current.settings?.weekPlans || {}, source.settings?.weekPlans || {}, '$.settings.weekPlans') };
    if(current.settings?.localPlanWeeks||source.settings?.localPlanWeeks)
      out.settings.localPlanWeeks={...source.settings?.localPlanWeeks,...current.settings?.localPlanWeeks};
    out.v6 = clone(current.v6 || {});
    if(current.settings?.dailyGoals||source.settings?.dailyGoals)out.settings.dailyGoals=combine(current.settings?.dailyGoals||{},source.settings?.dailyGoals||{},'$.settings.dailyGoals');
    for (const [key, value] of Object.entries(source.v6 || {})) {
      if (['goalWeight', 'trendDays', 'reportDate', 'monthlyDate', 'backupAt', 'ui'].includes(key)) { if (!own(out.v6, key)) out.v6[key] = clone(value); continue; }
      if (key === 'presets') out.v6[key] = rows(out.v6[key], value, '$.v6.presets');
      else if (key === 'trainingDetails') {
        const details = clone(out.v6[key] || {});
        for (const [id, data] of Object.entries(value)) { if (!own(details, id)) details[id] = clone(data); else if (!equal(details[id], data)) conflicts.push({ path: '$.v6.trainingDetails.[ID一致]', message: '同じ筋トレのセット明細に異なる内容があります。' }); }
        out.v6[key] = details;
      } else out.v6[key] = combine(out.v6[key], value, '$.v6.' + key);
    }
    for (const [key, value] of Object.entries(source)) if (!['entries', 'foods', 'workouts', 'settings', 'v6', 'macroFactor'].includes(key)) out[key] = combine(out[key], value, '$.' + key);
    out.macroFactor = combine({ ...(current.macroFactor || {}), importedAt: '' }, { ...(source.macroFactor || {}), importedAt: '' }, '$.macroFactor');
    out.macroFactor.importedAt = current.macroFactor?.importedAt || source.macroFactor?.importedAt || '';
    if (conflicts.length) throw failure(conflicts.slice(0, 100), 'IMPORT_CONFLICT');
    const finalIssues = validate(out); if (finalIssues.length) throw failure(finalIssues);
    return out;
  }
  return { prepare, merge, summarize, equal, validate, assertJSON };
});
