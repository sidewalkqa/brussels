# Fonctionnement

## Du fichier OSM au site

```mermaid
flowchart TD
    A[Extrait OSM quotidien de Bruxelles] --> B[prepare_layers.sh : tri des données avec osmium]
    B --> C[scripts/main.py : simulation et contrôles qualité]
    C --> D[tippecanoe : tuiles de la carte]
    C --> E[stats.json et edit_candidates.json]
    H[history.yml : relevés mensuels] --> F[build_site.py : pages FR et EN]
    E --> F
    D --> G[GitHub Pages]
    E --> G
    F --> G
```

Chaque nuit, `history.yml` met à jour l'historique, puis `build.yml` recalcule les données et publie le site. Les changements limités aux pages passent par `site.yml`, qui reprend les données déjà en ligne.

L'historique contient le nombre de défauts restants pour chaque mois depuis janvier 2025. Toute modification d'une règle de contrôle doit s'accompagner d'une augmentation de `DEFECT_RULES_VERSION` dans `scripts/config.py`, afin que ces mois soient recomptés avec la nouvelle règle.

La synthèse des pages Statistiques et Évolution est écrite dans le HTML au build par `prerender.mjs`. Rendu en local : `python3 build_site.py --stats stats.json --history history.json`.

La synthèse des pages Statistiques et Évolution est écrite dans le HTML au build par `prerender.mjs`, avec les modules de `pages/`. Pour la voir en local : `python3 build_site.py --stats stats.json --history history.json`.

## Où se trouve le code

| Dossier | Contenu |
| --- | --- |
| `scripts/` | Calculs en Python : réseau, simulation, contrôles qualité, historique |
| `map/` | Carte, légende, popups et itinéraires |
| `edit/` | Éditeur de tags `sidewalk` : connexion OSM, choix des rues, envoi |
| `pages/` | Pages Statistiques et Évolution |
| `shared/` | Code commun : traductions et HTML |
| `templates/`, `i18n/` | Pages HTML et textes traduits |

`edit/` n'utilise la carte qu'à travers `map/api.js` et `map/store.js`. ESLint bloque les autres liens entre dossiers.

## Réglages des calculs

Ils sont dans `scripts/config.py`. Une variable d'environnement du même nom remplace la valeur.

### Simulation

| Réglage | Valeur | Effet |
| --- | --- | --- |
| `MIN_OD_DISTANCE_M` | 600 | Distance minimale entre le départ et l'arrivée, en mètres à vol d'oiseau |
| `MAX_OD_DISTANCE_KM` | 1 | Distance maximale, en kilomètres |
| `MAX_OD_PAIRS` | 900000 | Nombre maximal de trajets simulés |
| `MAX_SNAP_DISTANCE_M` | 150 | Une adresse plus loin du réseau est ignorée |
| `MIN_FLOW_THRESHOLD` | 5 | Un tronçon avec moins de passages n'est pas affiché |

`EDGE_COST` fixe le coût de chaque type de voie. Marcher 100 m sur une `primary` (8) coûte autant que 800 m sur un trottoir (1) : le trajet évite donc la chaussée quand un trottoir est cartographié.

### Trottoirs

| Réglage | Valeur | Effet |
| --- | --- | --- |
| `SIDEWALK_GAP_OFFSET_M` | 7 | Distance entre l'axe de la rue et la ligne où l'on cherche un trottoir |
| `SIDEWALK_GAP_SEARCH_M` | 8 | Rayon de recherche autour de cette ligne |
| `SIDEWALK_GAP_MAX_ANGLE` | 65 | Écart d'angle maximal avec la rue, en degrés |
| `SIDEWALK_GAP_MIN_COVERAGE` | 0.4 | Part de la rue à longer pour que le côté compte comme couvert |

### Traversées et bordures

| Réglage | Valeur | Effet |
| --- | --- | --- |
| `CROSSING_WAY_SEARCH_RADIUS_M` | 3 | Un `footway=crossing` plus proche suffit : rien n'est signalé |
| `CROSSING_SIDEWALK_OFFSET_M` | 7 | Distance à l'axe où l'on cherche un trottoir, de chaque côté |
| `CROSSING_SIDEWALK_SEARCH_M` | 15 | Rayon de cette recherche |
| `CROSSING_SIDEWALK_MAX_ANGLE` | 40 | Écart d'angle maximal entre ce trottoir et la rue, en degrés |
| `TACTILE_PAVING_KERB_MATCH_M` | 0.5 | Distance maximale entre une bordure et le bout de la traversée |

### Connexions du réseau

| Réglage | Valeur | Effet |
| --- | --- | --- |
| `ISLAND_UNJOINED_GAP_M` | 2 | Un chemin isolé aussi proche du réseau est signalé comme jonction manquante |
| `FOOTWAY_CONN_MAX_LEN_M` | 40 | Longueur maximale d'un chemin proposé comme traversée |
