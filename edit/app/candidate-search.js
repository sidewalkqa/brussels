import { i18n } from "../../shared/i18n.js";
import { candidateWindow } from "../candidates.js";
import { bboxCenter } from "../geo.js";
import { nextCandidate } from "../next.js";
import { canvasSize, mapCenter } from "../viewport.js";

const WIDER_SEARCH = [2, 4];

export function installCandidateSearch(ctx, { store, tiles, load }) {
  const { env, queue, skipped, handled, roadTypes } = ctx;
  let current = null;

  function searchStart() {
    const d = ctx.state.detail;
    if (d.kind === "way") return d.bbox ? { wayId: d.way.id, focus: d.bbox } : null;
    if (d.kind !== "none" || ctx.candidatesBlocked()) return null;
    return { wayId: null, focus: null };
  }

  function isCurrent(start) {
    const d = ctx.state.detail;
    const { wayId } = start;
    if (!ctx.active || start !== current) return false;
    return wayId === null ? d.kind === "none" : d.kind === "way" && d.way.id === wayId;
  }

  async function searchIndex(start) {
    const { wayId, focus } = start;
    const ways = await tiles.index();
    if (!isCurrent(start)) return true;
    const from = focus ? bboxCenter(focus) : mapCenter(ctx.map);
    const exclude = new Set([...store.features.keys(), ...skipped.list(), ...queue.list().map(i => i.wayId)]);
    if (wayId !== null) exclude.add(wayId);
    const pool = ways
      .filter(({ id, highway }) => roadTypes.accepts(highway) && !handled.has(id))
      .map(({ id, lon, lat }) => ({ properties: { osm_id: id }, geometry: { type: "Point", coordinates: [lon, lat] } }));
    const next = nextCandidate(pool, from, exclude);
    if (!next) return false;
    ctx.showNavHint("");
    ctx.selectWay(next.properties.osm_id);
    return true;
  }

  async function searchAround(start) {
    for (const scale of WIDER_SEARCH) {
      const box = candidateWindow({ center: mapCenter(ctx.map), canvas: canvasSize(ctx.map), focus: start.focus, settings: env, scale });
      if (store.freshlyLoaded(box)) continue;
      await load({ box, around: true });
      if (!isCurrent(start) || ctx.selectNext(false)) return true;
    }
    return false;
  }

  function searchWider({ onNone = () => ctx.showNavHint(i18n.t("edit.nav.none")) } = {}) {
    const start = searchStart();
    if (current || !start) return false;
    current = start;
    const search = tiles ? searchIndex : searchAround;
    search(start)
      .then((finished) => { if (!finished && isCurrent(start)) onNone(); })
      .finally(() => { if (current === start) current = null; });
    return true;
  }

  Object.assign(ctx, { searchWider, isWidening: () => Boolean(current) });
  return { cancel: () => { current = null; } };
}
