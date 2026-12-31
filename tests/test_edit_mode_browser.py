import json
import time

import pytest

from edit_browser_support import (
    CENTER,
    click_edit_here,
    click_way,
    enter_edit,
    intent_for,
    line_at,
    locked,
    map_eval,
    queue_ids,
    queue_text,
    selected_way,
    street,
    three_streets,
    wait,
    wait_candidates,
    wait_rendered,
    wait_selected,
)


def test_the_panel_opens_on_the_left_and_can_be_moved_right_or_to_the_bottom(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    s = session()
    wait_candidates(s.page, 1)

    def box():
        return s.page.evaluate(
            "(() => { const r = document.getElementById('edit-dock').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })()"
        )

    assert s.page.get_attribute("#edit-dock", "data-position") == "left"
    assert s.page.get_attribute('#edit-dock-position [data-dock="left"]', "aria-pressed") == "true"
    assert box()[2] < 400
    assert s.page.evaluate("document.getElementById('header').classList.contains('closed')")
    s.page.click('#edit-dock-position [data-dock="right"]')
    assert s.page.get_attribute("#edit-dock", "data-position") == "right"
    assert box()[0] > 700
    assert s.page.evaluate("localStorage.getItem('bpn.dockPosition')") == "right"
    s.page.reload()
    wait_candidates(s.page, 1)
    assert s.page.get_attribute("#edit-dock", "data-position") == "right"
    assert s.page.get_attribute('#edit-dock-position [data-dock="right"]', "aria-pressed") == "true"
    s.page.click('#edit-dock-position [data-dock="bottom"]')
    left, top, right, _bottom = box()
    assert top > 300 and left > 200 and right < 934
    basemap = s.page.evaluate("document.getElementById('basemap-control').getBoundingClientRect().right")
    assert left > basemap
    s.page.focus('#edit-dock-position [data-dock="left"]')
    s.page.keyboard.press("Enter")
    assert s.page.get_attribute("#edit-dock", "data-position") == "left"


def edit_ui(page):
    return page.evaluate("""() => ({
      active: BPNEdit.isActive(),
      body: document.body.classList.contains('is-editing'),
      dock: !document.getElementById('edit-dock').hidden,
      bar: !document.getElementById('edit-bar').hidden,
    })""")


def candidates_visible(page):
    return page.evaluate("""async () => {
      const { store } = await import('/map/store.js');
      return store.map.getLayoutProperty('edit-candidates', 'visibility') !== 'none';
    }""")


def test_the_page_opens_like_the_main_map_and_loads_nothing_until_editing(session, fake):
    three_streets(fake)
    s = session(editing=False)
    time.sleep(0.8)
    ui = edit_ui(s.page)
    assert (ui["active"], ui["body"], ui["dock"], ui["bar"]) == (False, False, False, False)
    assert fake.count("map") == 0
    s.page.keyboard.press("ArrowRight")
    s.page.keyboard.press("s")
    assert selected_way(s.page) is None and queue_ids(s.page) == []
    assert s.page.evaluate("document.getElementById('legend').classList.contains('open')")
    enter_edit(s.page)
    wait_candidates(s.page, 3)
    assert candidates_visible(s.page)
    ui = edit_ui(s.page)
    assert (ui["active"], ui["body"], ui["dock"], ui["bar"]) == (True, True, True, True)
    assert not s.page.is_visible("#header")


def test_leaving_with_an_empty_queue_needs_no_confirmation(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.click("#edit-exit")
    ui = edit_ui(s.page)
    assert (ui["active"], ui["dock"], ui["bar"]) == (False, False, False)
    assert not s.page.evaluate("document.getElementById('edit-exit-dialog').open")
    assert not candidates_visible(s.page)
    assert s.page.is_visible("#header")
    assert s.page.evaluate("document.activeElement.id") == "edit-enter"
    calls = fake.count("map")
    s.page.mouse.move(400, 400)
    s.page.mouse.down()
    s.page.mouse.move(300, 300, steps=5)
    s.page.mouse.up()
    time.sleep(0.8)
    assert fake.count("map") == calls


def test_leaving_with_pending_edits_can_keep_them_for_later(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    s.page.click("#edit-exit")
    assert s.page.evaluate("document.getElementById('edit-exit-dialog').open")
    assert "1 modification n'est pas encore envoyée" in s.page.inner_text("#edit-exit-dialog")
    s.page.click('[data-exit-choice="stay"]')
    assert edit_ui(s.page)["active"] is True
    s.page.click("#edit-exit")
    s.page.click('[data-exit-choice="keep"]')
    assert edit_ui(s.page)["active"] is False
    assert queue_ids(s.page) == [101]
    assert s.page.inner_text("#edit-enter-pending") == "1 en attente"
    enter_edit(s.page)
    assert "File d'édition (1)" in queue_text(s.page)


def test_leaving_can_discard_pending_edits(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue B", "Bstraat"))
    s = session(queue=[intent_for(fake, 101), intent_for(fake, 102)])
    s.page.click("#edit-exit")
    assert "2 modifications ne sont pas encore envoyées" in s.page.inner_text("#edit-exit-dialog")
    s.page.click('[data-exit-choice="discard"]')
    assert edit_ui(s.page)["active"] is False
    assert queue_ids(s.page) == []
    assert not s.page.is_visible("#edit-enter-pending")
    assert fake.count("create") == 0


def test_escape_in_the_exit_dialog_keeps_editing(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    s.page.click("#edit-exit")
    s.page.keyboard.press("Escape")
    assert not s.page.evaluate("document.getElementById('edit-exit-dialog').open")
    assert edit_ui(s.page)["active"] is True
    assert queue_ids(s.page) == [101]


def test_a_reload_stays_in_editing_mode_but_a_new_tab_does_not(session, fake):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    s.page.reload()
    wait(s.page, "() => window.BPNEdit && BPNEdit.isActive()")
    wait_candidates(s.page, 3)
    other = s.open(editing=False)
    time.sleep(0.5)
    assert other.evaluate("BPNEdit.isActive()") is False


def test_edit_here_in_the_popup_opens_the_editor_on_that_way(session, fake):
    three_streets(fake)
    s = session(editing=False)
    wait(s.page, "async () => (await import('/map/store.js')).store.mapReady")
    assert s.page.evaluate("BPNEdit.canEdit({ sw: 'unknown', highway: 'residential' })") is True
    assert s.page.evaluate("BPNEdit.canEdit({ sw: 'unknown', highway: 'unclassified' })") is True
    assert s.page.evaluate("BPNEdit.canEdit({ sw: 'unknown', highway: 'tertiary' })") is True
    assert s.page.evaluate("BPNEdit.canEdit({ sw: 'unknown', highway: 'primary' })") is True
    assert s.page.evaluate("BPNEdit.canEdit({ sw: 'unknown', highway: 'service' })") is False
    assert s.page.evaluate("BPNEdit.canEdit({ sw: 'partial', highway: 'residential' })") is False
    html = s.page.evaluate("""() => BPNMap.clickPopups.find(c => c.ids.includes('sidewalk-roads'))
      .format({ osm_id: 102, sw: 'unknown', highway: 'residential', name: 'rue b', length_m: 70 })""")
    assert 'data-bpn-edit-way="102"' in html and "Éditer ici" in html
    other = s.page.evaluate("""() => BPNMap.clickPopups.find(c => c.ids.includes('sidewalk-roads'))
      .format({ osm_id: 103, sw: 'documented', highway: 'residential', name: 'rue c', length_m: 70 })""")
    assert "data-bpn-edit-way" not in other
    click_edit_here(s.page, 102, [list(c) for c in line_at(CENTER, dy=-0.0004)])
    wait_selected(s.page, 102)
    assert edit_ui(s.page)["active"] is True


def side_layers(page):
    return page.evaluate("""async () => {
      const { store } = await import('/map/store.js');
      const m = store.map;
      return ['edit-candidates-selected', 'edit-candidates-left', 'edit-candidates-right']
        .map(id => m.getLayer(id) ? [m.getLayoutProperty(id, 'visibility') || 'visible', m.queryRenderedFeatures({ layers: [id] }).length > 0] : null);
    }""")


def test_the_selection_and_its_sides_survive_a_basemap_change(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session()
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    s.page.click("#basemap-toggle")
    s.page.click('.basemap-option[data-id="urbis-ortho"]')
    wait(s.page, "() => localStorage.getItem('bpn-basemap') === 'urbis-ortho'")
    time.sleep(0.6)
    s.page.click('[data-edit-action="mode"][data-mode="sides"]')
    wait(
        s.page,
        "async () => { const { store } = await import('/map/store.js'); return !!store.map.getLayer('edit-candidates-left') && store.map.queryRenderedFeatures({ layers: ['edit-candidates-left'] }).length > 0; }",
    )
    assert side_layers(s.page) == [["visible", True], ["visible", True], ["visible", True]]


def test_the_left_side_line_is_drawn_left_of_the_way_direction(session, fake):
    fake.add_way(
        101, [(CENTER[0] - 0.0005, CENTER[1]), (CENTER[0] + 0.0005, CENTER[1])], street("Rue Est", "Ooststraat")
    )
    s = session()
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1], 101)
    s.page.click('[data-edit-action="mode"][data-mode="sides"]')
    wait_rendered(s.page, "edit-candidates-left")
    found = map_eval(
        s.page,
        f"""
      const p = m.project([{CENTER[0]}, {CENTER[1]}]);
      const at = (dy, id) => m.queryRenderedFeatures([[p.x - 2, p.y + dy - 2], [p.x + 2, p.y + dy + 2]], {{ layers: [id] }}).length > 0;
      const off = 9 + (16 - 9) * (m.getZoom() - 16) / 3;
      return {{ leftNorth: at(-off, 'edit-candidates-left'), leftSouth: at(off, 'edit-candidates-left'),
                rightSouth: at(off, 'edit-candidates-right'), rightNorth: at(-off, 'edit-candidates-right') }};""",
    )
    assert found == {"leftNorth": True, "leftSouth": False, "rightSouth": True, "rightNorth": False}


def layer_visibility(page, ids):
    return map_eval(
        page,
        f"return Object.fromEntries({json.dumps(ids)}.map(id => [id, m.getLayoutProperty(id, 'visibility') || 'visible']));",
    )


def legend_shown(page):
    return page.evaluate("""() => [...document.querySelectorAll('#legend-content .legend-item')]
      .filter(el => !el.hidden).map(el => [el.querySelector('.legend-label').textContent, el.getAttribute('aria-disabled') === 'true'])""")


WATCHED = [
    "flow-ped",
    "flow-road",
    "sidewalk-gaps",
    "missing-crossings",
    "sidewalk-roads",
    "highway-pedestrian",
    "highway-footway",
    "highway-path",
    "highway-cycleway",
    "highway-steps",
]


def test_edit_mode_shows_only_the_orthophoto_and_the_editing_layers_then_restores_the_view(session, fake):
    three_streets(fake)
    s = session(editing=False)
    wait(s.page, "async () => (await import('/map/store.js')).store.mapReady")
    map_eval(
        s.page,
        "m.setLayoutProperty('flow-ped', 'visibility', 'visible'); m.setLayoutProperty('highway-cycleway', 'visibility', 'visible'); return true;",
    )
    before = layer_visibility(s.page, WATCHED)
    assert s.page.evaluate("BPNMap.currentBasemap()") == "nb"
    enter_edit(s.page)
    wait(s.page, "() => BPNMap.currentBasemap() === 'urbis-ortho'")
    assert s.page.evaluate(
        "[...document.querySelectorAll('#basemap-menu .basemap-option')].map(b => b.dataset.id)"
    ) == ["urbis-ortho", "aiv-ortho"]
    seen = layer_visibility(s.page, WATCHED)
    assert {k for k, v in seen.items() if v == "visible"} <= {
        "sidewalk-roads",
        "highway-pedestrian",
        "highway-footway",
        "highway-path",
    }
    assert all(seen[k] == "visible" for k in ["highway-pedestrian", "highway-footway", "highway-path"])
    assert seen["flow-ped"] == "none" and seen["highway-cycleway"] == "none"
    shown = legend_shown(s.page)
    assert shown == [["Tags sidewalk", False], ["Zone piétonne", True], ["Trottoir / allée", True], ["Sentier", True]]
    s.page.evaluate(
        "[...document.querySelectorAll('#legend-content .legend-item')].find(el => el.textContent.includes('Sentier')).click()"
    )
    assert layer_visibility(s.page, ["highway-path"]) == {"highway-path": "visible"}
    s.page.click("#edit-exit")
    wait(s.page, "() => BPNMap.currentBasemap() === 'nb'")
    assert layer_visibility(s.page, WATCHED) == before
    assert (
        len(s.page.evaluate("[...document.querySelectorAll('#basemap-menu .basemap-option')].map(b => b.dataset.id)"))
        > 1
    )
    assert len(legend_shown(s.page)) > 10


def test_a_street_cannot_be_judged_on_a_drawn_basemap(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session()
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    s.page.evaluate("BPNMap.setBasemap('liberty')")
    wait(
        s.page,
        "() => document.getElementById('edit-detail').textContent.includes(\"Passez sur une orthophoto (UrbIS ou Digitaal Vlaanderen)\")",
    )
    assert locked(s.page)
    s.page.keyboard.press("s")
    time.sleep(0.3)
    assert queue_ids(s.page) == []
    s.page.click('[data-edit-action="basemap"]')
    wait(
        s.page,
        "() => BPNMap.currentBasemap() === 'urbis-ortho' && !document.querySelector('[data-edit-action=choose][disabled]')",
    )
    s.page.keyboard.press("s")
    wait(s.page, "() => (localStorage.getItem('bpn.queue.dev') || '').includes('101')")


def boxes(page, ids):
    return page.evaluate(
        """ids => Object.fromEntries(ids.map(id => {
      const r = document.getElementById(id).getBoundingClientRect();
      return [id, { left: r.left, top: r.top, right: r.right, bottom: r.bottom, shown: r.width > 0 && r.height > 0 }];
    }))""",
        ids,
    )


def overlap(a, b):
    return a["left"] < b["right"] and b["left"] < a["right"] and a["top"] < b["bottom"] and b["top"] < a["bottom"]


@pytest.mark.parametrize("width, height", [(390, 844), (360, 740)])
def test_on_mobile_the_layers_stay_reachable_folded_in_edit_mode(session, fake, width, height):
    three_streets(fake)
    s = session(editing=False)
    s.page.set_viewport_size({"width": width, "height": height})
    s.page.evaluate("BPNEdit.enter()")
    wait_candidates(s.page, 3)
    assert not s.page.evaluate("document.getElementById('legend').classList.contains('open')")
    b = boxes(s.page, ["edit-bar", "legend", "basemap-control", "edit-dock"])
    assert all(box["shown"] for box in b.values())
    names = list(b)
    for i, first in enumerate(names):
        for second in names[i + 1 :]:
            assert not overlap(b[first], b[second]), (first, second, b)
    assert not s.page.is_visible("#zoom-badge")
    s.page.click("#legend-toggle")
    assert s.page.evaluate("document.getElementById('legend').classList.contains('open')")
    b = boxes(s.page, ["edit-bar", "legend", "edit-dock"])
    assert not overlap(b["legend"], b["edit-bar"]) and not overlap(b["legend"], b["edit-dock"]), b
    assert layer_visibility(s.page, ["sidewalk-roads"]) == {"sidewalk-roads": "none"}
    s.page.locator("#legend-content .legend-item", has_text="Tags sidewalk").click()
    assert layer_visibility(s.page, ["sidewalk-roads"]) == {"sidewalk-roads": "visible"}
    s.page.click("#legend-toggle")
    assert not s.page.evaluate("document.getElementById('legend').classList.contains('open')")
