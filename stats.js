import { DEFECT_GROUPS, targetColor } from "./map/quality-layers.js";

const i18n = I18N.fromDocument();
Chart.defaults.color = '#6b7077';
Chart.defaults.borderColor = '#d4d6d9';
Chart.defaults.font.family = "system-ui, sans-serif";
Chart.defaults.font.size = 11;
Chart.defaults.plugins.legend.labels.usePointStyle = true;
Chart.defaults.plugins.legend.labels.pointStyleWidth = 8;
Chart.defaults.plugins.legend.labels.padding = 12;

const C = {
  green: '#2d8a4e', red: '#c0392b', orange: '#c27d2a',
  yellow: '#eab308', blue: '#2563eb', purple: '#6c3bbd',
  cyan: '#0e7490', gray: '#999',
};
const INFRA_C = { pedestrian: C.green, road: C.red, cycleway_foot_yes: C.blue, cycleway_no_foot: C.purple };
const INFRA_L = {
  pedestrian: i18n.t('stats.infra.pedestrian'),
  road: i18n.t('stats.infra.road'),
  cycleway_foot_yes: i18n.t('stats.infra.cyclewayFootYes'),
  cycleway_no_foot: i18n.t('stats.infra.cyclewayNoFoot'),
};
const SW_C = { separate: C.green, yes: C.cyan, documented: C.green, partial: C.orange, unknown: '#aaa' };
const SW_L = {
  separate: 'separate',
  yes: 'yes',
  documented: i18n.t('stats.sidewalk.documented'),
  partial: i18n.t('stats.sidewalk.partial'),
  unknown: i18n.t('stats.sidewalk.unknown'),
};

const XING_PALETTE = [C.cyan, C.purple, C.orange, C.blue];
const xingColor = (values, k) => k === 'other' ? C.gray : k === 'absent' ? '#ddd' : XING_PALETTE[values.indexOf(k) % XING_PALETTE.length];
const xingValueLabel = k => k === 'other' ? i18n.t('stats.crossingTags.other') : k === 'absent' ? i18n.t('stats.crossingTags.absent') : k;
const XING_STATUS_C = { complete: C.green, legacy: C.purple, partial: C.orange, missing: '#ddd' };
const XING_STATUS_L = {
  complete: i18n.t('stats.crossingTags.status.complete'),
  legacy: i18n.t('stats.crossingTags.status.legacy'),
  partial: i18n.t('stats.crossingTags.status.partial'),
  missing: i18n.t('stats.crossingTags.status.missing'),
};
const XING_CHARTS = [
  { key: 'status', title: () => i18n.t('stats.crossingTags.statusChart'), values: ['complete', 'legacy', 'partial', 'missing'],
    label: k => XING_STATUS_L[k], color: (_, k) => XING_STATUS_C[k] },
  { key: 'markings', title: () => i18n.t('stats.crossingTags.chart', { tag: 'crossing:markings=*' }), values: ['zebra', 'no', 'yes', 'other', 'absent'],
    label: xingValueLabel, color: xingColor },
  { key: 'signals', title: () => i18n.t('stats.crossingTags.chart', { tag: 'crossing:signals=*' }), values: ['yes', 'no', 'other', 'absent'],
    label: xingValueLabel, color: xingColor },
  { key: 'crossing', title: () => i18n.t('stats.crossingTags.legacyChart'), values: ['uncontrolled', 'traffic_signals', 'unmarked', 'marked', 'other', 'absent'],
    label: k => k === 'absent' ? i18n.t('stats.crossingTags.noLegacyTag') : xingValueLabel(k), color: xingColor },
];

const ONE_DECIMAL = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
const TWO_DECIMALS = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
const fmt = v => v != null ? i18n.number(v) : '—';
const fkm = v => v != null ? i18n.number(v, { maximumFractionDigits: 1 }) : '—';
const fpct = v => v != null ? i18n.percent(v, ONE_DECIMAL) : '—';
const fdec = (v, options) => v != null ? i18n.number(v, options) : '—';


const tooltip = (label, value) => i18n.t('common.chart.tooltip', { label, value });

fetch(i18n.dataUrl('state.txt')).then(r => r.text()).then(txt => {
  const m = txt.match(/build_timestamp=(.+)/);
  if (m) {
    document.getElementById('build-date').textContent =
      i18n.t('header.buildDate', { date: i18n.date(m[1].trim(), { dateStyle: 'short', timeStyle: 'short' }) });
  }
}).catch(() => {});

fetch(i18n.dataUrl('stats.json'))
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(render)
  .catch(e => { document.getElementById('loading').textContent = i18n.t('common.error', { message: String(e) }); });


function computeCompleteness(s) {
  const swRoad = s.sidewalk_roads || {};
  const doc    = swRoad.documentation || {};
  const gaps   = s.sidewalk_gaps || {};
  const mc     = s.missing_crossings || {};

  const sidewalkSepPct = clamp((swRoad.separate_all_sides || {}).pct || 0, 0, 100);

  const nNodes = mc.crossing_nodes_found || 0;
  const nMissingWay = mc.missing_crossing_way || 0;
  const crossingConnPct = nNodes > 0
    ? clamp((1 - nMissingWay / nNodes) * 100, 0, 100)
    : 100;

  const nMissingTag = mc.missing_crossing_tag || 0;
  const nWrongTag = mc.wrong_crossing_tag || 0;
  const crossingTagPct = nNodes > 0
    ? clamp((1 - (nMissingWay + nMissingTag + nWrongTag) / nNodes) * 100, 0, 100)
    : 100;

  const bothKm = gaps.both_length_km || 0;
  const gapKm  = gaps.gap_length_km || 0;
  const continuityPct = (bothKm + gapKm) > 0
    ? clamp(bothKm / (bothKm + gapKm) * 100, 0, 100)
    : 0;

  const subs = [
    { labelKey: 'stats.indicator.sidewalkTags.label',       hintKey: 'stats.indicator.sidewalkTags.hint',       pct: doc.documented_pct },
    { labelKey: 'stats.indicator.sidewalkSeparate.label',   hintKey: 'stats.indicator.sidewalkSeparate.hint',   pct: sidewalkSepPct },
    { labelKey: 'stats.indicator.crossingsConnected.label', hintKey: 'stats.indicator.crossingsConnected.hint', pct: crossingConnPct },
    { labelKey: 'stats.indicator.crossingsTagged.label',    hintKey: 'stats.indicator.crossingsTagged.hint',    pct: crossingTagPct },
    { labelKey: 'stats.indicator.continuity.label',         hintKey: 'stats.indicator.continuity.hint',         pct: continuityPct },
  ].filter(sub => sub.pct != null);
  const global = subs.reduce((sum, sub) => sum + sub.pct, 0) / subs.length;

  return { global: Math.round(global * 10) / 10, subs };
}

function defectCounts(s) {
  const mc = s.missing_crossings || {};
  const fc = s.footway_connectivity_candidates || {};
  const gaps = s.sidewalk_gaps || {};
  const tp = s.tactile_paving_issues || {};
  const graph = s.graph || {};
  const islands = graph.components || {};
  return {
    'missing-crossings:missing_way': mc.missing_crossing_way,
    'missing-crossings:missing_tag': mc.missing_crossing_tag,
    'missing-crossings:wrong_tag': mc.wrong_crossing_tag,
    'footway-crossing-candidates': fc.flagged,
    'kerb-issues:kerb_missing': tp.kerb_missing_points,
    'kerb-issues:kerb_untagged': tp.kerb_untagged_points,
    'tactile-paving-issues': tp.flagged,
    'graph-islands:unjoined': islands.islands_unjoined,
    'graph-islands:isolated': islands.islands_isolated,
    'graph-islands:level': islands.level_discontinuities,
    'sidewalk-gaps': gaps.one_side_gap,
  };
}

function defectRow({ target, labelKey, hintKey }, count, hintValues) {
  const content = html`
    <span class="defect-dot" style="background:${targetColor(target)}"></span>
    <span class="defect-text"><span class="defect-label">${i18n.t(labelKey)}</span><span class="defect-hint">${i18n.t(hintKey, hintValues)}</span></span>
    <span class="defect-count">${fmt(count)}</span>`;
  // Un compte à 0 reste affiché sans lien : rien à voir sur la carte. Un compte absent (null) est retiré par defectsSection.
  if (!(count > 0)) return html`<li><div class="defect" data-target="${target}">${content}</div></li>`;
  return html`<li><a class="defect" data-target="${target}" href="./?layer=${target}" title="${i18n.t('stats.defects.show')}">${content}<span class="defect-go" aria-hidden="true">→</span></a></li>`;
}

function defectsSection(s) {
  const gaps = s.sidewalk_gaps || {};
  const counts = defectCounts(s);
  const hintValues = { km: fkm(gaps.gap_length_km) };
  const groups = DEFECT_GROUPS
    .map(({ titleKey, defects }) => ({ titleKey, defects: defects.filter(({ target }) => counts[target] != null) }))
    .filter(({ defects }) => defects.length > 0);
  return groups.length > 0 && html`
    <div class="section" id="defects">
      <div class="section-title">${i18n.t('stats.defects.title')}</div>
      <div class="section-intro">${i18n.t('stats.defects.intro')}</div>
      <div class="defects">
        ${groups.map(({ titleKey, defects }) => html`
        <div class="defect-group">
          <h3>${i18n.t(titleKey)}</h3>
          <ul>${defects.map(defect => defectRow(defect, counts[defect.target], hintValues))}</ul>
        </div>`)}
      </div>
    </div>`;
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

function barClass(pct) {
  if (pct >= 75) return 'good';
  if (pct >= 50) return '';
  if (pct >= 25) return 'warn';
  return 'bad';
}


function completenessSection(s) {
  const comp = computeCompleteness(s);
  const r = 60, circ = 2 * Math.PI * r;
  const filled = (comp.global / 100) * circ;
  return html`
    <div class="section">
      <div class="section-title">${i18n.t('stats.completeness.title')}</div>
      <div class="section-intro">${i18n.t('stats.completeness.intro')}</div>
      <div class="completeness">
        <div class="gauge">
          <svg viewBox="0 0 140 140">
            <circle class="gauge-bg" cx="70" cy="70" r="${r}"></circle>
            <circle class="gauge-fg" cx="70" cy="70" r="${r}"
                    stroke-dasharray="${filled} ${circ}"></circle>
          </svg>
          <div class="gauge-num">
            <div class="v">${fdec(comp.global, ONE_DECIMAL)}</div>
            <div class="u">${i18n.t('stats.completeness.outOf100')}</div>
          </div>
        </div>
        <div class="sub-scores">
          ${comp.subs.map(sub => html`
          <div class="sub-score">
            <div class="row-top">
              <span class="label">${i18n.t(sub.labelKey)} <span style="color:#aaa;font-weight:400">${i18n.t(sub.hintKey)}</span></span>
              <span class="v">${fpct(sub.pct)}</span>
            </div>
            <div class="bar"><div class="bar-fill ${barClass(sub.pct)}" style="width:${sub.pct}%"></div></div>
          </div>`)}
        </div>
      </div>
    </div>`;
}

function crossingsSection(s) {
  const mc = s.missing_crossings || {};
  if (mc.crossing_nodes_found == null) return null;
  const total = mc.crossing_nodes_found;
  const taggedOk = total - (mc.missing_crossing_way || 0) - (mc.missing_crossing_tag || 0) - (mc.wrong_crossing_tag || 0);
  return html`
    <div class="section">
      <div class="section-title">${i18n.t('stats.crossings.title')}</div>
      <div class="section-intro">${i18n.t('stats.crossings.intro')}</div>
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossings.nodes')}</div>
          <div class="kpi-val">${fmt(total)}</div>
          <div class="kpi-sub">${i18n.t('stats.crossings.nodesSub')}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossings.ok')}</div>
          <div class="kpi-val">${fmt(taggedOk)}</div>
          <div class="kpi-sub">${fpct(total > 0 ? taggedOk / total * 100 : 0)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossings.missingWay')}</div>
          <div class="kpi-val" style="color:${targetColor('missing-crossings:missing_way')}">${fmt(mc.missing_crossing_way || 0)}</div>
          <div class="kpi-sub">${i18n.t('stats.crossings.missingWaySub')}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossings.missingTag')}</div>
          <div class="kpi-val" style="color:${targetColor('missing-crossings:missing_tag')}">${fmt(mc.missing_crossing_tag || 0)}</div>
          <div class="kpi-sub">${i18n.t('stats.crossings.missingTagSub')}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossings.wrongTag')}</div>
          <div class="kpi-val" style="color:${targetColor('missing-crossings:wrong_tag')}">${fmt(mc.wrong_crossing_tag || 0)}</div>
          <div class="kpi-sub">${i18n.t('stats.crossings.wrongTagSub')}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossings.continuous')}</div>
          <div class="kpi-val">${fmt(mc.crossing_continuous || 0)}</div>
          <div class="kpi-sub">crossing:continuous=yes</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossings.excluded')}</div>
          <div class="kpi-val"><span class="small">${fmt(mc.on_excluded_way || 0)}</span></div>
          <div class="kpi-sub">service / cycleway / track</div>
        </div>
      </div>
      <div class="charts">
        <div class="chart-card">
          <h3>${i18n.t('stats.crossings.chart')}</h3>
          <div class="chart-wrap"><canvas id="c-mc"></canvas></div>
        </div>
      </div>
    </div>`;
}

function crossingTagsSection(s) {
  const ct = s.crossing_tags || {};
  if (ct.nodes == null) return null;
  const ctStatus = ct.status || {};
  return html`
    <div class="section">
      <div class="section-title">${i18n.t('stats.crossingTags.title')}</div>
      <div class="section-intro">${i18n.t('stats.crossingTags.intro')}</div>
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossingTags.nodes')}</div>
          <div class="kpi-val">${fmt(ct.nodes)}</div>
          <div class="kpi-sub">highway=crossing</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossingTags.complete')}</div>
          <div class="kpi-val">${fpct(ct.complete_pct)}</div>
          <div class="kpi-sub">${i18n.t('stats.crossingTags.ofNodes', { tagged: fmt(ctStatus.complete), total: fmt(ct.nodes) })}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossingTags.withTag', { tag: 'crossing:markings=*' })}</div>
          <div class="kpi-val">${fpct(ct.with_markings_pct)}</div>
          <div class="kpi-sub">${i18n.t('stats.crossingTags.ofNodes', { tagged: fmt(ct.with_markings), total: fmt(ct.nodes) })}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossingTags.withTag', { tag: 'crossing:signals=*' })}</div>
          <div class="kpi-val">${fpct(ct.with_signals_pct)}</div>
          <div class="kpi-sub">${i18n.t('stats.crossingTags.ofNodes', { tagged: fmt(ct.with_signals), total: fmt(ct.nodes) })}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.crossingTags.toComplete')}</div>
          <div class="kpi-val">${fmt((ctStatus.legacy || 0) + (ctStatus.partial || 0) + (ctStatus.missing || 0))}</div>
          <div class="kpi-sub">${i18n.t('stats.crossingTags.toCompleteSub')}</div>
        </div>
      </div>
      <div class="charts">
        ${XING_CHARTS.map(t => html`
        <div class="chart-card">
          <h3>${t.title()}</h3>
          <div class="chart-wrap"><canvas id="c-xing-${t.key}"></canvas></div>
        </div>`)}
      </div>
    </div>`;
}

function networkSection(s) {
  const net = s.network || {};
  const graph = s.graph || {};
  const catD = net.km_by_category || {};
  return html`
    <div class="section">
      <div class="section-title">${i18n.t('stats.network.title')}</div>
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.network.totalLength')}</div>
          <div class="kpi-val">${fkm(net.total_km)} <span class="kpi-unit">km</span></div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.network.nodes')}</div>
          <div class="kpi-val">${fmt(graph.nodes)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.network.edges')}</div>
          <div class="kpi-val">${fmt(graph.edges)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.network.pedestrian')}</div>
          <div class="kpi-val">${fkm(catD.pedestrian)} <span class="kpi-unit">km</span></div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.network.roads')}</div>
          <div class="kpi-val">${fkm(catD.road)} <span class="kpi-unit">km</span></div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.network.cycleways')}</div>
          <div class="kpi-val">${fkm((catD.cycleway_foot_yes || 0) + (catD.cycleway_no_foot || 0))} <span class="kpi-unit">km</span></div>
          <div class="kpi-sub">${i18n.t('stats.network.cyclewaysSub', { footYes: fkm(catD.cycleway_foot_yes), noFoot: fkm(catD.cycleway_no_foot) })}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.network.density')}</div>
          <div class="kpi-val">${catD.road > 0 ? fdec(catD.pedestrian / catD.road, TWO_DECIMALS) : '—'}</div>
          <div class="kpi-sub">${i18n.t('stats.network.densitySub')}</div>
        </div>
      </div>
      <div class="charts">
        <div class="chart-card">
          <h3>${i18n.t('stats.network.chartCategory')}</h3>
          <div class="chart-wrap"><canvas id="c-cat"></canvas></div>
        </div>
        <div class="chart-card">
          <h3>${i18n.t('stats.network.chartHighway')}</h3>
          <div class="chart-wrap"><canvas id="c-hw"></canvas></div>
        </div>
      </div>
    </div>`;
}

function sidewalkTagsSection(s) {
  const swRoad = s.sidewalk_roads || {};
  const doc = swRoad.documentation || {};
  return html`
    <div class="section">
      <div class="section-title">${i18n.t('stats.sidewalkTags.title')}</div>
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.sidewalkTags.segments')}</div>
          <div class="kpi-val">${fmt(doc.total)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.sidewalkTags.documented')}</div>
          <div class="kpi-val">${fpct(doc.documented_pct)}</div>
          <div class="kpi-sub">${i18n.t('stats.sidewalkTags.documentedSub')}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.sidewalkTags.partial')}</div>
          <div class="kpi-val">${fpct(doc.partial_pct)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.sidewalkTags.untagged')}</div>
          <div class="kpi-val">${fpct(doc.untagged_pct)}</div>
        </div>
      </div>
      <div class="charts">
        <div class="chart-card">
          <h3>${i18n.t('stats.sidewalkTags.chartCount')}</h3>
          <div class="chart-wrap"><canvas id="c-sw-n"></canvas></div>
        </div>
        <div class="chart-card">
          <h3>${i18n.t('stats.sidewalkTags.chartKm')}</h3>
          <div class="chart-wrap"><canvas id="c-sw-km"></canvas></div>
        </div>
      </div>
    </div>`;
}

function spatialSection(s) {
  const gaps = s.sidewalk_gaps || {};
  return html`
    <div class="section">
      <div class="section-title">${i18n.t('stats.spatial.title')}</div>
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.spatial.analysed')}</div>
          <div class="kpi-val">${fmt(gaps.roads_analysed)}</div>
          <div class="kpi-sub">${i18n.t('stats.spatial.excluded', { count: gaps.skipped_no_sidewalk ?? 0 })}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.spatial.bothSides')}</div>
          <div class="kpi-val">${fmt(gaps.both_sides)}</div>
          <div class="kpi-sub">${fkm(gaps.both_length_km)} km</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.spatial.oneSide')}</div>
          <div class="kpi-val">${fmt(gaps.one_side_gap)}</div>
          <div class="kpi-sub">${fkm(gaps.gap_length_km)} km</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.spatial.noSide')}</div>
          <div class="kpi-val">${fmt(gaps.neither_side)}</div>
          <div class="kpi-sub">${fkm(gaps.neither_length_km)} km</div>
        </div>
      </div>
      <div class="charts">
        <div class="chart-card">
          <h3>${i18n.t('stats.spatial.chartResult')}</h3>
          <div class="chart-wrap"><canvas id="c-gap"></canvas></div>
        </div>
        <div class="chart-card">
          <h3>${i18n.t('stats.spatial.chartFootways')}</h3>
          <div class="chart-wrap"><canvas id="c-fw-filter"></canvas></div>
        </div>
      </div>
    </div>`;
}

function simulationSection(s) {
  const routing = s.routing || {};
  const od = s.od_sampling || {};
  return html`
    <div class="section">
      <div class="section-title">${i18n.t('stats.simulation.title')}</div>
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.simulation.trips')}</div>
          <div class="kpi-val">${fmt(routing.routed_trips)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.simulation.avgDistance')}</div>
          <div class="kpi-val">${routing.avg_distance_m != null ? fdec(routing.avg_distance_m / 1000, TWO_DECIMALS) : '—'} <span class="kpi-unit">km</span></div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.simulation.odPoints')}</div>
          <div class="kpi-val">${fmt(od.od_points)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${i18n.t('stats.simulation.computeTime')}</div>
          <div class="kpi-val">${routing.routing_time_s != null ? fdec(routing.routing_time_s, ONE_DECIMAL) : '—'} <span class="kpi-unit">s</span></div>
        </div>
      </div>
    </div>`;
}

function render(s) {
  document.getElementById('main').innerHTML = html`${[
    defectsSection(s),
    completenessSection(s),
    crossingsSection(s),
    crossingTagsSection(s),
    networkSection(s),
    sidewalkTagsSection(s),
    spatialSection(s),
    simulationSection(s),
  ]}`;
  requestAnimationFrame(() => renderCharts(s));
}

function renderCharts(s) {
  const net = s.network || {};
  const swRoad = s.sidewalk_roads || {};
  const gaps = s.sidewalk_gaps || {};
  const mc = s.missing_crossings || {};

  const dOpts = {
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { position: 'right' } },
  };
  const bOpts = u => ({
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { display: false } },
      y: { grid: { color: '#eee' }, title: { display: true, text: u, font: { size: 10 } } },
    },
  });

  if (mc.crossing_nodes_found != null) {
    const total = mc.crossing_nodes_found || 0;
    const tagOk = total - (mc.missing_crossing_way || 0) - (mc.missing_crossing_tag || 0) - (mc.wrong_crossing_tag || 0);
    const ctx = document.getElementById('c-mc');
    if (ctx) {
      new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: [i18n.t('stats.crossings.ok'), i18n.t('stats.crossings.missingWay'), i18n.t('stats.crossings.missingTag'), i18n.t('stats.crossings.wrongTag')],
          datasets: [{
            data: [tagOk, mc.missing_crossing_way || 0, mc.missing_crossing_tag || 0, mc.wrong_crossing_tag || 0],
            backgroundColor: [C.green, ...['missing_way', 'missing_tag', 'wrong_tag'].map(type => targetColor(`missing-crossings:${type}`))],
            borderWidth: 0,
          }],
        },
        options: { ...dOpts, plugins: { ...dOpts.plugins, tooltip: { callbacks: { label: c => tooltip(c.label, fmt(c.raw)) } } } },
      });
    }
  }

  const ct = s.crossing_tags || {};
  if (ct.nodes != null) {
    const ctStatus = ct.status || {};
    const ctCrossing = ct.crossing || {};
    const ctMarkings = ct.markings || {};
    const ctSignals = ct.signals || {};
    const byKey = { status: ctStatus, crossing: ctCrossing, markings: ctMarkings, signals: ctSignals };
    for (const t of XING_CHARTS) {
      const ctx = document.getElementById(`c-xing-${t.key}`);
      if (!ctx) continue;
      const counts = byKey[t.key];
      new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: t.values.map(t.label),
          datasets: [{
            data: t.values.map(k => counts[k] || 0),
            backgroundColor: t.values.map(k => t.color(t.values, k)),
            borderWidth: 0,
          }],
        },
        options: { ...dOpts, plugins: { ...dOpts.plugins, tooltip: { callbacks: { label: c => tooltip(c.label, `${fmt(c.raw)} (${fpct(ct.nodes > 0 ? c.raw / ct.nodes * 100 : 0)})`) } } } },
      });
    }
  }

  const catD = net.km_by_category || {};
  const ck = Object.keys(catD);
  if (ck.length) {
    new Chart(document.getElementById('c-cat'), {
      type: 'doughnut',
      data: {
        labels: ck.map(k => INFRA_L[k] || k),
        datasets: [{ data: ck.map(k => catD[k]), backgroundColor: ck.map(k => INFRA_C[k] || C.gray), borderWidth: 0 }],
      },
      options: { ...dOpts, plugins: { ...dOpts.plugins, tooltip: { callbacks: { label: c => tooltip(c.label, fkm(c.raw) + ' km') } } } },
    });
  }

  const hwD = net.km_by_highway || {};
  const hk = Object.keys(hwD).slice(0, 12);
  if (hk.length) {
    const hwC = k => ['footway','pedestrian','path','living_street','steps'].includes(k) ? C.green : k === 'cycleway' ? C.blue : C.red;
    new Chart(document.getElementById('c-hw'), {
      type: 'bar',
      data: {
        labels: hk.map(k => k),
        datasets: [{ data: hk.map(k => hwD[k]), backgroundColor: hk.map(hwC), borderRadius: 3, borderSkipped: false }],
      },
      options: { ...bOpts('km'), indexAxis: 'y' },
    });
  }

  const swK = ['separate', 'yes', 'documented', 'partial', 'unknown'];
  const byS = swRoad.by_status || {};
  new Chart(document.getElementById('c-sw-n'), {
    type: 'bar',
    data: {
      labels: swK.map(k => SW_L[k]),
      datasets: [{ data: swK.map(k => byS[k] || 0), backgroundColor: swK.map(k => SW_C[k]), borderRadius: 3, borderSkipped: false }],
    },
    options: bOpts(i18n.t('stats.sidewalkTags.segmentsAxis')),
  });

  const kmS = swRoad.km_by_status || {};
  new Chart(document.getElementById('c-sw-km'), {
    type: 'bar',
    data: {
      labels: swK.map(k => SW_L[k]),
      datasets: [{ data: swK.map(k => kmS[k] || 0), backgroundColor: swK.map(k => SW_C[k]), borderRadius: 3, borderSkipped: false }],
    },
    options: bOpts('km'),
  });

  if (gaps.both_sides != null) {
    new Chart(document.getElementById('c-gap'), {
      type: 'doughnut',
      data: {
        labels: [i18n.t('stats.spatial.bothSides'), i18n.t('stats.spatial.oneSide'), i18n.t('stats.spatial.noSide')],
        datasets: [{ data: [gaps.both_sides || 0, gaps.one_side_gap || 0, gaps.neither_side || 0], backgroundColor: [C.green, C.orange, C.red], borderWidth: 0 }],
      },
      options: { ...dOpts, plugins: { ...dOpts.plugins, tooltip: { callbacks: { label: c => tooltip(c.label, fmt(c.raw)) } } } },
    });
  }

  const fwF = gaps.footway_filter || {};
  if (fwF.kept != null) {
    new Chart(document.getElementById('c-fw-filter'), {
      type: 'doughnut',
      data: {
        labels: ['sidewalk', 'link', 'crossing', 'traffic_island', 'pedestrian', 'cycleway (foot)'],
        datasets: [{
          data: [
            fwF.kept_sidewalk || 0,
            fwF.kept_link || 0,
            fwF.kept_crossing || 0,
            fwF.kept_traffic_island || 0,
            fwF.kept_pedestrian || 0,
            fwF.kept_cycleway_foot || 0,
          ],
          backgroundColor: [C.green, C.purple, C.cyan, C.orange, C.blue, C.yellow],
          borderWidth: 0,
        }],
      },
      options: { ...dOpts, plugins: { ...dOpts.plugins, tooltip: { callbacks: { label: c => tooltip(c.label, fmt(c.raw)) } } } },
    });
  }
}
