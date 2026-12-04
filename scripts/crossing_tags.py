from __future__ import annotations

from collections import Counter
from collections.abc import Mapping

OTHER = "other"
ABSENT = "absent"

CROSSING_VALUES = ("uncontrolled", "traffic_signals", "unmarked", "marked")
MARKINGS_VALUES = ("zebra", "no", "yes")
SIGNALS_VALUES = ("yes", "no")

COMPLETE = "complete"
LEGACY = "legacy"
PARTIAL = "partial"
MISSING = "missing"
STATUS_VALUES = (COMPLETE, LEGACY, PARTIAL, MISSING)
KEPT_CROSSING_VALUES = frozenset({"no", "informal"})

_KEYS = (
    ("crossing", "crossing", CROSSING_VALUES),
    ("markings", "crossing:markings", MARKINGS_VALUES),
    ("signals", "crossing:signals", SIGNALS_VALUES),
)


def clean_value(value) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value != value:
        return ""
    return str(value).strip().lower()


def bucket(value, known: tuple[str, ...]) -> str:
    value = clean_value(value)
    if not value:
        return ABSENT
    return value if value in known else OTHER


def status(tags: Mapping) -> str:
    crossing = clean_value(tags.get("crossing"))
    has_markings = bool(clean_value(tags.get("crossing:markings")))
    has_signals = bool(clean_value(tags.get("crossing:signals")))
    if (has_markings and has_signals) or crossing in KEPT_CROSSING_VALUES:
        return COMPLETE
    if crossing:
        return LEGACY
    if has_markings or has_signals:
        return PARTIAL
    return MISSING


def _pct(num: int, den: int) -> float:
    return round(num / den * 100, 2) if den > 0 else 0.0


class CrossingTagCounter:
    def __init__(self) -> None:
        self.nodes = 0
        self.counts: dict[str, Counter] = {name: Counter() for name, _, _ in _KEYS}
        self.status = Counter()

    def add(self, tags: Mapping) -> None:
        self.nodes += 1
        for name, key, known in _KEYS:
            self.counts[name][bucket(tags.get(key), known)] += 1
        self.status[status(tags)] += 1

    def summary(self) -> dict:
        out: dict = {"nodes": self.nodes}
        for name, _, known in _KEYS:
            counts = self.counts[name]
            out[name] = {value: counts.get(value, 0) for value in (*known, OTHER, ABSENT)}
            tagged = self.nodes - counts.get(ABSENT, 0)
            out[f"with_{name}"] = tagged
            out[f"with_{name}_pct"] = _pct(tagged, self.nodes)
        out["status"] = {value: self.status.get(value, 0) for value in STATUS_VALUES}
        out["complete_pct"] = _pct(self.status.get(COMPLETE, 0), self.nodes)
        return out


def history_fields(counter: CrossingTagCounter) -> dict:
    s = counter.summary()
    return {
        "crossing_values":          s["crossing"],
        "crossing_markings_values": s["markings"],
        "crossing_signals_values":  s["signals"],
        "crossing_with_value":      s["with_crossing"],
        "crossing_with_markings":   s["with_markings"],
        "crossing_with_signals":    s["with_signals"],
        "crossing_value_pct":       s["with_crossing_pct"],
        "crossing_markings_pct":    s["with_markings_pct"],
        "crossing_signals_pct":     s["with_signals_pct"],
        "crossing_status":          s["status"],
        "crossing_complete_pct":    s["complete_pct"],
    }
