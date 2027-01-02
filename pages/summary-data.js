import { DEFECT_GROUPS } from '../map/quality-layers.js';
import { HEADLINES } from './headline.js';
import { defectCounts } from './stats-data.js';

const TREND_MONTHS = 6;
const TREND_KEY = 'sidewalk_documented_pct';

const headline = key => HEADLINES.find(item => item.key === key);
const defect = target => ({ ...DEFECT_GROUPS.flatMap(({ defects }) => defects).find(item => item.target === target), unit: '' });

const CHANGES = [
  headline('sidewalk_documented_pct'),
  headline('crossing_tactile_tagged_pct'),
  defect('missing-crossings:missing_way'),
  defect('sidewalk-gaps'),
  { ...defect('kerb-issues:kerb_untagged'), growsWith: 'kerb_nodes' },
  { labelKey: 'evolution.deltas.kerbs', key: 'kerb_nodes', unit: '' },
  headline('ped_km'),
];

export const roundTenth = value => Math.round(value * 10) / 10;

export function monthsBefore(iso, months) {
  const day = new Date(`${iso}T00:00:00Z`);
  day.setUTCMonth(day.getUTCMonth() - months);
  return day.toISOString().slice(0, 10);
}

const monthly = history => history.filter(({ type }) => type !== 'daily');

function rises(snapshots) {
  const byDate = new Map(snapshots.map(entry => [entry.date, entry]));
  return snapshots.flatMap(to => {
    const from = byDate.get(monthsBefore(to.date, TREND_MONTHS));
    if (from?.[TREND_KEY] == null || to[TREND_KEY] == null) return [];
    return [{ from, to, rise: roundTenth(to[TREND_KEY] - from[TREND_KEY]) }];
  });
}

function record({ to, rise }, earlier) {
  if (!(rise > 0) || earlier.length < TREND_MONTHS) return null;
  const asFast = earlier.findLast(other => other.rise >= rise);
  if (!asFast) return { since: null };
  return asFast.to.date <= monthsBefore(to.date, TREND_MONTHS) ? { since: asFast.to.date } : null;
}

export function sidewalkTrend(history) {
  const snapshots = monthly(history);
  const all = rises(snapshots);
  const latest = all.pop();
  if (!latest || latest.to !== snapshots.at(-1)) return null;
  return { from: latest.from[TREND_KEY], to: latest.to[TREND_KEY], rise: latest.rise, record: record(latest, all) };
}

function verdict({ documentation, target, growsWith }, delta, before, after) {
  if (delta === 0) return 'neutral';
  if (documentation) return delta > 0 ? 'progress' : 'setback';
  if (!target) return 'neutral';
  if (delta < 0) return 'progress';
  return growsWith && after[growsWith] > before[growsWith] ? 'neutral' : 'setback';
}

export function monthlyChanges(history) {
  const [before, after] = monthly(history).slice(-2);
  if (!after) return null;
  const comparable = before.defects && after.defects && before.defects.rules === after.defects.rules;
  const counts = entry => comparable ? defectCounts(entry.defects) : {};
  const [countsBefore, countsAfter] = [counts(before), counts(after)];
  const rows = CHANGES.map(item => ({
    ...item,
    before: item.target ? countsBefore[item.target] : before[item.key],
    after: item.target ? countsAfter[item.target] : after[item.key],
  })).filter(row => row.before != null && row.after != null).map(row => {
    const delta = roundTenth(row.after - row.before);
    return { ...row, delta, verdict: verdict(row, delta, before, after) };
  });
  return rows.length > 0 ? { from: before.date, to: after.date, rows } : null;
}
