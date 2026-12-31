import { html } from '../shared/html.js';
import { i18n } from '../shared/i18n.js';
import { DEFECT_GROUPS, targetColor } from '../map/quality-layers.js';
import { formatKm, formatNumber } from './format.js';
import { HEADLINES, deltaCard, deltaCards, snapshotBefore } from './headline.js';
import { defectCounts } from './stats-data.js';

function defectRow({ target, labelKey, hintKey }, count, hintValues) {
  const content = html`
    <span class="defect-dot" style="background:${targetColor(target)}"></span>
    <span class="defect-text"><span class="defect-label">${i18n.t(labelKey)}</span><span class="defect-hint">${i18n.t(hintKey, hintValues)}</span></span>
    <span class="defect-count">${formatNumber(count)}</span>`;
  if (!(count > 0)) return html`<li><div class="defect" data-target="${target}">${content}</div></li>`;
  return html`<li><a class="defect" data-target="${target}" href="./?layer=${target}" title="${i18n.t('stats.defects.show')}">${content}<span class="defect-go" aria-hidden="true">→</span></a></li>`;
}

export function defectsSection(s) {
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

export const documentationHeadline = (s, history) => html`
      <div class="section-title">${i18n.t('stats.documentation.title')}</div>
      <div class="headline-grid">${headlineCards(s, history)}</div>`;
