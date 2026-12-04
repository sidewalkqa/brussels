# Brussels Pedestrian Network

Carte des flux piétons simulés à Bruxelles à partir d'OpenStreetMap, avec des couches de contrôle qualité pour les contributeurs OSM.

[Carte](https://pasloin.github.io/Brussels-Pedestrian-Network/) · [Statistiques](https://pasloin.github.io/Brussels-Pedestrian-Network/stats.html) · [Évolution](https://pasloin.github.io/Brussels-Pedestrian-Network/evolution.html) · [Méthodologie](https://pasloin.github.io/Brussels-Pedestrian-Network/about.html)

## Utiliser la carte

La simulation fait marcher des piétons entre des adresses OSM par le plus court chemin. La carte montre les chemins les plus utilisés et les endroits où le piéton doit passer par la chaussée ou une piste cyclable faute de trottoir cartographié.

Les couches de contrôle qualité signalent ce qui manque ou se contredit dans OSM : trottoirs d'un seul côté, traversées non reliées, bordures absentes, bandes podotactiles incohérentes, parties du réseau isolées. Un clic sur un objet donne les liens pour le corriger dans OSM, JOSM ou iD.

La page Méthodologie explique les calculs et les indicateurs.

## Développer

Le build tourne chaque nuit dans GitHub Actions (`.github/workflows/build.yml`) sur l'extrait OSM quotidien de la Région de Bruxelles-Capitale, puis publie les tuiles et le site sur GitHub Pages.

- `scripts/` : pipeline Python, point d'entrée `main.py`. Les paramètres sont dans `config.py` et une variable d'environnement du même nom les remplace, par exemple `MAX_OD_DISTANCE_KM=2 python3 scripts/main.py`.
- `scripts/compute_history.py` : relevés mensuels de `history.json`, lancé par `.github/workflows/history.yml`.
- `templates/`, `i18n/`, `*.js`, `map/` : site statique, généré par `build_site.py`.
- `tests/` : tests Python et navigateur.

```sh
pip install -r requirements/tests.txt
python -m playwright install chromium
npm ci
python -m pytest tests/
npm run lint && npm test
python3 build_site.py --out _site
```

Les traductions suivent [TRANSLATION.md](TRANSLATION.md). Les changements sont listés dans [CHANGELOG.md](CHANGELOG.md).

## Données et licence

Données © [contributeurs OpenStreetMap](https://www.openstreetmap.org/copyright), licence ODbL. Fond de carte : style Liberty d'[OpenFreeMap](https://openfreemap.org/). Code sous licence MIT.
