import { html } from '../shared/html.js';
import { i18n } from '../shared/i18n.js';
import { formatChange, formatDay, formatKm, formatPercent, formatPoints } from './format.js';

export const HEADLINES = [
  { labelKey: 'evolution.headline.sidewalks',     key: 'sidewalk_documented_pct', unit: '%',  chart: 'c-sw-pct', documentation: true },
  { labelKey: 'evolution.headline.tactilePaving', key: 'crossing_tactile_tagged_pct', unit: '%',  chart: 'c-acc',    documentation: true },
  { labelKey: 'evolution.headline.crossings',     key: 'crossing_tagged_pct',     unit: '%',  chart: 'c-xing',   documentation: true },
  { labelKey: 'evolution.headline.pedNetwork',    key: 'ped_km',                  unit: 'km', chart: 'c-network' },
];

const withUnit = (text, unit) => unit ? `${text} ${unit}` : text;
export const showValue = (value, unit) => unit === '%' ? formatPercent(value) : withUnit(formatKm(value), unit);
export const showDelta = (delta, unit) => unit === '%'
  ? i18n.t('evolution.deltas.points', { value: formatPoints(delta) })
  : withUnit(formatChange(delta), unit);

export function deltaCard({ label, value, unit, documentation = false, changes = [], href }) {
  return html`
    <div class="delta">
      <div class="delta-label">${label}</div>
      <div class="delta-val">${showValue(value, unit)}</div>
      ${changes.map(({ textKey, delta, date }) => {
        const rounded = Math.round(delta * 10) / 10;
        return html`<div class="delta-sub${documentation && rounded > 0 ? ' up' : ''}">${i18n.t(textKey, { delta: showDelta(rounded, unit), date: formatDay(date) })}</div>`;
      })}
      ${href && html`<a class="delta-link" href="${href}">${i18n.t('stats.documentation.curve')}</a>`}
    </div>`;
}

export function deltaCards(items, last, references, { linked = false } = {}) {
  return items.filter(({ key }) => last[key] != null).map(({ labelKey, key, unit, chart, documentation }) => deltaCard({
    label: i18n.t(labelKey),
    value: last[key],
    unit,
    documentation,
    href: linked && `./evolution.html#${chart}`,
    changes: references
      .filter(({ from }) => from && from.date !== last.date && from[key] != null)
      .map(({ textKey, from }) => ({ textKey, delta: last[key] - from[key], date: from.date })),
  }));
}

export const snapshotBefore = (data, date) => data.filter(d => d.type !== 'daily' && d.date < date).pop() ?? null;

export const sortHistory = data => Array.isArray(data) ? data.sort((a, b) => a.date.localeCompare(b.date)) : [];

export async function loadStats() {
  const response = await fetch(i18n.dataUrl('stats.json'));
  if (!response.ok) throw new Error(response.status);
  return response.json();
}

export async function loadHistory() {
  const response = await fetch(`${i18n.dataUrl('history.json')}?t=${Date.now()}`, { cache: 'no-store' });
  if (!response.ok) throw new Error(response.status);
  return sortHistory(await response.json());
}
