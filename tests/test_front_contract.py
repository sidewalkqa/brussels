import fnmatch
import json
import re

import pytest

import build_site
from config import PED_HIGHWAY_TYPES
from front_contract import (
    APP_STATS_PATHS,
    FILTER_VALUES,
    HISTORY_PATHS,
    LAYER_PROPS,
    PAGES,
    ROOT,
    STATS_HTML_PATHS,
    app_stats_block,
    built_layers,
    chart_ped_types,
    deployed_files,
    filter_values,
    front_js,
    history_reads,
    layer_props,
    layer_sources,
    local_scripts,
    page_js,
    page_text,
    push_trigger_paths,
    quality_layers,
    read_text,
    slim_highway_props,
    stats_reads,
)


def test_stats_html_reads_match_contract():
    assert stats_reads(page_js("stats")) == STATS_HTML_PATHS


def test_app_js_stats_reads_match_contract():
    assert stats_reads(app_stats_block(read_text("map/header-data.js"))) == APP_STATS_PATHS


def test_app_js_layer_properties_match_contract():
    assert layer_props(front_js()) == LAYER_PROPS


def test_app_js_filter_values_match_contract():
    assert filter_values(front_js()) == FILTER_VALUES


def test_quality_layers_and_drawn_layers_are_the_same():
    drawn = {name for name in layer_sources(read_text("map/layers.js")) if not name.startswith(("highway-", "flow-"))}
    assert set(quality_layers(read_text("map/quality-layers.js"))) == drawn


def test_quality_colours_are_written_once():
    colours = set(re.findall(r'color2?: "(#\w{6})"', read_text("map/quality-layers.js")))
    shared = {"#22c55e", "#15803d", "#f97316", "#dc2626"}
    pages = sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / "pages").glob("*.js"))
    popups = sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / "map").glob("popup*.js"))
    layers = (*popups, "map/layers.js", "map/legend.js", "map/type-filters.js", "map/focus.js")
    for name in (*pages, *layers):
        repeated = (colours - shared) & set(re.findall(r"#\w{6}\b", read_text(name)))
        assert repeated <= ({"#eab308", "#9ca3af"} if name == "pages/charts.js" else set()), (name, repeated)


def test_every_layer_read_by_app_js_is_built():
    used = set(layer_sources(front_js()).values())
    assert used <= built_layers(read_text(".github/workflows/build.yml"))


def test_highways_slim_keeps_properties_read_by_app_js():
    kept = slim_highway_props(read_text("scripts/prepare_layers.sh"))
    assert LAYER_PROPS["highways"] <= kept


def test_evolution_history_reads_match_contract():
    assert history_reads(page_js("evolution")) == HISTORY_PATHS


@pytest.mark.parametrize("page", ["stats", "evolution"])
def test_every_chart_has_its_canvas(page):
    src = page_js(page)
    canvases = re.findall(r"chartCard\(\{\s*id: '(c-[\w-]+)'", src)
    drawn = re.findall(r"\bdraw\w+\('(c-[\w-]+)'", src)
    assert len(canvases) == len(set(canvases))
    assert sorted(canvases) == sorted(drawn)


def test_the_pedestrian_types_of_the_charts_match_the_config():
    assert chart_ped_types(read_text("pages/charts.js")) == PED_HIGHWAY_TYPES


def test_every_local_script_is_deployed_and_triggers_a_site_deploy():
    workflow = read_text(".github/workflows/site.yml")
    scripts = set().union(*(local_scripts(page_text(page)) for page in PAGES))
    assert {"lang.js", "map/main.js", "pages/stats.js", "pages/evolution.js"} <= scripts
    libraries = {path for files in build_site.vendor_paths().values() for path in files.values()}
    own = {script for script in scripts if script not in libraries}
    assert own <= deployed_files()
    triggers = push_trigger_paths(workflow)
    for script in own:
        assert any(fnmatch.fnmatch(script, pattern) for pattern in triggers), script
    if scripts & libraries:
        assert "package-lock.json" in triggers


def test_every_site_source_triggers_a_site_deploy():
    triggers = push_trigger_paths(read_text(".github/workflows/site.yml"))
    sources = {"build_site.py", "check_i18n.py", "prerender.mjs", "templates/**", "i18n/**", *deployed_files()}
    for source in sources:
        assert any(source == pattern or fnmatch.fnmatch(source, pattern) for pattern in triggers), source


def test_every_script_folder_triggers_the_tests_and_is_measured():
    workflow = read_text(".github/workflows/tests.yml")
    for folder in build_site.STATIC_DIRS:
        assert workflow.count(f'- "{folder}/**"') == 2, folder
        assert f"--include '{folder}/**'" in workflow, folder


def test_data_pipeline_is_not_triggered_by_site_sources():
    triggers = push_trigger_paths(read_text(".github/workflows/build.yml"))
    assert triggers == {".github/workflows/build.yml", "scripts/**", "requirements/pipeline.txt"}


def test_both_workflows_render_checked_pages():
    for name in ("build.yml", "site.yml"):
        workflow = read_text(f".github/workflows/{name}")
        assert workflow.index("python3 check_i18n.py") < workflow.index("python3 build_site.py --out _site")


def test_both_workflows_write_the_published_figures_into_the_pages():
    build = read_text(".github/workflows/build.yml")
    site = read_text(".github/workflows/site.yml")
    assert "--stats stats.json --history history.json" in build
    assert "--stats published/stats.json --history history.json" in site
    assert site.index("path: published") < site.index("python3 build_site.py --out _site")
    assert read_text(".github/workflows/tests.yml").count('- "prerender.mjs"') == 2


def test_every_site_render_receives_the_edit_allowlist():
    import yaml

    from build_site import EDIT_ALLOWED_UIDS_VARS, EDIT_ALLOWLIST_VAR, EDIT_ALLOWLIST_VARS, EDIT_PROD_VAR

    expected = {EDIT_PROD_VAR, EDIT_ALLOWLIST_VAR, *EDIT_ALLOWLIST_VARS.values(), *EDIT_ALLOWED_UIDS_VARS.values()}
    renders = 0
    for name in ("build.yml", "site.yml"):
        workflow = yaml.safe_load(read_text(f".github/workflows/{name}"))
        for job in workflow["jobs"].values():
            for step in job.get("steps", []):
                if "build_site.py" not in str(step.get("run", "")):
                    continue
                renders += 1
                env = step.get("env", {})
                assert set(env) >= expected, (name, step.get("name"))
                for var in expected:
                    assert env[var] == "${{ vars." + var + " }}", (name, var)
    assert renders >= 2


def test_deploying_workflows_never_overlap():
    for name in ("build.yml", "site.yml"):
        workflow = read_text(f".github/workflows/{name}")
        assert "group: gh-pages-deploy" in workflow
        assert "cancel-in-progress: false" in workflow
        assert "publish_branch: gh-pages" in workflow


def test_site_deploy_republishes_every_data_file():
    site = read_text(".github/workflows/site.yml")
    build = read_text(".github/workflows/build.yml")
    step = build[build.index("name: Prepare site") :]
    copied = step[step.index("cp ") : step.index("_site/", step.index("cp "))].split()[1:]
    assert set(copied) == {"state.txt", "stats.json", "graph.json", "pedestrian.pmtiles", "history.json"}
    for name in copied:
        assert name in site


def test_javascript_tooling_is_pinned_and_run_in_ci():
    package = json.loads(read_text("package.json"))
    lock = json.loads(read_text("package-lock.json"))
    for name, version in package["devDependencies"].items():
        assert re.fullmatch(r"\d+\.\d+\.\d+", version), (name, version)
        assert lock["packages"][f"node_modules/{name}"]["version"] == version, name
    workflow = read_text(".github/workflows/tests.yml")
    assert workflow.index("npm ci") < workflow.index("npm run lint") < workflow.index("node --test tests/js/*.test.js")
    assert {"package.json", "package-lock.json", "eslint.config.mjs"} <= push_trigger_paths(workflow)


def test_library_updates_redeploy_the_site():
    triggers = push_trigger_paths(read_text(".github/workflows/site.yml"))
    assert {"package.json", "package-lock.json"} <= triggers


def test_site_builds_install_the_pinned_libraries_first():
    for name in ("build.yml", "site.yml"):
        workflow = read_text(f".github/workflows/{name}")
        assert workflow.index("npm ci") < workflow.index("python3 build_site.py --out _site"), name


def test_ci_lints_formats_and_type_checks_the_python():
    workflow = read_text(".github/workflows/tests.yml")
    for command in ("run: ruff check .", "run: ruff format --check .", "run: mypy"):
        assert command in workflow, command
    assert workflow.count('- "pyproject.toml"') == 2
    tools = read_text("requirements/tests.txt")
    for name in ("ruff==", "mypy==", "types-pyyaml=="):
        assert name in tools, name
