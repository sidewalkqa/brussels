import json
import time

from edit_browser_support import (
    CENTER,
    click_way,
    find_way_pixel,
    hold_api,
    hold_way_reads,
    intent_for,
    line_at,
    map_eval,
    prepare,
    queue_ids,
    selected_way,
    street,
    three_streets,
    wait,
    wait_candidates,
    wait_selected,
)


def test_click_and_one_value_queues_the_way_with_its_geometry(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"), version=5)
    fake.add_way(102, line_at(CENTER, dy=-0.0004), {**street("Rue Faite", "Gedaanstraat"), "sidewalk:both": "no"})
    fake.add_way(103, line_at(CENTER, dy=0.0004), {"highway": "tertiary", "name": "Grand-Route"})
    s = session()
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    assert "éditable" in s.page.inner_text("#edit-detail")
    s.page.click('[data-side="both"][data-value="separate"]')
    wait(s.page, "() => document.getElementById('edit-queue').textContent.includes('File d\\'édition (1)')")
    stored = json.loads(s.page.evaluate("localStorage.getItem('bpn.queue.dev')"))[0]
    assert stored["set"] == {"sidewalk:both": "separate"}
    assert stored["ends"] == {"closed": False, "first": 10100, "last": 10102}
    assert [n[0] for n in stored["nodeCoords"]] == [10100, 10101, 10102]
    assert fake.count("way_full") == 1


def test_clicking_the_selected_street_again_reads_it_only_once(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session()
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    for _ in range(3):
        click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    time.sleep(0.5)
    assert fake.count("way_full") == 1
    s.page.keyboard.press("Escape")
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    assert fake.count("way_full") == 1


def test_going_back_to_a_street_just_read_reuses_its_reading(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue B", "Bstraat"))
    s = session()
    wait_candidates(s.page, 2)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    click_way(s.page, CENTER[0], CENTER[1] - 0.00039, 102)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    click_way(s.page, CENTER[0], CENTER[1] - 0.00039, 102)
    assert fake.count("way_full") == 2


def test_preparing_the_queue_forgets_the_readings_kept_for_reuse(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue B", "Bstraat"))
    s = session(queue=[intent_for(fake, 102)])
    wait_candidates(s.page, 2)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    s.page.keyboard.press("Escape")
    prepare(s.page)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    assert fake.count("way_full") == 2


def test_a_double_click_while_the_street_loads_sends_one_read(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session()
    wait_candidates(s.page, 1)
    hold_api(s.page, "/full", 800, times=2)
    pt = find_way_pixel(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    assert pt is not None
    s.page.mouse.click(*pt)
    s.page.mouse.click(*pt)
    wait(s.page, "() => !!document.querySelector('[data-edit-action=choose]')")
    assert fake.count("way_full") == 1


def test_an_old_reading_is_refreshed_on_the_next_click(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(settings={"wayReuseMs": "0"})
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    fake.edit_way(101, tags={**street("Rue Test", "Teststraat"), "sidewalk:both": "no"})
    s.page.keyboard.press("Escape")
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101, expect_form=False)
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('rien à faire')")
    assert fake.count("way_full") == 2


def test_different_sides_queue_only_once_both_are_chosen(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session()
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    s.page.click('[data-edit-action="mode"][data-mode="sides"]')
    s.page.click('[data-side="left"][data-value="yes"]')
    assert queue_ids(s.page) == []
    s.page.click('[data-side="right"][data-value="no"]')
    wait(s.page, "() => document.getElementById('edit-queue').textContent.includes('sidewalk:right=no')")
    assert json.loads(s.page.evaluate("localStorage.getItem('bpn.queue.dev')"))[0]["set"] == {
        "sidewalk:left": "yes",
        "sidewalk:right": "no",
    }


def settled_box(page, selector):
    return page.evaluate(
        """async selector => {
      const read = () => document.querySelector(selector).getBoundingClientRect().toJSON();
      let box = read();
      let since = performance.now();
      while (performance.now() - since < 300) {
        await new Promise(requestAnimationFrame);
        const next = read();
        if (next.x !== box.x || next.y !== box.y) since = performance.now();
        box = next;
      }
      return box;
    }""",
        selector,
    )


def test_a_click_held_over_a_countdown_tick_still_counts(session, fake):
    three_streets(fake)
    s = session(
        settings={"minLookMs": "60000", "lookMsPerMeter": "1000", "lookMode": '"warn"', "lookQuickTolerance": "0"}
    )
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    wait(s.page, "() => !!document.querySelector('.edit-look')")
    box = settled_box(s.page, '[data-side="both"][data-value="yes"]')
    s.page.mouse.move(box["x"] + 10, box["y"] + 10)
    s.page.mouse.down()
    time.sleep(1.3)
    s.page.mouse.up()
    wait_selected(s.page, 102)
    assert queue_ids(s.page) == [101]


REAL_PACE = {
    "reviewZoom": "18.7",
    "minLookMs": "3000",
    "contextEnabled": "true",
}


def test_clicking_the_chosen_value_again_keeps_the_street_queued(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    s = session()
    wait_candidates(s.page, 1)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    for _ in range(2):
        s.page.click('[data-side="both"][data-value="yes"]')
        assert queue_ids(s.page) == [101]
    s.page.keyboard.press("y")
    assert queue_ids(s.page) == [101]
    s.page.click('[data-edit-action="unqueue"]')
    assert queue_ids(s.page) == []


def test_the_value_buttons_do_not_move_when_the_surroundings_are_read(session, fake):
    three_streets(fake)
    s = session(zoom=18.75, settings=REAL_PACE)
    wait_candidates(s.page, 2)
    hold_api(s.page, "map.json", 1200, times=5)
    top = "() => Math.round(document.querySelector('[data-value=yes]').getBoundingClientRect().top)"
    s.page.keyboard.press("ArrowRight")
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('Lecture des alentours')")
    assert "vous pouvez choisir" not in s.page.inner_text("#edit-detail")
    s.page.wait_for_timeout(500)
    locked_at = s.page.evaluate(top)
    wait(s.page, "() => !!document.querySelector('[data-value=yes]:not([disabled])')")
    assert "vous pouvez choisir" in s.page.inner_text("#edit-detail")
    assert s.page.evaluate(top) == locked_at


def test_tab_and_typing_never_trigger_an_edit(session, fake):
    three_streets(fake)
    s = session(queue=[])
    wait_candidates(s.page, 3)
    s.page.keyboard.press("Tab")
    s.page.keyboard.press("Tab")
    time.sleep(0.3)
    assert selected_way(s.page) is None
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.keyboard.press("s")
    wait_selected(s.page, 102)
    s.page.fill('input[name="cs-remark"]', "")
    s.page.focus('input[name="cs-remark"]')
    s.page.keyboard.type("syn dp")
    s.page.keyboard.press("ArrowRight")
    time.sleep(0.3)
    assert s.page.input_value('input[name="cs-remark"]') == "syn dp"
    assert queue_ids(s.page) == [101]
    assert selected_way(s.page) == 102
    assert s.page.evaluate("localStorage.getItem('bpn.skipped.dev')") in (None, "[]")


def test_a_queued_street_reopens_from_the_queue_with_its_choice(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    s.page.click('[data-side="both"][data-value="separate"]')
    wait(s.page, "() => (localStorage.getItem('bpn.queue.dev') || '').includes('101')")
    s.page.keyboard.press("Escape")
    wait(s.page, "() => !document.querySelector('[data-edit-action=choose]')")
    s.page.click('[data-edit-action="open-queued"][data-way-id="101"]')
    wait_selected(s.page, 101)
    wait(
        s.page,
        "() => document.querySelector('[data-side=both][data-value=separate]').getAttribute('aria-pressed') === 'true'",
    )
    s.page.click('[data-side="both"][data-value="no"]')
    wait(s.page, "() => document.getElementById('edit-queue').textContent.includes('sidewalk:both=no')")
    stored = json.loads(s.page.evaluate("localStorage.getItem('bpn.queue.dev')"))
    assert [(i["wayId"], i["set"]) for i in stored] == [(101, {"sidewalk:both": "no"})]


def test_escape_while_the_next_street_is_loading_cancels_it(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    hold_way_reads(s.page, 102, 1500)
    s.page.click('[data-side="both"][data-value="separate"]')
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('Lecture du way sur OSM')")
    s.page.keyboard.press("Escape")
    time.sleep(2.0)
    assert s.page.query_selector("[data-edit-action=choose]") is None
    assert "Lecture du way" not in s.page.inner_text("#edit-detail")
    assert map_eval(s.page, "return m.querySourceFeatures('edit-selection').length;") == 0
    assert queue_ids(s.page) == [101]


def test_a_slow_answer_for_an_earlier_click_never_replaces_the_latest_street(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    hold_way_reads(s.page, 101, 1500)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101, expect_form=False)
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('Lecture du way sur OSM')")
    click_way(s.page, CENTER[0], CENTER[1] - 0.0004 + 0.00001, 102)
    time.sleep(2.0)
    wait_selected(s.page, 102)
    assert "w101" not in s.page.inner_text("#edit-detail")


def test_going_back_and_forth_while_the_api_is_slow_asks_for_each_street_once(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    hold_way_reads(s.page, 101, 1500)
    s.page.evaluate("BPNEdit.resetApiStats()")
    for way_id, dy in ((101, 0), (102, -0.0004), (101, 0), (102, -0.0004), (101, 0)):
        click_way(s.page, CENTER[0], CENTER[1] + dy + 0.00001, way_id, expect_form=False)
    wait_selected(s.page, 101)
    time.sleep(0.5)
    assert s.page.evaluate("BPNEdit.apiStats().byKind.wayFull") == 2


def selection_queued(page):
    return map_eval(
        page, "const f = m.querySourceFeatures('edit-selection')[0]; return f ? f.properties.queued : null;"
    )


def test_the_selected_street_is_yellow_then_green_once_queued(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue B", "Bstraat"))
    s = session()
    wait_candidates(s.page, 2)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    wait(
        s.page,
        "async () => { const { store } = await import('/map/store.js'); return store.map.querySourceFeatures('edit-selection').length > 0; }",
    )
    assert selection_queued(s.page) is False
    assert map_eval(s.page, "return m.getPaintProperty('edit-candidates-selected', 'line-color')") == [
        "case",
        ["boolean", ["get", "queued"], False],
        "#16a34a",
        "#f5c518",
    ]
    s.page.click('[data-edit-action="mode"][data-mode="sides"]')
    s.page.click('[data-side="left"][data-value="yes"]')
    s.page.click('[data-side="right"][data-value="no"]')
    wait_selected(s.page, 102)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    wait(
        s.page,
        "async () => { const { store } = await import('/map/store.js'); const f = store.map.querySourceFeatures('edit-selection')[0]; return !!f && f.properties.queued === true; }",
    )
