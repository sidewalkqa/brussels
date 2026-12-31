import json
import re

import pytest

import build_site

LASTMOD = "2026-12-30"
STATS = {
    "sidewalk_roads": {"documentation": {"documented": 8693, "total": 17699, "documented_pct": 49.12}},
    "missing_crossings": {"missing_crossing_way": 21, "missing_crossing_tag": 98},
}


def _entry(date, documented, ways, kind="monthly"):
    return {
        "date": date,
        "type": kind,
        "sidewalk_documented_pct": documented,
        "ped_km": 2800.4,
        "defects": {"rules": 1, "missing_crossings": {"missing_crossing_way": ways}},
    }


HISTORY = [
    _entry("2026-06-01", 41.01, 60),
    _entry("2026-11-01", 47.9, 43),
    _entry("2026-12-01", 48.52, 22),
    _entry("2026-12-30", 49.12, 21, "daily"),
]


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    folder = tmp_path_factory.mktemp("published")
    (folder / "stats.json").write_text(json.dumps(STATS), encoding="utf-8")
    (folder / "history.json").write_text(json.dumps(HISTORY), encoding="utf-8")
    out = folder / "site"
    langs = list(build_site.load_languages()["languages"])
    build_site.build(out, langs, LASTMOD, pseudo=True, stats=folder / "stats.json", history=folder / "history.json")
    return out


def _paths():
    languages = build_site.load_languages()["languages"].values()
    return [conf["path"] for conf in languages] + [build_site.PSEUDO_CONF["path"]]


def _main(html):
    return html[html.index("<main") : html.index("</main>")]


@pytest.mark.parametrize("path", _paths())
def test_the_figures_are_in_the_html(site, path):
    stats = _main((site / path / "stats.html").read_text(encoding="utf-8"))
    evolution = _main((site / path / "evolution.html").read_text(encoding="utf-8"))
    assert re.search(r"49[.,]1", stats) and re.search(r"8\D?693", stats)
    assert 'data-target="missing-crossings:missing_way"' in stats
    assert 'href="./evolution.html#c-sw-pct"' in stats
    assert re.search(r"41[.,]0", evolution) and re.search(r"48[.,]5", evolution)
    assert evolution.count('<th scope="row">') == 3
    assert evolution.count('class="progress"') == 2
    for main in (stats, evolution):
        assert 'id="loading"' in main
        assert not re.search(r"\{\{|undefined|NaN|summary\.\w+\.\w+", main)


@pytest.mark.parametrize("page", ["stats.html", "evolution.html"])
def test_the_description_carries_the_figure(site, page):
    html = (site / page).read_text(encoding="utf-8")
    description = re.search(r'<meta name="description" content="([^"]+)"', html)
    shared = re.search(r'<meta property="og:description" content="([^"]+)"', html)
    assert description and shared
    assert description[1] == shared[1]
    assert re.search(r"4[89]\.\d%", description[1])


def test_the_pages_are_unchanged_without_data(tmp_path, capsys):
    build_site.build(tmp_path / "plain", ["en"], LASTMOD)
    (tmp_path / "broken.json").write_text("{", encoding="utf-8")
    build_site.build(
        tmp_path / "broken", ["en"], LASTMOD, stats=tmp_path / "absent.json", history=tmp_path / "broken.json"
    )
    assert capsys.readouterr().err.count("[WARN]") == 2
    for page in build_site.PAGES:
        plain = (tmp_path / "plain" / page).read_text(encoding="utf-8")
        assert plain == (tmp_path / "broken" / page).read_text(encoding="utf-8")
        assert 'class="summary"' not in plain


def test_a_failing_prerender_stops_the_build(tmp_path):
    (tmp_path / "history.json").write_text('[{"date": 5}, {"date": 6}]', encoding="utf-8")
    with pytest.raises(ValueError, match=r"prerender\.mjs failed for en"):
        build_site.build(tmp_path / "site", ["en"], LASTMOD, history=tmp_path / "history.json")
