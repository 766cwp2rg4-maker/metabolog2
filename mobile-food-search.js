const katakanaOffset = 0x60;
const rareVoicedKana = ['\u308f\u3099', '\u3090\u3099', '\u3091\u3099', '\u3092\u3099'];

// Fold width, case, and kana only. Digits and punctuation in saved names matter.
export function normalizeFoodQuery(value) {
  if (typeof value !== 'string') return '';
  return value.normalize('NFKC').toLowerCase()
    .replace(/[\u30a1-\u30fa\u30fd-\u30fe]/g, char => {
      const code = char.charCodeAt(0);
      return code >= 0x30f7 && code <= 0x30fa
        ? rareVoicedKana[code - 0x30f7]
        : String.fromCharCode(code - katakanaOffset);
    })
    .trim().replace(/\s+/g, ' ');
}

export function matchesFoodQuery(query, ...searchableValues) {
  const needle = normalizeFoodQuery(query);
  if (!needle) return true;
  const fields = searchableValues.map(value => normalizeFoodQuery(value).replace(/ /g, ''));
  const compactNeedle = needle.replace(/ /g, '');
  if (fields.some(field => field.includes(compactNeedle))) return true;

  // Support multiple keywords, optionally spanning distinct fields (e.g. label and alias),
  // but never fabricate a contiguous match by joining the end of one field to another.
  return needle.includes(' ')
    && needle.split(' ').every(token => fields.some(field => field.includes(token)));
}
