import { EDITABLE_HIGHWAYS } from "./whitelist.js";

const DEFAULT_HIGHWAYS = Object.freeze(["residential", "unclassified"]);

export function roadTypesKey(env) {
  return `bpn.highways.${env}`;
}

function load(storage, key) {
  try {
    const saved = JSON.parse(storage.getItem(key) || "[]");
    const known = EDITABLE_HIGHWAYS.filter(highway => Array.isArray(saved) && saved.includes(highway));
    return known.length ? known : [...DEFAULT_HIGHWAYS];
  } catch {
    return [...DEFAULT_HIGHWAYS];
  }
}

export function createRoadTypes({ storage, env }) {
  const key = roadTypesKey(env);
  let chosen = load(storage, key);
  return {
    list: () => chosen.slice(),
    accepts: highway => chosen.includes(highway),
    choose(highway, wanted) {
      const next = EDITABLE_HIGHWAYS.filter(known => (known === highway ? wanted : chosen.includes(known)));
      if (!next.length) return false;
      chosen = next;
      try { storage.setItem(key, JSON.stringify(chosen)); } catch {}
      return true;
    },
  };
}
