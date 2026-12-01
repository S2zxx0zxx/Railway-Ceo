// Reference order. Only exact existing engine-backed starting hubs can be chosen.
export const STATIONS = Object.freeze([
  { label: 'Delhi', id: null },
  { label: 'New Delhi', id: 's-ndls' },
  { label: 'Kolkata', id: 's-hwh', detail: 'Howrah Junction' },
  { label: 'Karol Bagh', id: null },
  { label: 'Mumbai', id: 's-csmt', detail: 'Mumbai CSMT' },
  { label: 'Chennai', id: null },
  { label: 'Malkajgiri', id: null },
  { label: 'Siliguri', id: null },
  { label: 'Hyderabad', id: null },
  { label: 'Ahmedabad', id: null },
]);
export const SUGGESTED_NAMES = Object.freeze(['Bharat Express Rail','Eastern Railways Co.','Deccan Express Rail','Golden Corridor Rail']);
export function canContinue(name, stationId, difficulty) {
  return typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 40 &&
    STATIONS.some(s => s.id !== null && s.id === stationId) &&
    (difficulty === 'easy' || difficulty === 'realism');
}
export function startupEntry(presence, savedChoice) {
  if (presence === 'absent') return 'create';
  if (presence === 'present' && savedChoice) return 'resume';
  return 'recovery';
}
