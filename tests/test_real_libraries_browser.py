import json
from pathlib import Path
from urllib.parse import urlparse

import pytest

import build_site
from browser_coverage import track
from browser_support import require_playwright, serve

require_playwright()

from map_fixtures import (
    CATCH_MAP_ERRORS,
    DEFAULT_STYLE_URL,
    OFFLINE_STYLE,
    OFFLINE_STYLE_URLS,
    empty_pmtiles,
)
from test_pages_i18n_browser import HISTORY, STATS

ROOT = Path(__file__).resolve().parent.parent
ROUTE = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "properties": {"color": "#0057b8"},
            "geometry": {
                "type": "LineString",
                "coordinates": [[4.3480, 50.8490], [4.3517, 50.8503], [4.3555, 50.8515]],
            },
        }
    ],
}
GRAPH = {
    "hw": ["footway"],
    "n": [[4.3480, 50.8490], [4.3517, 50.8503]],
    "e": [
        [0, 1, 290.0, 290.0, 0, 0, [[4.3480, 50.8490], [4.3517, 50.8503]], 1],
        [1, 0, 290.0, 290.0, 0, 0, [[4.3517, 50.8503], [4.3480, 50.8490]], 1],
    ],
}


def pinned(package):
    return json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["devDependencies"][package]


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    if not (ROOT / "node_modules" / "maplibre-gl" / "package.json").exists():
        pytest.skip("node_modules missing: run npm ci")
    out = tmp_path_factory.mktemp("site")
    build_site.build(out)
    (out / "stats.json").write_text(json.dumps(STATS), encoding="utf-8")
    (out / "history.json").write_text(json.dumps(HISTORY), encoding="utf-8")
    (out / "state.txt").write_text("build_timestamp=2026-11-08T01:15:00Z\n", encoding="utf-8")
    (out / "pedestrian.pmtiles").write_bytes(empty_pmtiles())
    (out / "graph.json").write_text(json.dumps(GRAPH), encoding="utf-8")
    with serve(out) as url:
        yield url


def open_page(browser, site, path):
    page = browser.new_page()
    track(page.context, page, site)
    problems = []
    page.on("pageerror", lambda e: problems.append(f"pageerror: {e}"))
    page.on(
        "console",
        lambda m: (
            problems.append(f"console: {m.text}") if m.type == "error" and "Content Security Policy" in m.text else None
        ),
    )
    page.on(
        "requestfailed",
        lambda r: problems.append(f"failed: {r.url}") if urlparse(r.url).hostname == "127.0.0.1" else None,
    )
    page.on(
        "response",
        lambda r: (
            problems.append(f"{r.status}: {r.url}")
            if urlparse(r.url).hostname == "127.0.0.1" and r.status >= 400
            else None
        ),
    )

    def offline(route):
        if route.request.url.split("?")[0] in OFFLINE_STYLE_URLS:
            route.fulfill(body=OFFLINE_STYLE, content_type="application/json")
        else:
            route.abort()

    page.route(lambda url: urlparse(url).hostname not in ("127.0.0.1", None), offline)
    page.add_init_script(CATCH_MAP_ERRORS)
    page.goto(site + path)
    return page, problems


def map_ready(page):
    ready = page.evaluate("""async () => {
      const { store } = await import('./map/store.js');
      const limit = Date.now() + 30000;
      while (!store.mapReady && Date.now() < limit) await new Promise((next) => setTimeout(next, 50));
      return store.mapReady;
    }""")
    assert ready is True


def test_the_public_map_runs_on_the_pinned_maplibre_and_draws_through_its_worker(browser, site):
    page, problems = open_page(browser, site, "index.html")
    map_ready(page)
    assert page.evaluate("maplibregl.getVersion()") == pinned("maplibre-gl")
    page.wait_for_function(
        """async () => {
      const m = (await import('./map/store.js')).store.map;
      return !!m.getSource('nav-route') && !!m.getSource('pedestrian') && m.getCanvas().width > 0;
    }""",
        timeout=15000,
    )
    drawn = page.evaluate(
        """async (route) => {
      const m = (await import('./map/store.js')).store.map;
      const idle = new Promise((resolve) => m.once('idle', resolve));
      m.jumpTo({ center: [4.3517, 50.8503], zoom: 15 });
      m.getSource('nav-route').setData(route);
      await Promise.race([idle, new Promise((resolve) => setTimeout(resolve, 15000))]);
      return {
        source: m.querySourceFeatures('nav-route').length,
        rendered: m.queryRenderedFeatures({ layers: ['nav-route-line'] }).length,
      };
    }""",
        ROUTE,
    )
    assert drawn["source"] > 0
    assert drawn["rendered"] > 0
    assert page.evaluate("window.__mapErrors") == []
    assert problems == []
    page.close()


def current_basemap(page):
    return page.evaluate("BPNMap.currentBasemap()")


def test_the_map_opens_on_the_default_basemap_and_keeps_a_saved_choice(browser, site):
    page, problems = open_page(browser, site, "index.html")
    map_ready(page)
    assert current_basemap(page) == "nb"
    assert page.get_attribute(".basemap-option.active", "data-id") == "nb"
    page.evaluate("BPNMap.setBasemap('liberty')")
    page.wait_for_function("() => BPNMap.currentBasemap() === 'liberty'")
    page.reload()
    map_ready(page)
    assert current_basemap(page) == "liberty"
    assert problems == []
    page.close()


def test_the_map_falls_back_on_liberty_when_the_default_basemap_is_down(browser, site):
    page = browser.new_page()

    def liberty_only(route):
        url = route.request.url.split("?")[0]
        if url in OFFLINE_STYLE_URLS - {DEFAULT_STYLE_URL}:
            route.fulfill(body=OFFLINE_STYLE, content_type="application/json")
        else:
            route.abort()

    page.route(lambda url: urlparse(url).hostname not in ("127.0.0.1", None), liberty_only)
    page.goto(site + "index.html")
    map_ready(page)
    assert current_basemap(page) == "liberty"
    page.close()


READ_FOCUS = """async () => {
  const m = (await import('./map/store.js')).store.map;
  const { TYPE_FILTERS } = await import('./map/type-filters.js');
  const { FOCUS_LAYERS, UNFOCUSED_LAYERS } = await import('./map/focus.js');
  const shown = [...FOCUS_LAYERS, ...UNFOCUSED_LAYERS].filter((id) => m.getLayoutProperty(id, 'visibility') !== 'none');
  const id = shown[0];
  const palette = m.getPaintProperty(id, `${m.getLayer(id).type}-color`);
  const types = TYPE_FILTERS[id] ? [...TYPE_FILTERS[id].active] : [];
  const pressed = [...document.querySelectorAll('#legend-content [aria-pressed="true"] :is(.legend-label, .legend-sub-label)')]
    .map((el) => el.textContent);
  return {
    shown,
    types,
    filter: m.getFilter(id) || null,
    zoom: m.getZoom(),
    minzoom: m.getLayer(id).minzoom,
    color: Array.isArray(palette) ? palette[palette.indexOf(types[0]) + 1] : palette,
    pressed,
  };
}"""


def test_every_defect_of_the_stats_page_opens_the_map_on_its_layer_alone(browser, site):
    page, problems = open_page(browser, site, "stats.html")
    page.wait_for_selector("a.defect")
    links = page.evaluate(
        """() => [...document.querySelectorAll('a.defect')].map((a) => ({
      url: a.href,
      target: a.dataset.target,
      dot: a.querySelector('.defect-dot').getAttribute('style').split(':')[1],
    }))"""
    )
    assert len(links) == 10
    assert problems == []
    page.close()
    for link in links:
        layer, _, wanted = link["target"].partition(":")
        page, problems = open_page(browser, site, link["url"].removeprefix(site))
        map_ready(page)
        state = page.evaluate(READ_FOCUS)
        assert state["shown"] == [layer], link
        assert state["types"] == ([wanted] if wanted else []), link
        if wanted:
            assert state["filter"] == ["in", ["get", "type"], ["literal", [wanted]]], link
        assert state["zoom"] >= state["minzoom"], link
        assert state["color"] == link["dot"], link
        assert len(state["pressed"]) == (2 if wanted and layer != "kerb-issues" else 1), (link, state["pressed"])
        assert page.evaluate("window.__mapErrors") == []
        assert problems == []
        page.close()


def test_a_shared_position_wins_over_the_start_zoom_and_the_layer_stays_in_the_address(browser, site):
    page, problems = open_page(browser, site, "index.html?layer=kerb-issues:kerb_missing#11/50.85/4.35")
    map_ready(page)
    assert page.evaluate(READ_FOCUS)["zoom"] == 11
    page.evaluate("async () => (await import('./map/store.js')).store.map.jumpTo({ zoom: 15 })")
    page.wait_for_function("() => location.hash.startsWith('#15/')", timeout=5000)
    assert urlparse(page.url).query == "layer=kerb-issues:kerb_missing"
    assert problems == []
    page.close()


@pytest.mark.parametrize("path", ["index.html", "index.html?layer=nope"])
def test_the_map_opens_on_the_flows_without_a_known_layer(browser, site, path):
    page, problems = open_page(browser, site, path)
    map_ready(page)
    state = page.evaluate(READ_FOCUS)
    assert state["shown"] == ["flow-ped", "flow-cycleway", "flow-road"]
    assert state["zoom"] == 12
    assert problems == []
    page.close()


@pytest.mark.parametrize("path", ["stats.html", "evolution.html"])
def test_the_chart_pages_draw_with_the_pinned_chart_js(browser, site, path):
    page, problems = open_page(browser, site, path)
    page.wait_for_function("() => window.Chart && Object.keys(Chart.instances).length > 0", timeout=20000)
    page.evaluate("document.querySelectorAll('details').forEach((d) => { d.open = true; })")
    page.wait_for_timeout(1500)
    assert page.evaluate("Chart.version") == pinned("chart.js")
    charts = page.evaluate("""() => Object.values(Chart.instances).map((chart) => {
      const canvas = chart.canvas;
      const ctx = canvas.getContext('2d');
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let painted = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 0) painted++;
      return {
        id: canvas.id,
        width: canvas.width,
        height: canvas.height,
        datasets: chart.data.datasets.length,
        points: chart.data.datasets.reduce((n, d) => n + (d.data || []).length, 0),
        painted,
      };
    })""")
    canvases = page.evaluate("document.querySelectorAll('canvas').length")
    assert len(charts) == canvases
    for chart in charts:
        assert chart["width"] > 0 and chart["height"] > 0, chart
        assert chart["datasets"] > 0 and chart["points"] > 0, chart
        assert chart["painted"] > 0, chart
    assert problems == []
    page.close()


def test_every_highway_type_keeps_its_name_and_the_colour_of_its_category(browser, site):
    page = browser.new_page()
    kms = {
        name: 1200 - 100 * i
        for i, name in enumerate(
            [
                "footway",
                "residential",
                "service",
                "tertiary",
                "cycleway",
                "path",
                "platform",
                "secondary",
                "primary",
                "pedestrian",
                "track",
                "steps",
            ]
        )
    }
    stats = json.loads(json.dumps(STATS))
    stats["network"]["km_by_highway"] = kms
    page.route("**/stats.json", lambda r: r.fulfill(body=json.dumps(stats), content_type="application/json"))
    page.goto(site + "stats.html")
    page.wait_for_selector("#c-hw", state="attached")
    page.evaluate("document.querySelector('details').open = true")
    page.wait_for_function("() => window.Chart && Chart.getChart('c-hw')?.height > 0", timeout=20000)
    page.wait_for_timeout(500)
    chart = page.evaluate("""() => {
      const { scales, data } = Chart.getChart('c-hw');
      const colors = data.datasets[0].backgroundColor;
      return {
        names: scales.y.ticks.map(({ label }) => label),
        unit: [scales.x.options.title.text, scales.y.options.title.text ?? null],
        colors: Object.fromEntries(data.labels.map((label, i) => [label, colors[i]])),
      };
    }""")
    assert chart["names"] == list(kms)
    assert chart["unit"][0] == "km" and chart["unit"][1] != "km"
    assert chart["colors"]["platform"] == chart["colors"]["track"] == chart["colors"]["footway"]
    assert chart["colors"]["residential"] != chart["colors"]["footway"]
    page.close()
