import json
import os

import pytest

import build_site
from browser_support import chromium, require_node_modules, serve
from edit_browser_support import COMMUNES, Session
from edit_fake_osm import FakeOsm
from map_fixtures import empty_pmtiles

for _name in (
    "BPN_EDIT_PROD",
    "BPN_EDIT_ALLOWLIST",
    "BPN_EDIT_ALLOWLIST_DEV",
    "BPN_EDIT_ALLOWLIST_PROD",
    "BPN_EDIT_ALLOWED_UIDS_DEV",
    "BPN_EDIT_ALLOWED_UIDS_PROD",
):
    os.environ.pop(_name, None)
os.environ["BPN_EDIT_ALLOWLIST"] = "off"


@pytest.fixture(scope="module")
def browser():
    with chromium() as instance:
        yield instance


@pytest.fixture(scope="module")
def edit_site(tmp_path_factory):
    require_node_modules()
    site = tmp_path_factory.mktemp("site")
    build_site.build(site, edit_prod=True)
    (site / "communes.geojson").write_text(json.dumps(COMMUNES), encoding="utf-8")
    (site / "pedestrian.pmtiles").write_bytes(empty_pmtiles())
    with serve(site) as url:
        yield url


@pytest.fixture
def fake():
    return FakeOsm()


@pytest.fixture
def session(browser, edit_site, fake):
    opened = []

    def make(**kwargs):
        s = Session(browser, edit_site, fake, **kwargs)
        opened.append(s)
        return s

    yield make
    for s in opened:
        s.close()
