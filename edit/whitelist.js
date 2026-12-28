export const ROAD_FAMILIES = Object.freeze([
  Object.freeze({ id: "local", highways: Object.freeze(["residential", "unclassified"]) }),
  Object.freeze({ id: "tertiary", highways: Object.freeze(["tertiary", "tertiary_link"]) }),
]);

export const WHITELIST = Object.freeze([
  Object.freeze({ key: "highway", values: Object.freeze(ROAD_FAMILIES.flatMap(({ highways }) => highways)) }),
]);

export function hasSidewalkTag(tags) {
  return Object.keys(tags || {}).some(key => key === "sidewalk" || key.startsWith("sidewalk:"));
}

export function matchesWhitelist(tags, whitelist = WHITELIST) {
  const t = tags || {};
  return whitelist.some(rule => rule.values.includes(t[rule.key]));
}

export function isEditableCandidate(tags, whitelist = WHITELIST) {
  return matchesWhitelist(tags, whitelist) && !hasSidewalkTag(tags);
}
