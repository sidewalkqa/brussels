import { readFileSync } from "node:fs";

const { lang, locale, timeZone, dictionary, stats, history } = JSON.parse(readFileSync(0, "utf8"));

globalThis.document = {
  documentElement: { lang, dataset: { locale, timeZone } },
  getElementById: () => ({ textContent: JSON.stringify(dictionary) }),
};

const { evolutionSummary, statsSummary } = await import("./pages/summary.js");
const { defectsSection, documentationHeadline } = await import("./pages/stats-sections.js");
const { sortHistory } = await import("./pages/headline.js");

const snapshots = sortHistory(history);
const page = (summary, content = "") => ({
  description: summary?.description ?? null,
  summary: String(summary?.markup ?? ""),
  content: String(content),
});

process.stdout.write(JSON.stringify({
  "evolution.html": page(evolutionSummary(snapshots)),
  "stats.html": stats
    ? page(statsSummary(stats, snapshots), [defectsSection(stats), documentationHeadline(stats, snapshots)].filter(Boolean).join(""))
    : page(null),
}));
