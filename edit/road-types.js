import { ROAD_FAMILIES } from "./whitelist.js";

const DEFAULT_FAMILIES = Object.freeze(["local"]);

export function roadTypesKey(env) {
  return `bpn.roadTypes.${env}`;
}

function load(storage, key) {
  try {
    const saved = JSON.parse(storage.getItem(key) || "[]");
    const known = ROAD_FAMILIES.map(({ id }) => id).filter(id => Array.isArray(saved) && saved.includes(id));
    return known.length ? known : [...DEFAULT_FAMILIES];
  } catch {
    return [...DEFAULT_FAMILIES];
  }
}

export function createRoadTypes({ storage, env }) {
  const key = roadTypesKey(env);
  let chosen = load(storage, key);
  return {
    list: () => chosen.slice(),
    accepts: highway => ROAD_FAMILIES.some(({ id, highways }) => chosen.includes(id) && highways.includes(highway)),
    choose(id, wanted) {
      const next = ROAD_FAMILIES.map(family => family.id).filter(known => (known === id ? wanted : chosen.includes(known)));
      if (!next.length) return false;
      chosen = next;
      try { storage.setItem(key, JSON.stringify(chosen)); } catch {}
      return true;
    },
  };
}
