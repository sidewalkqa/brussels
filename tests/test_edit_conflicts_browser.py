import xml.etree.ElementTree as ET

from edit_browser_support import (
    CENTER,
    click_way,
    intent_for,
    line_at,
    prepare,
    queue_ids,
    queue_text,
    send,
    street,
    uploaded_tags,
    wait,
    wait_candidates,
)


def test_d1_a_node_moved_far_drops_the_way_with_the_distance(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    fake.move_node(10101, CENTER[0], CENTER[1] + 0.0036)
    prepare(s.page)
    assert "un nœud a été déplacé de 398 m" in queue_text(s.page)
    assert queue_ids(s.page) == []
    assert fake.count("create") == 0


def test_d1_a_node_that_cannot_be_read_back_drops_the_way(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    fake.unreadable_nodes.add(10101)
    prepare(s.page)
    assert "un nœud de la rue n'a pas pu être relu sur OSM" in queue_text(s.page)
    assert queue_ids(s.page) == []
    assert fake.count("create") == 0


def test_d1_a_small_realignment_is_sent(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    fake.move_node(10101, CENTER[0] + 0.00003, CENTER[1] + 0.00004)
    prepare(s.page)
    send(s.page)
    assert len(fake.uploads) == 1


def test_d2_a_node_added_before_sending_uses_the_fresh_node_list(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    fake.add_node(999, CENTER[0] + 0.0002, CENTER[1] + 0.00001)
    nodes = fake.ways[101]["nodes"]
    fake.edit_way(101, nodes=[nodes[0], nodes[1], 999, nodes[2]])
    prepare(s.page)
    send(s.page)
    root = ET.fromstring(fake.uploads[0]["xml"])
    assert [int(nd.attrib["ref"]) for nd in root.iter("nd")] == [10100, 10101, 999, 10102]


def test_d2_a_node_added_while_sending_triggers_one_retry(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)

    def add_node(f):
        f.add_node(999, CENTER[0] + 0.0002, CENTER[1] + 0.00001)
        nodes = f.ways[101]["nodes"]
        f.edit_way(101, nodes=[nodes[0], nodes[1], 999, nodes[2]])

    fake.inject("upload", hook=add_node)
    send(s.page)
    text = queue_text(s.page)
    assert "relu et renvoyé une fois" in text
    assert "1 changeset envoyé" in text
    assert len(fake.uploads) == 1
    assert fake.ways[101]["tags"]["sidewalk:both"] == "separate"
    assert fake.open_changesets() == []


def test_d3_a_reversed_way_is_never_written_backwards(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101, {"sidewalk:left": "yes", "sidewalk:right": "no"})])
    fake.edit_way(101, nodes=list(reversed(fake.ways[101]["nodes"])))
    prepare(s.page)
    assert "géométrie modifiée depuis" in queue_text(s.page)
    assert fake.count("create") == 0
    assert queue_ids(s.page) == []


def test_d3_a_reversal_during_sending_is_caught_by_the_retry(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101, {"sidewalk:left": "yes", "sidewalk:right": "no"})])
    prepare(s.page)
    fake.inject("upload", hook=lambda f: f.edit_way(101, nodes=list(reversed(f.ways[101]["nodes"]))))
    send(s.page)
    assert "géométrie modifiée depuis" in queue_text(s.page)
    assert fake.uploads == []
    assert "sidewalk:left" not in fake.ways[101]["tags"]
    assert fake.open_changesets() == []


def test_d4_a_split_way_is_dropped(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    fake.edit_way(101, nodes=fake.ways[101]["nodes"][:2])
    prepare(s.page)
    assert "géométrie modifiée depuis" in queue_text(s.page)
    assert fake.count("create") == 0


def test_d6_a_deleted_way_is_dropped_and_the_detail_says_so(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue Deux", "Tweestraat"))
    s = session(queue=[intent_for(fake, 101)])
    wait_candidates(s.page, 2)
    fake.delete_way(102)
    fake.delete_way(101)
    click_way(s.page, CENTER[0], CENTER[1] - 0.0004, 102, expect_form=False)
    wait(s.page, "() => document.getElementById('edit-detail').textContent.includes('n\\'existe plus sur OSM')")
    prepare(s.page)
    assert "supprimé sur OSM" in queue_text(s.page)
    assert queue_ids(s.page) == []


def test_d7_d8_ways_fixed_or_reclassified_meanwhile_are_dropped(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue Deux", "Tweestraat"))
    s = session(queue=[intent_for(fake, 101), intent_for(fake, 102)])
    fake.edit_way(101, tags={**fake.ways[101]["tags"], "sidewalk": "no"})
    fake.edit_way(102, tags={**fake.ways[102]["tags"], "highway": "living_street"})
    prepare(s.page)
    assert queue_text(s.page).count("déjà corrigé depuis") == 2
    assert queue_ids(s.page) == []


def test_d9_another_tag_changed_while_sending_is_kept_alongside(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    fake.inject("upload", hook=lambda f: f.edit_way(101, tags={**f.ways[101]["tags"], "maxspeed": "20"}))
    send(s.page)
    assert "relu et renvoyé une fois" in queue_text(s.page)
    assert fake.ways[101]["tags"]["maxspeed"] == "20"
    assert fake.ways[101]["tags"]["sidewalk:both"] == "separate"


def test_d10_the_same_queue_sent_from_two_tabs_is_written_once(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    other = s.open()
    prepare(s.page)
    send(s.page)
    prepare(other)
    assert "déjà corrigé depuis" in queue_text(other)
    assert len(fake.uploads) == 1
    other.close()


def test_d11_tricky_names_and_long_values_round_trip_unchanged(session, fake):
    tags = {**street('Rue "A" & l\'École 🚶', "A-straat <b>"), "note": "x" * 255}
    fake.add_way(101, line_at(CENTER), tags)
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    send(s.page)
    assert uploaded_tags(fake) == {**tags, "sidewalk:both": "separate"}


def test_d12_a_reversed_loop_is_detected_on_its_full_node_list(session, fake):
    x, y = CENTER
    fake.add_way(
        101, [(x, y), (x + 0.0005, y), (x + 0.0005, y + 0.0004), (x, y + 0.0004)], street("Clos A", "A-gaarde")
    )
    loop = fake.ways[101]["nodes"]
    fake.ways[101]["nodes"] = loop + [loop[0]]
    s = session(queue=[intent_for(fake, 101, {"sidewalk:left": "no", "sidewalk:right": "yes"})])
    fake.edit_way(101, nodes=list(reversed(fake.ways[101]["nodes"])))
    prepare(s.page)
    assert "géométrie modifiée depuis" in queue_text(s.page)


def test_n4_a_lost_response_after_a_successful_upload_never_writes_twice(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    fake.inject("upload", abort=True, after=True)
    send(s.page)
    assert "pas de connexion réseau" in queue_text(s.page)
    assert len(fake.uploads) == 1
    prepare(s.page)
    assert "déjà corrigé depuis" in queue_text(s.page)
    assert len(fake.uploads) == 1
    assert queue_ids(s.page) == []


def test_a_tampered_queue_entry_is_dropped_and_never_uploaded(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    fake.add_way(102, line_at(CENTER, dy=0.0005), street("Rue Autre", "Anderestraat"))
    bad_value = intent_for(fake, 101, {"sidewalk:both": "<b>no</b>"})
    bad_unset = {**intent_for(fake, 102, {"sidewalk:both": "no"}), "unset": ["sidewalk:left"]}
    s = session(queue=[bad_value, bad_unset])
    prepare(s.page)
    text = queue_text(s.page)
    assert text.count("intention invalide") == 2
    assert "<b>" not in s.page.inner_html("#edit-queue").replace("&lt;b&gt;", "")
    assert fake.count("ways") == 0
    assert fake.count("way") == 0
    assert s.page.query_selector('[data-edit-action="send"]') is None
    assert fake.creates == [] and fake.uploads == []
    assert queue_ids(s.page) == []


def test_a_second_conflict_is_named_from_versions_whatever_the_api_says(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    fake.conflict_text = "Un texte que personne ne sait analyser"

    def bump(f):
        return f.edit_way(101, tags={**f.ways[101]["tags"], "maxspeed": str(f.ways[101]["version"])})

    fake.inject("upload", hook=bump, times=2)
    send(s.page)
    text = queue_text(s.page)
    assert "w101 a été modifié sur OSM entre-temps" in text
    assert queue_ids(s.page) == []
    assert fake.uploads == []
    assert fake.open_changesets() == []
    assert fake.count("close") >= 2
