import { accessFromDataset } from "./access.js";
import { CONTEXT_HIGHWAYS, CONTEXT_ROADS } from "./context.js";
import { parseReviewZoom } from "./review.js";

const DEV_API = "https://master.apis.dev.openstreetmap.org";
const SCOPES = Object.freeze(["read_prefs", "write_api"]);

export const ENVS = Object.freeze({
  dev: Object.freeze({
    name: "dev",
    apiUrl: DEV_API,
    webUrl: DEV_API,
    clientId: "5KoHVvJ44fBlMmDP5qSQxN5N_UJGWCX18-e5aIfzO0Q",
    scopes: SCOPES,
    landingPage: "land.html",
    landingDir: "test-api/",
    candidates: "live",
    apiMeter: true,
    devData: true,
  }),
  prod: Object.freeze({
    name: "prod",
    apiUrl: "https://api.openstreetmap.org",
    webUrl: "https://www.openstreetmap.org",
    clientId: "j5kCcA8HJYEZC1-02t9lpvz2ViLHJe4e_PEnwMN0xFA",
    scopes: SCOPES,
    landingPage: "land.html",
    landingDir: "",
    candidates: "pmtiles",
    apiMeter: true,
    devData: false,
  }),
});

export const APP_NAME = "SidewalkQA";
export const APP_VERSION = "0.4.2-rc.4";
export const OSM_API_JS_VERSION = "4.0.1";
export const APP_URL = "https://github.com/sidewalkqa/brussels";
export const USER_AGENT = `${APP_NAME}/${APP_VERSION} (+${APP_URL})`;
export const MAX_WAYS_PER_CHANGESET = 50;
export const MAX_CONCURRENT_API = 2;

export const SETTINGS = Object.freeze({
  editEnabled: true,
  autoQueue: true,
  autoAdvance: true,
  candidateMinZoom: 17,
  candidateFloorZoom: 15,
  candidateReuseMs: 5 * 60 * 1000,
  wayReuseMs: 4 * 60 * 1000,
  maxCandidateAreaDeg2: 0.001,
  contextEnabled: true,
  contextTileZoom: 16,
  contextMarginM: 20,
  contextReuseMs: 5 * 60 * 1000,
  contextHighways: [...CONTEXT_HIGHWAYS, ...CONTEXT_ROADS],
  authPendingTtlMs: 5 * 60 * 1000,
  maxWaysPerChangeset: 50,
  maxChangesetSpanM: 1000,
  maxChangesetsPerUpload: 3,
  longWayWarningM: 200,
  maxNodeShiftM: 10,
  reviewZoom: 18.7,
  sameStreetMaxM: 300,
  fitMinZoom: 17,
  fitMaxZoom: 19,
  editBasemaps: Object.freeze(["urbis-ortho", "aiv-ortho"]),
  editRequiredLayers: Object.freeze(["highway-pedestrian", "highway-footway", "highway-path"]),
  editOptionalLayers: Object.freeze(["sidewalk-roads"]),
  minLookMs: 3000,
  lookMsPerMeter: 30,
  lookMode: "warn",
  lookHistory: 10,
  lookQuickTolerance: 5,
  paceWindowMs: 60 * 1000,
  paceMaxMeters: 1200,
  paceBlockMeters: 1800,
  paceRepeatMs: 5 * 60 * 1000,
  paceCooldownMs: 20 * 1000,
  mapCallsPerMinute: 25,
  pauseAfter509Ms: 5 * 60 * 1000,
  apiMeterWarnPerMinute: 30,
  maxConcurrentApi: 1,
  readTimeoutMs: 45 * 1000,
  reviewStepM: 5,
  reviewTtlMs: 12 * 60 * 60 * 1000,
  sourcePresets: Object.freeze(["survey", "local_knowledge", "streetlevel imagery", "aerial imagery"]),
});

export const OPEN_ACCESS = Object.freeze({ restricted: false, uids: Object.freeze([]) });

export function landingUrl(name, pageUrl, root) {
  const spec = ENVS[name];
  if (typeof root !== "string" || !root) return new URL(spec.landingPage, pageUrl).href;
  return new URL(root + spec.landingDir + spec.landingPage, pageUrl).href;
}

export function resolveEnv(name, pageUrl, settings = SETTINGS, access = OPEN_ACCESS, root = null) {
  if (!Object.prototype.hasOwnProperty.call(ENVS, name)) throw new Error(`unknown edit environment: ${name}`);
  return Object.freeze({
    ...ENVS[name],
    ...settings,
    maxWaysPerChangeset: Math.min(settings.maxWaysPerChangeset, MAX_WAYS_PER_CHANGESET),
    maxConcurrentApi: Math.max(1, Math.min(settings.maxConcurrentApi, MAX_CONCURRENT_API)),
    redirectUrl: landingUrl(name, pageUrl, root),
    access,
  });
}

export function envFromDocument(doc = document) {
  const zoom = new URL(doc.location.href).searchParams.get("review-zoom");
  const settings = zoom === null ? SETTINGS : { ...SETTINGS, reviewZoom: parseReviewZoom(zoom) };
  const dataset = doc.documentElement.dataset;
  return resolveEnv(dataset.editEnv, doc.location.href, settings, accessFromDataset(dataset), dataset.root);
}
