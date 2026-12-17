// Reference order. Only exact existing engine-backed starting hubs can be chosen.
export const STATIONS = Object.freeze([
  { label: 'Delhi', id: null },
  { label: 'New Delhi', id: 's-ndls' },
  { label: 'Kolkata', id: 's-hwh', detail: 'Howrah Junction' },
  { label: 'Karol Bagh', id: null },
  { label: 'Mumbai', id: 's-csmt', detail: 'Mumbai CSMT' },
  { label: 'Bengaluru', id: 's-sbc', detail: 'Bengaluru City' },
  { label: 'Chennai', id: null },
  { label: 'Malkajgiri', id: null },
  { label: 'Siliguri', id: null },
  { label: 'Hyderabad', id: null },
  { label: 'Ahmedabad', id: null },
]);
export const SUGGESTED_NAMES = Object.freeze(['Bharat Express Rail','Eastern Railways Co.','Deccan Express Rail','Golden Corridor Rail']);
export const SUPPORTED_COUNTRY = 'IN';
export function nextSuggestion(options, current) {
  return options[(options.indexOf(current) + 1) % options.length];
}
export function canContinue(name, country, stationId, difficulty) {
  return typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 40 &&
    country === SUPPORTED_COUNTRY && STATIONS.some(s => s.id !== null && s.id === stationId) &&
    (difficulty === 'easy' || difficulty === 'realism');
}
export function startupEntry(presence, savedChoice) {
  if (presence === 'absent') return 'create';
  if (presence === 'present' && savedChoice) return 'resume';
  return 'recovery';
}
