// Dropdown options for Philippine locations, built from the same place list the
// applicant heatmap uses, so anything picked here can always be put on the map.

import { CITIES, normalizePlace, PROVINCES, REGIONS } from './phLocations.js';

const baseName = (name) => name.replace(/\s*\(.*\)$/, ''); // "Naga (Cebu)" -> "Naga"
const byName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/**
 * One option per province and per city, in map order (region → province → its cities).
 * value       stored text, e.g. "Makati, Metro Manila" or "Cebu"
 * searchValue short text used for job search, e.g. "Makati"
 */
export const PH_LOCATION_OPTIONS = (() => {
  const options = [];
  for (const [regionCode, region] of Object.entries(REGIONS)) {
    const provinces = Object.values(PROVINCES).filter((province) => province.region === regionCode).sort((a, b) => byName(a.name, b.name));
    for (const province of provinces) {
      options.push({
        key: `p:${province.name}`, type: 'province', label: province.name,
        detail: province.name === 'Metro Manila' ? 'Region · NCR' : `Province · ${region.name}`,
        value: province.name, searchValue: province.name, region: region.name,
        terms: normalizePlace(`${province.name} ${region.name} ${region.aliases.join(' ')}`),
      });
      const cities = CITIES.filter((city) => city.province === province.name).sort((a, b) => byName(a.name, b.name));
      for (const city of cities) {
        const name = baseName(city.name);
        options.push({
          key: `c:${city.name}|${city.province}`, type: 'city', label: name,
          detail: `${city.province} · ${region.name}`,
          value: `${name}, ${city.province}`, searchValue: name, region: region.name,
          terms: normalizePlace(`${name} ${city.province} ${city.aliases.join(' ')}`),
        });
      }
    }
  }
  return options;
})();

export const REMOTE_OPTION = {
  key: 'remote', type: 'remote', label: 'Remote', detail: 'Work from anywhere',
  value: 'Remote', searchValue: 'Remote', region: '', terms: 'remote work from home wfh anywhere',
};

/**
 * Options whose name, province, region or alias matches the query.
 * Cities and provinces whose name starts with the query come first.
 */
export function filterLocationOptions(query, { includeRemote = false, limit = 60 } = {}) {
  const all = includeRemote ? [REMOTE_OPTION, ...PH_LOCATION_OPTIONS] : PH_LOCATION_OPTIONS;
  const text = normalizePlace(query).replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return all;
  const words = text.split(' ');
  const scored = [];
  for (const option of all) {
    const label = normalizePlace(option.label);
    if (!words.every((word) => option.terms.includes(word) || label.includes(word))) continue;
    const score = label === text ? 0 : label.startsWith(text) ? 1 : label.includes(text) ? 2 : 3;
    scored.push([score, option]);
  }
  return scored
    .sort((a, b) => a[0] - b[0] || (a[1].type === b[1].type ? 0 : a[1].type === 'city' ? -1 : 1) || byName(a[1].label, b[1].label))
    .slice(0, limit)
    .map(([, option]) => option);
}

/** The option a stored value corresponds to, if any. */
export function findLocationOption(value) {
  const text = normalizePlace(value);
  if (!text) return null;
  if (text === 'remote') return REMOTE_OPTION;
  return PH_LOCATION_OPTIONS.find((option) => normalizePlace(option.value) === text || normalizePlace(option.searchValue) === text) || null;
}
