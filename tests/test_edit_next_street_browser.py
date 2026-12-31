import json
import time

from edit_browser_support import (
    CENTER,
    PROD_API,
    click_way,
    hold_api,
    hold_way_reads,
    intent_for,
    line_at,
    map_eval,
    move_map,
    prepare,
    queue_ids,
    requested_areas,
    selected_way,
    send,
    show_tiles,
    street,
    three_streets,
    three_tile_roads,
    wait,
    wait_candidate_ids,
    wait_candidates,
    wait_rendered,
    wait_selected,
)


def beta_with_tiles(session, fake, roads, state=None, index=None):
    s = session(page_name="fr/index.html", logged_in=False, editing=False, prod_fake=True)
    if state is not None:
        s.page.route("**/state.txt", lambda r: r.fulfill(body=state, content_type="text/plain"))
    if index is not None:
        s.page.route(
            "**/edit_candidates.json",
            lambda r: r.fulfill(body=json.dumps({"ways": index}), content_type="application/json"),
        )
    show_tiles(s.page, roads)
    return s


def test_a_neighbourhood_is_tagged_from_the_keyboard_alone(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.keyboard.press("s")
    wait_selected(s.page, 102)
    assert queue_ids(s.page) == [101]
    s.page.keyboard.press("p")
    wait_selected(s.page, 103)
    assert json.loads(s.page.evaluate("localStorage.getItem('bpn.skipped.dev')")) == [102]
    s.page.keyboard.press("d")
    s.page.keyboard.press("y")
    assert queue_ids(s.page) == [101]
    s.page.keyboard.press("n")
    wait(
        s.page,
        "() => document.getElementById('edit-nav').textContent.includes('Tous les candidats de la vue ont été parcourus')",
    )
    stored = json.loads(s.page.evaluate("localStorage.getItem('bpn.queue.dev')"))
    assert [(i["wayId"], i["set"]) for i in stored] == [
        (101, {"sidewalk:both": "separate"}),
        (103, {"sidewalk:left": "yes", "sidewalk:right": "no"}),
    ]
    s.page.keyboard.press("Escape")
    wait(s.page, "() => !document.querySelector('[data-edit-action=choose]')")
    assert "1 rue passée" in s.page.inner_text("#edit-nav")


def test_next_is_offered_when_no_candidate_is_in_view(session, fake):
    fake.add_way(101, line_at(CENTER), {**street("Rue A", "Astraat"), "highway": "primary"})
    s = session()
    wait_candidates(s.page, 0)
    assert s.page.locator('#edit-nav [data-edit-action="next"]').count() == 1
    s.page.check('input[name="edit-type"][value="primary"]')
    s.page.click('#edit-nav [data-edit-action="next"]')
    wait_selected(s.page, 101)


def test_skipping_works_while_the_street_is_still_loading(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    hold_way_reads(s.page, 101, 1500)
    s.page.keyboard.press("ArrowRight")
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('Lecture du way')")
    s.page.keyboard.press("p")
    wait_selected(s.page, 102)
    assert json.loads(s.page.evaluate("localStorage.getItem('bpn.skipped.dev')")) == [101]
    time.sleep(1.6)
    assert selected_way(s.page) == 102


def test_the_panel_says_it_is_searching_until_the_search_ends(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    s = session()
    wait_candidates(s.page, 1)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.evaluate("""() => { window.hints = []; new MutationObserver(() => {
      const text = document.getElementById('edit-nav').textContent;
      const shown = document.getElementById('edit-detail').textContent.includes('w101') ? 'w101' : 'closed';
      if (text.includes('Recherche de rues')) window.hints.push(`search ${shown}`);
      if (text.includes('ont été parcourus')) window.hints.push(`none ${shown}`);
    }).observe(document.getElementById('edit-nav'), { childList: true, subtree: true }); }""")
    hold_api(s.page, "map?bbox", 800, times=2)
    s.page.keyboard.press("p")
    wait(s.page, "() => window.hints.includes('none closed')")
    hints = s.page.evaluate("window.hints")
    assert hints[0] == "search w101"
    assert "none w101" not in hints


def test_next_finishes_the_street_before_a_nearer_one(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue B", "Bstraat"))
    fake.add_way(103, line_at(CENTER, dx=0.0011), street("Rue A", "Astraat"))
    s = session()
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    for way in (101, 103, 102):
        wait_selected(s.page, way)
        s.page.keyboard.press("s")
    wait(s.page, "() => document.querySelectorAll('.edit-queue li').length === 3")
    assert queue_ids(s.page) == [101, 103, 102]


def test_skipped_streets_are_left_out_until_shown_again(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.click('[data-edit-action="skip"]')
    wait_selected(s.page, 102)
    s.page.keyboard.press("Escape")
    s.page.reload()
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 102)
    s.page.keyboard.press("Escape")
    s.page.click('[data-edit-action="reset-skipped"]')
    assert s.page.evaluate("localStorage.getItem('bpn.skipped.dev')") == "[]"
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)


def test_streets_beyond_the_first_view_are_chained_from_the_keyboard(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0006, length=0.004), street("Rue B", "Bstraat"))
    fake.add_way(103, line_at(CENTER, dy=-0.0012, length=0.0006), street("Rue C", "Cstraat"))
    fake.add_way(104, line_at(CENTER, dy=0.0010, dx=0.002, length=0.0006), street("Rue D", "Dstraat"))
    fake.add_way(105, line_at(CENTER, dy=-0.0030, dx=0.004, length=0.0006), street("Rue E", "Estraat"))
    s = session()
    wait(s.page, "() => document.getElementById('edit-status').textContent.includes('candidats dans la vue')")
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    for count in range(1, 6):
        if count > 1:
            wait(
                s.page,
                "() => !!document.querySelector('[data-edit-action=choose]') && !document.querySelector('[data-edit-action=choose][disabled]') && !document.getElementById('edit-nav').textContent.includes('Recherche')",
            )
            time.sleep(0.4)
        s.page.keyboard.press("n")
        wait(s.page, f"() => JSON.parse(localStorage.getItem('bpn.queue.dev') || '[]').length === {count}")
    assert sorted(queue_ids(s.page)) == [101, 102, 103, 104, 105]
    assert max(requested_areas(fake)) <= 0.001


def test_keys_pressed_while_searching_for_the_next_street_change_nothing(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0045, dx=0.005, length=0.0006), street("Rue Loin", "Verstraat"))
    s = session()
    wait_candidates(s.page, 1)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    time.sleep(0.8)
    wait(s.page, "() => document.getElementById('edit-status').textContent.includes('dans la vue')")
    hold_api(s.page, "/map.json", 1500, times=3)
    s.page.keyboard.press("n")
    wait(s.page, "() => document.getElementById('edit-nav').textContent.includes('Recherche de rues voisines')")
    s.page.keyboard.press("s")
    wait_selected(s.page, 102)
    stored = json.loads(s.page.evaluate("localStorage.getItem('bpn.queue.dev')"))
    assert [(i["wayId"], i["set"]) for i in stored] == [(101, {"sidewalk:both": "no"})]


def test_prod_candidates_come_from_the_tiles_without_any_map_call(session, fake):
    three_streets(fake)
    s = beta_with_tiles(session, fake, three_tile_roads())
    wait_candidates(s.page, 3)
    wait_candidate_ids(s.page, [101, 102, 103])
    move_map(s.page, 17.6, CENTER[1] - 0.0002, CENTER[0] + 0.0003)
    move_map(s.page, 17.2, CENTER[1], CENTER[0])
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 102)
    assert fake.count("map") == 0
    assert {name for name, _ in fake.calls} <= {"way_full"}
    assert all(url.startswith(PROD_API) for _, url in fake.calls)


def test_a_street_already_fixed_since_the_tiles_leaves_them_until_newer_tiles(session, fake):
    three_streets(fake)
    fake.add_way(106, line_at(CENTER, dy=0.0002), {**street("Rue D", "Dstraat"), "sidewalk:both": "separate"})
    roads = three_tile_roads([(106, line_at(CENTER, dy=0.0002), "unknown", "residential")])
    s = beta_with_tiles(session, fake, roads, state='{"timestamp":"2026-11-16T22:30:00Z"}\n')
    wait_candidates(s.page, 4)
    click_way(s.page, CENTER[0], CENTER[1] + 0.0002 + 0.00001, 106, expect_form=False)
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('rien à faire')")
    wait(
        s.page,
        "async () => { const { store } = await import('/map/store.js'); return !store.map.querySourceFeatures('edit-candidates').some(f => f.properties.osm_id === 106); }",
    )
    assert json.loads(s.page.evaluate("localStorage.getItem('bpn.handled.prod')")).keys() == {"106"}
    s.page.reload()
    show_tiles(s.page, roads)
    wait_candidates(s.page, 3)
    s.page.unroute("**/state.txt")
    s.page.route(
        "**/state.txt", lambda r: r.fulfill(body='{"timestamp":"2099-01-01T00:00:00Z"}\n', content_type="text/plain")
    )
    s.page.reload()
    show_tiles(s.page, roads)
    wait_candidates(s.page, 4)
    assert s.page.evaluate("localStorage.getItem('bpn.handled.prod')") == "{}"
    assert fake.count("map") == 0


def test_next_jumps_to_the_nearest_indexed_street_once_the_view_is_done(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    far = (CENTER[0] + 0.02, CENTER[1])
    nearer = (CENTER[0] + 0.01, CENTER[1])
    fake.add_way(107, line_at(far), street("Rue Loin", "Verstraat"))
    fake.add_way(109, line_at(nearer), {**street("Rue Faite", "Gedaanstraat"), "sidewalk:both": "no"})
    index = [[101, *CENTER], [107, *far], [109, *nearer], [111, CENTER[0] + 0.08, CENTER[1]]]
    s = beta_with_tiles(session, fake, [(101, line_at(CENTER), "unknown", "residential")], index=index)
    wait_candidates(s.page, 1)
    s.page.evaluate("localStorage.setItem('bpn.handled.prod', JSON.stringify({ 109: Date.now() }))")
    s.page.reload()
    show_tiles(s.page, [(101, line_at(CENTER), "unknown", "residential")])
    wait_candidates(s.page, 1)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 107)
    wait(
        s.page,
        f"async () => {{ const {{ store }} = await import('/map/store.js'); return Math.abs(store.map.getCenter().lng - {far[0]}) < 0.005; }}",
    )
    assert fake.count("map") == 0
    assert ("way_full", 109) not in [
        (name, int(url.split("/way/")[1].split("/")[0])) for name, url in fake.calls if "/way/" in url
    ]


def test_the_separate_candidates_are_the_only_streets_offered_when_asked(session, fake):
    far = (CENTER[0] + 0.02, CENTER[1])
    nearer = (CENTER[0] + 0.01, CENTER[1])
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue B", "Bstraat"))
    fake.add_way(107, line_at(far), street("Rue Loin", "Verstraat"))
    fake.add_way(109, line_at(nearer), street("Rue Moyenne", "Middenstraat"))
    roads = [
        (101, line_at(CENTER), "unknown", "residential"),
        (102, line_at(CENTER, dy=-0.0004), "unknown", "residential", False, True),
    ]
    index = [[101, *CENTER], [102, *CENTER, "residential", 1], [107, *far, "residential", 1], [109, *nearer]]
    s = beta_with_tiles(session, fake, roads, index=index)
    wait_candidates(s.page, 2)
    box = 'input[name="edit-separate-only"]'
    s.page.check(box)
    wait_candidates(s.page, 1)
    legend_item = (
        "[...document.querySelectorAll('.legend-sub-item')].find(el => el.textContent.includes('candidats separate'))"
    )
    s.page.evaluate(legend_item + ".previousElementSibling.click()")
    wait_candidates(s.page, 2)
    assert not s.page.is_checked(box)
    s.page.evaluate(legend_item + ".click()")
    wait_candidates(s.page, 1)
    assert s.page.is_checked(box)
    assert s.page.evaluate(legend_item + ".getAttribute('aria-pressed')") == "true"
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 102)
    assert s.page.evaluate("document.querySelectorAll('[data-edit-action=choose][aria-pressed=true]').length") == 0
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 107)
    assert fake.count("map") == 0


def test_next_says_so_when_the_index_has_nothing_left(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    s = beta_with_tiles(session, fake, [(101, line_at(CENTER), "unknown", "residential")], index=[[101, *CENTER]])
    wait_candidates(s.page, 1)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.keyboard.press("ArrowRight")
    wait(
        s.page,
        "() => document.getElementById('edit-nav').textContent.includes('Tous les candidats de la vue ont été parcourus')",
    )
    assert fake.count("map") == 0


def test_skipping_the_last_street_of_the_view_jumps_to_the_nearest_indexed_street(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    far = (CENTER[0] + 0.02, CENTER[1])
    fake.add_way(107, line_at(far), street("Rue Loin", "Verstraat"))
    s = beta_with_tiles(
        session, fake, [(101, line_at(CENTER), "unknown", "residential")], index=[[101, *CENTER], [107, *far]]
    )
    wait_candidates(s.page, 1)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.click('[data-edit-action="skip"]')
    wait_selected(s.page, 107)
    assert json.loads(s.page.evaluate("localStorage.getItem('bpn.skipped.prod')")) == [101]
    assert fake.count("map") == 0


def test_skipping_the_last_street_with_nothing_left_clears_the_selection_and_says_so(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    s = beta_with_tiles(session, fake, [(101, line_at(CENTER), "unknown", "residential")], index=[[101, *CENTER]])
    wait_candidates(s.page, 1)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.click('[data-edit-action="skip"]')
    wait(
        s.page,
        "() => document.getElementById('edit-nav').textContent.includes('Tous les candidats de la vue ont été parcourus')",
    )
    assert selected_way(s.page) is None
    assert fake.count("map") == 0


def test_next_without_a_selection_searches_beyond_a_view_already_done(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    far = (CENTER[0] + 0.02, CENTER[1])
    fake.add_way(107, line_at(far), street("Rue Loin", "Verstraat"))
    roads = [(101, line_at(CENTER), "unknown", "residential")]
    s = beta_with_tiles(session, fake, roads, index=[[101, *CENTER], [107, *far]])
    wait_candidates(s.page, 1)
    s.page.evaluate("localStorage.setItem('bpn.skipped.prod', JSON.stringify([101]))")
    s.page.reload()
    show_tiles(s.page, roads)
    wait_candidates(s.page, 1)
    s.page.click('[data-edit-action="next"]')
    wait_selected(s.page, 107)
    assert fake.count("map") == 0


def test_skipping_the_last_street_on_dev_loads_around_it_and_moves_on(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0045, dx=0.005, length=0.0006), street("Rue Loin", "Verstraat"))
    s = session()
    wait_candidates(s.page, 1)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    time.sleep(0.8)
    wait(s.page, "() => document.getElementById('edit-status').textContent.includes('dans la vue')")
    s.page.click('[data-edit-action="skip"]')
    wait_selected(s.page, 102)


def test_short_streets_are_candidates_but_stay_off_the_public_layer(session, fake):
    three_streets(fake)
    fake.add_way(110, line_at(CENTER, dy=0.0002), street("Bout", "Eind"))
    roads = three_tile_roads([(110, line_at(CENTER, dy=0.0002), "unknown", "residential", True)])
    s = beta_with_tiles(session, fake, roads)
    wait_candidates(s.page, 4)
    wait_candidate_ids(s.page, [101, 102, 103, 110])
    wait_rendered(s.page, "sidewalk-roads", 101)
    drawn = set(
        map_eval(
            s.page, "return m.queryRenderedFeatures({ layers: ['sidewalk-roads'] }).map(f => f.properties.osm_id);"
        )
    )
    assert 110 not in drawn


def test_a_sent_street_is_recorded_as_handled(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    s.page.check('input[name="cs-source"][value="survey"]')
    send(s.page)
    wait(s.page, "() => !!localStorage.getItem('bpn.handled.dev')")
    assert json.loads(s.page.evaluate("localStorage.getItem('bpn.handled.dev')")).keys() == {"101"}
