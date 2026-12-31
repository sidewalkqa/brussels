import json
import re
import time
import xml.etree.ElementTree as ET
from urllib.parse import parse_qs, urlparse

from browser_coverage import track
from edit_fake_osm import DEV_HOST
from map_fixtures import CATCH_MAP_ERRORS, OFFLINE_STYLE, OFFLINE_STYLE_URLS

CENTER = (4.4300, 50.8460)


FAR_SOUTH = (4.3550, 50.7950)


FAR_WEST = (4.3200, 50.8600)


def _square(x0, y0, size):
    return [[x0, y0], [x0 + size, y0], [x0 + size, y0 + size], [x0, y0 + size], [x0, y0]]


COMMUNES = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "properties": {
                "name": "Woluwe-Saint-Lambert - Sint-Lambrechts-Woluwe",
                "name_fr": "Woluwe-Saint-Lambert",
                "name_nl": "Sint-Lambrechts-Woluwe",
            },
            "geometry": {"type": "Polygon", "coordinates": [_square(4.41, 50.83, 0.04)]},
        },
        {
            "type": "Feature",
            "properties": {"name": "Uccle - Ukkel", "name_fr": "Uccle", "name_nl": "Ukkel"},
            "geometry": {"type": "Polygon", "coordinates": [_square(4.33, 50.78, 0.04)]},
        },
    ],
}


def street(fr, nl):
    return {"highway": "residential", "name": f"{fr} - {nl}", "name:fr": fr, "name:nl": nl}


def line_at(center, dx=0.0, dy=0.0, length=0.0009):
    x, y = center[0] + dx, center[1] + dy
    return [(x - length / 2, y), (x, y + 0.00002), (x + length / 2, y)]


def bbox_of(coords):
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    return [min(xs), min(ys), max(xs), max(ys)]


def intent_for(fake, way_id, set_tags=None):
    way = fake.ways[way_id]
    coords = [(fake.nodes[n]["lon"], fake.nodes[n]["lat"]) for n in way["nodes"]]
    closed = way["nodes"][0] == way["nodes"][-1]
    ends = (
        {"closed": True, "nodes": list(way["nodes"])}
        if closed
        else {"closed": False, "first": way["nodes"][0], "last": way["nodes"][-1]}
    )
    return {
        "wayId": way_id,
        "set": set_tags or {"sidewalk:both": "separate"},
        "unset": [],
        "preconditions": {"highway": way["tags"]["highway"], "noSidewalkKeys": True},
        "seenVersion": way["version"],
        "ends": ends,
        "nodeCoords": [[n, fake.nodes[n]["lon"], fake.nodes[n]["lat"]] for n in dict.fromkeys(way["nodes"])],
        "bbox": bbox_of(coords),
        "lengthM": 70,
        "name": way["tags"].get("name", ""),
        "addedAt": 1,
    }


BLANK_PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360606060000000050001a5f645400000000049454e44ae426082"
)


class Session:
    def __init__(
        self,
        browser,
        server,
        fake,
        logged_in=True,
        queue=None,
        auth_env="dev",
        center=CENTER,
        zoom=17.5,
        editing=True,
        settings=None,
        page_name="devtest.html",
        prod_fake=False,
        client_ids=None,
    ):
        self.fake = fake
        self.client_ids = client_ids or {}
        self.prod_fake = prod_fake
        self.aborted = []
        self.aborted_auth = []
        self.settings = {
            "reviewZoom": "null",
            "minLookMs": "0",
            "paceMaxMeters": "1000000",
            "paceBlockMeters": "1000000",
            "contextEnabled": "false",
            **(settings or {}),
        }
        self.problems = []
        self.coverage = []
        self.origin = server
        self.context = browser.new_context(viewport={"width": 1134, "height": 763}, locale="fr-BE")
        self.context.route("**/*", self._route)
        seed = {}
        if logged_in:
            seed["__osmAuth"] = json.dumps(
                {"accessToken": "token", "issuedAt": "2026-11-09", "scopes": ["read_prefs", "write_api"]}
            )
            seed["bpn.authEnv"] = auth_env
        if queue is not None:
            seed["bpn.queue.dev"] = json.dumps(queue)
        self.context.add_init_script(CATCH_MAP_ERRORS)
        self.context.add_init_script(
            "document.addEventListener('securitypolicyviolation', e => console.error('CSP ' + e.violatedDirective + ' ' + e.blockedURI));"
            f"if (!localStorage.getItem('test.seeded')) {{ for (const [k, v] of Object.entries({json.dumps(seed)})) localStorage.setItem(k, v);"
            " localStorage.setItem('test.seeded', '1'); }"
        )
        page_path = page_name if page_name.endswith("index.html") else f"test-api/{page_name}"
        self.url = f"{server}{page_path}#{zoom}/{center[1]}/{center[0]}"
        self.page = self.open(editing)

    def _route(self, route):
        url = route.request.url
        if any(
            h in url for h in ("geoservices-vector.irisnet.be", "geoservices-grid.irisnet.be", "geo.api.vlaanderen.be")
        ):
            return route.fulfill(body=BLANK_PNG, content_type="image/png", headers={"Access-Control-Allow-Origin": "*"})
        if url in OFFLINE_STYLE_URLS:
            return route.fulfill(
                body=OFFLINE_STYLE, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}
            )
        if DEV_HOST in url or (self.prod_fake and url.startswith(PROD_API)):
            return self.fake.handle(route)
        if (self.settings or self.client_ids) and url.split("?")[0].endswith("/edit/env.js"):
            body = route.fetch().text()
            for key, value in self.settings.items():
                body, n = re.subn(rf"^(\s*{key}): [^,]+,", rf"\1: {value},", body, flags=re.M)
                assert n == 1, key
            for env_name, client_id in self.client_ids.items():
                body, n = re.subn(
                    rf'({env_name}: Object\.freeze\(\{{[^}}]*?clientId: )"[^"]*"',
                    rf"\g<1>{json.dumps(client_id)}",
                    body,
                    flags=re.S,
                )
                assert n == 1, env_name
            return route.fulfill(body=body, content_type="application/javascript")
        if url.startswith("http://127.0.0.1"):
            return route.continue_()
        self.aborted.append(url)
        self.aborted_auth.append((url, route.request.headers.get("authorization", "")))
        return route.abort()

    def open(self, editing=True):
        page = self.context.new_page()
        save = track(self.context, page, self.origin)
        if save:
            self.coverage.append(save)
        page.on("pageerror", lambda e: self.problems.append(f"pageerror: {e}"))
        page.on(
            "console",
            lambda m: (
                self.problems.append(m.text)
                if m.type == "error" and m.text.startswith(("CSP", "MapLibre error"))
                else None
            ),
        )
        page.goto(self.url)
        wait(page, "() => window.BPNEdit !== undefined && window.BPNMap !== undefined")
        if editing:
            enter_edit(page)
        return page

    def close(self):
        for save in self.coverage:
            save()
        self.context.close()
        assert self.problems == [], self.problems


def enter_edit(page):
    if not page.evaluate("BPNEdit.isActive()"):
        page.click("#edit-enter")
    wait(page, "() => document.getElementById('edit-status').textContent.length > 0")


def wait(page, expr, timeout=15):
    end = time.time() + timeout
    while time.time() < end:
        if page.evaluate(expr):
            return
        time.sleep(0.1)
    raise AssertionError(
        f"timeout: {expr}\n{page.inner_text('#edit-panel') if page.query_selector('#edit-panel') else ''}"
    )


def queue_text(page):
    return page.inner_text("#edit-queue")


def queue_ids(page):
    raw = page.evaluate("localStorage.getItem('bpn.queue.dev')")
    return [i["wayId"] for i in json.loads(raw or "[]")]


def wait_idle(page):
    time.sleep(0.15)
    wait(page, "() => !document.getElementById('edit-queue').textContent.includes('Traitement en cours')")


def prepare(page):
    page.click('[data-edit-action="plan"]')
    wait_idle(page)


def send(page, source="survey"):
    if source and not page.is_checked(f'input[name="cs-source"][value="{source}"]'):
        page.check(f'input[name="cs-source"][value="{source}"]')
    page.click('[data-edit-action="send"]')
    wait_idle(page)


def find_way_pixel(page, lon, lat, way_id):
    return page.evaluate(
        f"""async () => {{
          const {{ store }} = await import('/map/store.js');
          const m = store.map;
          const p = m.project([{lon}, {lat}]);
          for (let r = 0; r <= 30; r += 1) {{
            for (const [dx, dy] of [[0, -r], [0, r], [-r, 0], [r, 0]]) {{
              const hit = m.queryRenderedFeatures([p.x + dx, p.y + dy], {{ layers: ['edit-candidates'] }});
              if (hit.some(f => f.properties.osm_id === {way_id})) return [p.x + dx, p.y + dy];
            }}
          }}
          return null;
        }}"""
    )


def click_way(page, lon, lat, way_id, expect_form=True):
    end = time.time() + 10
    pt = find_way_pixel(page, lon, lat, way_id)
    while pt is None:
        assert time.time() < end, f"way {way_id} never rendered"
        time.sleep(0.1)
        pt = find_way_pixel(page, lon, lat, way_id)
    page.mouse.click(*pt)
    if expect_form:
        wait(
            page,
            f"() => document.getElementById('edit-detail').textContent.includes('w{way_id}') && !!document.querySelector('[data-edit-action=choose]')",
        )


def wait_rendered(page, layer, way_id=None):
    match = f".some(f => f.properties.osm_id === {way_id})" if way_id else ".length > 0"
    wait(
        page,
        "async () => { const { store } = await import('/map/store.js');"
        f" return !!store.map.getLayer('{layer}') && store.map.queryRenderedFeatures({{ layers: ['{layer}'] }}){match}; }}",
    )


def wait_candidates(page, count):
    wait(page, f"() => document.getElementById('edit-status').textContent.includes('{count} candidat')")


def uploaded_tags(fake, index=0, way_id=None):
    root = ET.fromstring(fake.uploads[index]["xml"])
    for way in root.iter("way"):
        if way_id is None or int(way.attrib["id"]) == way_id:
            return {t.get("k"): t.get("v") for t in way.iter("tag")}
    return None


def requested_areas(fake):
    areas = []
    for name, url in fake.calls:
        if name == "map":
            w, south, e, n = (float(v) for v in parse_qs(urlparse(url).query)["bbox"][0].split(","))
            areas.append((e - w) * (n - south))
    return areas


def selected_way(page):
    return page.evaluate(
        "() => { const m = document.getElementById('edit-detail').textContent.match(/w(\\d+)/); return m ? Number(m[1]) : null; }"
    )


def wait_selected(page, way_id):
    wait(
        page,
        f"() => document.getElementById('edit-detail').textContent.includes('w{way_id}') && !!document.querySelector('[data-edit-action=choose]')",
    )


PROD_API = "https://api.openstreetmap.org/"


def tile_roads(page, roads):
    features = [
        {
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": road[1]},
            "properties": {
                "osm_id": road[0],
                "sw": road[2],
                "highway": road[3],
                "name": "",
                "length_m": 60,
                "short": bool(road[4]) if len(road) > 4 else False,
                "separate_candidate": bool(road[5]) if len(road) > 5 else False,
            },
        }
        for road in roads
    ]
    wait(
        page,
        "async () => { const { store } = await import('/map/store.js'); return !!(store.map && store.map.getLayer('sidewalk-roads')); }",
    )
    map_eval(
        page,
        f"""
      const def = m.getStyle().layers.find(l => l.id === 'sidewalk-roads');
      const order = m.getStyle().layers.map(l => l.id);
      const before = order[order.indexOf('sidewalk-roads') + 1];
      m.removeLayer('sidewalk-roads');
      if (m.getSource('tiles-test')) m.removeSource('tiles-test');
      m.addSource('tiles-test', {{ type: 'geojson', data: {{ type: 'FeatureCollection', features: {json.dumps(features)} }} }});
      const {{ ['source-layer']: _, ...rest }} = def;
      m.addLayer({{ ...rest, source: 'tiles-test', layout: {{ ...(rest.layout || {{}}), visibility: 'visible' }} }}, before);
      return true;
    """,
    )


def show_tiles(page, roads):
    enter_edit(page)
    wait(
        page,
        "async () => { const { store } = await import('/map/store.js'); return BPNMap.currentBasemap() === 'urbis-ortho' && store.map.isStyleLoaded() && !!store.map.getLayer('sidewalk-roads'); }",
    )
    tile_roads(page, roads)
    center = map_eval(page, "const c = m.getCenter(); return [c.lng, c.lat, m.getZoom()];")
    move_map(page, center[2], center[1], center[0] + 0.00001)


def three_streets(fake):
    fake.add_way(101, line_at(CENTER), street("Rue A", "Astraat"))
    fake.add_way(102, line_at(CENTER, dy=-0.0004), street("Rue B", "Bstraat"))
    fake.add_way(103, line_at(CENTER, dy=-0.0009), street("Rue C", "Cstraat"))


def locked(page):
    return page.evaluate("() => !!document.querySelector('[data-edit-action=choose][disabled]')")


def map_eval(page, body):
    return page.evaluate(
        f"async () => {{ const {{ store }} = await import('/map/store.js'); const m = store.map; {body} }}"
    )


def move_map(page, zoom, lat, lon):
    center = map_eval(
        page,
        f"m.jumpTo({{ center: [{lon}, {lat}], zoom: {zoom} }}); const c = m.getCenter(); return [c.lng, c.lat, m.getZoom()];",
    )
    assert abs(center[0] - lon) < 1e-6 and abs(center[1] - lat) < 1e-6 and abs(center[2] - zoom) < 1e-6, center


def hold_api(page, fragment, ms, times=1):
    page.evaluate(f"""() => {{
      const inner = window.fetch;
      let left = {times};
      window.fetch = async (input, init) => {{
        const url = typeof input === 'string' ? input : input.url;
        const held = left > 0 && url.includes({json.dumps(fragment)});
        if (held) left -= 1;
        const response = await inner(input, init);
        if (held) await new Promise(r => setTimeout(r, {ms}));
        return response;
      }};
    }}""")


def hold_way_reads(page, way_id, ms):
    hold_api(page, f"/way/{way_id}/full", ms)


def api_stats(page):
    return page.evaluate("BPNEdit.apiStats()")


def click_edit_here(page, tile_id, coords):
    page.evaluate(
        """async ([id, coords]) => {
      const { store } = await import('/map/store.js');
      store.lastClicked = { id, geometry: { type: 'LineString', coordinates: coords } };
      const html = BPNMap.clickPopups.find(c => c.ids.includes('sidewalk-roads'))
        .format({ osm_id: id, sw: 'unknown', highway: 'residential', name: 'x', length_m: 60 });
      new maplibregl.Popup().setLngLat(store.map.getCenter()).setHTML(html).addTo(store.map);
    }""",
        [tile_id, coords],
    )
    page.click(f'[data-bpn-edit-way="{tile_id}"]')


def wait_candidate_ids(page, expected):
    wanted = json.dumps(sorted(expected), separators=(",", ":"))
    wait(
        page,
        f"async () => {{ const {{ store }} = await import('/map/store.js'); const ids = [...new Set(store.map.querySourceFeatures('edit-candidates').map(f => f.properties.osm_id))].sort((a, b) => a - b); return JSON.stringify(ids) === {json.dumps(wanted)}; }}",
    )


def three_tile_roads(extra=()):
    return [
        (101, line_at(CENTER), "unknown", "residential"),
        (102, line_at(CENTER, dy=-0.0004), "unknown", "residential"),
        (103, line_at(CENTER, dy=-0.0009), "unknown", "residential"),
        (104, line_at(CENTER, dy=0.0004), "documented", "residential"),
        (105, line_at(CENTER, dy=0.0008), "unknown", "tertiary"),
        *extra,
    ]


def choice_locked(page):
    return page.evaluate("() => !!document.querySelector('[data-edit-action=choose][disabled]')")
