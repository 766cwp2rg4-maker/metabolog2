export function labFoodRecords(records) {
  return Array.from(records.values()).filter(record =>
    record.table === 'food_logs' && typeof record.id === 'string' && /^demo-[a-z0-9][a-z0-9-]{0,59}$/.test(record.id));
}
export function mealPreview(records, date, localMeals = []) {
  const meals = localMeals.filter(meal => meal.date === date);
  for(const record of labFoodRecords(records)){
    const food = record.payload;
    if(record.deleted || food?.date !== date)continue;
    if (typeof food.name !== 'string' || !food.name.trim() ||
        !Number.isFinite(food.kcal)||food.kcal<0||
        (food.grams!=null&&(!Number.isFinite(food.grams)||food.grams<0))) {
      throw Error('試験記録の食品名・重量・カロリーを確認してください');
    }
    meals.push(food);
  }
  return {meals, kcal: meals.length ? meals.reduce((sum, meal) => sum + meal.kcal, 0) : null};
}
