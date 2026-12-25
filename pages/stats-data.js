const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export const share = (part, total) => total > 0 ? clamp(part / total * 100, 0, 100) : null;

export function crossingCounts(s) {
  const mc = s.missing_crossings || {};
  const analysed = (mc.crossing_nodes_found || 0) - (mc.no_eligible_road || 0) - (mc.on_excluded_way || 0);
  return {
    analysed,
    connected: mc.crossing_connected,
    expected: analysed - (mc.crossing_continuous || 0) - (mc.connected_pedestrian_only || 0),
    tagged: mc.crossing_fully_mapped || 0,
  };
}

export function indicators(s) {
  const swRoad = s.sidewalk_roads || {};
  const gaps = s.sidewalk_gaps || {};
  const { analysed, connected, expected, tagged } = crossingCounts(s);
  const bothKm = gaps.both_length_km || 0;
  const gapKm = gaps.gap_length_km || 0;

  return [
    { labelKey: 'stats.indicator.crossingsConnected.label', hintKey: 'stats.indicator.crossingsConnected.hint', pct: connected == null ? null : share(connected, analysed) },
    { labelKey: 'stats.indicator.crossingsTagged.label',    hintKey: 'stats.indicator.crossingsTagged.hint',    pct: share(tagged, expected) },
    { labelKey: 'stats.indicator.sidewalkSeparate.label',   hintKey: 'stats.indicator.sidewalkSeparate.hint',   pct: (swRoad.separate_all_sides || {}).pct },
    { labelKey: 'stats.indicator.continuity.label',         hintKey: 'stats.indicator.continuity.hint',         pct: share(bothKm, bothKm + gapKm) },
  ].filter(({ pct }) => pct != null);
}

export function defectCounts(s) {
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
