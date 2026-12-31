import time

import pytest

from edit_browser_support import (
    CENTER,
    FAR_SOUTH,
    FAR_WEST,
    choice_locked,
    click_way,
    intent_for,
    line_at,
    locked,
    map_eval,
    prepare,
    queue_ids,
    queue_text,
    send,
    street,
    three_streets,
    uploaded_tags,
    wait,
    wait_candidate_ids,
    wait_candidates,
    wait_idle,
    wait_selected,
)

FAR_EAST = (4.4600, 50.8250)


def test_a_queued_way_is_written_with_only_the_sidewalk_key_added(session, fake):
    fake.add_way(101, line_at(CENTER), {**street("Rue Test", "Teststraat"), "lit": "yes", "maxspeed": "30"}, version=5)
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    send(s.page)
    assert "1 changeset envoyé" in queue_text(s.page)
    assert uploaded_tags(fake) == {
        **street("Rue Test", "Teststraat"),
        "lit": "yes",
        "maxspeed": "30",
        "sidewalk:both": "separate",
    }
    assert fake.ways[101]["version"] == 6
    assert queue_ids(s.page) == []
    assert fake.open_changesets() == []


@pytest.mark.parametrize("count,changesets", [(50, 1), (51, 2)])
def test_l4_fifty_ways_fit_in_one_changeset_fifty_one_need_two(session, fake, count, changesets):
    queue = []
    for i in range(count):
        wid = 1000 + i
        fake.add_way(
            wid,
            line_at(CENTER, dx=(i % 10) * 0.0004, dy=(i // 10) * 0.0004, length=0.0003),
            street(f"Rue {i}", f"{i}straat"),
        )
        queue.append(intent_for(fake, wid))
    s = session(queue=queue)
    prepare(s.page)
    label = "1 changeset va être créé" if changesets == 1 else f"{changesets} changesets vont être créés"
    assert label in queue_text(s.page)


def test_l5_too_many_areas_are_refused_before_creating_anything(session, fake):
    for i, center in enumerate([CENTER, FAR_SOUTH, FAR_WEST, FAR_EAST]):
        fake.add_way(101 + i, line_at(center), street(f"Rue {i}", f"{i}straat"))
    s = session(queue=[intent_for(fake, 101 + i) for i in range(4)])
    prepare(s.page)
    assert "4 zones" in queue_text(s.page)
    assert s.page.query_selector('[data-edit-action="send"]') is None
    assert fake.creates == []


def test_hashtags_are_off_by_default_and_can_be_switched_back_off(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Nord", "Noordstraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    assert not s.page.is_checked('input[name="cs-hashtags-on"]')
    s.page.check('input[name="cs-hashtags-on"]')
    assert not s.page.is_disabled('input[name="cs-hashtags"]')
    s.page.fill('input[name="cs-hashtags"]', "#test")
    s.page.uncheck('input[name="cs-hashtags-on"]')
    assert s.page.is_disabled('input[name="cs-hashtags"]')
    send(s.page)
    tags = fake.creates[0]["tags"]
    assert "hashtags" not in tags
    assert "#" not in tags["comment"]


def test_each_changeset_carries_its_own_comment_and_reviewer_tags(session, fake):
    for i in range(3):
        fake.add_way(101 + i, line_at(CENTER, dy=i * 0.0005), street(f"Rue Nord {i}", f"Noordstraat {i}"))
    fake.add_way(201, line_at(FAR_SOUTH), street("Rue Sud", "Zuidstraat"))
    s = session(queue=[intent_for(fake, w) for w in (101, 102, 103, 201)])
    prepare(s.page)
    assert s.page.is_disabled('input[name="cs-hashtags"]')
    assert s.page.input_value('input[name="cs-hashtags"]') == ""
    s.page.check('input[name="cs-hashtags-on"]')
    s.page.fill('input[name="cs-hashtags"]', "#test")
    s.page.fill('input[name="cs-remark"]', "vérifié sur place")
    send(s.page)
    comments = [c["tags"]["comment"] for c in fake.creates]
    assert comments == [
        "Woluwe-Saint-Lambert - Sint-Lambrechts-Woluwe : add sidewalk tags on 3 residential streets - vérifié sur place #test",
        "Rue Sud - Zuidstraat : add sidewalk tags - vérifié sur place #test",
    ]
    tags = fake.creates[0]["tags"]
    assert tags["created_by"] == s.page.evaluate("import('/edit/env.js').then(m => `${m.APP_NAME} ${m.APP_VERSION}`)")
    assert tags["osm_api_js_version"] == "4.0.1"
    assert tags["source"] == "survey"
    assert tags["hashtags"] == "#test"
    assert tags["locale"] == "fr"
    assert tags["changesets_count"] == "12"
    assert fake.creates[1]["tags"]["changesets_count"] == "13"
    assert tags["host"].endswith("/test-api/devtest.html")
    assert "imagery_used" not in tags
    assert "bpn:osm-api-js" not in tags


def test_road_types_share_a_changeset_and_the_comment_counts_them(session, fake):
    three_streets(fake)
    fake.ways[102]["tags"]["highway"] = "unclassified"
    s = session()
    wait_candidates(s.page, 3)
    s.page.keyboard.press("ArrowRight")
    for way in (101, 102, 103):
        wait_selected(s.page, way)
        s.page.keyboard.press("s")
    wait(s.page, "() => document.querySelectorAll('.edit-queue li').length === 3")
    prepare(s.page)
    send(s.page)
    assert [c["tags"]["comment"] for c in fake.creates] == [
        "Woluwe-Saint-Lambert - Sint-Lambrechts-Woluwe : add sidewalk tags on 3 streets (2 residential, 1 unclassified)"
    ]
    assert fake.ways[102]["tags"]["sidewalk:both"] == "separate"
    assert fake.ways[102]["tags"]["highway"] == "unclassified"


def test_tertiary_roads_appear_once_ticked_and_join_the_same_changeset(session, fake):
    three_streets(fake)
    fake.ways[102]["tags"]["highway"] = "tertiary"
    s = session()
    wait_candidates(s.page, 2)
    wait_candidate_ids(s.page, [101, 103])
    calls = fake.count("map")
    assert [box.input_value() for box in s.page.locator('input[name="edit-type"]:checked').all()] == [
        "residential",
        "unclassified",
    ]
    s.page.check('input[name="edit-type"][value="tertiary"]')
    wait_candidates(s.page, 3)
    wait_candidate_ids(s.page, [101, 102, 103])
    assert fake.count("map") == calls
    s.page.keyboard.press("ArrowRight")
    wait_selected(s.page, 101)
    s.page.keyboard.press("s")
    wait_selected(s.page, 102)
    assert "tertiary" in s.page.inner_text("#edit-detail .edit-way")
    s.page.keyboard.press("y")
    wait_selected(s.page, 103)
    s.page.uncheck('input[name="edit-type"][value="tertiary"]')
    wait_candidate_ids(s.page, [101, 102, 103])
    assert queue_ids(s.page) == [101, 102]
    prepare(s.page)
    send(s.page)
    assert len(fake.uploads) == 1
    assert fake.creates[0]["tags"]["comment"].endswith("2 streets (1 residential, 1 tertiary)")
    s.page.check('input[name="edit-type"][value="tertiary"]')
    s.page.reload()
    wait(s.page, "() => window.BPNEdit && BPNEdit.isActive()")
    assert s.page.is_checked('input[name="edit-type"][value="tertiary"]')


def test_a_queued_zone_is_removed_as_a_whole_after_a_confirmation(session, fake):
    three_streets(fake)
    fake.add_way(201, line_at(FAR_SOUTH), street("Rue Sud", "Zuidstraat"))
    s = session(queue=[intent_for(fake, w) for w in (101, 201, 102)])
    zone = "[data-queue-zone='{}']"
    wait(s.page, "() => document.querySelectorAll('[data-queue-zone]').length === 2")
    assert s.page.locator(zone.format(1) + " li").count() == 2
    assert s.page.locator(zone.format(2) + " li").count() == 1
    s.page.click(zone.format(1) + ' [data-edit-action="ask-drop-zone"]')
    assert queue_ids(s.page) == [101, 201, 102]
    assert s.page.evaluate("document.activeElement.dataset.editAction") == "keep-zone"
    s.page.click('[data-edit-action="keep-zone"]')
    assert s.page.evaluate("document.activeElement.dataset.wayId") == "101"
    s.page.click(zone.format(1) + ' [data-edit-action="ask-drop-zone"]')
    s.page.click('[data-edit-action="drop-zone"]')
    assert queue_ids(s.page) == [201]
    assert s.page.locator("[data-queue-zone]").count() == 0
    prepare(s.page)
    send(s.page)
    assert [u["ways"] for u in fake.uploads] == [[201]]


def test_a_street_that_would_open_a_fourth_zone_is_locked_before_any_edit(session, fake):
    fake.add_way(201, line_at(FAR_SOUTH), street("Rue Sud", "Zuidstraat"))
    fake.add_way(202, line_at(FAR_WEST), street("Rue Ouest", "Weststraat"))
    fake.add_way(203, line_at(FAR_EAST), street("Rue Est", "Ooststraat"))
    fake.add_way(101, line_at(CENTER), street("Rue Centre", "Centrumstraat"))
    s = session(queue=[intent_for(fake, w) for w in (201, 202, 203)])
    wait(s.page, "() => document.getElementById('edit-queue').textContent.includes('3 changesets sur 3')")
    assert "Limite atteinte" in queue_text(s.page)
    wait_candidates(s.page, 1)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    assert locked(s.page)
    assert "au-delà des 3 changesets autorisés" in s.page.inner_text("#edit-detail")
    s.page.keyboard.press("n")
    time.sleep(0.3)
    assert queue_ids(s.page) == [201, 202, 203]
    s.page.click('#edit-detail [data-edit-action="plan"]')
    wait_idle(s.page)
    assert "3 changesets vont être créés" in queue_text(s.page)
    send(s.page)
    assert "3 changesets envoyés" in queue_text(s.page)
    wait(s.page, "() => !document.querySelector('[data-edit-action=choose][disabled]')")
    s.page.keyboard.press("n")
    wait(s.page, "() => (localStorage.getItem('bpn.queue.dev') || '').includes('101')")


def test_a_street_in_a_zone_already_queued_can_still_be_added_at_the_limit(session, fake):
    fake.add_way(201, line_at(FAR_SOUTH), street("Rue Sud", "Zuidstraat"))
    fake.add_way(202, line_at(FAR_WEST), street("Rue Ouest", "Weststraat"))
    fake.add_way(101, line_at(CENTER), street("Rue Centre", "Centrumstraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue Voisine", "Buurstraat"))
    s = session(queue=[intent_for(fake, w) for w in (201, 202, 101)])
    wait_candidates(s.page, 2)
    assert "Limite atteinte" in queue_text(s.page)
    click_way(s.page, CENTER[0], CENTER[1] - 0.0004 + 0.00001, 102)
    assert not locked(s.page)
    s.page.keyboard.press("y")
    wait(s.page, "() => (localStorage.getItem('bpn.queue.dev') || '').includes('102')")


def test_an_over_long_source_is_refused_in_the_form_before_anything_is_sent(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    s.page.check('input[name="cs-source"][value="survey"]')
    s.page.fill('input[name="cs-source-other"]', "é" * 250)
    wait(
        s.page,
        "() => document.querySelector('[data-field-error=source]').textContent.includes('Sources trop longues : 257 caractères')",
    )
    assert s.page.is_disabled('[data-edit-action="send"]')
    s.page.fill('input[name="cs-source-other"]', "é" * 240)
    wait(s.page, "() => document.querySelector('[data-field-error=source]').textContent === ''")
    assert not s.page.is_disabled('[data-edit-action="send"]')
    assert s.page.get_attribute('input[name="cs-hashtags"]', "maxlength") == "255"
    s.page.check('input[name="cs-hashtags-on"]')
    s.page.fill('input[name="cs-hashtags"]', " ".join(f"x{i}" for i in range(70)))
    wait(
        s.page,
        "() => document.querySelector('[data-field-error=hashtags]').textContent.includes('Hashtags trop longs')",
    )
    assert s.page.is_disabled('[data-edit-action="send"]')
    s.page.evaluate("document.querySelector('[data-edit-action=send]').disabled = false")
    s.page.click('[data-edit-action="send"]')
    wait_idle(s.page)
    assert "Hashtags trop longs" in queue_text(s.page)
    assert fake.creates == []


def test_the_flemish_orthophoto_is_allowed_for_editing_and_named_in_the_changeset(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session()
    wait_candidates(s.page, 1)
    s.page.evaluate("BPNMap.setBasemap('aiv-ortho')")
    wait(s.page, "() => BPNMap.currentBasemap() === 'aiv-ortho'")
    wait(
        s.page,
        "async () => { const { store } = await import('/map/store.js'); return ['wms-aiv-ortho', 'wms-urbis-topolines'].every(id => store.map.getSource(id)?.tiles?.length); }",
    )
    assert map_eval(s.page, "return m.getSource('wms-aiv-ortho').tiles[0];").startswith(
        "https://geo.api.vlaanderen.be/ofw/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&FORMAT=image%2Fjpeg"
    )
    layers = map_eval(s.page, "return m.getStyle().layers.map(l => l.id);")
    assert layers.index("wms-urbis-topolines") == layers.index("wms-aiv-ortho") + 1
    assert map_eval(s.page, "return m.getSource('wms-urbis-topolines').tiles[0];").startswith(
        "https://geoservices-vector.irisnet.be/geoserver/urbistopo/ows?"
    )
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    assert not choice_locked(s.page)
    s.page.click('[data-side="both"][data-value="no"]')
    wait(s.page, "() => document.getElementById('edit-queue').textContent.includes('File d\\'édition (1)')")
    prepare(s.page)
    send(s.page)
    assert fake.uploads
    assert fake.creates[-1]["tags"]["imagery_used"] == "Digitaal Vlaanderen preliminary aerial imagery"
    assert not [u for u in s.aborted if "vlaanderen" in u]


def test_each_changeset_names_only_the_imagery_shown_when_its_streets_were_answered(session, fake):
    for i, (way_id, center) in enumerate(((101, CENTER), (102, CENTER), (201, FAR_SOUTH))):
        fake.add_way(way_id, line_at(center, dy=i * 0.0005), street(f"Rue {i}", f"Straat {i}"))
    imagery = {101: "UrbIS Ortho", 102: "Digitaal Vlaanderen preliminary aerial imagery", 201: "UrbIS Ortho"}
    s = session(queue=[{**intent_for(fake, w), "imagery": name} for w, name in imagery.items()])
    s.page.evaluate("BPNMap.setBasemap('aiv-ortho')")
    wait(s.page, "() => BPNMap.currentBasemap() === 'aiv-ortho'")
    prepare(s.page)
    send(s.page)
    assert [c["tags"]["imagery_used"] for c in fake.creates] == [
        "UrbIS Ortho;Digitaal Vlaanderen preliminary aerial imagery",
        "UrbIS Ortho",
    ]
