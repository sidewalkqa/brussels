export const QUALITY_LAYERS = Object.freeze([
  { id: "sidewalk-gaps", labelKey: "layer.sidewalkGaps", color: "#f59e0b", dashed: true },
  { id: "footway-crossing-candidates", labelKey: "layer.crossingCandidates", color: "#7f1d1d", dashed: true },
  { id: "tactile-paving-issues", labelKey: "layer.tactilePaving", color: "#a855f7", swatchType: "dot" },
  {
    id: "kerb-issues", property: "type", color: "#1e3a8a", separateItems: true,
    types: [
      { value: "kerb_missing", labelKey: "layer.kerb.missing", color: "#1e3a8a" },
      { value: "kerb_untagged", labelKey: "layer.kerb.untagged", color: "#7c2d12" },
    ],
  },
  {
    id: "missing-crossings", property: "type", labelKey: "layer.missingCrossings", color: "#f97316", swatchType: "dot",
    types: [
      { value: "missing_way", labelKey: "layer.missingCrossing.missingWay", color: "#f97316" },
      { value: "missing_tag", labelKey: "layer.missingCrossing.missingTag", color: "#eab308" },
      { value: "wrong_tag", labelKey: "layer.missingCrossing.wrongTag", color: "#dc2626" },
    ],
  },
  {
    id: "graph-islands", property: "type", labelKey: "layer.islands", color: "#db2777", color2: "#0d9488",
    types: [
      { value: "unjoined", labelKey: "layer.island.unjoined", color: "#db2777" },
      { value: "isolated", labelKey: "layer.island.isolated", color: "#0d9488" },
      { value: "level", labelKey: "layer.island.level", color: "#ea580c" },
    ],
  },
  {
    id: "sidewalk-roads", property: "sw", labelKey: "layer.sidewalkTags", color: "#9ca3af", color2: "#15803d",
    types: [
      { value: "separate", label: "separate", color: "#22c55e" },
      { value: "yes", label: "yes", color: "#06b6d4" },
      { value: "documented", labelKey: "layer.sidewalk.documented", color: "#22c55e" },
      { value: "partial", labelKey: "layer.sidewalk.partial", color: "#f5700b" },
      { value: "unknown", labelKey: "layer.sidewalk.unknown", color: "#b587c7" },
    ],
    separateOnly: { property: "separate_candidate", labelKey: "layer.sidewalk.separateOnly", hintKey: "layer.sidewalk.separateOnlyHint", color: "#b587c7" },
  },
]);

export const DEFECT_GROUPS = Object.freeze([
  {
    titleKey: "stats.defects.group.crossings",
    defects: [
      { target: "missing-crossings:missing_way", labelKey: "stats.defects.missingWay", hintKey: "stats.defects.missingWayHint" },
      { target: "missing-crossings:missing_tag", labelKey: "stats.defects.missingTag", hintKey: "stats.defects.missingTagHint" },
      { target: "missing-crossings:wrong_tag", labelKey: "stats.defects.wrongTag", hintKey: "stats.defects.wrongTagHint" },
      { target: "footway-crossing-candidates", labelKey: "stats.defects.crossingCandidate", hintKey: "stats.defects.crossingCandidateHint" },
    ],
  },
  {
    titleKey: "stats.defects.group.kerbs",
    defects: [
      { target: "kerb-issues:kerb_missing", labelKey: "stats.defects.kerbMissing", hintKey: "stats.defects.kerbMissingHint" },
      { target: "kerb-issues:kerb_untagged", labelKey: "stats.defects.kerbUntagged", hintKey: "stats.defects.kerbUntaggedHint" },
      { target: "tactile-paving-issues", labelKey: "stats.defects.tactilePaving", hintKey: "stats.defects.tactilePavingHint" },
    ],
  },
  {
    titleKey: "stats.defects.group.network",
    defects: [
      { target: "graph-islands:unjoined", labelKey: "stats.defects.unjoined", hintKey: "stats.defects.unjoinedHint" },
      { target: "graph-islands:isolated", labelKey: "stats.defects.isolated", hintKey: "stats.defects.isolatedHint" },
      { target: "graph-islands:level", labelKey: "stats.defects.level", hintKey: "stats.defects.levelHint" },
    ],
  },
  {
    titleKey: "stats.defects.group.sidewalks",
    defects: [
      { target: "sidewalk-gaps", labelKey: "stats.defects.oneSide", hintKey: "stats.defects.oneSideHint" },
    ],
  },
]);

export function qualityLayer(id) {
  const layer = QUALITY_LAYERS.find(entry => entry.id === id);
  if (!layer) throw new Error(`unknown quality layer: ${id}`);
  return layer;
}

export function targetColor(target) {
  const [id, value] = target.split(":");
  const layer = qualityLayer(id);
  if (value === undefined) return layer.color;
  const type = (layer.types || []).find(entry => entry.value === value);
  if (!type) throw new Error(`unknown type: ${target}`);
  return type.color;
}

export function colorExpression(id) {
  const { property, types, color } = qualityLayer(id);
  if (!types) return color;
  return ["match", ["get", property], ...types.flatMap(type => [type.value, type.color]), color];
}
