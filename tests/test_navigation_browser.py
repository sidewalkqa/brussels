import json
from urllib.parse import urlparse

import pytest

import build_site
from browser_coverage import track
from browser_support import require_playwright, serve

require_playwright()

from map_fixtures import empty_pmtiles
from test_real_libraries_browser import GRAPH, LIBERTY_STYLE_URL, OFFLINE_STYLE

EDITOR = "test-api/devtest.html"
ACTIVE = "() => document.getElementById('nav-btn').classList.contains('active')"
MAP_READY = "async () => (await import('/map/store.js')).store.mapReady"
STATE = """() => {
  const btn = document.getElementById('nav-btn');
  return {
    label: document.getElementById('nav-btn-label').textContent,
    active: btn.classList.contains('active'),
    busy: btn.getAttribute('aria-busy') === 'true',
    pressed: btn.getAttribute('aria-pressed') === 'true',
    hint: document.getElementById('nav-hint').textContent !== '',
  };
}"""


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    out = tmp_path_factory.mktemp("site")
    build_site.build(out)
    (out / "state.txt").write_text("build_timestamp=2026-11-08T01:15:00Z\n", encoding="utf-8")
    (out / "pedestrian.pmtiles").write_bytes(empty_pmtiles())
    with serve(out) as url:
        yield url


class Graph:
    def __init__(self, page):
        self.calls = 0
        self.held = None
        self.hold = False
        self.status = 200
        page.route("**/graph.json", self.answer)

    def answer(self, route):
        self.calls += 1
        if self.hold:
            self.held = route
        else:
            self.send(route)

    def send(self, route):
        route.fulfill(status=self.status, body=json.dumps(GRAPH), content_type="application/json")

    def release(self):
        self.hold = False
        self.send(self.held)


@pytest.fixture
def opened(browser, site):
    pages = []

    def make(path="index.html"):
        page = browser.new_page()
        pages.append(page)
        track(page.context, page, site)

        def offline(route):
            if route.request.url.split("?")[0] == LIBERTY_STYLE_URL:
                route.fulfill(body=json.dumps(OFFLINE_STYLE), content_type="application/json")
            else:
                route.abort()

        page.route(lambda url: urlparse(url).hostname not in ("127.0.0.1", None), offline)
        graph = Graph(page)
        page.goto(site + path)
        page.wait_for_function(MAP_READY)
        return page, graph

    yield make
    for page in pages:
        page.close()


def click(page):
    page.click("#nav-btn")


def wait_loading(page, graph):
    page.wait_for_function("() => document.getElementById('nav-btn').getAttribute('aria-busy') === 'true'")
    for _ in range(100):
        if graph.held:
            return
        page.wait_for_timeout(20)
    raise AssertionError("graph.json was not requested")


def released(page, graph):
    with page.expect_response("**/graph.json"):
        graph.release()
    page.wait_for_timeout(200)


def test_the_graph_is_only_downloaded_for_a_route(opened):
    page, graph = opened()
    idle = page.evaluate(STATE)
    page.wait_for_timeout(300)
    assert graph.calls == 0
    assert not idle["busy"] and not idle["active"]
    click(page)
    page.wait_for_function(ACTIVE)
    state = page.evaluate(STATE)
    assert state["pressed"] and state["hint"] and not state["busy"]
    assert state["label"] != idle["label"]
    click(page)
    assert page.evaluate(STATE) == idle
    click(page)
    page.wait_for_function(ACTIVE)
    assert graph.calls == 1


def test_a_route_is_drawn_once_the_graph_is_loaded(opened):
    page, _ = opened()
    click(page)
    page.wait_for_function(ACTIVE)
    page.evaluate("""async () => {
      const { handleNavClick } = await import('./map/navigation.js');
      handleNavClick({ lngLat: { lat: 4.3481, lng: 50.8490 } });
      handleNavClick({ lngLat: { lat: 4.3516, lng: 50.8503 } });
    }""")
    page.wait_for_function("() => document.getElementById('route-panel').classList.contains('visible')")


def test_a_second_click_while_loading_cancels_the_opening(opened):
    page, graph = opened()
    idle = page.evaluate(STATE)
    graph.hold = True
    click(page)
    wait_loading(page, graph)
    click(page)
    assert page.evaluate(STATE) == idle
    released(page, graph)
    assert page.evaluate(STATE) == idle
    click(page)
    page.wait_for_function(ACTIVE)
    assert graph.calls == 1


def test_clicking_again_after_a_cancel_opens_with_the_same_download(opened):
    page, graph = opened()
    graph.hold = True
    click(page)
    wait_loading(page, graph)
    click(page)
    click(page)
    released(page, graph)
    assert page.evaluate(ACTIVE)
    assert graph.calls == 1


def test_escape_cancels_the_opening(opened):
    page, graph = opened()
    idle = page.evaluate(STATE)
    graph.hold = True
    click(page)
    wait_loading(page, graph)
    page.keyboard.press("Escape")
    released(page, graph)
    assert page.evaluate(STATE) == idle


def test_entering_the_editor_while_loading_keeps_the_route_mode_closed(opened):
    page, graph = opened(EDITOR)
    graph.hold = True
    click(page)
    wait_loading(page, graph)
    page.click("#edit-enter")
    page.wait_for_selector("body.is-editing", state="attached")
    released(page, graph)
    assert not page.evaluate(ACTIVE)
    assert not page.evaluate(STATE)["busy"]


def test_a_failed_download_can_be_tried_again(opened):
    page, graph = opened()
    idle = page.evaluate(STATE)
    graph.status = 404
    click(page)
    page.wait_for_function(
        "label => document.getElementById('nav-btn-label').textContent !== label && document.getElementById('nav-btn').getAttribute('aria-busy') === 'false'",
        arg=idle["label"],
    )
    state = page.evaluate(STATE)
    assert not state["active"] and not state["hint"]
    graph.status = 200
    click(page)
    page.wait_for_function(ACTIVE)
    assert graph.calls == 2
