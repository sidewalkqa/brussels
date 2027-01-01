import json
import time

import pytest

from edit_browser_support import (
    CENTER,
    click_way,
    line_at,
    locked,
    map_eval,
    queue_ids,
    requested_areas,
    street,
    wait,
    wait_candidates,
    wait_selected,
)


@pytest.mark.parametrize("position", ["right", "left", "bottom"])
def test_a_way_hidden_under_the_panel_is_brought_into_view(session, fake, position):
    offsets = {"right": (0.0016, 0.0), "left": (-0.0016, 0.0), "bottom": (0.0, -0.0007)}
    dx, dy = offsets[position]
    fake.add_way(101, line_at(CENTER, dx=dx, dy=dy, length=0.0005), street("Rue Cachée", "Verborgenstraat"))
    s = session()
    wait_candidates(s.page, 1)
    s.page.click(f'#edit-dock-position [data-dock="{position}"]')
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    time.sleep(0.8)
    info = s.page.evaluate(f"""async () => {{
      const {{ store }} = await import('/map/store.js');
      const p = store.map.project([{CENTER[0] + dx}, {CENTER[1] + dy}]);
      const r = document.getElementById('edit-dock').getBoundingClientRect();
      return {{ x: p.x, y: p.y, dock: [r.left, r.top, r.right, r.bottom] }};
    }}""")
    left, top, right, _bottom = info["dock"]
    if position == "right":
        assert info["x"] < left - 12
    elif position == "left":
        assert info["x"] > right + 12
    else:
        assert info["y"] < top - 12


def test_a_visible_way_does_not_move_the_map(session, fake):
    fake.add_way(101, line_at(CENTER, dx=0.0004), street("Rue Visible", "Zichtbaarstraat"))
    s = session()
    wait_candidates(s.page, 1)
    before = s.page.evaluate("location.hash")
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    time.sleep(0.6)
    assert s.page.evaluate("location.hash") == before


def whole_way_inside(page, coords):
    return map_eval(
        page,
        f"""
      const dock = document.getElementById('edit-dock');
      const r = dock.getBoundingClientRect();
      const c = m.getCanvas();
      const open = dock.classList.contains('open');
      const pos = dock.dataset.position;
      const left = open && pos === 'left' ? r.right : 0;
      const right = open && pos === 'right' ? r.left : c.clientWidth;
      const bottom = open && pos === 'bottom' ? r.top : c.clientHeight;
      return {json.dumps(coords)}.every(p => {{ const q = m.project(p); return q.x >= left && q.y >= 0 && q.x <= right && q.y <= bottom; }});""",
    )


def test_a_long_street_seen_whole_once_can_then_be_edited_zoomed_in(session, fake):
    long_line = line_at(CENTER, length=0.012)
    fake.add_way(101, long_line, street("Longue Rue", "Lange Straat"))
    s = session()
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    wait(s.page, "() => !document.querySelector('[data-edit-action=choose][disabled]')")
    assert whole_way_inside(s.page, long_line)
    seen = json.loads(s.page.evaluate("localStorage.getItem('bpn.reviewed.dev')"))
    assert seen["101"]["whole"] is True and seen["101"]["v"] == 1
    map_eval(s.page, f"m.jumpTo({{ center: [{CENTER[0] + 0.004}, {CENTER[1]}], zoom: 19 }}); return true;")
    time.sleep(0.5)
    assert not locked(s.page)
    assert "pas encore été vue en entier" not in s.page.inner_text("#edit-detail")
    s.page.keyboard.press("s")
    wait(s.page, "() => (localStorage.getItem('bpn.queue.dev') || '').includes('101')")
    assert queue_ids(s.page) == [101]


def test_a_street_never_seen_whole_stays_locked_until_shown(session, fake):
    long_line = line_at(CENTER, length=0.012)
    fake.add_way(101, long_line, street("Longue Rue", "Lange Straat"))
    s = session()
    wait_candidates(s.page, 1)
    s.page.evaluate("""async () => {
      const { store } = await import('/map/store.js');
      store.map.easeTo = () => {};
    }""")
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101, expect_form=False)
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('pas encore été vue en entier')")
    assert locked(s.page)
    s.page.keyboard.press("s")
    time.sleep(0.3)
    assert queue_ids(s.page) == []
    s.page.reload()
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    wait(s.page, "() => !document.querySelector('[data-edit-action=choose][disabled]')")
    assert whole_way_inside(s.page, long_line)


def test_a_street_seen_whole_is_not_zoomed_out_again_when_selected_later(session, fake):
    long_line = line_at(CENTER, length=0.012)
    fake.add_way(101, long_line, street("Longue Rue", "Lange Straat"))
    s = session()
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    wait(s.page, "() => !document.querySelector('[data-edit-action=choose][disabled]')")
    s.page.keyboard.press("Escape")
    map_eval(s.page, f"m.jumpTo({{ center: [{CENTER[0]}, {CENTER[1]}], zoom: 19 }}); return true;")
    time.sleep(0.6)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    time.sleep(0.5)
    assert abs(map_eval(s.page, "return m.getZoom();") - 19) < 0.01
    assert not locked(s.page)


def test_a_review_zoom_asks_to_go_along_the_whole_street_close_up(session, fake):
    line = line_at(CENTER, length=0.0016)
    fake.add_way(101, line, street("Rue Proche", "Nabijstraat"))
    s = session()
    s.url = s.url.replace("devtest.html#", "devtest.html?review-zoom=18.6#")
    s.page.close()
    s.page = s.open()
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101, expect_form=False)
    wait(s.page, "() => !!document.querySelector('[data-edit-action=review-next]')")
    assert "zoom 18,6" in s.page.inner_text("#edit-detail")
    assert locked(s.page)
    for _ in range(12):
        if not s.page.query_selector('[data-edit-action="review-next"]'):
            break
        s.page.click('[data-edit-action="review-next"]')
        time.sleep(0.5)
    wait(s.page, "() => !document.querySelector('[data-edit-action=choose][disabled]')")
    assert map_eval(s.page, "return m.getZoom();") >= 18.6
    assert json.loads(s.page.evaluate("localStorage.getItem('bpn.reviewed.dev')"))["101"]["detail"] is True
    s.page.keyboard.press("y")
    wait(s.page, "() => (localStorage.getItem('bpn.queue.dev') || '').includes('101')")


def chip_top(page):
    return page.evaluate("document.querySelector('[data-side=both][data-value=yes]').getBoundingClientRect().top")


def test_the_choices_do_not_move_when_the_close_look_ends(session, fake):
    line = line_at(CENTER, length=0.0016)
    fake.add_way(101, line, street("Rue Proche", "Nabijstraat"))
    s = session(settings={"reviewZoom": "18.6"})
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101, expect_form=False)
    wait(s.page, "() => !!document.querySelector('[data-edit-action=review-next]')")
    before = chip_top(s.page)
    gate = s.page.evaluate("document.querySelector('.edit-gate').getBoundingClientRect().bottom")
    assert gate <= before
    for _ in range(12):
        if not s.page.query_selector('[data-edit-action="review-next"]'):
            break
        s.page.click('[data-edit-action="review-next"]')
        time.sleep(0.5)
    wait(s.page, "() => !document.querySelector('[data-edit-action=choose][disabled]')")
    assert s.page.query_selector(".edit-gate-done")
    assert abs(chip_top(s.page) - before) < 1


def map_zoom(page):
    return map_eval(page, "return m.getZoom();")


def test_after_a_long_street_the_next_one_brings_the_map_back_close(session, fake):
    long_line = line_at(CENTER, length=0.012)
    short_line = line_at(CENTER, dy=-0.0004)
    fake.add_way(101, long_line, street("Longue Rue", "Lange Straat"))
    fake.add_way(102, short_line, street("Rue Courte", "Korte Straat"))
    s = session()
    wait_candidates(s.page, 2)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    wait(
        s.page,
        "() => !!document.querySelector('[data-edit-action=choose]') && !document.querySelector('[data-edit-action=choose][disabled]')",
    )
    assert map_zoom(s.page) < 17
    s.page.keyboard.press("s")
    wait_selected(s.page, 102)
    time.sleep(0.6)
    assert 17 <= map_zoom(s.page) <= 19.0001
    assert whole_way_inside(s.page, short_line)
    assert not locked(s.page)
    s.page.keyboard.press("y")
    wait(s.page, "() => (localStorage.getItem('bpn.queue.dev') || '').includes('102')")
    assert queue_ids(s.page) == [101, 102]
    assert max(requested_areas(fake)) <= 0.001


def test_a_short_street_selected_from_far_out_is_framed_close(session, fake):
    line = line_at(CENTER)
    fake.add_way(101, line, street("Rue Test", "Teststraat"))
    s = session(zoom=15.5)
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101, expect_form=False)
    wait(
        s.page,
        "() => !document.querySelector('[data-edit-action=choose][disabled]') && !!document.querySelector('[data-edit-action=choose]')",
    )
    assert 17 <= map_zoom(s.page) <= 19.0001
    assert whole_way_inside(s.page, line)
    map_eval(s.page, "m.jumpTo({ zoom: 18.5 }); return true;")
    time.sleep(0.3)
    s.page.keyboard.press("Escape")
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    time.sleep(0.5)
    assert abs(map_zoom(s.page) - 18.5) < 0.01


def test_the_close_look_at_zoom_18_7_unlocks_once_the_whole_street_is_seen(session, fake):
    line = line_at(CENTER, length=0.004)
    fake.add_way(101, line, street("Rue Moyenne", "Middenstraat"))
    s = session(settings={"reviewZoom": "18.7"})
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101, expect_form=False)
    wait(s.page, "() => !!document.querySelector('[data-edit-action=review-next]')")
    assert "zoom 18,7" in s.page.inner_text("#edit-detail")
    for _ in range(20):
        if not s.page.query_selector('[data-edit-action="review-next"]'):
            break
        s.page.click('[data-edit-action="review-next"]')
        time.sleep(0.5)
    wait(s.page, "() => !document.querySelector('[data-edit-action=choose][disabled]')")
    assert map_zoom(s.page) >= 18.7


def test_the_choice_opens_only_after_looking_at_the_street_a_few_seconds(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(settings={"minLookMs": "5000", "lookMsPerMeter": "1000", "lookMode": '"block"'})
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101, expect_form=False)
    wait(
        s.page,
        "() => document.getElementById('edit-detail').textContent.includes('Prenez le temps de regarder la rue')",
    )
    assert locked(s.page)
    s.page.keyboard.press("s")
    time.sleep(0.2)
    assert queue_ids(s.page) == []
    wait(
        s.page,
        "() => !!document.querySelector('[data-edit-action=choose]') && !document.querySelector('[data-edit-action=choose][disabled]')",
    )
    assert queue_ids(s.page) == []
    s.page.keyboard.press("s")
    wait(s.page, "() => (localStorage.getItem('bpn.queue.dev') || '').includes('101')")


def queue_current(page):
    before = len(queue_ids(page))
    wait(
        page,
        "() => !!document.querySelector('[data-edit-action=choose]') && !document.querySelector('[data-edit-action=choose][disabled]')",
    )
    page.keyboard.press("s")
    wait(page, f"() => JSON.parse(localStorage.getItem('bpn.queue.dev') || '[]').length === {before + 1}")


def advance_clock(page, seconds):
    page.evaluate("ms => { const now = Date.now; Date.now = () => now() + ms; }", seconds * 1000)


def test_editing_too_fast_warns_then_pauses_when_it_happens_again(session, fake):
    for i in range(8):
        fake.add_way(101 + i, line_at(CENTER, dy=0.0004 - 0.00012 * i), street(f"Rue {i}", f"Straat {i}"))
    s = session(
        settings={"paceMaxMeters": "120", "paceBlockMeters": "180", "paceWindowMs": "60000", "paceCooldownMs": "60000"}
    )
    wait_candidates(s.page, 8)
    s.page.keyboard.press("ArrowRight")
    for _ in range(2):
        queue_current(s.page)
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('Vous éditez trop vite')")
    assert not locked(s.page)
    advance_clock(s.page, 61)
    wait(
        s.page,
        "() => !!document.querySelector('[data-edit-action=choose]') && !document.getElementById('edit-detail').textContent.includes('Vous éditez trop vite')",
    )
    for _ in range(3):
        queue_current(s.page)
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('Vous éditez encore trop vite')")
    assert locked(s.page)
    queued = queue_ids(s.page)
    assert len(queued) == 5
    s.page.keyboard.press("s")
    time.sleep(0.3)
    assert queue_ids(s.page) == queued
    advance_clock(s.page, 61)
    queue_current(s.page)


def test_in_warn_mode_the_look_hint_waits_for_several_hasty_choices(session, fake):
    for i in range(6):
        fake.add_way(101 + i, line_at(CENTER, dy=0.0003 - 0.00012 * i), street(f"Rue {i}", f"Straat {i}"))
    s = session(settings={"minLookMs": "60000", "lookMsPerMeter": "1000", "lookQuickTolerance": "2"})
    wait_candidates(s.page, 6)
    s.page.keyboard.press("ArrowRight")
    for _ in range(2):
        wait(s.page, "() => !!document.querySelector('[data-edit-action=choose]')")
        assert "Prenez le temps" not in s.page.inner_text("#edit-detail")
        assert not locked(s.page)
        queue_current(s.page)
    wait(
        s.page,
        "() => document.getElementById('edit-detail').textContent.includes('Prenez le temps de regarder la rue')",
    )
    assert not locked(s.page)
    assert json.loads(s.page.evaluate("localStorage.getItem('bpn.look.dev')")) == [True, True]
    queue_current(s.page)


def test_a_short_segment_only_asks_for_a_short_look(session, fake):
    short = [(CENTER[0], CENTER[1]), (CENTER[0] + 0.0003, CENTER[1])]
    fake.add_way(101, short, street("Rue Courte", "Korte Straat"))
    s = session(settings={"minLookMs": "60000", "lookMsPerMeter": "200", "lookMode": '"block"'})
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0] + 0.00015, CENTER[1], 101, expect_form=False)
    wait(
        s.page,
        "() => document.getElementById('edit-detail').textContent.includes('Prenez le temps de regarder la rue')",
    )
    assert locked(s.page)
    wait(
        s.page,
        "() => !!document.querySelector('[data-edit-action=choose]') && !document.querySelector('[data-edit-action=choose][disabled]')",
    )
