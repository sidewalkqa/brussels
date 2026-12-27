import { readFileSync } from "node:fs";
import js from "@eslint/js";
import globals from "globals";

const readonly = names => Object.fromEntries(names.map(name => [name, "readonly"]));

const topLevelFunctions = file =>
  [...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(/^function (\w+)\(/gm)].map(m => m[1]);

const PAGE_RUNTIME = readonly(["I18N", "BPNLang", "html", "escapeHTML", "SafeHTML"]);
const MAP_SCRIPTS = readonly([
  "maplibregl",
  "pmtiles",
  ...topLevelFunctions("./nav.js"),
  ...topLevelFunctions("./filters.js"),
  ...topLevelFunctions("./popups.js"),
]);
const CHART_SCRIPTS = readonly(["Chart"]);

const SAFE_HTML_ONLY = "Build markup with the html`` tag from html.js so every value is escaped.";
const UNSAFE_HTML = [
  {
    selector: "AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]:not([right.type='TaggedTemplateExpression'][right.tag.name='html']):not([right.type='Literal'][right.value=''])",
    message: SAFE_HTML_ONLY,
  },
  {
    selector: "CallExpression[callee.property.name='insertAdjacentHTML']:not([arguments.1.type='TaggedTemplateExpression'][arguments.1.tag.name='html'])",
    message: SAFE_HTML_ONLY,
  },
  {
    selector: "CallExpression[callee.object.name='document'][callee.property.name=/^(write|writeln)$/]",
    message: "document.write is not allowed.",
  },
];

const restrictedImports = pattern => ({ "no-restricted-imports": ["error", { patterns: [pattern] }] });

export default [
  { ignores: ["_site/**", "node_modules/**", "coverage/**", "vendor/**"] },
  js.configs.recommended,
  {
    files: ["*.js"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "script",
      globals: { ...globals.browser, ...PAGE_RUNTIME, module: "readonly", require: "readonly" },
    },
  },
  {
    files: ["map/**/*.js"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.browser, ...PAGE_RUNTIME, ...MAP_SCRIPTS },
    },
  },
  {
    files: ["pages/**/*.js"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.browser, ...PAGE_RUNTIME },
    },
  },
  {
    files: ["edit/**/*.js"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.browser, ...PAGE_RUNTIME, ...readonly(["OSM", "maplibregl"]) },
    },
  },
  {
    files: ["*.js", "map/**/*.js", "edit/**/*.js", "pages/**/*.js"],
    rules: {
      "no-restricted-syntax": ["error", ...UNSAFE_HTML],
      "no-empty": ["error", { allowEmptyCatch: true }],
      "eqeqeq": ["error", "smart"],
      "no-var": "error",
      "prefer-const": "error",
    },
  },
  {
    files: ["edit/*.js"],
    rules: restrictedImports({ regex: "/views/", message: "Logic modules never import a view." }),
  },
  {
    files: ["edit/main.js", "edit/app/**/*.js"],
    rules: restrictedImports({ regex: "/views/", allowImportNamePattern: "View$", message: "Only a *View function comes from a view." }),
  },
  {
    files: ["edit/views/**/*.js"],
    rules: restrictedImports({ regex: "^\\./|/views/", message: "A view never imports another view." }),
  },
  { files: ["pages/*charts.js"], languageOptions: { globals: CHART_SCRIPTS } },
  {
    files: ["tests/js/**/*.js"],
    languageOptions: { ecmaVersion: 2023, sourceType: "commonjs", globals: globals.node },
  },
  {
    files: ["eslint.config.mjs"],
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: globals.node },
  },
];
