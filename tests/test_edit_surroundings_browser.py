import json
import time
from urllib.parse import parse_qs, urlparse

from edit_browser_support import (
    CENTER,
    PROD_API,
    api_stats,
    choice_locked,
    click_way,
    hold_api,
    line_at,
    map_eval,
    queue_ids,
    show_tiles,
    street,
    three_streets,
    three_tile_roads,
    wait,
    wait_candidates,
    wait_rendered,
    wait_selected,
)


def test_the_dev_meter_counts_exactly_the_calls_the_server_received(session, fake):
    three_streets(fake)
    s = session()
    s.page.evaluate("BPNEdit.resetApiStats()")
    before_map, before_full = fake.count("map"), fake.count("way_full")
    map_eval(s.page, f"m.jumpTo({{ center: [{CENTER[0] + 0.0002}, {CENTER[1]}], zoom: 17.5 }}); return true;")
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.keyboard.press("s")
    wait_selected(s.page, 102)
    time.sleep(0.8)
    stats = api_stats(s.page)
    assert stats["byKind"].get("map", 0) == fake.count("map") - before_map
    assert stats["byKind"].get("wayFull", 0) == fake.count("way_full") - before_full
    assert stats["total"] == sum(stats["byKind"].values())
    assert stats["peakInFlight"] <= 2
    assert stats["lastMinute"] == stats["total"]
    s.page.click("#edit-meter summary")
    text = s.page.inner_text("#edit-meter")
    assert f"Appels API : {stats['total']}" in text and "way/…/full" in text
    s.page.click("[data-edit-action=meter-reset]")
    wait(s.page, "() => BPNEdit.apiStats().total === 0")
    s.page.reload()
    wait(s.page, "() => window.BPNEdit && BPNEdit.isActive()")
    assert api_stats(s.page)["since"] > 0


def test_moving_inside_a_window_already_loaded_sends_no_new_map_call(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    time.sleep(0.5)
    before = fake.count("map")
    for dx, zoom in ((0.0002, 18.7), (-0.0002, 18.7), (0.0, 19.2), (0.0001, 17.2)):
        map_eval(s.page, f"m.jumpTo({{ center: [{CENTER[0]} + {dx}, {CENTER[1]}], zoom: {zoom} }}); return true;")
        time.sleep(0.5)
    assert fake.count("map") == before
    assert "candidat" in s.page.inner_text("#edit-status")
    map_eval(s.page, f"m.jumpTo({{ center: [{CENTER[0]} + 0.02, {CENTER[1]}], zoom: 17.5 }}); return true;")
    end = time.time() + 5
    while time.time() < end and fake.count("map") == before:
        s.page.wait_for_timeout(100)
    assert fake.count("map") == before + 1


def test_a_loaded_window_is_reloaded_once_it_is_older_than_the_reuse_limit(session, fake):
    three_streets(fake)
    s = session(settings={"candidateReuseMs": "0"})
    wait_candidates(s.page, 3)
    time.sleep(0.5)
    before = fake.count("map")
    map_eval(s.page, f"m.jumpTo({{ center: [{CENTER[0]} + 0.0002, {CENTER[1]}], zoom: 18.7 }}); return true;")
    end = time.time() + 5
    while time.time() < end and fake.count("map") == before:
        s.page.wait_for_timeout(100)
    assert fake.count("map") == before + 1


def test_the_page_never_has_more_than_two_api_calls_in_flight(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    s.page.evaluate("BPNEdit.resetApiStats()")
    statuses = s.page.evaluate("""async () => {
      const api = "https://master.apis.dev.openstreetmap.org";
      const calls = [1, 2, 3, 4, 5].map(() => fetch(`${api}/api/0.6/user/details.json`).then(r => r.status));
      return Promise.all(calls);
    }""")
    assert statuses == [200] * 5
    stats = api_stats(s.page)
    limit = s.page.evaluate("BPNEdit.maxConcurrentApi")
    assert 1 <= limit <= 2
    assert stats["byKind"]["user"] == 5
    assert stats["peakInFlight"] == limit
    assert stats["peakWaiting"] == 5 - limit
    assert stats["waiting"] == 0


SIDEWALK = {"highway": "footway", "footway": "sidewalk"}


def beta_context(session, fake, roads, **settings):
    s = session(
        page_name="fr/index.html",
        logged_in=False,
        editing=False,
        prod_fake=True,
        settings={"contextEnabled": "true", **settings},
    )
    show_tiles(s.page, roads)
    return s


def wait_context_ids(page, expected):
    wanted = json.dumps(sorted(expected), separators=(",", ":"))
    wait(
        page,
        "async () => { const { store } = await import('/map/store.js'); const ids = [...new Set(store.map.querySourceFeatures('edit-context').filter(f => !f.properties.road).map(f => f.properties.osm_id))].sort((a, b) => a - b); return JSON.stringify(ids) === "
        + json.dumps(wanted)
        + "; }",
    )


def expected_tiles(page, fake, way_id):
    coords = [[fake.nodes[n]["lon"], fake.nodes[n]["lat"]] for n in fake.ways[way_id]["nodes"]]
    return page.evaluate(
        f"""async () => {{
          const m = await import('/edit/context.js');
          return m.tilesAlong({json.dumps(coords)}, {{ zoom: 16, marginM: 20 }}).map(m.tileQuery);
        }}"""
    )


def map_bboxes(fake):
    return [parse_qs(urlparse(url).query)["bbox"][0] for name, url in fake.calls if name == "map"]


def wait_context_shown(page):
    wait(page, "() => document.getElementById('edit-detail').textContent.includes('Alentours lus en direct')")


def long_street(fake):
    coords = line_at(CENTER, length=0.012)
    fake.add_way(301, coords, street("Avenue Longue", "Lange Laan"))
    return [(301, coords, "unknown", "residential")]


def test_selecting_a_street_reads_its_surroundings_and_draws_the_walking_ways(session, fake):
    three_streets(fake)
    fake.add_way(201, line_at(CENTER, dy=0.00008), SIDEWALK)
    fake.add_way(202, line_at(CENTER, dy=0.00016), {"highway": "service"})
    fake.add_way(203, line_at(CENTER, dy=-0.0002), {"highway": "cycleway"})
    s = beta_context(session, fake, three_tile_roads())
    wait_candidates(s.page, 3)
    hold_api(s.page, "/map.json", 1200)
    s.page.keyboard.press("ArrowRight")
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('Lecture des alentours sur OSM')")
    assert choice_locked(s.page)
    s.page.keyboard.press("s")
    wait_context_shown(s.page)
    assert queue_ids(s.page) == []
    assert not choice_locked(s.page)
    wait_context_ids(s.page, [201, 203])
    assert map_bboxes(fake) == expected_tiles(s.page, fake, 101)
    assert fake.count("way_full") == 1
    assert all(url.startswith(PROD_API) for _, url in fake.calls)


def test_a_neighbouring_street_in_tiles_already_read_costs_no_new_call(session, fake):
    three_streets(fake)
    fake.add_way(201, line_at(CENTER, dy=0.00008), SIDEWALK)
    s = beta_context(session, fake, three_tile_roads())
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    wait_context_shown(s.page)
    calls = fake.count("map")
    assert set(expected_tiles(s.page, fake, 102)) <= set(map_bboxes(fake))
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 102)
    wait_context_shown(s.page)
    assert fake.count("map") == calls
    assert not choice_locked(s.page)


def test_a_long_street_is_read_tile_by_tile_one_call_at_a_time(session, fake):
    roads = long_street(fake)
    fake.add_way(201, line_at(CENTER, dy=0.00008, length=0.012), SIDEWALK)
    s = beta_context(session, fake, roads)
    wait_candidates(s.page, 1)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 301)
    wait_context_shown(s.page)
    tiles = expected_tiles(s.page, fake, 301)
    assert len(tiles) >= 3
    assert map_bboxes(fake) == tiles
    assert s.page.evaluate("BPNEdit.apiStats().peakInFlight") == 1
    wait_context_ids(s.page, [201])


def test_the_map_call_limit_keeps_the_choice_locked_until_it_resets(session, fake):
    roads = long_street(fake)
    s = beta_context(session, fake, roads, mapCallsPerMinute="1")
    wait_candidates(s.page, 1)
    s.page.keyboard.press("ArrowRight")
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('chargement en pause jusque vers')")
    assert choice_locked(s.page)
    s.page.keyboard.press("s")
    time.sleep(0.3)
    assert queue_ids(s.page) == []
    assert fake.count("map") == 1


def test_a_download_limit_pauses_the_surroundings_and_every_call(session, fake):
    three_streets(fake)
    s = beta_context(session, fake, three_tile_roads())
    wait_candidates(s.page, 3)
    fake.inject("map", status=509, body="You have downloaded too much data")
    s.page.keyboard.press("ArrowRight")
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('trop de données téléchargées')")
    assert choice_locked(s.page)
    assert int(s.page.evaluate("localStorage.getItem('bpn.apiPause.prod')")) > 0
    s.page.click('[data-edit-action="context-retry"]')
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('appels suspendus')")
    assert choice_locked(s.page)
    calls = len(fake.calls)
    s.page.keyboard.press("ArrowRight")
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('Impossible de lire le way')")
    assert "appels suspendus" in s.page.inner_text("#edit-detail")
    assert len(fake.calls) == calls


def test_a_failed_read_of_the_surroundings_can_be_tried_again(session, fake):
    three_streets(fake)
    fake.add_way(201, line_at(CENTER, dy=0.00008), SIDEWALK)
    s = beta_context(session, fake, three_tile_roads())
    wait_candidates(s.page, 3)
    fake.inject("map", status=500, body="boom")
    s.page.keyboard.press("ArrowRight")
    wait(s.page, "() => !!document.querySelector('[data-edit-action=context-retry]')")
    assert choice_locked(s.page)
    s.page.click('[data-edit-action="context-retry"]')
    wait_context_shown(s.page)
    wait_context_ids(s.page, [201])
    assert not choice_locked(s.page)


def test_leaving_the_edit_mode_removes_the_drawn_surroundings(session, fake):
    three_streets(fake)
    fake.add_way(201, line_at(CENTER, dy=0.00008), SIDEWALK)
    s = beta_context(session, fake, three_tile_roads())
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_context_shown(s.page)
    wait_context_ids(s.page, [201])
    s.page.click("#edit-exit")
    wait(s.page, "() => !BPNEdit.isActive()")
    wait(
        s.page,
        "async () => { const { store } = await import('/map/store.js'); return store.map.querySourceFeatures('edit-context').length === 0; }",
    )
    assert map_eval(s.page, "return m.getLayoutProperty('edit-context', 'visibility');") == "none"


def test_the_dev_page_draws_the_surroundings_read_on_the_dev_server(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    fake.add_way(201, line_at(CENTER, dy=0.00008), SIDEWALK)
    s = session(settings={"contextEnabled": "true"})
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    wait_context_shown(s.page)
    wait_context_ids(s.page, [201])
    assert set(expected_tiles(s.page, fake, 101)) <= set(map_bboxes(fake))
    s.page.click('[data-side="both"][data-value="separate"]')
    wait(s.page, "() => document.getElementById('edit-queue').textContent.includes('File d\\'édition (1)')")


def test_hovering_a_drawn_footway_shows_its_tags(session, fake):
    three_streets(fake)
    fake.add_way(201, line_at(CENTER, dy=0.00008), {**SIDEWALK, "surface": "paving_stones"})
    s = beta_context(session, fake, three_tile_roads())
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_context_shown(s.page)
    wait_context_ids(s.page, [201])
    end = time.time() + 10
    while not s.page.query_selector(".edit-context-popup"):
        assert time.time() < end, "no tag popup"
        pt = map_eval(
            s.page,
            f"const p = m.project([{CENTER[0] + 0.0002}, {CENTER[1] + 0.00008 + 0.00002 * 0.5}]); return [p.x, p.y];",
        )
        for dy in range(-6, 7, 2):
            s.page.mouse.move(pt[0], pt[1] + dy)
            if s.page.query_selector(".edit-context-popup"):
                break
    text = s.page.inner_text(".edit-context-popup")
    assert "w201" in text and "paving_stones" in text and "sidewalk" in text
    s.page.mouse.move(5, 400)
    wait(s.page, "() => !document.querySelector('.edit-context-popup')")


def test_the_other_carriageway_is_drawn_with_its_direction_and_its_sidewalk_tags(session, fake):
    three_streets(fake)
    tagged = {"highway": "primary", "oneway": "yes", "sidewalk:right": "separate", "sidewalk:left": "no"}
    fake.add_way(301, line_at(CENTER, dy=0.0001), tagged)
    s = beta_context(session, fake, three_tile_roads())
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_context_shown(s.page)
    chosen = int(s.page.evaluate("document.querySelector('#edit-detail').textContent.match(/w(\\d+)/)[1]"))
    wait_rendered(s.page, "edit-context-roads", 301)
    assert chosen not in map_eval(s.page, "return m.querySourceFeatures('edit-context').map(f => f.properties.osm_id);")
    wait_rendered(s.page, "edit-context-oneway", 301)
    assert map_eval(s.page, "return m.hasImage('edit-oneway-arrow');")
    assert fake.count("map") == len(set(map_bboxes(fake)))
    s.page.evaluate("BPNMap.setBasemap('aiv-ortho')")
    wait(s.page, "() => BPNMap.currentBasemap() === 'aiv-ortho'")
    wait_rendered(s.page, "edit-context-oneway", 301)
