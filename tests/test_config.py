import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = ROOT / "scripts"

_PARAM_RE = re.compile(r'_(?:float|int|flag)\("(\w+)",\s*"?([^")]+)"?\)')
_ENV_READ_RE = re.compile(r"os\.environ|os\.getenv|\bgetenv\(")


def _config_defaults() -> dict:
    return dict(_PARAM_RE.findall((SCRIPTS / "config.py").read_text()))


def test_config_declares_parameters():
    assert len(_config_defaults()) >= 29


def test_only_config_reads_environment():
    offenders = [
        p.name for p in sorted(SCRIPTS.glob("*.py"))
        if p.name != "config.py" and _ENV_READ_RE.search(p.read_text())
    ]
    assert offenders == []


def test_build_workflow_sets_no_config_parameter():
    workflow = (ROOT / ".github" / "workflows" / "build.yml").read_text()
    duplicated = [
        name for name in _config_defaults()
        if re.search(r"^\s+" + name + r"\s*:", workflow, flags=re.M)
    ]
    assert duplicated == []

