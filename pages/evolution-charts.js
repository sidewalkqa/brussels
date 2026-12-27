import { i18n } from '../shared/i18n.js';
import { COLORS, CROSSING_STATUSES, categoryAxis, chartOptions, drawChart, drawDoughnut, replaceChartWithNote, restoreChart, valueAxis } from './charts.js';
import { formatDay, formatKm, formatNumber, formatPercent, formatShare, formatSnapshot } from './format.js';

Chart.defaults.elements.line.tension = 0.25;
Chart.defaults.elements.point.radius = 2.5;
Chart.defaults.elements.point.hoverRadius = 5;

const PED_TYPES = ['footway', 'pedestrian', 'path', 'living_street', 'steps', 'elevator', 'track', 'bridleway', 'platform', 'corridor'];

const HIGHWAY_LINES = [
  { label: 'footway',     color: COLORS.green },
  { label: 'cycleway',    color: COLORS.blue },
  { label: 'residential', color: COLORS.red },
  { label: 'secondary',   color: COLORS.orange },
  { label: 'tertiary',    color: COLORS.cyan },
  { label: 'primary',     color: COLORS.purple },
];

const ROAD_TYPE_GROUPS = [
  { labelKey: 'evolution.roadType.residential', highways: ['residential', 'unclassified'] },
  { labelKey: 'evolution.roadType.tertiary',    highways: ['tertiary', 'tertiary_link'] },
  { labelKey: 'evolution.roadType.secondary',   highways: ['secondary', 'secondary_link'] },
  { labelKey: 'evolution.roadType.primary',     highways: ['primary', 'primary_link'] },
];

const SIDEWALK_VALUES = {
  separate:    { label: 'separate',                                 color: COLORS.green },
  yes_or_both: { label: 'yes / both',                               color: COLORS.cyan },
  partial:     { label: i18n.t('layer.sidewalk.partial'),           color: COLORS.orange },
  no_explicit: { label: i18n.t('evolution.series.noExplicit'),      color: COLORS.purple },
  untagged:    { label: i18n.t('evolution.series.noTag'),           color: COLORS.untagged },
};

const indexed = { mode: 'index', intersect: false };

function pointStyles(data, color) {
  const points = (daily, snapshot) => data.map(({ type }) => type === 'daily' ? daily : snapshot);
  return {
    pointBackgroundColor: points(COLORS.orange, color),
    pointBorderColor: points(COLORS.orange, color),
    pointRadius: points(5, 2.5),
    pointHoverRadius: points(7, 5),
  };
}

function drawLines(id, { data, labels, zoomed }, lines, { unit, percent = false } = {}) {
  const format = percent ? formatPercent : value => unit ? `${formatKm(value)} ${unit}` : formatKm(value);
  drawChart(id, {
    type: 'line',
    data: {
      labels,
      datasets: lines.map(({ label, key, values, color, dash, fill = false }) => ({
        label,
        data: values || data.map(d => d[key] ?? 0),
        borderColor: color,
        backgroundColor: `${color}22`,
        borderDash: dash,
        fill,
        ...pointStyles(data, color),
      })),
    },
    options: chartOptions({
      legend: 'bottom',
      format,
      interaction: indexed,
      scales: {
        x: categoryAxis(),
        y: valueAxis(unit, { beginAtZero: !percent && !zoomed, max: percent ? 100 : undefined }),
      },
    }),
  });
}

function drawAreas(id, { data, labels }, areas) {
  drawChart(id, {
    type: 'line',
    data: {
      labels,
      datasets: areas.map(({ label, key, values, color, border = color }) => ({
        label,
        data: values || data.map(d => d[key] ?? 0),
        backgroundColor: color,
        borderColor: border,
        fill: true,
      })),
    },
    options: chartOptions({
      legend: 'bottom',
      interaction: indexed,
      scales: { x: categoryAxis({ stacked: true }), y: valueAxis(null, { stacked: true, beginAtZero: true }) },
    }),
  });
}

function drawPedestrianKm(view) {
  drawLines('c-ped-km', view, [
    { label: i18n.t('evolution.headline.pedNetwork'), key: 'ped_km', color: COLORS.green, fill: true },
  ], { unit: 'km' });
}

function drawAllKm(view) {
  drawLines('c-all-km', view, [
    { label: i18n.t('evolution.series.pedestrian'), key: 'ped_km',      color: COLORS.green },
    { label: i18n.t('evolution.series.roads'),      key: 'road_km',     color: COLORS.red },
    { label: i18n.t('evolution.series.cycleway'),   key: 'cycleway_km', color: COLORS.blue },
  ], { unit: 'km' });
}

function drawHighwayKm(view) {
  const lines = HIGHWAY_LINES.map(({ label, color }) => ({
    label,
    color,
    values: view.data.map(d => (d.km_by_highway || {})[label] ?? 0),
  }));
  drawLines('c-hw-km', view, lines, { unit: 'km' });
}

function drawDocumentation(view) {
  const notDocumented = view.data.map(d => d.sidewalk_documented_pct != null ? Math.max(0, 100 - d.sidewalk_documented_pct) : null);
  drawLines('c-sw-pct', view, [
    { label: i18n.t('evolution.series.documented'),    key: 'sidewalk_documented_pct', color: COLORS.cyan },
    { label: 'Sidewalk:both=separate',                 key: 'sidewalk_separate_pct',   color: COLORS.green },
    { label: i18n.t('evolution.series.notDocumented'), values: notDocumented,          color: COLORS.grayLine, dash: [4, 3] },
  ], { percent: true });
}

function drawCrossings(view) {
  drawLines('c-xing', view, [
    { label: i18n.t('evolution.series.crossingNodes'),       key: 'crossing_nodes',      color: COLORS.cyan },
    { label: i18n.t('evolution.series.crossingWays'),        key: 'footway_crossing',    color: COLORS.green },
    { label: i18n.t('evolution.series.continuousCrossings'), key: 'crossing_continuous', color: COLORS.purple },
  ]);
}

function drawAccessibility(view) {
  drawLines('c-acc', view, [
    { label: i18n.t('evolution.series.footwaySurface'),        key: 'footway_surface_pct',    color: COLORS.cyan },
    { label: i18n.t('evolution.series.footwaySmoothness'),     key: 'footway_smoothness_pct', color: COLORS.blue },
    { label: i18n.t('evolution.series.crossingTactilePaving'), key: 'tactile_paving_pct',     color: COLORS.green },
  ], { percent: true });
}

function drawCrossingTags(view) {
  const lines = [
    { label: i18n.t('layer.crossingStatus.complete'), key: 'crossing_complete_pct', color: COLORS.green },
    { label: 'crossing:markings=*',                   key: 'crossing_markings_pct', color: COLORS.purple },
    { label: 'crossing:signals=*',                    key: 'crossing_signals_pct',  color: COLORS.blue },
  ].map(line => ({ ...line, values: view.data.map(d => d[line.key] ?? null) }));
  if (view.data.every(d => d.crossing_complete_pct == null)) {
    replaceChartWithNote('c-xing-tags', i18n.t('evolution.crossingTags.noHistory'));
    return;
  }
  restoreChart('c-xing-tags');
  drawLines('c-xing-tags', view, lines, { percent: true });
}

function footwaySubtypes(entry) {
  const sidewalk = entry.footway_sidewalk || 0;
  const crossing = entry.footway_crossing || 0;
  const link = entry.footway_link || 0;
  const island = entry.footway_traffic_island || 0;
  const hasSplit = entry.footway_other != null && entry.footway_no_subtag != null;
  return {
    sidewalk,
    crossing,
    link,
    island,
    other: hasSplit ? entry.footway_other : 0,
    noTag: hasSplit ? entry.footway_no_subtag : Math.max(0, (entry.footway_ways || 0) - sidewalk - crossing - link - island),
  };
}

function drawFootwayMix(view) {
  const subtypes = view.data.map(footwaySubtypes);
  const values = subtype => subtypes.map(counts => counts[subtype]);
  drawAreas('c-fw-mix', view, [
    { label: 'footway=sidewalk',                         values: values('sidewalk'), color: COLORS.green },
    { label: 'footway=crossing',                         values: values('crossing'), color: COLORS.cyan },
    { label: 'footway=link',                             values: values('link'),     color: COLORS.purple },
    { label: 'footway=traffic_island',                   values: values('island'),   color: COLORS.orange },
    { label: i18n.t('evolution.series.otherRecognised'), values: values('other'),    color: COLORS.gray,   border: '#888' },
    { label: i18n.t('evolution.series.noTag'),           values: values('noTag'),    color: COLORS.absent, border: '#ccc' },
  ]);
}

function drawSidewalkMix(view) {
  const untagged = view.data.map(d => Math.max(0, (d.road_ways || 0)
    - (d.road_sidewalk_separate || 0)
    - (d.road_sidewalk_yes_or_both || 0)
    - (d.road_sidewalk_partial || 0)
    - (d.road_sidewalk_no_explicit || 0)));
  drawAreas('c-sw-mix', view, [
    { ...SIDEWALK_VALUES.separate,    key: 'road_sidewalk_separate' },
    { ...SIDEWALK_VALUES.yes_or_both, key: 'road_sidewalk_yes_or_both' },
    { ...SIDEWALK_VALUES.partial,     key: 'road_sidewalk_partial' },
    { ...SIDEWALK_VALUES.no_explicit, key: 'road_sidewalk_no_explicit' },
    { ...SIDEWALK_VALUES.untagged,    values: untagged, border: '#aaa' },
  ]);
}

function roadTypeShares(byType, { labelKey, highways }) {
  const sum = field => highways.reduce((total, highway) => total + ((byType[highway] || {})[field] || 0), 0);
  const total = sum('total');
  const pct = field => total > 0 ? Number((sum(field) / total * 100).toFixed(1)) : 0;
  const shares = { separate: pct('separate'), yes_or_both: pct('yes_or_both'), partial: pct('partial'), no_explicit: pct('no_explicit') };
  const tagged = shares.separate + shares.yes_or_both + shares.partial + shares.no_explicit;
  return { label: i18n.t(labelKey), total, ...shares, untagged: Math.max(0, Number((100 - tagged).toFixed(1))) };
}

function drawSidewalkByType(entry) {
  const byType = entry.road_sidewalk_by_type || {};
  if (Object.keys(byType).length === 0) {
    replaceChartWithNote('c-sw-by-type', i18n.t('evolution.sidewalks.noData', { date: formatDay(entry.date) }));
    return;
  }
  restoreChart('c-sw-by-type');
  const groups = ROAD_TYPE_GROUPS.map(group => roadTypeShares(byType, group));
  drawChart('c-sw-by-type', {
    type: 'bar',
    data: {
      labels: groups.map(({ label }) => label),
      datasets: Object.entries(SIDEWALK_VALUES).map(([value, { label, color }]) => ({
        label,
        data: groups.map(group => group[value]),
        backgroundColor: color,
        stack: 'sw',
      })),
    },
    options: chartOptions({
      legend: 'bottom',
      format: formatPercent,
      tooltipCallbacks: { afterBody: ([item]) => i18n.t('evolution.roadType.total', { count: groups[item.dataIndex].total }) },
      scales: { x: categoryAxis({ stacked: true }), y: valueAxis('%', { stacked: true, beginAtZero: true, max: 100 }) },
    }),
  });
}

function drawCrossingStatuses(entry) {
  const counts = entry.crossing_status || {};
  const slices = CROSSING_STATUSES.map(({ value, labelKey, color }) => ({ label: i18n.t(labelKey), value: counts[value], color }));
  const total = slices.reduce((sum, { value }) => sum + (value || 0), 0);
  document.getElementById('c-xing-values-title').textContent = i18n.t('evolution.crossingTags.valuesTitle', { date: formatDay(entry.date) });
  if (total === 0) {
    replaceChartWithNote('c-xing-values', i18n.t('evolution.crossingTags.noData', { date: formatDay(entry.date) }));
    return;
  }
  restoreChart('c-xing-values');
  drawDoughnut('c-xing-values', slices, count => formatShare(count, total));
}

export function drawPeriodCharts(data, zoomed) {
  const view = { data, labels: data.map(formatSnapshot), zoomed };
  drawPedestrianKm(view);
  drawAllKm(view);
  drawHighwayKm(view);
  drawDocumentation(view);
  drawCrossings(view);
  drawCrossingTags(view);
  drawAccessibility(view);
  drawFootwayMix(view);
  drawSidewalkMix(view);

  const last = data[data.length - 1];
  drawSidewalkByType(last);
  drawCrossingStatuses(last);
}

export function pedestrianKmByType(lastSnapshot, dailyEntry) {
  const before = lastSnapshot.km_by_highway || {};
  const after = dailyEntry.km_by_highway || {};
  return PED_TYPES
    .map(label => ({ label, before: before[label] || 0, after: after[label] || 0 }))
    .filter(row => row.before > 0 || row.after > 0)
    .sort((a, b) => (b.after + b.before) - (a.after + a.before));
}

function drawComparison(id, rows, { from, to, unit, format }) {
  const bars = (label, field, color) => ({ label, data: rows.map(row => row[field]), backgroundColor: color, borderRadius: 3 });
  drawChart(id, {
    type: 'bar',
    data: {
      labels: rows.map(({ label }) => label),
      datasets: [
        bars(i18n.t('evolution.compare.snapshotOf', { date: formatDay(from) }), 'before', COLORS.gray),
        bars(i18n.t('evolution.compare.today', { date: formatDay(to) }), 'after', COLORS.cyan),
      ],
    },
    options: chartOptions({
      legend: 'bottom',
      format: value => `${format(value)} ${unit}`,
      scales: { x: categoryAxis(), y: valueAxis(unit, { beginAtZero: true }) },
    }),
  });
}

export function drawComparisonCharts(lastSnapshot, dailyEntry) {
  const dates = { from: lastSnapshot.date, to: dailyEntry.date };
  drawComparison('c-compare-hw', pedestrianKmByType(lastSnapshot, dailyEntry), { ...dates, unit: 'km', format: formatKm });

  const before = footwaySubtypes(lastSnapshot);
  const after = footwaySubtypes(dailyEntry);
  const footways = [
    ['sidewalk', 'sidewalk'],
    ['crossing', 'crossing'],
    ['link', 'link'],
    ['island', 'traffic_island'],
    ['other', i18n.t('evolution.series.other')],
    ['noTag', i18n.t('evolution.series.noTag')],
  ].map(([subtype, label]) => ({ label, before: before[subtype], after: after[subtype] }));
  drawComparison('c-compare-fw', footways, { ...dates, unit: 'ways', format: formatNumber });
}
