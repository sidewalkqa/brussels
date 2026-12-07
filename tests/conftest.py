import os

import pytest

from browser_support import chromium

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
