import { html } from '../shared/html.js';
import { i18n } from '../shared/i18n.js';
import { chartCard } from './charts.js';
import { drawComparisonCharts, drawPeriodCharts, pedestrianKmByType } from './evolution-charts.js';
import { formatChange, formatDay, formatKm, formatPercent, formatPoints } from './format.js';

const DAY_MS = 1000 * 60 * 60 * 24;
const DEFAULT_MONTHS = 6;
const YEAR_TOLERANCE_DAYS = 45;

const HEADLINES = [
  { labelKey: 'evolution.headline.sidewalks',     key: 'sidewalk_documented_pct', unit: '%', documentation: true },
  { labelKey: 'evolution.headline.tactilePaving', key: 'tactile_paving_pct',      unit: '%', documentation: true },
  { labelKey: 'evolution.headline.crossings',     key: 'crossing_tagged_pct',     unit: '%', documentation: true },
  { labelKey: 'evolution.headline.pedNetwork',    key: 'ped_km',                  unit: 'km' },
];

const OTHER_DELTAS = [
  { labelKey: 'evolution.deltas.footwaySidewalk',   key: 'footway_sidewalk',      unit: '' },
  { labelKey: 'evolution.deltas.crossingNodes',     key: 'crossing_nodes',        unit: '' },
  { labelKey: 'evolution.deltas.crossingWays',      key: 'footway_crossing',      unit: '' },
  { labelKey: 'evolution.deltas.sidewalksSeparate', key: 'sidewalk_separate_pct', unit: '%' },
];

function monthsBefore(iso, months) {
  const day = new Date(`${iso}T00:00:00Z`);
  day.setUTCMonth(day.getUTCMonth() - months);
  return day.toISOString().slice(0, 10);
}

function defaultStart(minDate, maxDate) {
  const start = monthsBefore(maxDate, DEFAULT_MONTHS);
  return start > minDate ? start : minDate;
}

const withUnit = (text, unit) => unit ? `${text} ${unit}` : text;
const showValue = (value, unit) => unit === '%' ? formatPercent(value) : withUnit(formatKm(value), unit);
const showDelta = (delta, unit) => unit === '%'
  ? i18n.t('evolution.deltas.points', { value: formatPoints(delta) })
  : withUnit(formatChange(delta), unit);

function deltaCard({ label, value, unit, documentation = false, changes }) {
  return html`
    <div class="delta">
      <div class="delta-label">${label}</div>
      <div class="delta-val">${showValue(value, unit)}</div>
      ${changes.map(({ textKey, delta, date }) => {
        const rounded = Math.round(delta * 10) / 10;
        return html`<div class="delta-sub${documentation && rounded > 0 ? ' up' : ''}">${i18n.t(textKey, { delta: showDelta(rounded, unit), date: formatDay(date) })}</div>`;
      })}
    </div>`;
}

function yearBefore(data, entry) {
  const target = Date.parse(monthsBefore(entry.date, 12));
  const days = d => Math.abs(Date.parse(d.date) - target) / DAY_MS;
  const nearest = data.reduce((best, d) => days(d) < days(best) ? d : best);
  return days(nearest) <= YEAR_TOLERANCE_DAYS ? nearest : null;
}

function deltaCards(items, last, references) {
  return items.filter(({ key }) => last[key] != null).map(({ labelKey, key, unit, documentation }) => deltaCard({
    label: i18n.t(labelKey),
    value: last[key],
    unit,
    documentation,
    changes: references
      .filter(({ from }) => from && from.date !== last.date && from[key] != null)
      .map(({ textKey, from }) => ({ textKey, delta: last[key] - from[key], date: from.date })),
  }));
}

function comparisonCards(lastSnapshot, dailyEntry) {
  return pedestrianKmByType(lastSnapshot, dailyEntry).map(({ label, before, after }) => deltaCard({
    label,
    value: after,
    unit: 'km',
    changes: [{ textKey: 'evolution.deltas.since', delta: after - before, date: lastSnapshot.date }],
  }));
}

const detailsSection = (title, body) => html`
  <details class="section">
    <summary class="section-title">${title}</summary>
    ${body}
  </details>`;

function introSection(data, dailyEntry) {
  const first = data[0];
  const last = data[data.length - 1];
  const years = Number(((new Date(last.date) - new Date(first.date)) / (DAY_MS * 365.25)).toFixed(1));
  return html`
    <div class="intro">
      ${i18n.t('evolution.intro', { snapshots: data.length, count: years })}
      ${i18n.t('evolution.scope')}
      <div class="meta">
        ${i18n.t('evolution.meta.range', { from: formatDay(first.date), to: formatDay(last.date) })}
        ${dailyEntry && `· ${i18n.t('evolution.meta.daily', { date: formatDay(dailyEntry.date) })}`}
        · ${i18n.t('evolution.meta.area')}
      </div>
    </div>`;
}

const headlineSection = () => html`
  <div class="section">
    <div class="section-title" id="deltas-title">${i18n.t('evolution.deltas.title')}</div>
    <div class="headline-grid" id="headline"></div>
  </div>`;

const periodSection = (minDate, maxDate) => html`
  <div class="section">
    <div class="section-title">${i18n.t('evolution.period.title')}</div>
    <div class="period-controls">
      <label>${i18n.t('evolution.period.from')} <input type="date" id="period-start" min="${minDate}" max="${maxDate}" value="${defaultStart(minDate, maxDate)}"></label>
      <label>${i18n.t('evolution.period.to')} <input type="date" id="period-end" min="${minDate}" max="${maxDate}" value="${maxDate}"></label>
      <button type="button" id="period-6m">${i18n.t('evolution.period.last6Months')}</button>
      <button type="button" id="period-reset">${i18n.t('evolution.period.full')}</button>
      <span class="period-info" id="period-info"></span>
      <div class="period-hint">
        ${i18n.t('evolution.period.hint')}
      </div>
    </div>
  </div>`;

const qualitySection = () => html`
  <div class="section">
    <div class="section-title">${i18n.t('evolution.quality.title')}</div>
    ${chartCard({ id: 'c-sw-pct', title: i18n.t('evolution.quality.swTitle'), subtitle: i18n.t('evolution.quality.swSubtitle') })}
    ${chartCard({ id: 'c-xing', title: i18n.t('evolution.quality.xingTitle'), subtitle: i18n.t('evolution.quality.xingSubtitle') })}
    ${chartCard({ id: 'c-acc', title: i18n.t('evolution.quality.accTitle'), subtitle: i18n.t('evolution.quality.accSubtitle') })}
  </div>`;

const networkSection = () => html`
  <div class="section">
    <div class="section-title">${i18n.t('evolution.network.title')}</div>
    ${chartCard({ id: 'c-ped-km', title: i18n.t('evolution.network.pedTitle'), subtitle: 'footway + pedestrian + path + living_street + steps + elevator' })}
  </div>
  ${detailsSection(i18n.t('evolution.network.moreTitle'), [
    chartCard({ id: 'c-all-km', title: i18n.t('evolution.network.allTitle'), subtitle: i18n.t('evolution.network.allSubtitle') }),
    chartCard({ id: 'c-hw-km', title: i18n.t('evolution.network.hwTitle'), subtitle: i18n.t('evolution.network.hwSubtitle') }),
  ])}`;

const comparisonSection = (lastSnapshot, dailyEntry) => detailsSection(i18n.t('evolution.compare.title'), [
  chartCard({
    id: 'c-compare-hw',
    title: i18n.t('evolution.compare.hwTitle'),
    subtitle: i18n.t('evolution.compare.hwSubtitle', { snapshot: formatDay(lastSnapshot.date), today: formatDay(dailyEntry.date) }),
  }),
  chartCard({ id: 'c-compare-fw', title: i18n.t('evolution.compare.fwTitle'), subtitle: i18n.t('evolution.compare.fwSubtitle') }),
  html`<div class="delta-grid" id="compare-deltas">${comparisonCards(lastSnapshot, dailyEntry)}</div>`,
]);

const crossingTagsSection = () => detailsSection(i18n.t('evolution.crossingTags.title'), [
  chartCard({ id: 'c-xing-tags', title: i18n.t('evolution.crossingTags.pctTitle'), subtitle: i18n.t('evolution.crossingTags.pctSubtitle'), withNote: true }),
  chartCard({ id: 'c-xing-values', title: '', subtitle: i18n.t('evolution.crossingTags.valuesSubtitle'), withNote: true }),
]);

const footwaysSection = () => detailsSection(
  i18n.t('evolution.footways.title'),
  chartCard({ id: 'c-fw-mix', title: i18n.t('evolution.footways.mixTitle'), subtitle: i18n.t('evolution.footways.mixSubtitle') }),
);

const sidewalksSection = () => detailsSection(i18n.t('evolution.sidewalks.title'), [
  chartCard({ id: 'c-sw-mix', title: i18n.t('evolution.sidewalks.mixTitle'), subtitle: i18n.t('evolution.sidewalks.mixSubtitle') }),
  chartCard({ id: 'c-sw-by-type', title: i18n.t('evolution.sidewalks.byTypeTitle'), subtitle: i18n.t('evolution.sidewalks.byTypeSubtitle'), withNote: true }),
]);

const otherDeltasSection = () => detailsSection(i18n.t('evolution.deltas.moreTitle'), html`<div class="delta-grid" id="deltas"></div>`);

function render(data) {
  const last = data[data.length - 1];
  const dailyEntry = last.type === 'daily' ? last : null;
  const lastSnapshot = data.filter(d => d.type !== 'daily').pop();
  const showComparison = Boolean(dailyEntry && lastSnapshot && dailyEntry.date !== lastSnapshot.date);

  document.getElementById('main').innerHTML = html`${[
    introSection(data, dailyEntry),
    headlineSection(),
    periodSection(data[0].date, last.date),
    qualitySection(),
    networkSection(),
    showComparison && comparisonSection(lastSnapshot, dailyEntry),
    crossingTagsSection(),
    footwaysSection(),
    sidewalksSection(),
    otherDeltasSection(),
  ]}`;

  requestAnimationFrame(() => {
    if (showComparison) drawComparisonCharts(lastSnapshot, dailyEntry);
    setupPeriodControls(data);
  });
}

function setupPeriodControls(data) {
  const startInput = document.getElementById('period-start');
  const endInput = document.getElementById('period-end');
  const minDate = data[0].date;
  const maxDate = data[data.length - 1].date;

  const show = (start, end) => {
    startInput.value = start;
    endInput.value = end;
    showPeriod(data, start, end);
  };
  const showInputs = () => {
    const [start, end] = [startInput.value || minDate, endInput.value || maxDate].sort();
    show(start, end);
  };

  startInput.addEventListener('change', showInputs);
  endInput.addEventListener('change', showInputs);
  document.getElementById('period-reset').addEventListener('click', () => show(minDate, maxDate));
  document.getElementById('period-6m').addEventListener('click', () => show(defaultStart(minDate, maxDate), maxDate));

  showInputs();
}

function showPeriod(data, start, end) {
  const inRange = data.filter(({ date }) => date >= start && date <= end);
  const period = inRange.length > 0 ? inRange : data.slice(-1);
  const isFullRange = start === data[0].date && end === data[data.length - 1].date;

  document.getElementById('period-info').textContent = isFullRange
    ? i18n.t('evolution.period.fullInfo', { count: period.length })
    : i18n.t('evolution.period.zoomInfo', { count: period.length });

  showDeltas(data, period[0], period[period.length - 1]);
  drawPeriodCharts(period, !isFullRange);
}

function showDeltas(data, first, last) {
  document.getElementById('deltas-title').textContent = first.date === last.date
    ? i18n.t('evolution.deltas.at', { date: formatDay(first.date) })
    : i18n.t('evolution.deltas.range', { from: formatDay(first.date), to: formatDay(last.date) });

  const period = { textKey: 'evolution.deltas.since', from: first };
  const year = { textKey: 'evolution.deltas.over12Months', from: yearBefore(data, last) };
  document.getElementById('headline').innerHTML = html`${deltaCards(HEADLINES, last, [period, year])}`;
  document.getElementById('deltas').innerHTML = html`${deltaCards(OTHER_DELTAS, last, [period])}`;
}

fetch(`${i18n.dataUrl('history.json')}?t=${Date.now()}`, { cache: 'no-store' })
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(data => {
    if (!Array.isArray(data) || data.length === 0) throw new Error(i18n.t('evolution.emptyHistory'));
    render(data.sort((a, b) => a.date.localeCompare(b.date)));
  })
  .catch(e => {
    document.getElementById('loading').textContent = i18n.t('common.error', { message: String(e.message || e) });
  });
