import { html } from '../shared/html.js';
import { i18n } from '../shared/i18n.js';
import { DEFECT_GROUPS, targetColor } from '../map/quality-layers.js';
import { chartCard, detailsSection } from './charts.js';
import { ONE_DECIMAL, TWO_DECIMALS, formatKm, formatNumber, formatPercent } from './format.js';
import { HEADLINES, deltaCard, deltaCards, loadHistory, snapshotBefore } from './headline.js';
import { CROSSING_TAG_CHARTS, drawStatsCharts } from './stats-charts.js';
import { crossingCounts, defectCounts, indicators, share } from './stats-data.js';

const kpi = ({ label, value, unit, small, color, sub }) => html`
  <div class="kpi">
    <div class="kpi-label">${label}</div>
    <div class="kpi-val"${color && html` style="color:${color}"`}>${small ? html`<span class="small">${value}</span>` : value}${unit && html` <span class="kpi-unit">${unit}</span>`}</div>
    ${sub && html`<div class="kpi-sub">${sub}</div>`}
  </div>`;

function defectRow({ target, labelKey, hintKey }, count, hintValues) {
  const content = html`
    <span class="defect-dot" style="background:${targetColor(target)}"></span>
    <span class="defect-text"><span class="defect-label">${i18n.t(labelKey)}</span><span class="defect-hint">${i18n.t(hintKey, hintValues)}</span></span>
    <span class="defect-count">${formatNumber(count)}</span>`;
  // Un compte à 0 reste affiché sans lien : rien à voir sur la carte. Un compte absent (null) est retiré par defectsSection.
  if (!(count > 0)) return html`<li><div class="defect" data-target="${target}">${content}</div></li>`;
  return html`<li><a class="defect" data-target="${target}" href="./?layer=${target}" title="${i18n.t('stats.defects.show')}">${content}<span class="defect-go" aria-hidden="true">→</span></a></li>`;
}

function defectsSection(s) {
  const gaps = s.sidewalk_gaps || {};
  const counts = defectCounts(s);
  const hintValues = { km: formatKm(gaps.gap_length_km) };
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

function headlineCards(s, history) {
  const today = history[history.length - 1];
  if (today) {
    const reference = { textKey: 'evolution.deltas.since', from: snapshotBefore(history, today.date) };
    return deltaCards(HEADLINES, today, [reference], { linked: true });
  }
  const swRoad = s.sidewalk_roads || {};
  const doc = swRoad.documentation || {};
  return deltaCard({ label: i18n.t('evolution.headline.sidewalks'), value: doc.documented_pct, unit: '%' });
}

function documentationSection(s, history) {
  const swRoad = s.sidewalk_roads || {};
  const doc = swRoad.documentation || {};
  return html`
    <div class="section" id="documentation">
      <div class="section-title">${i18n.t('stats.documentation.title')}</div>
      <div class="headline-grid">${headlineCards(s, history)}</div>
      <div class="indicators">
        ${indicators(s).map(({ labelKey, hintKey, pct }) => html`
        <div class="indicator">
          <div class="row-top">
            <span class="label">${i18n.t(labelKey)} <span class="hint">${i18n.t(hintKey)}</span></span>
            <span class="v">${formatPercent(pct)}</span>
          </div>
          <div class="bar"><div class="bar-fill" style="width:${pct}%"></div></div>
        </div>`)}
      </div>
      <h3 class="sub-title">${i18n.t('stats.sidewalkTags.title')}</h3>
      <div class="section-intro">${i18n.t('stats.documentation.method')}</div>
      <div class="kpi-grid">
        ${kpi({ label: i18n.t('stats.sidewalkTags.documented'), value: formatNumber(doc.documented), sub: i18n.t('stats.sidewalkTags.ofRoads', { total: formatNumber(doc.total) }) })}
        ${kpi({ label: i18n.t('stats.sidewalkTags.partial'), value: formatPercent(doc.partial_pct) })}
        ${kpi({ label: i18n.t('stats.sidewalkTags.untagged'), value: formatPercent(doc.untagged_pct) })}
      </div>
      <div class="charts">
        ${chartCard({ id: 'c-sw-n', title: i18n.t('stats.sidewalkTags.chartCount') })}
        ${chartCard({ id: 'c-sw-km', title: i18n.t('stats.sidewalkTags.chartKm') })}
      </div>
    </div>`;
}

function crossingsSection(s) {
  const mc = s.missing_crossings || {};
  if (mc.crossing_nodes_found == null) return null;
  const { analysed, expected, tagged } = crossingCounts(s);
  return html`
    <div class="section">
      <div class="section-title">${i18n.t('stats.crossings.title')}</div>
      <div class="section-intro">${i18n.t('stats.crossings.intro')}</div>
      <div class="kpi-grid">
        ${kpi({
          label: i18n.t('stats.crossings.nodes'),
          value: formatNumber(analysed),
          sub: i18n.t('stats.crossings.nodesSub', { total: formatNumber(mc.crossing_nodes_found) }),
        })}
        ${kpi({ label: i18n.t('stats.crossings.ok'), value: formatNumber(tagged), sub: formatPercent(share(tagged, expected)) })}
        ${kpi({
          label: i18n.t('stats.crossings.missingWay'),
          value: formatNumber(mc.missing_crossing_way || 0),
          color: targetColor('missing-crossings:missing_way'),
          sub: i18n.t('stats.crossings.missingWaySub'),
        })}
        ${kpi({
          label: i18n.t('stats.crossings.missingTag'),
          value: formatNumber(mc.missing_crossing_tag || 0),
          color: targetColor('missing-crossings:missing_tag'),
          sub: i18n.t('stats.crossings.missingTagSub'),
        })}
        ${kpi({
          label: i18n.t('stats.crossings.wrongTag'),
          value: formatNumber(mc.wrong_crossing_tag || 0),
          color: targetColor('missing-crossings:wrong_tag'),
          sub: i18n.t('stats.crossings.wrongTagSub'),
        })}
        ${kpi({
          label: i18n.t('stats.crossings.noSidewalk'),
          value: formatNumber(mc.sidewalk_missing_or_skewed || 0),
          sub: i18n.t('stats.crossings.noSidewalkSub'),
        })}
        ${kpi({ label: i18n.t('stats.crossings.continuous'), value: formatNumber(mc.crossing_continuous || 0), sub: 'crossing:continuous=yes' })}
        ${kpi({ label: i18n.t('stats.crossings.excluded'), value: formatNumber(mc.on_excluded_way || 0), small: true, sub: 'service / cycleway / track' })}
      </div>
      <div class="charts">
        ${chartCard({ id: 'c-mc', title: i18n.t('stats.crossings.chart') })}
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
        ${kpi({ label: i18n.t('stats.crossingTags.nodes'), value: formatNumber(ct.nodes), sub: 'highway=crossing' })}
        ${kpi({
          label: i18n.t('stats.crossingTags.complete'),
          value: formatPercent(ct.complete_pct),
          sub: i18n.t('stats.crossingTags.ofNodes', { tagged: formatNumber(ctStatus.complete), total: formatNumber(ct.nodes) }),
        })}
        ${kpi({
          label: i18n.t('stats.crossingTags.withTag', { tag: 'crossing:markings=*' }),
          value: formatPercent(ct.with_markings_pct),
          sub: i18n.t('stats.crossingTags.ofNodes', { tagged: formatNumber(ct.with_markings), total: formatNumber(ct.nodes) }),
        })}
        ${kpi({
          label: i18n.t('stats.crossingTags.withTag', { tag: 'crossing:signals=*' }),
          value: formatPercent(ct.with_signals_pct),
          sub: i18n.t('stats.crossingTags.ofNodes', { tagged: formatNumber(ct.with_signals), total: formatNumber(ct.nodes) }),
        })}
        ${kpi({
          label: i18n.t('stats.crossingTags.toComplete'),
          value: formatNumber((ctStatus.legacy || 0) + (ctStatus.partial || 0) + (ctStatus.missing || 0)),
          sub: i18n.t('stats.crossingTags.toCompleteSub'),
        })}
      </div>
      <div class="charts">
        ${CROSSING_TAG_CHARTS.map(chartCard)}
      </div>
    </div>`;
}

function spatialSection(s) {
  const gaps = s.sidewalk_gaps || {};
  return html`
    <div class="section">
      <div class="section-title">${i18n.t('stats.spatial.title')}</div>
      <div class="kpi-grid">
        ${kpi({
          label: i18n.t('stats.spatial.analysed'),
          value: formatNumber(gaps.roads_analysed),
          sub: i18n.t('stats.spatial.excluded', { count: gaps.skipped_no_sidewalk ?? 0 }),
        })}
        ${kpi({ label: i18n.t('stats.spatial.bothSides'), value: formatNumber(gaps.both_sides), sub: `${formatKm(gaps.both_length_km)} km` })}
        ${kpi({ label: i18n.t('stats.spatial.oneSide'), value: formatNumber(gaps.one_side_gap), sub: `${formatKm(gaps.gap_length_km)} km` })}
        ${kpi({ label: i18n.t('stats.spatial.noSide'), value: formatNumber(gaps.neither_side), sub: `${formatKm(gaps.neither_length_km)} km` })}
      </div>
      <div class="charts">
        ${chartCard({ id: 'c-gap', title: i18n.t('stats.spatial.chartResult') })}
        ${chartCard({ id: 'c-fw-filter', title: i18n.t('stats.spatial.chartFootways') })}
      </div>
    </div>`;
}

function networkDetails(s) {
  const net = s.network || {};
  const graph = s.graph || {};
  const catD = net.km_by_category || {};
  return html`
    <h3 class="sub-title">${i18n.t('stats.network.title')}</h3>
    <div class="section-intro">${i18n.t('stats.network.intro')}</div>
    <div class="kpi-grid">
      ${kpi({ label: i18n.t('stats.network.totalLength'), value: formatKm(net.total_km), unit: 'km' })}
      ${kpi({ label: i18n.t('stats.network.nodes'), value: formatNumber(graph.nodes) })}
      ${kpi({ label: i18n.t('stats.network.edges'), value: formatNumber(graph.edges) })}
      ${kpi({ label: i18n.t('stats.network.pedestrian'), value: formatKm(catD.pedestrian), unit: 'km' })}
      ${kpi({ label: i18n.t('stats.network.roads'), value: formatKm(catD.road), unit: 'km' })}
      ${kpi({
        label: i18n.t('stats.network.cycleways'),
        value: formatKm((catD.cycleway_foot_yes || 0) + (catD.cycleway_no_foot || 0)),
        unit: 'km',
        sub: i18n.t('stats.network.cyclewaysSub', { footYes: formatKm(catD.cycleway_foot_yes), noFoot: formatKm(catD.cycleway_no_foot) }),
      })}
      ${kpi({
        label: i18n.t('stats.network.density'),
        value: catD.road > 0 ? formatNumber(catD.pedestrian / catD.road, TWO_DECIMALS) : '—',
        sub: i18n.t('stats.network.densitySub'),
      })}
    </div>
    <div class="charts">
      ${chartCard({ id: 'c-cat', title: i18n.t('stats.network.chartCategory') })}
      ${chartCard({ id: 'c-hw', title: i18n.t('stats.network.chartHighway') })}
    </div>`;
}

function simulationDetails(s) {
  const routing = s.routing || {};
  const od = s.od_sampling || {};
  return html`
    <h3 class="sub-title">${i18n.t('stats.simulation.title')}</h3>
    <div class="kpi-grid">
      ${kpi({ label: i18n.t('stats.simulation.trips'), value: formatNumber(routing.routed_trips) })}
      ${kpi({
        label: i18n.t('stats.simulation.avgDistance'),
        value: routing.avg_distance_m != null ? formatNumber(routing.avg_distance_m / 1000, TWO_DECIMALS) : '—',
        unit: 'km',
      })}
      ${kpi({ label: i18n.t('stats.simulation.odPoints'), value: formatNumber(od.od_points) })}
      ${kpi({
        label: i18n.t('stats.simulation.computeTime'),
        value: routing.routing_time_s != null ? formatNumber(routing.routing_time_s, ONE_DECIMAL) : '—',
        unit: 's',
      })}
    </div>`;
}

function render(s, history) {
  document.getElementById('main').innerHTML = html`${[
    defectsSection(s),
    documentationSection(s, history),
    crossingsSection(s),
    crossingTagsSection(s),
    spatialSection(s),
    detailsSection(i18n.t('stats.technical'), [networkDetails(s), simulationDetails(s)]),
  ]}`;
  requestAnimationFrame(() => drawStatsCharts(s));
}

fetch(i18n.dataUrl('state.txt')).then(r => r.text()).then(txt => {
  const m = txt.match(/build_timestamp=(.+)/);
  if (m) {
    document.getElementById('build-date').textContent =
      i18n.t('header.buildDate', { date: i18n.date(m[1].trim(), { dateStyle: 'short', timeStyle: 'short' }) });
  }
}).catch(() => {});

const loadStats = () => fetch(i18n.dataUrl('stats.json'))
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

Promise.all([loadStats(), loadHistory().catch(() => [])])
  .then(([s, history]) => render(s, history))
  .catch(e => { document.getElementById('loading').textContent = i18n.t('common.error', { message: String(e) }); });
