import { i18n } from '../shared/i18n.js';
import { targetColor } from '../map/quality-layers.js';
import { COLORS, CROSSING_STATUSES, PED_TYPES, categoryAxis, chartOptions, drawChart, drawDoughnut, valueAxis } from './charts.js';
import { formatKm, formatNumber, formatShare } from './format.js';
import { crossingCounts } from './stats-data.js';

const CATEGORIES = {
  pedestrian:        { labelKey: 'stats.infra.pedestrian',      color: COLORS.green },
  road:              { labelKey: 'stats.infra.road',            color: COLORS.red },
  cycleway_foot_yes: { labelKey: 'stats.infra.cyclewayFootYes', color: COLORS.blue },
  cycleway_no_foot:  { labelKey: 'stats.infra.cyclewayNoFoot',  color: COLORS.purple },
};

const SIDEWALK_STATUSES = [
  { value: 'separate',   label: 'separate',                            color: COLORS.green },
  { value: 'yes',        label: 'yes',                                 color: COLORS.cyan },
  { value: 'documented', label: i18n.t('stats.sidewalk.documented'),   color: COLORS.green },
  { value: 'partial',    label: i18n.t('stats.sidewalk.partial'),      color: COLORS.orange },
  { value: 'unknown',    label: i18n.t('stats.sidewalk.unknown'),      color: '#aaa' },
];

const HIGHWAY_BARS = 12;

const TAG_VALUE_COLORS = [COLORS.cyan, COLORS.purple, COLORS.orange, COLORS.blue];
const OTHER_VALUE = { value: 'other', label: i18n.t('stats.crossingTags.other'), color: COLORS.gray };
const tagValues = (values, absentLabel = i18n.t('stats.crossingTags.absent')) => [
  ...values.map((value, i) => ({ value, label: value, color: TAG_VALUE_COLORS[i] })),
  OTHER_VALUE,
  { value: 'absent', label: absentLabel, color: COLORS.absent },
];

export const CROSSING_TAG_CHARTS = [
  {
    id: 'c-xing-status',
    title: i18n.t('stats.crossingTags.statusChart'),
    counts: ct => ct.status,
    slices: CROSSING_STATUSES.map(({ value, labelKey, color }) => ({ value, label: i18n.t(labelKey), color })),
  },
  {
    id: 'c-xing-markings',
    title: i18n.t('stats.crossingTags.chart', { tag: 'crossing:markings=*' }),
    counts: ct => ct.markings,
    slices: tagValues(['zebra', 'no', 'yes']),
  },
  {
    id: 'c-xing-signals',
    title: i18n.t('stats.crossingTags.chart', { tag: 'crossing:signals=*' }),
    counts: ct => ct.signals,
    slices: tagValues(['yes', 'no']),
  },
  {
    id: 'c-xing-crossing',
    title: i18n.t('stats.crossingTags.legacyChart'),
    counts: ct => ct.crossing,
    slices: tagValues(['uncontrolled', 'traffic_signals', 'unmarked', 'marked'], i18n.t('stats.crossingTags.noLegacyTag')),
  },
];

function drawBars(id, bars, unit, options) {
  drawChart(id, {
    type: 'bar',
    data: {
      labels: bars.map(({ label }) => label),
      datasets: [{
        data: bars.map(({ value }) => value || 0),
        backgroundColor: bars.map(({ color }) => color),
        borderRadius: 3,
        borderSkipped: false,
      }],
    },
    options: chartOptions({ scales: { x: categoryAxis(), y: valueAxis(unit) }, ...options }),
  });
}

function drawCrossings(s) {
  const mc = s.missing_crossings || {};
  if (mc.crossing_nodes_found == null) return;
  drawDoughnut('c-mc', [
    { label: i18n.t('stats.crossings.ok'),         value: crossingCounts(s).tagged,      color: COLORS.green },
    { label: i18n.t('stats.crossings.missingWay'), value: mc.missing_crossing_way,       color: targetColor('missing-crossings:missing_way') },
    { label: i18n.t('stats.crossings.missingTag'), value: mc.missing_crossing_tag,       color: targetColor('missing-crossings:missing_tag') },
    { label: i18n.t('stats.crossings.wrongTag'),   value: mc.wrong_crossing_tag,         color: targetColor('missing-crossings:wrong_tag') },
    { label: i18n.t('stats.crossings.noSidewalk'), value: mc.sidewalk_missing_or_skewed, color: COLORS.untagged },
  ], formatNumber);
}

function drawCrossingTags(s) {
  const ct = s.crossing_tags || {};
  if (ct.nodes == null) return;
  for (const { id, counts, slices } of CROSSING_TAG_CHARTS) {
    const byValue = counts(ct) || {};
    drawDoughnut(
      id,
      slices.map(({ value, label, color }) => ({ label, color, value: byValue[value] })),
      count => formatShare(count, ct.nodes),
    );
  }
}

function drawCategories(s) {
  const net = s.network || {};
  const catD = net.km_by_category || {};
  const slices = Object.entries(catD).map(([category, km]) => {
    const known = CATEGORIES[category];
    return { label: known ? i18n.t(known.labelKey) : category, value: km, color: known ? known.color : COLORS.gray };
  });
  if (slices.length > 0) drawDoughnut('c-cat', slices, km => `${formatKm(km)} km`);
}

function highwayColor(highway) {
  if (PED_TYPES.includes(highway)) return COLORS.green;
  return highway === 'cycleway' ? COLORS.blue : COLORS.red;
}

function drawHighways(s) {
  const net = s.network || {};
  const hwD = net.km_by_highway || {};
  const bars = Object.entries(hwD).slice(0, HIGHWAY_BARS)
    .map(([highway, km]) => ({ label: highway, value: km, color: highwayColor(highway) }));
  if (bars.length > 0) drawBars('c-hw', bars, 'km', {
    indexAxis: 'y',
    scales: { x: valueAxis('km'), y: categoryAxis({ ticks: { autoSkip: false } }) },
  });
}

function drawSidewalkTags(s) {
  const swRoad = s.sidewalk_roads || {};
  const byStatus = swRoad.by_status || {};
  const kmByStatus = swRoad.km_by_status || {};
  const bars = values => SIDEWALK_STATUSES.map(({ value, label, color }) => ({ label, color, value: values[value] }));
  drawBars('c-sw-n', bars(byStatus), i18n.t('stats.sidewalkTags.segmentsAxis'));
  drawBars('c-sw-km', bars(kmByStatus), 'km');
}

function drawGaps(s) {
  const gaps = s.sidewalk_gaps || {};
  if (gaps.both_sides == null) return;
  drawDoughnut('c-gap', [
    { label: i18n.t('stats.spatial.bothSides'), value: gaps.both_sides,   color: COLORS.green },
    { label: i18n.t('stats.spatial.oneSide'),   value: gaps.one_side_gap, color: COLORS.orange },
    { label: i18n.t('stats.spatial.noSide'),    value: gaps.neither_side, color: COLORS.red },
  ], formatNumber);
}

function drawFootwayFilter(s) {
  const gaps = s.sidewalk_gaps || {};
  const fwF = gaps.footway_filter || {};
  if (fwF.kept == null) return;
  drawDoughnut('c-fw-filter', [
    { label: 'sidewalk',        value: fwF.kept_sidewalk,       color: COLORS.green },
    { label: 'link',            value: fwF.kept_link,           color: COLORS.purple },
    { label: 'crossing',        value: fwF.kept_crossing,       color: COLORS.cyan },
    { label: 'traffic_island',  value: fwF.kept_traffic_island, color: COLORS.orange },
    { label: 'pedestrian',      value: fwF.kept_pedestrian,     color: COLORS.blue },
    { label: 'cycleway (foot)', value: fwF.kept_cycleway_foot,  color: COLORS.yellow },
  ], formatNumber);
}

export function drawStatsCharts(s) {
  drawCrossings(s);
  drawCrossingTags(s);
  drawCategories(s);
  drawHighways(s);
  drawSidewalkTags(s);
  drawGaps(s);
  drawFootwayFilter(s);
}
