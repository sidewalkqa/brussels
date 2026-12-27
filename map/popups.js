import { crossingPopups } from "./popup-crossings.js";
import { islandPopups } from "./popup-islands.js";
import { networkPopups } from "./popup-network.js";
import { sidewalkPopups } from "./popup-sidewalks.js";

const FAMILIES = [sidewalkPopups, networkPopups, crossingPopups, islandPopups];

const asText = entry => ({ ...entry, format: p => String(entry.format(p)) });

export function makePopupLayers(palette, i18n) {
  const options = { editHere: () => false, ...palette };
  const families = FAMILIES.map(family => family(options, i18n));
  return {
    hover: families.flatMap(({ hover }) => hover.map(asText)),
    click: families.flatMap(({ click }) => click.map(asText)),
  };
}
