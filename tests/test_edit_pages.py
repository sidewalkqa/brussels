import hashlib
import re

import pytest

import build_site
from build_site import DEV_API, DEVTEST_LAND, DEVTEST_PAGE, PROD_LAND, ROOT, SITE_URL, devtest_path, edit_pages

OSM_API_JS = "vendor/osm-api-4.0.1/index.min.js"
PROD_HOSTS = build_site.PROD_HOSTS


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    out = tmp_path_factory.mktemp("site")
    build_site.build(out, lastmod="2026-11-09")
    return out.resolve()


@pytest.fixture(scope="module")
def prod_site(tmp_path_factory):
    out = tmp_path_factory.mktemp("prod-site")
    build_site.build(out, lastmod="2026-12-05", edit_prod=True)
    return out.resolve()


def _public_index_pages():
    config = build_site.load_languages()
    return [config["languages"][lang]["path"] + "index.html" for lang in build_site.published_languages(config)]


def _html(path):
    return path.read_text(encoding="utf-8")


def _csp(html):
    found = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', html)
    assert found
    content = found.group(1)
    return {d.split()[0]: d.split()[1:] for d in (p.strip() for p in content.split(";")) if d}


def _local_refs(html):
    return re.findall(r'(?:src|href)="(\.\./[^"#?]+|\./[^"#?]+)"', html)


def test_devtest_page_is_rendered_hidden_and_in_dev(site):
    html = _html(site / DEVTEST_PAGE)
    assert 'data-edit-env="dev"' in html
    assert '<meta name="robots" content="noindex, nofollow" />' in html
    assert 'id="edit-panel"' in html
    assert f'<link rel="canonical" href="{SITE_URL}{DEVTEST_PAGE}" />' in html


def test_public_pages_carry_no_edit_code(site):
    for page in build_site.PAGES:
        html = _html(site / page)
        assert "data-edit-env" not in html
        assert "edit/main.js" not in html
        assert "osm-api" not in html
        assert 'name="robots"' not in html


def test_devtest_may_reach_the_dev_api_and_never_production(site):
    csp = _csp(_html(site / DEVTEST_PAGE))
    assert DEV_API in csp["connect-src"]
    for host in PROD_HOSTS:
        assert host not in csp["connect-src"]
    index_csp = _csp(_html(site / "index.html"))
    assert DEV_API not in index_csp["connect-src"]
    for directive, sources in index_csp.items():
        assert set(sources) <= set(csp[directive]), directive


def test_prod_editor_is_off_by_default(site):
    assert not (site / PROD_LAND).exists()
    assert not (site / "test-api" / "beta.html").exists()
    assert build_site.edit_prod_enabled({}) is False
    assert build_site.edit_prod_enabled({"BPN_EDIT_PROD": "on"}) is True
    with pytest.raises(ValueError, match="BPN_EDIT_PROD"):
        build_site.edit_prod_enabled({"BPN_EDIT_PROD": "maybe"})


def test_public_map_carries_the_prod_editor_in_every_language_when_switched_on(prod_site):
    for page in _public_index_pages():
        html = _html(prod_site / page)
        assert 'data-edit-env="prod"' in html, page
        assert 'id="edit-panel"' in html, page
        assert 'name="robots"' not in html, page
        assert "test-api" not in html, page
        assert 'class="edit-env"' not in html, page
        assert "devtest" not in html, page
    for page in build_site.PAGES[1:]:
        assert "data-edit-env" not in _html(prod_site / page), page


def test_public_map_may_reach_production_and_never_the_dev_api(prod_site):
    csp = _csp(_html(prod_site / "index.html"))
    for host in PROD_HOSTS:
        assert host in csp["connect-src"]
    assert DEV_API not in csp["connect-src"]
    dev_csp = _csp(_html(prod_site / DEVTEST_PAGE))
    for directive, sources in dev_csp.items():
        assert directive == "connect-src" or sources == csp[directive], directive
    assert set(dev_csp["connect-src"]) - {DEV_API} == set(csp["connect-src"]) - set(PROD_HOSTS)
    for page in _public_index_pages():
        assert _csp(_html(prod_site / page)) == csp, page


def test_prod_land_page_sits_at_the_site_root(prod_site):
    html = _html(prod_site / PROD_LAND)
    assert 'data-edit-env="prod"' in html
    assert _csp(html) == _csp(_html(prod_site / DEVTEST_LAND))
    assert '<meta name="robots" content="noindex, nofollow" />' in html
    assert 'src="./edit/land.js"' in html
    env_js = (ROOT / "edit" / "env.js").read_text(encoding="utf-8")
    assert 'landingPage: "land.html",\n    landingDir: "",' in env_js
    assert 'landingPage: "land.html",\n    landingDir: "test-api/",' in env_js


def test_robots_never_name_the_test_pages(site):
    assert "test-api" not in _html(site / "robots.txt")


def test_devtest_loads_the_guarded_editor_before_the_map(site):
    html = _html(site / DEVTEST_PAGE)
    osm_api = html.index(f'src="../{OSM_API_JS}"')
    editor = html.index('src="../edit/main.js"')
    map_main = html.index('src="../map/main.js"')
    assert osm_api < editor < map_main


def test_every_local_reference_of_the_edit_pages_exists(site, prod_site):
    for root, page in [
        (site, DEVTEST_PAGE),
        (site, DEVTEST_LAND),
        (prod_site, PROD_LAND),
        *[(prod_site, p) for p in _public_index_pages()],
    ]:
        path = root / page
        for ref in _local_refs(_html(path)):
            target = (path.parent / ref).resolve()
            assert (target / "index.html" if ref.endswith("/") else target).is_file(), (page, ref)


def test_devtest_navigation_reaches_the_french_pages(site):
    html = _html(site / DEVTEST_PAGE)
    assert 'href="../fr/stats.html"' in html
    assert "about.html" not in html


def test_land_page_runs_no_inline_script_and_fetches_nothing(site):
    html = _html(site / DEVTEST_LAND)
    csp = _csp(html)
    assert csp["default-src"] == ["'none'"]
    assert csp["script-src"] == ["'self'"]
    assert "connect-src" not in csp
    assert re.findall(r"<script(?![^>]*\bsrc=)[^>]*>", html) == []
    assert 'src="../edit/land.js"' in html
    assert 'data-edit-env="dev"' in html
    assert '<meta name="robots" content="noindex, nofollow" />' in html


def test_land_page_has_a_message_for_every_verdict(site):
    html = _html(site / DEVTEST_LAND)
    for verdict in ("working", "ok", "missing", "expired", "mismatch", "denied", "nocode"):
        assert f'id="land-{verdict}"' in html


def test_test_pages_stay_out_of_the_sitemap(site):
    sitemap = _html(site / "sitemap.xml")
    assert "test-api" not in sitemap


def test_editor_notes_and_tooling_are_not_published(site):
    assert not (site / "edit" / "TESTING.md").exists()
    assert not (site / "edit" / "package.json").exists()
    assert (site / "edit" / "main.js").is_file()
    assert (site / "vendor" / "osm-api-4.0.1" / "LICENSE").is_file()


def test_served_osm_api_is_the_installed_package(site):
    served = (site / OSM_API_JS).read_bytes()
    installed = (ROOT / "node_modules" / "osm-api" / "dist" / "index.min.js").read_bytes()
    assert hashlib.sha256(served).digest() == hashlib.sha256(installed).digest()


def test_devtest_panel_has_a_queue(site):
    assert 'id="edit-queue"' in _html(site / DEVTEST_PAGE)


def test_only_raster_basemaps_name_their_imagery_for_changesets():
    src = (ROOT / "map" / "basemaps.js").read_text(encoding="utf-8")
    block = src[src.index("export const BASEMAPS = [") : src.index("export const BASEMAP_STORAGE_KEY")]
    entries = re.split(r"\n  \{", block)[1:]
    assert len(entries) >= 4
    for entry in entries:
        assert ("osmName:" in entry) == ("wms:" in entry), entry[:60]
    assert re.findall(r'osmName: "([^"]+)"', block) == ["UrbIS Ortho", "Digitaal Vlaanderen preliminary aerial imagery"]
    assert src.count("if (bm.osmName) store.imageryUsed.add(bm.osmName);") == 2


def test_dev_pages_exist_in_every_published_language_with_a_working_switch(site):
    edit_env = "dev"
    config = build_site.load_languages()
    pages = edit_pages(config, edit_env)
    langs = build_site.published_languages(config)
    assert sorted(spec["lang"] for spec in pages.values()) == sorted(langs)
    assert devtest_path(build_site.DEVTEST_LANG) == DEVTEST_PAGE
    assert set(build_site.all_edit_pages(config)) == set(pages)
    main_page = DEVTEST_PAGE
    other_pages: list[str] = []
    for path, spec in pages.items():
        html = _html(site / path)
        assert f'<html lang="{spec["lang"]}"' in html
        assert 'class="lang-switch"' in html
        assert re.search(rf'href="[^"]+" lang="{spec["lang"]}"[^>]*aria-current="true"', html)
        for other in pages:
            href = "./" + other.rsplit("/", 1)[-1]
            assert f'href="{href}"' in html
            assert (site / path).parent.joinpath(href).resolve().is_file()
        for other in other_pages:
            assert f'href="./{other.rsplit("/", 1)[-1]}"' not in html
        assert _csp(html) == _csp(_html(site / main_page))
        assert f'data-edit-env="{edit_env}"' in html
        assert '<meta name="robots" content="noindex, nofollow" />' in html


def test_editing_lives_in_its_own_panel_outside_the_header(site):
    html = _html(site / DEVTEST_PAGE)
    header = html[html.index('<div id="header"') : html.index('<div id="route-panel"')]
    assert 'id="edit-panel"' not in header
    dock = html[html.index('<aside id="edit-dock"') : html.index("</aside>")]
    for part in ("edit-dock-toggle", "edit-auth", "edit-status", "edit-detail", "edit-queue"):
        assert f'id="{part}"' in dock


ALLOWLIST_ON = {
    "BPN_EDIT_ALLOWLIST": "on",
    "BPN_EDIT_ALLOWED_UIDS_DEV": "77, 12 77",
    "BPN_EDIT_ALLOWED_UIDS_PROD": "9001",
}


def _html_tag(html):
    found = re.search(r"<html[^>]*>", html)
    assert found
    return found.group(0)


def test_edit_allowlist_is_closed_unless_switched_off_explicitly():
    closed = {"dev": {"restricted": True, "uids": []}, "prod": {"restricted": True, "uids": []}}
    assert build_site.edit_access({}) == closed
    assert (
        build_site.edit_access(
            {"BPN_EDIT_ALLOWLIST": " ", "BPN_EDIT_ALLOWLIST_DEV": "", "BPN_EDIT_ALLOWLIST_PROD": "\t"}
        )
        == closed
    )
    for off in ("off", "OFF", "false", "0", "no", " off "):
        access = build_site.edit_access({"BPN_EDIT_ALLOWLIST": off, "BPN_EDIT_ALLOWED_UIDS_DEV": "5"})
        assert access["dev"] == {"restricted": False, "uids": []}, off


def test_edit_allowlist_on_keeps_each_environment_to_its_own_uids():
    access = build_site.edit_access(ALLOWLIST_ON)
    assert access == {"dev": {"restricted": True, "uids": [77, 12]}, "prod": {"restricted": True, "uids": [9001]}}
    assert build_site.edit_access({"BPN_EDIT_ALLOWLIST": "on"}) == {
        "dev": {"restricted": True, "uids": []},
        "prod": {"restricted": True, "uids": []},
    }


def test_each_environment_has_its_own_allowlist_switch():
    access = build_site.edit_access(
        {"BPN_EDIT_ALLOWLIST_PROD": "on", "BPN_EDIT_ALLOWED_UIDS_PROD": "9001", "BPN_EDIT_ALLOWED_UIDS_DEV": "5"}
    )
    assert access == {"dev": {"restricted": True, "uids": [5]}, "prod": {"restricted": True, "uids": [9001]}}
    access = build_site.edit_access(
        {"BPN_EDIT_ALLOWLIST_DEV": "on", "BPN_EDIT_ALLOWLIST_PROD": "off", "BPN_EDIT_ALLOWED_UIDS_DEV": "5"}
    )
    assert access == {"dev": {"restricted": True, "uids": [5]}, "prod": {"restricted": False, "uids": []}}
    assert build_site.edit_access_summary(access) == "edit allowlist: dev on, 1 uid(s); prod off"


def test_an_environment_switch_overrides_the_shared_one_which_stays_the_fallback():
    access = build_site.edit_access(
        {"BPN_EDIT_ALLOWLIST": "on", "BPN_EDIT_ALLOWLIST_DEV": "off", "BPN_EDIT_ALLOWED_UIDS_PROD": "9001"}
    )
    assert access == {"dev": {"restricted": False, "uids": []}, "prod": {"restricted": True, "uids": [9001]}}
    access = build_site.edit_access(
        {"BPN_EDIT_ALLOWLIST": "on", "BPN_EDIT_ALLOWLIST_PROD": "  ", "BPN_EDIT_ALLOWED_UIDS_PROD": "9001"}
    )
    assert access["prod"] == {"restricted": True, "uids": [9001]}


@pytest.mark.parametrize(
    "environ, message",
    [
        ({"BPN_EDIT_ALLOWLIST": "maybe"}, "BPN_EDIT_ALLOWLIST"),
        ({"BPN_EDIT_ALLOWLIST_PROD": "yes please"}, "BPN_EDIT_ALLOWLIST_PROD"),
        ({"BPN_EDIT_ALLOWLIST": "on", "BPN_EDIT_ALLOWED_UIDS_DEV": "12 abc"}, "BPN_EDIT_ALLOWED_UIDS_DEV"),
        ({"BPN_EDIT_ALLOWLIST": "on", "BPN_EDIT_ALLOWED_UIDS_PROD": "0"}, "BPN_EDIT_ALLOWED_UIDS_PROD"),
        ({"BPN_EDIT_ALLOWED_UIDS_DEV": "-4"}, "BPN_EDIT_ALLOWED_UIDS_DEV"),
    ],
)
def test_a_mistyped_allowlist_stops_the_build(environ, message):
    with pytest.raises(ValueError, match=message):
        build_site.edit_access(environ)


def test_a_mistyped_allowlist_fails_the_command_line_build(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("BPN_EDIT_ALLOWLIST", "yes please")
    assert build_site.main(["--out", str(tmp_path / "site")]) == 1
    assert "BPN_EDIT_ALLOWLIST" in capsys.readouterr().err


def test_an_empty_list_with_the_allowlist_on_is_announced(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("BPN_EDIT_ALLOWLIST", "on")
    monkeypatch.setenv("BPN_EDIT_ALLOWED_UIDS_DEV", "77")
    monkeypatch.delenv("BPN_EDIT_ALLOWED_UIDS_PROD", raising=False)
    assert build_site.main(["--out", str(tmp_path / "site")]) == 0
    out = capsys.readouterr()
    assert "edit allowlist: dev on, 1 uid(s); prod on, 0 uid(s)" in out.out
    assert "BPN_EDIT_ALLOWED_UIDS_PROD is empty" in out.err


def test_an_open_build_says_so_on_the_edit_page_and_lists_no_uid(site):
    assert 'data-edit-allowlist="off"' in _html_tag(_html(site / DEVTEST_PAGE))
    for path in [DEVTEST_PAGE, "index.html", DEVTEST_LAND]:
        assert "data-edit-allowed-uids" not in _html(site / path), path
    for path in ["index.html", DEVTEST_LAND]:
        assert "data-edit-allowlist" not in _html(site / path), path


def test_a_build_without_any_allowlist_variable_closes_every_edit_page(tmp_path):
    out = tmp_path / "site"
    build_site.build(out, lastmod="2026-11-23", access=build_site.edit_access({}), edit_prod=True)
    config = build_site.load_languages()
    for path in [*edit_pages(config, "dev"), *_public_index_pages()]:
        tag = _html_tag(_html(out / path))
        assert 'data-edit-allowlist="on"' in tag, path
        assert 'data-edit-allowed-uids=""' in tag, path


def test_the_build_warns_when_no_allowlist_variable_is_set(monkeypatch, tmp_path, capsys):
    for name in ("BPN_EDIT_ALLOWLIST", "BPN_EDIT_ALLOWLIST_DEV", "BPN_EDIT_ALLOWLIST_PROD"):
        monkeypatch.delenv(name, raising=False)
    assert build_site.main(["--out", str(tmp_path / "site")]) == 0
    out = capsys.readouterr()
    assert "edit allowlist: dev on, 0 uid(s); prod on, 0 uid(s)" in out.out
    assert "BPN_EDIT_ALLOWED_UIDS_DEV is empty" in out.err


def test_allowlist_reaches_each_edit_page_with_its_own_environment_uids(tmp_path):
    out = tmp_path / "site"
    build_site.build(out, lastmod="2026-11-23", access=build_site.edit_access(ALLOWLIST_ON), edit_prod=True)
    config = build_site.load_languages()
    for paths, uids in ((list(edit_pages(config, "dev")), "77 12"), (_public_index_pages(), "9001")):
        for path in paths:
            tag = _html_tag(_html(out / path))
            assert 'data-edit-allowlist="on"' in tag, path
            assert f'data-edit-allowed-uids="{uids}"' in tag, path
    for path in ["stats.html", "about.html", DEVTEST_LAND, PROD_LAND, "404.html"]:
        assert "data-edit-allowlist" not in _html(out / path), path


def test_site_workflow_hands_the_repository_variables_to_the_build():
    workflow = (ROOT / ".github/workflows/site.yml").read_text(encoding="utf-8")
    step = workflow.split("- name: Render pages", 1)[1].split("- name:", 1)[0]
    for var in (
        "BPN_EDIT_PROD",
        "BPN_EDIT_ALLOWLIST",
        "BPN_EDIT_ALLOWLIST_DEV",
        "BPN_EDIT_ALLOWLIST_PROD",
        "BPN_EDIT_ALLOWED_UIDS_DEV",
        "BPN_EDIT_ALLOWED_UIDS_PROD",
    ):
        assert f"{var}: ${{{{ vars.{var} }}}}" in step, var
