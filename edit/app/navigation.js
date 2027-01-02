import { html } from "../../shared/html.js";
import { i18n } from "../../shared/i18n.js";
import { bboxCenter } from "../geo.js";
import { featureCenter, nextCandidate } from "../next.js";
import { selectedWayId } from "../selected.js";
import { navView } from "../views/nav.js";
import { mapCenter } from "../viewport.js";

export function installNavigation(ctx) {
  const { env, queue, skipped } = ctx;
  const navEl = ctx.el.nav;
  const visited = new Set();
  let navHint = "";

  function renderNav() {
    navEl.innerHTML = html`${navView({
      searchable: ctx.shownCandidates().length > 0 || !ctx.candidatesBlocked(),
      skipped: skipped.size(),
      selected: ctx.state.detail.kind === "way",
      hint: navHint,
    }, i18n)}`;
  }

  function showNavHint(text) {
    navHint = text;
    renderNav();
  }

  function selectNext(widen = true, { onNone } = {}) {
    const map = ctx.map;
    if (!map) return false;
    const d = ctx.state.detail;
    const current = selectedWayId(d);
    const known = ctx.liveFeatures.get(current);
    const from = d.bbox ? bboxCenter(d.bbox) : known ? featureCenter(known) : mapCenter(map);
    const pool = ctx.shownCandidates();
    const base = new Set([...skipped.list(), ...queue.list().map(i => i.wayId)]);
    if (current) base.add(current);
    const street = { name: d.kind === "way" ? d.way.tags.name : known?.properties.name, maxM: env.sameStreetMaxM };
    let next = nextCandidate(pool, from, new Set([...base, ...visited]), street);
    if (!next && visited.size) {
      visited.clear();
      next = nextCandidate(pool, from, base, street);
    }
    if (!next && !widen) return false;
    if (!next) {
      const searching = ctx.searchWider(onNone ? { onNone } : {});
      navHint = searching ? i18n.t("edit.nav.searching") : ctx.candidatesBlocked() === "zoom" ? i18n.t("edit.status.zoomIn", { zoom: env.candidateFloorZoom }) : i18n.t("edit.nav.none");
      renderNav();
      return false;
    }
    navHint = "";
    ctx.selectWay(next.properties.osm_id);
    return true;
  }

  function skipSelected() {
    const wayId = selectedWayId(ctx.state.detail);
    if (wayId === null) return;
    if (ctx.isSending(wayId)) {
      selectNext();
      return;
    }
    skipped.add(wayId);
    if (queue.has(wayId)) {
      queue.remove(wayId);
      ctx.state.plan = null;
      ctx.renderQueue();
    }
    ctx.syncQueuedState();
    const nothingLeft = () => {
      ctx.deselect();
      showNavHint(i18n.t("edit.nav.none"));
    };
    if (selectNext(true, { onNone: nothingLeft })) return;
    if (!ctx.isWidening()) ctx.deselect();
  }

  navEl.addEventListener("click", (e) => {
    const action = e.target.closest("[data-edit-action]")?.dataset.editAction;
    if (action === "next") selectNext();
    else if (action === "reset-skipped") {
      skipped.clear();
      visited.clear();
      navHint = "";
      ctx.syncQueuedState();
      renderNav();
    }
  });

  Object.assign(ctx, { renderNav, showNavHint, selectNext, skipSelected, markVisited: id => visited.add(id) });
}
