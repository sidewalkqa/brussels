import re
from pathlib import Path

import config

DOC = Path(__file__).resolve().parent.parent / "docs" / "fonctionnement.md"


def test_the_documented_settings_match_the_config():
    documented = re.findall(r"^\| `([A-Z_]+)` \| ([\d.]+) \|", DOC.read_text(encoding="utf-8"), re.M)
    assert documented
    assert {name: float(value) for name, value in documented} == {
        name: float(getattr(config, name)) for name, _ in documented
    }
