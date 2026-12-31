import time

from edit_browser_support import (
    CENTER,
    click_edit_here,
    enter_edit,
    line_at,
    map_eval,
    selected_way,
    street,
    three_streets,
    wait,
    wait_selected,
)


def test_edit_here_on_dev_finds_the_dev_way_under_the_clicked_tile_way(session, fake):
    three_streets(fake)
    s = session(editing=False)
    wait(s.page, "async () => (await import('/map/store.js')).store.mapReady")
    tile_coords = [[x, y + 0.00003] for x, y in line_at(CENTER, dy=-0.0004)]
    click_edit_here(s.page, 987654321, tile_coords)
    wait_selected(s.page, 102)
    assert s.page.evaluate("BPNEdit.isActive()") is True
    assert fake.count("way_full") >= 1


def test_edit_here_on_dev_says_so_when_nothing_matches(session, fake):
    three_streets(fake)
    s = session(editing=False)
    wait(s.page, "async () => (await import('/map/store.js')).store.mapReady")
    far = [[x, y + 0.0002] for x, y in line_at(CENTER, dy=-0.0004)]
    click_edit_here(s.page, 987654321, far)
    wait(
        s.page,
        "() => document.getElementById('edit-status').textContent.includes('Aucune rue sans tag sidewalk ne correspond')",
    )
    assert selected_way(s.page) is None


def with_source(tags, source_id):
    return {**tags, "@id": str(source_id), "@type": "way"}


def test_edit_here_on_dev_follows_the_original_id_carried_by_the_import(session, fake):
    fake.add_way(101, line_at(CENTER), with_source(street("Rue A", "Astraat"), 555))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), with_source(street("Rue B", "Bstraat"), 1052304744))
    s = session(editing=False)
    wait(s.page, "async () => (await import('/map/store.js')).store.mapReady")
    elsewhere = [[x + 0.0003, y + 0.0002] for x, y in line_at(CENTER, dy=-0.0004)]
    click_edit_here(s.page, 1052304744, elsewhere)
    wait_selected(s.page, 102)


def test_edit_here_on_dev_opens_a_way_already_tagged_there_and_says_so(session, fake):
    tags = with_source({**street("Rue B", "Bstraat"), "sidewalk:both": "separate"}, 1052304744)
    fake.add_way(102, line_at(CENTER, dy=-0.0004), tags)
    s = session(editing=False)
    wait(s.page, "async () => (await import('/map/store.js')).store.mapReady")
    click_edit_here(s.page, 1052304744, [list(c) for c in line_at(CENTER, dy=-0.0004)])
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('w102')")
    assert "rien à faire" in s.page.inner_text("#edit-detail")
    assert not s.page.query_selector('[data-edit-action="choose"]')


def test_edit_here_on_dev_refuses_to_guess_between_two_halves_of_a_split_way(session, fake):
    fake.add_way(101, line_at(CENTER, dx=-0.0005), with_source(street("Rue A", "Astraat"), 1052304744))
    fake.add_way(102, line_at(CENTER, dx=0.0005), with_source(street("Rue A", "Astraat"), 1052304744))
    s = session(editing=False)
    wait(s.page, "async () => (await import('/map/store.js')).store.mapReady")
    click_edit_here(s.page, 1052304744, [list(c) for c in line_at(CENTER, length=0.002)])
    wait(
        s.page,
        "() => document.getElementById('edit-status').textContent.includes('correspond à 2 ways sur le serveur dev')",
    )
    assert selected_way(s.page) is None


def osm_xml(ways, negative=False):
    nodes, out_ways, nid = [], [], 1
    for way_id, coords, tags in ways:
        refs = []
        for lon, lat in coords:
            node_id = -nid if negative else nid
            nodes.append(f'<node id="{node_id}" version="1" timestamp="2026-05-20T04:45:43Z" lat="{lat}" lon="{lon}"/>')
            refs.append(node_id)
            nid += 1
        tag_xml = "".join(f'<tag k="{k}" v="{v}"/>' for k, v in tags.items())
        nd_xml = "".join(f'<nd ref="{r}"/>' for r in refs)
        out_ways.append(f'<way id="{way_id}" version="1" timestamp="2026-05-21T10:00:00Z">{nd_xml}{tag_xml}</way>')
    return f'<?xml version="1.0" encoding="UTF-8"?><osm version="0.6">{"".join(nodes)}{"".join(out_ways)}</osm>'


def upload_osm(page, text, name="map.osm"):
    page.set_input_files(
        "#edit-data-file", files=[{"name": name, "mimeType": "application/xml", "buffer": text.encode()}]
    )


def sidewalk_source(page):
    return map_eval(
        page,
        "const l = m.getStyle().layers.find(l => l.id === 'sidewalk-roads'); return [l.source, l['source-layer'] || null];",
    )


def dev_features(page):
    return map_eval(page, "return m.getSource('dev-sidewalk').serialize().data.features.map(f => f.properties);")


def test_a_dev_export_replaces_the_sidewalk_layer_and_edit_here_uses_its_ids(session, fake):
    three_streets(fake)
    s = session()
    assert sidewalk_source(s.page) == ["pedestrian", "sidewalk_roads"]
    upload_osm(
        s.page,
        osm_xml(
            [
                (101, line_at(CENTER), street("Rue Test", "Teststraat")),
                (102, line_at(CENTER, dy=-0.0004), {**street("Rue B", "Bstraat"), "sidewalk:both": "separate"}),
                (103, line_at(CENTER, dy=-0.0004, dx=0.002), {"highway": "service"}),
            ]
        ),
    )
    wait(s.page, "() => document.getElementById('edit-data').textContent.includes('2 rues chargées depuis map.osm')")
    assert sidewalk_source(s.page) == ["dev-sidewalk", None]
    assert s.page.evaluate("BPNEdit.devData().count") == 2
    statuses = {p["osm_id"]: p["sw"] for p in dev_features(s.page)}
    assert statuses == {101: "unknown", 102: "separate"}
    s.page.click("#edit-exit")
    fake_calls = fake.count("map")
    click_edit_here(s.page, 101, [[x + 0.001, y + 0.001] for x, y in line_at(CENTER)])
    wait_selected(s.page, 101)
    assert fake.count("map") >= fake_calls


def test_the_dev_export_survives_a_reload_and_a_basemap_change_until_reset(session, fake):
    three_streets(fake)
    s = session()
    upload_osm(s.page, osm_xml([(101, line_at(CENTER), street("Rue Test", "Teststraat"))]))
    wait(s.page, "() => !!(window.BPNEdit && BPNEdit.devData())")
    s.page.reload()
    wait(s.page, "() => !!(window.BPNEdit && BPNEdit.devData())")
    wait(
        s.page,
        "async () => { const { store } = await import('/map/store.js'); return store.mapReady && store.map.getStyle().layers.find(l => l.id === 'sidewalk-roads').source === 'dev-sidewalk'; }",
    )
    s.page.click("#basemap-toggle")
    s.page.click('.basemap-option[data-id="urbis-ortho"]')
    wait(s.page, "() => localStorage.getItem('bpn-basemap') === 'urbis-ortho'")
    time.sleep(0.6)
    assert sidewalk_source(s.page) == ["dev-sidewalk", None]
    enter_edit(s.page)
    s.page.click('[data-edit-action="data-reset"]')
    wait(s.page, "() => BPNEdit.devData() === null")
    assert sidewalk_source(s.page) == ["pedestrian", "sidewalk_roads"]
    s.page.reload()
    wait(s.page, "async () => window.BPNEdit && (await import('/map/store.js')).store.mapReady")
    time.sleep(0.5)
    assert s.page.evaluate("BPNEdit.devData()") is None
    assert sidewalk_source(s.page) == ["pedestrian", "sidewalk_roads"]


def test_the_load_button_opens_the_file_picker_and_a_cancelled_pick_changes_nothing(session, fake):
    three_streets(fake)
    s = session()
    with s.page.expect_file_chooser() as chooser:
        s.page.click('[data-edit-action="data-load"]')
    assert chooser.value.element.get_attribute("id") == "edit-data-file"
    before = s.page.inner_text("#edit-data")
    s.page.evaluate("document.getElementById('edit-data-file').dispatchEvent(new Event('change'))")
    time.sleep(0.3)
    assert s.page.inner_text("#edit-data") == before
    assert s.page.evaluate("BPNEdit.devData()") is None
    chooser.value.set_files(
        files=[
            {
                "name": "map.osm",
                "mimeType": "application/xml",
                "buffer": osm_xml([(101, line_at(CENTER), street("Rue Test", "Teststraat"))]).encode(),
            }
        ]
    )
    wait(s.page, "() => document.getElementById('edit-data').textContent.includes('1 rue chargée depuis map.osm')")


def test_back_to_the_prod_tiles_restores_the_sidewalk_layer_without_a_reload(session, fake):
    three_streets(fake)
    s = session()
    upload_osm(s.page, osm_xml([(101, line_at(CENTER), street("Rue Test", "Teststraat"))]))
    wait(s.page, "() => !!BPNEdit.devData()")
    s.page.click('[data-edit-action="data-reset"]')
    wait(s.page, "() => BPNEdit.devData() === null")
    assert sidewalk_source(s.page) == ["pedestrian", "sidewalk_roads"]
    assert map_eval(s.page, "return !!m.getSource('dev-sidewalk');") is False
    assert "Charger un export .osm" in s.page.inner_text("#edit-data")


def test_a_second_export_replaces_the_first_one(session, fake):
    three_streets(fake)
    s = session()
    upload_osm(s.page, osm_xml([(101, line_at(CENTER), street("Rue Test", "Teststraat"))]), name="first.osm")
    wait(s.page, "() => document.getElementById('edit-data').textContent.includes('1 rue chargée depuis first.osm')")
    upload_osm(
        s.page,
        osm_xml(
            [
                (201, line_at(CENTER, dy=-0.0004), street("Rue B", "Bstraat")),
                (202, line_at(CENTER, dy=-0.0009), {**street("Rue C", "Cstraat"), "sidewalk:both": "no"}),
            ]
        ),
        name="second.osm",
    )
    wait(s.page, "() => document.getElementById('edit-data').textContent.includes('2 rues chargées depuis second.osm')")
    assert sidewalk_source(s.page) == ["dev-sidewalk", None]
    assert {p["osm_id"]: p["sw"] for p in dev_features(s.page)} == {201: "unknown", 202: "documented"}
    assert map_eval(s.page, "return m.getStyle().layers.filter(l => l.id === 'sidewalk-roads').length;") == 1


def test_a_file_over_fifty_megabytes_is_refused_without_being_read(session, fake):
    three_streets(fake)
    s = session()
    s.page.evaluate("""() => {
      const input = document.getElementById('edit-data-file');
      const file = new File([new Uint8Array(51 * 1048576)], 'huge.osm', { type: 'application/xml' });
      file.text = () => { window.__readHuge = true; return Promise.resolve(''); };
      Object.defineProperty(input, 'files', { value: { 0: file, length: 1 }, configurable: true });
      input.dispatchEvent(new Event('change'));
    }""")
    wait(
        s.page,
        "() => document.getElementById('edit-data').textContent.includes('Fichier trop gros : 51 Mo, 50 au plus')",
    )
    assert s.page.evaluate("window.__readHuge === undefined")
    assert s.page.evaluate("BPNEdit.devData()") is None
    assert sidewalk_source(s.page) == ["pedestrian", "sidewalk_roads"]


def test_a_file_that_cannot_be_read_shows_the_generic_message(session, fake):
    three_streets(fake)
    s = session()
    s.page.evaluate("""() => {
      const input = document.getElementById('edit-data-file');
      const file = new File(['<osm/>'], 'broken.osm', { type: 'application/xml' });
      file.text = () => Promise.reject(new Error('disk gone'));
      Object.defineProperty(input, 'files', { value: { 0: file, length: 1 }, configurable: true });
      input.dispatchEvent(new Event('change'));
    }""")
    wait(s.page, "() => document.getElementById('edit-data').textContent.includes(\"Le fichier n'a pas pu être lu\")")
    assert s.page.evaluate("BPNEdit.devData()") is None


def test_a_josm_file_with_unsent_objects_or_a_non_osm_file_is_refused(session, fake):
    three_streets(fake)
    s = session()
    upload_osm(s.page, osm_xml([(101, line_at(CENTER), street("Rue Test", "Teststraat"))], negative=True))
    wait(s.page, "() => document.getElementById('edit-data').textContent.includes('pas encore envoyés')")
    upload_osm(s.page, "<html><body>nope</body></html>", name="page.html")
    wait(s.page, "() => document.getElementById('edit-data').textContent.includes(\"n'est pas un export OSM\")")
    upload_osm(s.page, osm_xml([(101, line_at(CENTER), {"highway": "footway"})]))
    wait(s.page, "() => document.getElementById('edit-data').textContent.includes('Aucune rue utilisable')")
    assert s.page.evaluate("BPNEdit.devData()") is None
    assert sidewalk_source(s.page) == ["pedestrian", "sidewalk_roads"]
