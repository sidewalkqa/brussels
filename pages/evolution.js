import { html } from '../shared/html.js';
import { i18n } from '../shared/i18n.js';
import { chartCard, chartPicker, detailsSection } from './charts.js';
import { COMPOSITION_VIEWS, DEFECT_VIEWS, NETWORK_VIEWS, drawComparisonCharts, drawPeriodCharts, listenToPickers, pedestrianKmByType } from './evolution-charts.js';
import { formatDay } from './format.js';
import { HEADLINES, deltaCard, deltaCards, loadHistory, loadStats } from './headline.js';

const DAY_MS = 1000 * 60 * 60 * 24;
const DEFAULT_MONTHS = 6;
const YEAR_TOLERANCE_DAYS = 45;

const OTHER_DELTAS = [
  { labelKey: 'evolution.deltas.footwaySidewalk',   key: 'footway_sidewalk',      unit: '' },
  { labelKey: 'evolution.deltas.crossingNodes',     key: 'crossing_nodes',        unit: '' },
  { labelKey: 'evolution.deltas.crossingWays',      key: 'footway_crossing',      unit: '' },
  { labelKey: 'evolution.deltas.kerbs',             key: 'kerb_nodes',            unit: '' },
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

function yearBefore(data, entry) {
  const target = Date.parse(monthsBefore(entry.date, 12));
  const days = d => Math.abs(Date.parse(d.date) - target) / DAY_MS;
  const nearest = data.reduce((best, d) => days(d) < days(best) ? d : best);
  return days(nearest) <= YEAR_TOLERANCE_DAYS ? nearest : null;
}

function comparisonCards(lastSnapshot, dailyEntry) {
  return pedestrianKmByType(lastSnapshot, dailyEntry).map(({ label, before, after }) => deltaCard({
    label,
    value: after,
    unit: 'km',
    changes: [{ textKey: 'evolution.deltas.since', delta: after - before, date: lastSnapshot.date }],
  }));
}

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
    ${chartCard({ id: 'c-kerb', title: i18n.t('evolution.quality.kerbTitle'), subtitle: i18n.t('evolution.quality.kerbSubtitle'), withNote: true })}
  </div>`;

const defectsSection = () => html`
  <div class="section">
    <div class="section-title">${i18n.t('evolution.defects.title')}</div>
    ${chartPicker({ id: 'c-defects', label: i18n.t('evolution.show'), views: DEFECT_VIEWS })}
  </div>`;

const networkSection = () => html`
  <div class="section">
    <div class="section-title">${i18n.t('evolution.network.title')}</div>
    ${chartPicker({ id: 'c-network', label: i18n.t('evolution.show'), views: NETWORK_VIEWS })}
  </div>`;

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

const compositionSection = () => detailsSection(
  i18n.t('evolution.composition.title'),
  chartPicker({ id: 'c-composition', label: i18n.t('evolution.show'), views: COMPOSITION_VIEWS }),
);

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
    defectsSection(),
    qualitySection(),
    networkSection(),
    showComparison && comparisonSection(lastSnapshot, dailyEntry),
    crossingTagsSection(),
    compositionSection(),
    otherDeltasSection(),
  ]}`;

  requestAnimationFrame(() => {
    if (showComparison) drawComparisonCharts(lastSnapshot, dailyEntry);
    listenToPickers();
    setupPeriodControls(data);
    showLinkedChart();
  });
}

function showLinkedChart() {
  const card = document.getElementById(location.hash.slice(1))?.closest('.chart-card');
  if (!card) return;
  const details = card.closest('details');
  if (details) details.open = true;
  card.scrollIntoView();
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

function withDefectsOfTheDay(data, stats) {
  const last = data[data.length - 1];
  return stats && last.type === 'daily' ? [...data.slice(0, -1), { ...last, defects: stats }] : data;
}

Promise.all([loadHistory(), loadStats().catch(() => null)])
  .then(([data, stats]) => {
    if (data.length === 0) throw new Error(i18n.t('evolution.emptyHistory'));
    render(withDefectsOfTheDay(data, stats));
  })
  .catch(e => {
    document.getElementById('loading').textContent = i18n.t('common.error', { message: String(e.message || e) });
  });
