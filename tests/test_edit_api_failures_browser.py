import time

from edit_browser_support import (
    CENTER,
    FAR_SOUTH,
    FAR_WEST,
    api_stats,
    click_way,
    hold_api,
    intent_for,
    line_at,
    move_map,
    prepare,
    queue_ids,
    queue_text,
    requested_areas,
    send,
    street,
    three_streets,
    wait,
    wait_candidates,
    wait_idle,
)


def test_n1_offline_while_loading_candidates_shows_an_error_without_looping(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    fake.inject("map", abort=True, times=5)
    s = session()
    wait(s.page, "() => document.getElementById('edit-status').textContent.includes('pas de connexion réseau')")
    time.sleep(1.0)
    assert fake.count("map") == 1
    fake.faults.clear()
    move_map(s.page, 17.6, CENTER[1], CENTER[0])
    wait_candidates(s.page, 1)


def test_n2_offline_while_preparing_keeps_the_queue(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    fake.inject("ways", abort=True)
    prepare(s.page)
    assert "pas de connexion réseau" in queue_text(s.page)
    assert queue_ids(s.page) == [101]


def test_n3_cut_between_changeset_creation_and_upload_closes_the_empty_changeset(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    fake.inject("upload", abort=True)
    send(s.page)
    assert "pas de connexion réseau" in queue_text(s.page)
    assert queue_ids(s.page) == [101]
    assert fake.uploads == []
    assert fake.open_changesets() == []


def test_n5_maintenance_mode_creates_nothing_and_keeps_the_queue(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    fake.inject("create", status=503, body="Database offline for maintenance")
    send(s.page)
    assert "en maintenance (lecture seule)" in queue_text(s.page)
    assert fake.creates == []
    assert queue_ids(s.page) == [101]


def test_n6_a_server_error_is_not_retried(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    fake.inject("upload", status=500, body="Internal Server Error")
    send(s.page)
    assert "le serveur OSM a renvoyé une erreur" in queue_text(s.page)
    assert fake.count("upload") == 1
    assert queue_ids(s.page) == [101]
    assert fake.open_changesets() == []


def test_n7_a_slow_server_cannot_be_hit_twice_by_a_double_click(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    s.page.check('input[name="cs-source"][value="survey"]')
    hold_api(s.page, "/changeset/create", 1500)
    s.page.click('[data-edit-action="send"]')
    s.page.wait_for_timeout(300)
    assert s.page.evaluate("document.querySelector('[data-edit-action=\"send\"]').disabled")
    s.page.evaluate("document.querySelector('[data-edit-action=\"send\"]').click()")
    wait_idle(s.page)
    assert len(fake.creates) == 1


def test_the_banner_follows_a_slow_sending_while_another_street_is_edited(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue B", "Bstraat"))
    fake.add_way(103, line_at(FAR_WEST), street("Rue C", "Cstraat"))
    s = session(queue=[intent_for(fake, 101), intent_for(fake, 103)])
    step = "document.querySelector('[data-sending-step]')?.dataset.sendingStep"
    wait_candidates(s.page, 2)
    prepare(s.page)
    s.page.check('input[name="cs-source"][value="survey"]')
    hold_api(s.page, "changeset/create", 6000)
    s.page.click('[data-edit-action="send"]')
    wait(s.page, f"() => {step} === 'create'")
    assert s.page.is_visible("#edit-sending")
    assert s.page.locator('[data-edit-sending="101"]').count() == 1
    click_way(s.page, CENTER[0], CENTER[1] - 0.0004 + 0.00001, 102)
    s.page.click('[data-side="both"][data-value="separate"]')
    assert queue_ids(s.page) == [101, 103, 102]
    assert fake.uploads == []
    wait_idle(s.page)
    assert s.page.is_hidden("#edit-sending")
    assert [u["ways"] for u in fake.uploads] == [[101], [103]]
    assert queue_ids(s.page) == [102]


def test_n8_a_failure_on_the_second_changeset_keeps_the_rest_queued(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(FAR_SOUTH), street("Rue B", "Bstraat"))
    fake.add_way(103, line_at(FAR_WEST), street("Rue C", "Cstraat"))
    s = session(queue=[intent_for(fake, 101), intent_for(fake, 102), intent_for(fake, 103)])
    prepare(s.page)
    assert "3 changesets vont être créés" in queue_text(s.page)
    fake.inject("create", status=500, skip=1)
    send(s.page)
    assert [u["ways"] for u in fake.uploads] == [[101]]
    assert queue_ids(s.page) == [102, 103]


def test_l1_a_rate_limited_account_keeps_what_was_not_sent(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(FAR_SOUTH), street("Rue B", "Bstraat"))
    s = session(queue=[intent_for(fake, 101), intent_for(fake, 102)])
    prepare(s.page)
    fake.inject("create", status=429, body="Changeset rate limit exceeded", skip=1)
    send(s.page)
    assert "compte récent" in queue_text(s.page)
    assert [u["ways"] for u in fake.uploads] == [[101]]
    assert queue_ids(s.page) == [102]


def test_l2_download_limit_empties_the_candidate_layer(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session()
    wait_candidates(s.page, 1)
    wait_settled(s.page, fake)
    before = fake.count("map")
    fake.inject("map", status=509, body="You have downloaded too much data")
    move_map(s.page, 17.6, CENTER[1], CENTER[0] + 0.05)
    wait_for_calls(s.page, fake, "map", before)
    wait(s.page, "() => document.getElementById('edit-status').textContent.includes('trop de données téléchargées')")
    assert (
        s.page.evaluate(
            "async () => { const { store } = await import('/map/store.js'); return store.map.querySourceFeatures('edit-candidates').length; }"
        )
        == 0
    )
    calls = fake.count("map")
    assert int(s.page.evaluate("localStorage.getItem('bpn.apiPause.dev')")) > 0
    move_map(s.page, 17.6, CENTER[1], CENTER[0] + 0.10)
    wait(s.page, "() => document.getElementById('edit-status').textContent.includes('appels suspendus')")
    assert fake.count("map") == calls


def test_l3_a_too_large_area_is_never_requested(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session()
    wait_candidates(s.page, 1)
    s.page.set_viewport_size({"width": 10000, "height": 8000})
    wait(
        s.page,
        "async () => { const { store } = await import('/map/store.js'); return store.map.getCanvas().clientWidth === 10000; }",
    )
    move_map(s.page, 17, CENTER[1] + 0.0001, CENTER[0])
    wait(s.page, "() => document.getElementById('edit-status').textContent.includes('trop grande ou trop dense')")
    time.sleep(0.6)
    assert requested_areas(fake)
    assert max(requested_areas(fake)) <= 0.001
    assert (
        s.page.evaluate(
            "async () => { const { store } = await import('/map/store.js'); return store.map.querySourceFeatures('edit-candidates').length; }"
        )
        == 0
    )


def test_s1_a_revoked_authorisation_keeps_the_queue(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    fake.inject("create", status=401, body="Couldn't authenticate you")
    send(s.page)
    assert "session OSM a expiré" in queue_text(s.page)
    assert queue_ids(s.page) == [101]
    assert s.page.evaluate("localStorage.getItem('__osmAuth')") is None
    assert "Se connecter à OSM" in s.page.inner_text("#edit-auth")


def test_s2_a_blocked_account_is_not_retried(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    fake.inject("create", status=403, body="Your access to the API has been blocked")
    send(s.page)
    assert "compte est peut-être bloqué" in queue_text(s.page)
    assert fake.count("create") == 1
    assert queue_ids(s.page) == [101]


def wait_for_calls(page, fake, endpoint, above, timeout=10):
    end = time.time() + timeout
    while time.time() < end and fake.count(endpoint) <= above:
        page.wait_for_timeout(50)
    assert fake.count(endpoint) > above, (endpoint, fake.count(endpoint), page.inner_text("#edit-status"))


def wait_settled(page, fake, endpoint="map", quiet=0.6, timeout=10):
    end = time.time() + timeout
    seen, since = fake.count(endpoint), time.time()
    while time.time() < end:
        page.wait_for_timeout(50)
        if fake.count(endpoint) != seen:
            seen, since = fake.count(endpoint), time.time()
        elif time.time() - since >= quiet:
            return
    raise AssertionError(f"{endpoint} calls never settled")


def test_the_meter_records_server_refusals(session, fake):
    three_streets(fake)
    fake.inject("map", status=509, body="You have downloaded too much data")
    s = session()
    wait(s.page, "() => (BPNEdit.apiStats().byStatus['509'] || 0) === 1")
    assert api_stats(s.page)["failures"] >= 1


def test_map_loads_pause_after_the_per_minute_ceiling(session, fake):
    three_streets(fake)
    s = session(settings={"mapCallsPerMinute": "2"})
    wait_candidates(s.page, 3)
    for step in (1, 2, 3):
        move_map(s.page, 17.6, CENTER[1], CENTER[0] + 0.02 * step)
        time.sleep(0.6)
    wait(s.page, "() => document.getElementById('edit-status').textContent.includes('chargement en pause')")
    assert fake.count("map") == 2
