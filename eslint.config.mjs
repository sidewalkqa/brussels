import js from "@eslint/js";
import globals from "globals";

const readonly = names => Object.fromEntries(names.map(name => [name, "readonly"]));

const MODULES = ["shared", "map", "edit", "pages"].map(folder => `${folder}/**/*.js`);

const SAFE_HTML_ONLY = "Build markup with the html`` tag from shared/html.js so every value is escaped.";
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

const restrictedImports = (...patterns) => ({ "no-restricted-imports": ["error", { patterns }] });
const EDIT_LINKS = { regex: "/pages/|/map/(?!(?:api|store)\\.js$)", message: "From another folder, edit/ only imports shared/, map/api.js and map/store.js." };

export default [
  { ignores: ["_site/**", "node_modules/**", "coverage/**", "vendor/**"] },
  js.configs.recommended,
  {
    files: ["*.js"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "script",
      globals: { ...globals.browser, module: "readonly" },
    },
  },
  {
    files: MODULES,
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: globals.browser },
  },
  { files: ["map/**/*.js"], languageOptions: { globals: readonly(["maplibregl", "pmtiles"]) } },
  { files: ["edit/**/*.js"], languageOptions: { globals: readonly(["OSM", "maplibregl"]) } },
  { files: ["pages/*charts.js"], languageOptions: { globals: readonly(["Chart"]) } },
  {
    files: ["*.js", ...MODULES],
    rules: {
      "no-restricted-syntax": ["error", ...UNSAFE_HTML],
      "no-empty": ["error", { allowEmptyCatch: true }],
      "eqeqeq": ["error", "smart"],
      "no-var": "error",
      "prefer-const": "error",
    },
  },
  {
    files: MODULES,
    ignores: ["map/main.js", "edit/main.js"],
    rules: {
      "no-restricted-properties": ["error", ...["BPNMap", "BPNEdit"].map(property => ({ property, message: "Only for the tests and the console: import map/api.js or map/store.js." }))],
    },
  },
  {
    files: ["shared/**/*.js"],
    rules: restrictedImports({ regex: "^\\.\\./", message: "shared/ imports no other folder." }),
  },
  {
    files: ["map/**/*.js"],
    rules: restrictedImports({ regex: "/(?:edit|pages)/", message: "From another folder, map/ only imports shared/." }),
  },
  {
    files: ["pages/**/*.js"],
    rules: restrictedImports({ regex: "/edit/|/map/(?!quality-layers\\.js$)", message: "From another folder, pages/ only imports shared/ and map/quality-layers.js." }),
  },
  {
    files: ["edit/*.js"],
    rules: restrictedImports(EDIT_LINKS, { regex: "/views/", message: "Logic modules never import a view." }),
  },
  {
    files: ["edit/main.js", "edit/app/**/*.js"],
    rules: restrictedImports(EDIT_LINKS, { regex: "/views/", allowImportNamePattern: "View$", message: "Only a *View function comes from a view." }),
  },
  {
    files: ["edit/views/**/*.js"],
    rules: restrictedImports(EDIT_LINKS, { regex: "^\\./|/views/", message: "A view never imports another view." }),
  },
  {
    files: ["tests/js/**/*.js"],
    languageOptions: { ecmaVersion: 2023, sourceType: "commonjs", globals: globals.node },
  },
  {
    files: ["eslint.config.mjs", "prerender.mjs"],
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: globals.node },
  },
];
