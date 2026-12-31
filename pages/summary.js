import { html } from '../shared/html.js';
import { i18n } from '../shared/i18n.js';
import { formatDay, formatMonth, formatNumber, formatPercent } from './format.js';
import { showDelta, showValue, snapshotBefore } from './headline.js';
import { defectCounts } from './stats-data.js';
import { monthlyChanges, roundTenth, sidewalkTrend } from './summary-data.js';

const VERDICTS = {
  progress: value => i18n.t('summary.changes.progress', { value }),
  setback: value => i18n.t('summary.changes.setback', { value }),
  neutral: value => value,
};

function lead(sentences, figure) {
  const text = sentences.filter(Boolean).join(' ');
  const at = text.lastIndexOf(figure);
  return html`<p class="summary-lead">${text.slice(0, at)}<strong>${figure}</strong>${text.slice(at + figure.length)}</p>`;
}

function trendSentences({ from, to, rise, record }) {
  return [
    rise === 0
      ? i18n.t('summary.trend.steady', { to: formatPercent(to) })
      : i18n.t('summary.trend.change', { from: formatPercent(from), to: formatPercent(to) }),
    record && (record.since
      ? i18n.t('summary.trend.fastestSince', { date: formatMonth(record.since) })
      : i18n.t('summary.trend.fastestEver')),
  ].filter(Boolean);
}

function changeRow({ labelKey, unit, before, after, delta, verdict }) {
  return html`
        <tr>
          <th scope="row">${i18n.t(labelKey)}</th>
          <td class="before">${showValue(before, unit)}</td>
          <td>${showValue(after, unit)}</td>
          <td class="${verdict}">${VERDICTS[verdict](showDelta(delta, unit))}</td>
        </tr>`;
}

const changesTable = ({ from, to, rows }) => html`
    <h2>${i18n.t('summary.changes.title', { from: formatDay(from), to: formatDay(to) })}</h2>
    <table class="summary-changes">
      <thead>
        <tr>
          <th scope="col">${i18n.t('summary.changes.indicator')}</th>
          <th scope="col">${formatDay(from)}</th>
          <th scope="col">${formatDay(to)}</th>
          <th scope="col">${i18n.t('summary.changes.change')}</th>
        </tr>
      </thead>
      <tbody>${rows.map(changeRow)}
      </tbody>
    </table>`;

export function evolutionSummary(history) {
  const trend = sidewalkTrend(history);
  const changes = monthlyChanges(history);
  if (!trend && !changes) return null;
  const sentences = trend ? trendSentences(trend) : [];
  return {
    description: sentences.join(' ') || null,
    markup: html`
  <section class="summary">
    ${trend && lead(sentences, formatPercent(trend.to))}
    ${changes && changesTable(changes)}
  </section>`,
  };
}

function sinceSnapshot(history, documentedPct) {
  const today = history.at(-1);
  const from = today && snapshotBefore(history, today.date);
  if (from?.sidewalk_documented_pct == null) return null;
  const delta = roundTenth(documentedPct - from.sidewalk_documented_pct);
  const values = { count: Math.abs(delta), date: formatDay(from.date) };
  if (delta === 0) return i18n.t('summary.stats.same', { date: values.date });
  return delta > 0 ? i18n.t('summary.stats.more', values) : i18n.t('summary.stats.less', values);
}

function remaining(stats) {
  const counts = defectCounts(stats);
  const ways = counts['missing-crossings:missing_way'];
  const tags = counts['missing-crossings:missing_tag'];
  if (ways == null || tags == null || !(ways + tags > 0)) return null;
  return i18n.t('summary.stats.remaining', {
    ways: i18n.t('summary.stats.ways', { count: ways }),
    tags: i18n.t('summary.stats.tags', { count: tags }),
  });
}

export function statsSummary(stats, history) {
  const { documented, total, documented_pct: pct } = stats.sidewalk_roads?.documentation ?? {};
  if (documented == null || total == null || pct == null) return null;
  const share = formatPercent(pct);
  const documentedText = i18n.t('summary.stats.documented', { documented: formatNumber(documented), total: formatNumber(total), share });
  const date = history.at(-1)?.date;
  return {
    description: [documentedText, date && i18n.t('summary.stats.asOf', { date: formatDay(date) })].filter(Boolean).join(' '),
    markup: html`
  <section class="summary">
    ${lead([documentedText, sinceSnapshot(history, pct), remaining(stats)], share)}
  </section>`,
  };
}
