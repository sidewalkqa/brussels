from __future__ import annotations

from collections import Counter
from collections.abc import Mapping

OTHER = "other"
ABSENT = "absent"

CROSSING_VALUES = ("uncontrolled", "traffic_signals", "unmarked", "marked")
MARKINGS_VALUES = ("zebra", "no", "yes")
SIGNALS_VALUES = ("yes", "no")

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


def _pct(num: int, den: int) -> float:
    return round(num / den * 100, 2) if den > 0 else 0.0


class CrossingTagCounter:
    def __init__(self) -> None:
        self.nodes = 0
        self.counts: dict[str, Counter] = {name: Counter() for name, _, _ in _KEYS}

    def add(self, tags: Mapping) -> None:
        self.nodes += 1
        for name, key, known in _KEYS:
            self.counts[name][bucket(tags.get(key), known)] += 1

    def summary(self) -> dict:
        out: dict = {"nodes": self.nodes}
        for name, _, known in _KEYS:
            counts = self.counts[name]
            out[name] = {value: counts.get(value, 0) for value in (*known, OTHER, ABSENT)}
            tagged = self.nodes - counts.get(ABSENT, 0)
            out[f"with_{name}"] = tagged
            out[f"with_{name}_pct"] = _pct(tagged, self.nodes)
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
    }
