import json
import re

import pytest

import build_site
from browser_support import require_playwright, serve

require_playwright()

from test_stats_json_contract import _BAD_TEXT, _CHART_STUB

STATUSES = ("separate", "yes", "documented", "partial", "unknown")

STATS = {
    "graph": {
        "nodes": 120000,
        "edges": 150000,
        "components": {"islands_unjoined": 20, "islands_isolated": 253, "level_discontinuities": 0},
    },
    "footway_connectivity_candidates": {"flagged": 12},
    "tactile_paving_issues": {"flagged": 583, "kerb_missing_points": 6948, "kerb_untagged_points": 1918},
    "network": {
        "total_km": 4321.5,
        "km_by_category": {"pedestrian": 2100.2, "road": 1800.4, "cycleway_foot_yes": 50.1, "cycleway_no_foot": 20.3},
        "km_by_highway": {"footway": 1500.5, "residential": 900.2, "cycleway": 70.4},
    },
    "missing_crossings": {
        "crossing_nodes_found": 9000,
        "missing_crossing_way": 300,
        "missing_crossing_tag": 200,
        "wrong_crossing_tag": 50,
        "crossing_continuous": 120,
        "on_excluded_way": 700,
        "no_eligible_road": 300,
        "crossing_connected": 7200,
        "crossing_fully_mapped": 6000,
        "connected_pedestrian_only": 380,
        "sidewalk_missing_or_skewed": 950,
    },
    "crossing_tags": {
        "nodes": 9000,
        "crossing": {
            "uncontrolled": 6000,
            "traffic_signals": 1200,
            "unmarked": 1400,
            "marked": 50,
            "other": 10,
            "absent": 340,
        },
        "markings": {"zebra": 7200, "no": 800, "yes": 20, "other": 5, "absent": 975},
        "signals": {"yes": 1150, "no": 6300, "other": 0, "absent": 1550},
        "status": {"complete": 7400, "legacy": 1300, "partial": 50, "missing": 250},
        "complete_pct": 82.22,
        "with_crossing": 8660,
        "with_crossing_pct": 96.22,
        "with_markings": 8025,
        "with_markings_pct": 89.17,
        "with_signals": 7450,
        "with_signals_pct": 82.78,
    },
    "od_sampling": {"od_points": 5000},
    "routing": {"avg_distance_m": 1234.5, "routed_trips": 25000, "routing_time_s": 42.3},
    "sidewalk_gaps": {
        "roads_analysed": 8000,
        "skipped_no_sidewalk": 1,
        "both_sides": 5000,
        "one_side_gap": 2000,
        "neither_side": 1000,
        "both_length_km": 800.5,
        "gap_length_km": 300.2,
        "neither_length_km": 100.1,
        "footway_filter": {
            "kept": 10000,
            "kept_sidewalk": 6000,
            "kept_link": 1000,
            "kept_crossing": 2000,
            "kept_traffic_island": 300,
            "kept_pedestrian": 500,
            "kept_cycleway_foot": 200,
        },
    },
    "sidewalk_roads": {
        "total_road_ways": 15000,
        "by_status": dict(zip(STATUSES, (4000, 3000, 2000, 1500, 4500))),
        "km_by_status": dict(zip(STATUSES, (400.5, 300.2, 200.1, 150.3, 450.7))),
        "pct_by_status": dict(zip(STATUSES, (26.7, 20.0, 13.3, 10.0, 30.0))),
        "separate_all_sides": {"pct": 35.5},
        "documentation": {
            "total": 17000,
            "documented": 8500,
            "documented_pct": 50.0,
            "partial": 850,
            "partial_pct": 5.0,
            "untagged": 7650,
            "untagged_pct": 45.0,
        },
    },
}


def _entry(date, kind, step):
    by_type = {
        hw: {"total": 1000 + step, "separate": 300 + step, "yes_or_both": 200, "partial": 100, "no_explicit": 50}
        for hw in ("residential", "tertiary", "secondary", "primary")
    }
    return {
        "date": date,
        "type": kind,
        "ped_km": 2000.5 + step,
        "road_km": 1800.2,
        "cycleway_km": 70.4 + step,
        "km_by_highway": {
            "footway": 1500.5 + step,
            "pedestrian": 80.1,
            "steps": 12.3,
            "cycleway": 70.4,
            "residential": 900.2,
            "tertiary": 300.1,
            "secondary": 200.4,
            "primary": 150.2,
        },
        "footway_ways": 20000 + step,
        "footway_sidewalk": 9000 + step,
        "footway_crossing": 6000,
        "footway_link": 1500,
        "footway_traffic_island": 300,
        "footway_other": 100,
        "footway_no_subtag": 3100,
        "crossing_nodes": 9000 + step,
        "crossing_continuous": 120,
        "crossing_tagged_pct": 70.5 + step / 10,
        "sidewalk_documented_pct": 60.2 + step / 10,
        "sidewalk_separate_pct": 30.1,
        "crossing_tactile_tagged_pct": 40.3,
        "kerb_nodes": 5000 + step,
        "kerb_tagged_pct": 72.1,
        "kerb_tactile_pct": 83.4,
        "footway_surface_pct": 55.5,
        "footway_smoothness_pct": 20.2,
        "road_ways": 15000,
        "road_sidewalk_separate": 4000,
        "road_sidewalk_yes_or_both": 3000,
        "road_sidewalk_partial": 1500,
        "road_sidewalk_no_explicit": 500,
        "road_sidewalk_by_type": by_type,
        **_crossing_tags(step),
    }


def _crossing_tags(step):
    if step < 5:
        return {}
    return {
        "crossing_values": {
            "uncontrolled": 6000 + step,
            "traffic_signals": 1200,
            "unmarked": 1400,
            "marked": 50,
            "other": 10,
            "absent": 340 - step,
        },
        "crossing_status": {"complete": 7400 + step, "legacy": 1300 - step, "partial": 50, "missing": 250},
        "crossing_complete_pct": 82.2 + step / 100,
        "crossing_value_pct": 96.2 + step / 100,
        "crossing_markings_pct": 89.1,
        "crossing_signals_pct": 82.7,
    }


HISTORY = [
    _entry("2026-08-01", "monthly", 0),
    _entry("2026-09-01", "monthly", 5),
    _entry("2026-10-01", "monthly", 10),
    _entry("2026-11-07", "daily", 12),
]

RAW_KEY = re.compile(r"\b(?:stats|evolution|common|header|meta|layer)\.[a-z]\w*(?:\.\w+)*")
FRENCH_LETTERS = re.compile(r"[àâçéèêëîïôûùüœ]", re.IGNORECASE)
WAIT_FOR_PAGE = "() => window.__charts.length > 0 || document.body.innerText.includes('rror')"


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    site = tmp_path_factory.mktemp("site")
    langs = list(build_site.load_languages()["languages"])
    build_site.build(site, langs=langs)
    (site / "stats.json").write_text(json.dumps(STATS), encoding="utf-8")
    (site / "history.json").write_text(json.dumps(HISTORY), encoding="utf-8")
    (site / "state.txt").write_text("build_timestamp=2026-11-08T01:15:00Z\n", encoding="utf-8")
    with serve(site) as url:
        yield url


def _render(browser, url):
    page = browser.new_page()
    errors, warnings = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: warnings.append(m.text) if m.type == "warning" else None)
    page.route("**/chart.umd.js", lambda r: r.fulfill(body=_CHART_STUB, content_type="text/javascript"))
    page.goto(url)
    page.wait_for_function(WAIT_FOR_PAGE, timeout=10000)
    page.evaluate("document.querySelectorAll('details').forEach((d) => { d.open = true; })")
    page.wait_for_timeout(200)
    text = page.inner_text("body")
    charts = page.evaluate("window.__charts")
    page.close()
    return text, charts, errors, warnings


def _chart_texts(charts):
    texts = []
    for data in charts:
        texts += [str(label) for label in data.get("labels", [])]
        texts += [str(ds.get("label", "")) for ds in data.get("datasets", [])]
    return texts


PAGES_UNDER_TEST = {"stats.html": "Documentation dans OSM", "evolution.html": "Période d'analyse"}


@pytest.mark.parametrize("page", PAGES_UNDER_TEST)
@pytest.mark.parametrize("lang", list(build_site.load_languages()["languages"]))
def test_page_renders_fully_translated(server, browser, lang, page):
    folder = build_site.load_languages()["languages"][lang]["path"]
    text, charts, errors, warnings = _render(browser, server + folder + page)
    assert errors == []
    assert [w for w in warnings if "[i18n]" in w] == []
    assert charts
    for shown in [text, *_chart_texts(charts)]:
        assert "{{" not in shown
        leaked = RAW_KEY.search(shown)
        assert leaked is None, leaked and leaked.group(0)
        for bad in _BAD_TEXT:
            assert bad not in shown
    if lang == "fr":
        assert PAGES_UNDER_TEST[page] in text
    if lang == "en":
        leftovers = [s for s in [text, *_chart_texts(charts)] if FRENCH_LETTERS.search(s)]
        assert leftovers == []


def test_stats_numbers_follow_the_page_locale(server, browser):
    fr_text = _render(browser, server + "fr/stats.html")[0]
    en_text = _render(browser, server + "stats.html")[0]
    assert re.search(r"4\s321,5", fr_text)
    assert "4,321.5" in en_text
    assert re.search(r"45,0\s%", fr_text)
    assert "45.0%" in en_text
    assert "1 exclue (sidewalk=no documenté)" in fr_text


def _stats_page(browser, server, stats):
    page = browser.new_page()
    page.route("**/chart.umd.js", lambda r: r.fulfill(body=_CHART_STUB, content_type="text/javascript"))
    page.route("**/stats.json", lambda r: r.fulfill(body=json.dumps(stats), content_type="application/json"))
    page.goto(server + "stats.html")
    page.wait_for_function(WAIT_FOR_PAGE, timeout=10000)
    return page


def _defects(page):
    return page.evaluate(
        """() => Object.fromEntries([...document.querySelectorAll('.defect')].map((row) => [
      row.dataset.target,
      [Number(row.querySelector('.defect-count').textContent.replace(/\\D/g, '')), row.getAttribute('href')],
    ]))"""
    )


def _linked(counts: dict[str, int]) -> dict[str, list]:
    return {target: [count, f"./?layer={target}"] for target, count in counts.items()}


def test_stats_page_opens_with_the_defects_and_links_each_one_to_its_layer(server, browser):
    page = _stats_page(browser, server, STATS)
    assert page.evaluate("document.querySelector('#content > .section').id") == "defects"
    assert _defects(page) == {
        **_linked(
            {
                "missing-crossings:missing_way": 300,
                "missing-crossings:missing_tag": 200,
                "missing-crossings:wrong_tag": 50,
                "footway-crossing-candidates": 12,
                "kerb-issues:kerb_missing": 6948,
                "kerb-issues:kerb_untagged": 1918,
                "tactile-paving-issues": 583,
                "graph-islands:unjoined": 20,
                "graph-islands:isolated": 253,
                "sidewalk-gaps": 2000,
            }
        ),
        "graph-islands:level": [0, None],
    }
    page.close()


def test_every_defect_of_the_shared_config_has_a_count(server, browser):
    page = _stats_page(browser, server, STATS)
    configured = page.evaluate(
        """async () => (await import(new URL('./map/quality-layers.js', location.href).href)).DEFECT_GROUPS
      .flatMap(({ defects }) => defects.map(({ target }) => target))"""
    )
    assert list(_defects(page)) == configured
    page.close()


def test_stats_page_leaves_out_the_defects_missing_from_the_data(server, browser):
    kept = {k: v for k, v in STATS.items() if k not in ("tactile_paving_issues", "footway_connectivity_candidates")}
    page = _stats_page(browser, server, {**kept, "graph": {"nodes": 1, "edges": 1}})
    assert set(_defects(page)) == {
        "missing-crossings:missing_way",
        "missing-crossings:missing_tag",
        "missing-crossings:wrong_tag",
        "sidewalk-gaps",
    }
    page.close()


def _headline(page, selector):
    return page.evaluate(
        """(selector) => [...document.querySelectorAll(selector)].map((card) => [
      card.querySelector('.delta-label').textContent,
      card.querySelector('.delta-val').textContent,
    ])""",
        selector,
    )


def test_both_pages_open_with_the_same_four_figures(server, browser):
    stats = _stats_page(browser, server, STATS)
    evolution = _evolution(browser, server, HISTORY)
    figures = _headline(stats, "#documentation .headline-grid .delta")
    assert len(figures) == 4
    assert figures == _headline(evolution, "#headline .delta")
    evolution.close()
    stats.close()


def test_stats_figures_give_the_change_since_the_last_monthly_snapshot(server, browser):
    page = _stats_page(browser, server, STATS)
    assert _changes(page, "#documentation .headline-grid .delta") == [
        [[0.2, True]],
        [[0.0, False]],
        [[0.2, True]],
        [[2.0, False]],
    ]
    page.close()


def test_every_stats_figure_opens_its_curve(server, browser):
    page = _stats_page(browser, server, STATS)
    links = page.evaluate("() => [...document.querySelectorAll('.delta-link')].map((a) => a.getAttribute('href'))")
    page.close()
    assert len(links) == 4
    for link in links:
        page = _evolution(browser, server, HISTORY, link.removeprefix("./evolution.html"))
        chart = link.partition("#")[2]
        page.wait_for_function(
            "(id) => Math.abs(document.getElementById(id).closest('.chart-card').getBoundingClientRect().top) < 2"
            " || window.scrollY + window.innerHeight >= document.body.scrollHeight - 2",
            arg=chart,
            timeout=5000,
        )
        assert page.locator(f"#{chart}").is_visible()
        page.close()


def test_stats_page_works_without_the_history(server, browser):
    page = browser.new_page()
    page.route("**/chart.umd.js", lambda r: r.fulfill(body=_CHART_STUB, content_type="text/javascript"))
    page.route("**/history.json*", lambda r: r.fulfill(status=404, body=""))
    page.goto(server + "stats.html")
    page.wait_for_function(WAIT_FOR_PAGE, timeout=10000)
    assert [value for _, value in _headline(page, "#documentation .delta")] == ["50.0%"]
    assert page.locator(".delta-link").count() == 0
    assert page.locator("#documentation .indicator").count() == 4
    page.close()


def test_the_technical_figures_are_folded(server, browser):
    page = _stats_page(browser, server, STATS)
    assert page.locator("details").count() == 1
    assert page.locator("details[open]").count() == 0
    assert page.locator("details #c-hw").count() == 1
    page.close()


def _indicators(page):
    return page.evaluate(
        "() => [...document.querySelectorAll('.indicator .v')].map((el) => parseFloat(el.textContent))"
    )


def test_crossing_rates_only_count_the_crossings_they_apply_to(server, browser):
    page = _stats_page(browser, server, STATS)
    assert _indicators(page)[:2] == [90.0, 80.0]
    page.close()


def test_connected_crossings_are_left_out_until_the_data_has_them(server, browser):
    stats = json.loads(json.dumps(STATS))
    del stats["missing_crossings"]["crossing_connected"]
    page = _stats_page(browser, server, stats)
    assert len(_indicators(page)) == 3
    assert _indicators(page)[0] == 80.0
    page.close()


def test_stats_page_works_with_the_data_published_before_the_documentation_block(server, browser):
    stats = json.loads(json.dumps(STATS))
    del stats["sidewalk_roads"]["documentation"]
    page = _stats_page(browser, server, stats)
    assert page.locator("#documentation .kpi-val").all_inner_texts() == ["—", "—", "—"]
    assert page.locator(".indicator").count() == 4
    page.close()


def test_evolution_dates_and_plurals_follow_the_page_locale(server, browser):
    fr_text = _render(browser, server + "fr/evolution.html")[0]
    en_text = _render(browser, server + "evolution.html")[0]
    assert "4 relevés couvrant" in fr_text
    assert "4 snapshots covering" in en_text
    assert "1 Aug 2026" in en_text
    assert re.search(r"1\s(?:er\s)?août\s2026", fr_text)
    assert "4 points shown (zoom active)" in en_text or "Full period · 4 points" in en_text


def _evolution(browser, server, history, link=""):
    page = browser.new_page()
    page.route("**/chart.umd.js", lambda r: r.fulfill(body=_CHART_STUB, content_type="text/javascript"))
    page.route("**/history.json*", lambda r: r.fulfill(body=json.dumps(history), content_type="application/json"))
    page.goto(server + "evolution.html" + link)
    page.wait_for_selector("#headline .delta")
    return page


def _changes(page, selector):
    return page.evaluate(
        """(selector) => [...document.querySelectorAll(selector)].map((card) =>
      [...card.querySelectorAll('.delta-sub')].map((line) => [
        parseFloat(line.textContent.replace(',', '')),
        line.classList.contains('up'),
      ]))""",
        selector,
    )


def _moved(date, kind, **changes):
    return {**_entry(date, kind, 0), **changes}


def test_evolution_opens_with_four_figures_over_the_period_and_twelve_months(server, browser):
    history = [
        _moved("2025-11-01", "monthly", sidewalk_documented_pct=40.0, crossing_tactile_tagged_pct=42.0, ped_km=1900.0),
        _moved("2026-09-01", "monthly", sidewalk_documented_pct=48.0, crossing_tactile_tagged_pct=41.0, ped_km=2000.0),
        _moved("2026-11-07", "daily", sidewalk_documented_pct=50.0, crossing_tactile_tagged_pct=40.0, ped_km=2010.0),
    ]
    page = _evolution(browser, server, history)
    assert _changes(page, "#headline .delta") == [
        [[2.0, True], [10.0, True]],
        [[-1.0, False], [-2.0, False]],
        [[0.0, False], [0.0, False]],
        [[10.0, False], [110.0, False]],
    ]
    assert page.locator("details[open]").count() == 0
    assert page.locator("details #deltas .delta").count() == 5
    page.close()


def test_evolution_leaves_out_the_twelve_months_without_a_snapshot_close_to_that_date(server, browser):
    page = _evolution(browser, server, HISTORY)
    assert [len(card) for card in _changes(page, "#headline .delta")] == [1, 1, 1, 1]
    page.close()


def test_evolution_with_a_single_snapshot_shows_the_values_alone(server, browser):
    page = _evolution(browser, server, HISTORY[:1])
    assert _changes(page, "#headline .delta") == [[], [], [], []]
    page.close()


def _picked(page, chart, value):
    page.evaluate("window.__charts.length = 0")
    page.select_option(f"#{chart}-view", value)
    return page.evaluate("window.__charts.map((c) => c.datasets.map((d) => d.label))")


def test_one_chart_shows_the_network_three_ways_and_one_the_tags_three_ways(server, browser):
    page = _evolution(browser, server, HISTORY)
    page.evaluate("document.querySelectorAll('details').forEach((d) => { d.open = true; })")
    assert _picked(page, "c-network", "highway")[0][:2] == ["footway", "cycleway"]
    assert len(_picked(page, "c-network", "all")[0]) == 3
    assert len(_picked(page, "c-network", "pedestrian")[0]) == 1
    assert _picked(page, "c-composition", "sidewalk")[0][0] == "separate"
    assert len(_picked(page, "c-composition", "footway")[0]) == 6
    page.select_option("#c-network-view", "all")
    page.evaluate("window.__charts.length = 0")
    page.click("#period-reset")
    drawn = page.evaluate("window.__charts.map((c) => c.datasets.map((d) => d.label))")
    assert len(drawn[1]) == 3
    page.close()


def test_a_chart_hidden_by_missing_data_comes_back_with_the_next_choice(server, browser):
    history = [{**entry, "road_sidewalk_by_type": {}} for entry in HISTORY]
    page = _evolution(browser, server, history)
    page.evaluate("document.querySelectorAll('details').forEach((d) => { d.open = true; })")
    page.select_option("#c-composition-view", "roadType")
    assert page.is_visible("#c-composition-note") and not page.is_visible("#c-composition-wrap")
    page.select_option("#c-composition-view", "sidewalk")
    assert page.is_visible("#c-composition-wrap") and not page.is_visible("#c-composition-note")
    page.close()


def test_the_kerb_chart_starts_with_the_first_kerb_and_gives_way_to_a_note_without_any(server, browser):
    before = [{**HISTORY[0], "kerb_nodes": 0, "kerb_tagged_pct": 0.0, "kerb_tactile_pct": 0.0}]
    old = {k: v for k, v in HISTORY[1].items() if not k.startswith("kerb_")}
    page = _evolution(browser, server, [*before, old, *HISTORY[2:]])
    kerbs = "window.__charts.filter((c) => c.datasets[0].label === 'kerb=*').map((c) => c.datasets.map((d) => d.data))"
    assert page.evaluate(kerbs) == [[[None, None, 72.1, 72.1], [None, None, 83.4, 83.4]]]
    assert page.is_visible("#c-kerb-wrap") and not page.is_visible("#c-kerb-note")
    page.close()
    page = _evolution(browser, server, [*before, old])
    assert page.evaluate(kerbs) == []
    assert page.is_visible("#c-kerb-note") and not page.is_visible("#c-kerb-wrap")
    page.close()


def _defect_entry(entry, crossings):
    return {
        **entry,
        "defects": {
            "rules": 1,
            "missing_crossings": {
                "missing_crossing_way": crossings,
                "missing_crossing_tag": 90,
                "wrong_crossing_tag": 60,
            },
            "footway_connectivity_candidates": {"flagged": 11},
            "tactile_paving_issues": {"flagged": 600, "kerb_missing_points": 7000, "kerb_untagged_points": 2000},
            "sidewalk_gaps": {"one_side_gap": 2400},
            "graph": {"components": {"islands_unjoined": 25, "islands_isolated": 260, "level_discontinuities": 5}},
        },
    }


def _defect_lines(page, group):
    page.evaluate("window.__charts.length = 0")
    page.select_option("#c-defects-view", group)
    return page.evaluate("window.__charts[0] && window.__charts[0].datasets.map((d) => d.data)")


def test_the_remaining_defects_end_with_the_counts_of_the_day(server, browser):
    page = _evolution(browser, server, [*HISTORY[:2], _defect_entry(HISTORY[2], 40), HISTORY[3]])
    assert page.evaluate("[...document.querySelectorAll('#c-defects-view option')].map((o) => o.value)") == [
        "crossings",
        "kerbs",
        "network",
        "sidewalks",
    ]
    assert _defect_lines(page, "sidewalks") == [[None, None, 2400, 2000]]
    assert _defect_lines(page, "network") == [[None, None, 25, 20], [None, None, 260, 253], [None, None, 5, 0]]
    assert _defect_lines(page, "crossings")[0] == [None, None, 40, 300]
    page.close()


def test_the_remaining_defects_give_way_to_a_note_without_any_count(server, browser):
    page = _evolution(browser, server, HISTORY[:3])
    assert page.is_visible("#c-defects-note") and not page.is_visible("#c-defects-wrap")
    page.close()
