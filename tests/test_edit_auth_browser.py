import json
import re
import time
from pathlib import Path

import pytest

import build_site
from browser_support import serve
from edit_browser_support import (
    CENTER,
    COMMUNES,
    Session,
    click_way,
    enter_edit,
    intent_for,
    line_at,
    map_eval,
    prepare,
    queue_ids,
    queue_text,
    send,
    street,
    three_streets,
    uploaded_tags,
    wait,
    wait_candidates,
    wait_idle,
)
from edit_fake_osm import DEV_HOST, FakeOsm
from map_fixtures import empty_pmtiles


def test_s3_logging_out_in_another_tab_stops_the_send(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    other = s.open()
    other.click('[data-edit-action="logout"]')
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Se connecter à OSM')")
    assert s.page.is_disabled('[data-edit-action="send"]')
    s.page.wait_for_timeout(300)
    assert fake.creates == []
    assert "Se connecter à OSM" in s.page.inner_text("#edit-auth")
    assert queue_ids(s.page) == [101]
    other.close()


def test_s5_a_token_from_another_environment_is_purged_on_load(session, fake):
    s = session(auth_env="prod")
    assert s.page.evaluate("localStorage.getItem('__osmAuth')") is None
    assert "Connecté" not in s.page.inner_text("#edit-auth")


def dev_client_id():
    source = (Path(__file__).resolve().parent.parent / "edit" / "env.js").read_text(encoding="utf-8")
    found = re.search(r'dev: Object\.freeze\(\{[^}]*?clientId: "([^"]+)"', source, re.S)
    assert found
    return found.group(1)


def test_logging_out_revokes_the_token_on_the_oauth_server(session, fake):
    s = session()
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Connecté')")
    s.page.click('[data-edit-action="logout"]')
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Se connecter à OSM')")
    assert s.page.evaluate("localStorage.getItem('__osmAuth')") is None
    assert len(fake.revoked) == 1
    form = fake.revoked[0]["form"]
    assert form["token"] == "token"
    assert form["token_type_hint"] == "access_token"
    assert form["client_id"] == dev_client_id()
    assert fake.revoked[0]["content_type"].startswith("application/x-www-form-urlencoded")
    assert s.page.query_selector("[data-edit-revoke]") is None


def test_a_revocation_that_fails_says_so_and_links_to_the_authorised_applications(session, fake):
    s = session()
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Connecté')")
    fake.inject("revoke", status=503, body="Service Unavailable")
    s.page.click('[data-edit-action="logout"]')
    wait(s.page, "() => document.querySelector('[data-edit-revoke]') !== null")
    assert s.page.evaluate("localStorage.getItem('__osmAuth')") is None
    notice = s.page.inner_text("[data-edit-revoke]")
    assert "n'a pas confirmé la révocation" in notice
    href = s.page.get_attribute("[data-edit-revoke] a", "href")
    assert href == f"https://{DEV_HOST}/oauth2/authorized_applications"
    assert "Se connecter à OSM" in s.page.inner_text("#edit-auth")


def test_a_revoked_session_also_revokes_the_token(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(queue=[intent_for(fake, 101)])
    prepare(s.page)
    fake.inject("create", status=401, body="Couldn't authenticate you")
    send(s.page)
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Se connecter à OSM')")
    assert [r["form"]["token"] for r in fake.revoked] == ["token"]


def test_the_beta_page_runs_in_prod_without_a_client_and_never_touches_the_dev_server(session, fake):
    three_streets(fake)
    s = session(logged_in=False, editing=False, page_name="fr/index.html", client_ids={"prod": ""})
    assert s.page.evaluate("document.documentElement.dataset.editEnv") == "prod"
    assert s.page.evaluate("BPNEdit.apiStats()") is not None
    assert s.page.evaluate("BPNEdit.maxConcurrentApi") == 1
    assert not [u for u in s.aborted if "openstreetmap.org" in u]
    enter_edit(s.page)
    assert "Client OAuth non configuré" in s.page.inner_text("#edit-auth")
    assert s.page.evaluate("document.querySelector('[data-edit-action=\"login\"]')") is None
    s.page.wait_for_timeout(800)
    assert [u for u in s.aborted if "openstreetmap.org" in u] == []
    assert fake.calls == []


def test_a_dev_login_in_another_tab_never_sends_its_token_from_the_beta_page(session, fake):
    three_streets(fake)
    s = session(logged_in=False, editing=True, page_name="fr/index.html", client_ids={"prod": ""})
    dev = s.context.new_page()
    dev.goto(s.origin + "test-api/devtest.html")
    wait(dev, "() => window.BPNEdit !== undefined")
    dev.evaluate("""() => {
      localStorage.setItem('__osmAuth', JSON.stringify({ accessToken: 'dev-token', issuedAt: '2026-11-16', scopes: ['read_prefs', 'write_api'] }));
      localStorage.setItem('bpn.authEnv', 'dev');
    }""")
    dev.close()
    before = len(s.aborted_auth)
    s.page.evaluate("""() => {
      const button = document.createElement('button');
      button.dataset.bpnEditWay = '101';
      document.body.append(button);
      button.click();
    }""")
    end = time.time() + 5
    while time.time() < end and not [u for u, _ in s.aborted_auth[before:] if "/api/0.6/way/101" in u]:
        s.page.wait_for_timeout(100)
    sent = [(u, a) for u, a in s.aborted_auth[before:] if "openstreetmap.org" in u]
    assert sent and all(u.startswith("https://api.openstreetmap.org/api/0.6/way/101") for u, _ in sent)
    assert all("dev-token" not in a for _, a in sent)
    assert s.page.evaluate("localStorage.getItem('bpn.authEnv')") == "dev"
    assert "dev-token" in s.page.evaluate("localStorage.getItem('__osmAuth')")
    assert "Client OAuth non configuré" in s.page.inner_text("#edit-auth")


def test_every_api_call_names_this_app_and_never_osm_api_js(session, fake):
    three_streets(fake)
    s = session()
    s.context.add_init_script("""
      window.__apiHeaders = [];
      const inner = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input.url;
        if (url.includes('/api/0.6/')) {
          const headers = new Headers((init && init.headers) || (typeof input !== 'string' && input.headers) || undefined);
          window.__apiHeaders.push([url, headers.get('User-Agent')]);
        }
        return inner(input, init);
      };
    """)
    s.page.reload()
    wait_candidates(s.page, 3)
    click_way(s.page, CENTER[0], CENTER[1] + 0.00001, 101)
    sent = s.page.evaluate("window.__apiHeaders")
    expected = s.page.evaluate("import('/edit/env.js').then(m => m.USER_AGENT)")
    app = s.page.evaluate("import('/edit/env.js').then(m => `${m.APP_NAME}/${m.APP_VERSION}`)")
    assert expected == f"{app} (+https://github.com/sidewalkqa/brussels)"
    kinds = {url.split("/api/0.6/")[1].split("?")[0].split(".")[0].split("/")[0] for url, _ in sent}
    assert {"user", "map", "way"} <= kinds, kinds
    assert all(ua == expected for _, ua in sent), sent


def test_with_editing_disabled_no_api_call_leaves_the_page_even_with_a_token(session, fake):
    three_streets(fake)
    s = session(editing=False, settings={"editEnabled": "false"})
    wait(s.page, "async () => (await import('/map/store.js')).store.mapReady")
    s.page.evaluate("sessionStorage.setItem('bpn.editing.dev', '1')")
    s.page.reload()
    wait(s.page, "async () => window.BPNEdit && (await import('/map/store.js')).store.mapReady")
    assert not s.page.is_visible("#edit-enter")
    assert s.page.evaluate("BPNEdit.isActive()") is False
    assert s.page.evaluate("sessionStorage.getItem('bpn.editing.dev')") is None
    s.page.evaluate("BPNEdit.enter()")
    assert s.page.evaluate("BPNEdit.isActive()") is False
    assert s.page.evaluate("BPNEdit.canEdit({ sw: 'unknown', highway: 'residential' })") is False
    html = s.page.evaluate("""() => BPNMap.clickPopups.find(c => c.ids.includes('sidewalk-roads'))
      .format({ osm_id: 101, sw: 'unknown', highway: 'residential', name: 'x', length_m: 60 })""")
    assert "data-bpn-edit-way" not in html
    map_eval(s.page, f"m.jumpTo({{ center: [{CENTER[0] + 0.0003}, {CENTER[1]}], zoom: 17.5 }}); return true;")
    blocked = s.page.evaluate("""() => fetch('https://master.apis.dev.openstreetmap.org/api/0.6/map.json?bbox=1,2,3,4')
      .then(() => 'sent', e => e.name)""")
    assert blocked == "ApiBlockedError"
    time.sleep(0.8)
    assert fake.calls == []
    assert "désactivée" in s.page.inner_text("#edit-auth")


def test_api_calls_carry_the_site_origin_as_referer_and_nothing_more(session, fake, edit_site):
    three_streets(fake)
    s = session()
    wait_candidates(s.page, 3)
    origin = edit_site.split("/test-api")[0].rstrip("/") + "/"
    origin = "/".join(origin.split("/")[:3]) + "/"
    assert fake.referers
    assert set(fake.referers) == {origin}
    assert s.page.evaluate("document.querySelector('meta[name=referrer]').content") == "strict-origin-when-cross-origin"


def log_in(page):
    with page.expect_popup() as popup_info:
        page.click('[data-edit-action="login"]')
    popup = popup_info.value
    return popup


def stored_token(page):
    raw = page.evaluate("localStorage.getItem('__osmAuth')")
    return json.loads(raw)["accessToken"] if raw else None


def test_the_full_oauth_login_uses_pkce_and_the_new_token(session, fake):
    s = session(logged_in=False)
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Se connecter à OSM')")
    popup = log_in(s.page)
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Connecté en tant que Testeur')")
    end = time.time() + 10
    while not popup.is_closed() and time.time() < end:
        time.sleep(0.1)
    assert popup.is_closed()
    assert stored_token(s.page) == "fresh-token"
    assert s.page.evaluate("localStorage.getItem('bpn.authEnv')") == "dev"
    assert s.page.evaluate("localStorage.getItem('bpn.authPending')") is None
    grant = fake.authorizations[0]
    assert grant["client_id"] == dev_client_id()
    assert grant["scope"] == "read_prefs write_api"
    assert grant["response_type"] == "code"
    assert grant["code_challenge_method"] == "S256"
    assert grant["redirect_uri"].endswith("/test-api/land.html")
    assert len(grant["state"]) >= 16
    assert [e["checks"] for e in fake.exchanges] == [
        dict.fromkeys(["known_code", "grant_type", "client_id", "redirect_uri", "pkce"], True)
    ]
    assert fake.authorization_headers[-1] == "Bearer fresh-token"


def test_a_denied_authorisation_stores_nothing_and_can_be_retried(session, fake):
    fake.oauth_answer = "deny"
    s = session(logged_in=False)
    popup = log_in(s.page)
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Connexion échouée ou annulée')")
    assert stored_token(s.page) is None
    assert fake.exchanges == []
    assert s.page.evaluate("localStorage.getItem('bpn.authPending')") is None
    if not popup.is_closed():
        popup.close()
    fake.oauth_answer = "approve"
    log_in(s.page)
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Connecté en tant que Testeur')")
    assert stored_token(s.page) == "fresh-token"


def test_a_logged_out_user_is_told_why_sending_is_disabled_and_taken_to_the_login_button(session, fake):
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = session(logged_in=False, queue=[intent_for(fake, 101)])
    prepare(s.page)
    assert s.page.is_disabled('[data-edit-action="send"]')
    reason = s.page.inner_text('[data-edit-send-blocked="login"]')
    assert "pas connecté" in reason
    s.page.click('[data-edit-action="goto-login"]')
    wait(s.page, "() => document.activeElement === document.querySelector('#edit-auth [data-edit-action=login]')")
    assert fake.exchanges == []


def test_a_forged_state_is_refused_before_any_token_exchange(session, fake):
    fake.oauth_answer = "wrong_state"
    s = session(logged_in=False)
    popup = log_in(s.page)
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Connexion échouée ou annulée')")
    assert fake.exchanges == []
    assert stored_token(s.page) is None
    if not popup.is_closed():
        popup.close()


def test_a_refused_code_exchange_leaves_the_user_logged_out(session, fake):
    fake.oauth_answer = "bad_grant"
    s = session(logged_in=False)
    popup = log_in(s.page)
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Connexion échouée ou annulée')")
    assert len(fake.exchanges) == 1
    assert stored_token(s.page) is None
    assert s.page.evaluate("localStorage.getItem('bpn.authEnv')") is None
    if not popup.is_closed():
        popup.close()


ALLOWED_UID = 77


REFUSED_UID = 4242


@pytest.fixture(scope="module")
def restricted_server(tmp_path_factory):
    site = tmp_path_factory.mktemp("restricted-site")
    access = build_site.edit_access({"BPN_EDIT_ALLOWLIST": "on", "BPN_EDIT_ALLOWED_UIDS_DEV": f"{ALLOWED_UID} 5"})
    build_site.build(site, access=access, edit_prod=True)
    (site / "communes.geojson").write_text(json.dumps(COMMUNES), encoding="utf-8")
    (site / "pedestrian.pmtiles").write_bytes(empty_pmtiles())
    with serve(site) as url:
        yield url


@pytest.fixture
def restricted_session(browser, restricted_server):
    opened = []

    def make(fake, **kwargs):
        s = Session(browser, restricted_server, fake, **kwargs)
        opened.append(s)
        return s

    yield make
    for s in opened:
        s.close()


def test_allowlist_an_allowed_account_sends_as_usual(restricted_session):
    fake = FakeOsm(user_id=ALLOWED_UID)
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = restricted_session(fake, queue=[intent_for(fake, 101)])
    wait(s.page, "() => !!document.querySelector('#edit-auth [data-edit-access=allowed]')")
    prepare(s.page)
    assert s.page.query_selector('[data-edit-access="send-blocked"]') is None
    send(s.page)
    assert len(fake.creates) == 1
    assert uploaded_tags(fake)["sidewalk:both"] == "separate"


def test_allowlist_a_refused_account_can_prepare_but_never_writes(restricted_session):
    fake = FakeOsm(user_id=REFUSED_UID, display_name="Inconnu")
    fake.add_way(101, line_at(CENTER), street("Rue Test", "Teststraat"))
    s = restricted_session(fake, queue=[intent_for(fake, 101)])
    wait(s.page, "() => !!document.querySelector('#edit-auth [data-edit-access=forbidden]')")
    auth = s.page.inner_text("#edit-auth")
    assert "Inconnu" in auth and str(REFUSED_UID) in auth
    prepare(s.page)
    assert s.page.query_selector('[data-edit-access="send-blocked"]') is not None
    assert s.page.is_disabled('[data-edit-action="send"]')
    s.page.evaluate("document.querySelector('[data-edit-action=send]').disabled = false")
    s.page.click('[data-edit-action="send"]')
    wait_idle(s.page)
    assert "pas encore autorisé" in queue_text(s.page)
    forced = s.page.evaluate(
        f"""() => fetch('https://{DEV_HOST}/api/0.6/changeset/create', {{ method: 'PUT', body: '<osm/>' }})
              .then(() => 'sent', err => err.name)"""
    )
    assert forced == "EditNotAllowedError"
    assert fake.count("create") == 0
    assert fake.creates == []
    assert queue_ids(s.page) == [101]


def test_allowlist_a_refused_account_can_still_log_out_and_revoke(restricted_session):
    fake = FakeOsm(user_id=REFUSED_UID)
    s = restricted_session(fake)
    wait(s.page, "() => !!document.querySelector('#edit-auth [data-edit-access=forbidden]')")
    s.page.click('[data-edit-action="logout"]')
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Se connecter à OSM')")
    assert len(fake.revoked) == 1
    assert s.page.query_selector('#edit-auth [data-edit-access="restricted"]') is not None


def test_allowlist_off_shows_no_beta_notice(session, fake):
    s = session()
    wait(s.page, "() => document.getElementById('edit-auth').innerText.includes('Connecté')")
    assert s.page.query_selector("#edit-auth [data-edit-access]") is None
