#!/usr/bin/env python3
from __future__ import annotations

import time

from analysis_boundary import load_analysis_boundary
from config import (
    MAX_OD_DISTANCE_M,
    MAX_OD_PAIRS,
    MAX_SNAP_DISTANCE_M,
    MIN_OD_DISTANCE_M,
    OD_SAMPLE_INTERVAL_M,
)
from crossing_tag_stats import compute_crossing_tag_stats
from export import (
    compute_graph_stats,
    compute_network_stats,
    export_routing_graph,
    save_stats,
)
from export_sidewalk_roads import export_sidewalk_roads
from geo_io import report_skipped_geometries
from quality_checks import load_network, run_quality_checks
from sample_od import sample_od_points
from sidewalk_gap import SEPARATE_CANDIDATES_FILE
from simulation import simulate_flows
from timing import print_summary, step

ANALYSIS_BOUNDARY_PATH = "analysis_boundary.poly"


def main() -> None:
    t0 = time.time()

    print(
        f"Config: MIN_DIST={MIN_OD_DISTANCE_M}m "
        f"MAX_DIST={MAX_OD_DISTANCE_M}m "
        f"MAX_PAIRS={MAX_OD_PAIRS} "
        f"OD_INTERVAL={OD_SAMPLE_INTERVAL_M}m"
    )

    with step("load_analysis_boundary"):
        boundary = load_analysis_boundary(ANALYSIS_BOUNDARY_PATH)

    network = load_network(boundary)
    gb = network.gb
    edge_groups = network.edge_groups
    graph_stats = {**compute_graph_stats(gb, edge_groups), "components": network.islands}

    network_stats = compute_network_stats(
        edge_groups,
        gb.edges.highways,
        gb.edges.lengths,
        gb.edges.cycleway_nf,
        gb.edges.foot_tags,
    )

    with step("sample_od_points"):
        od_points, od_streets, od_sides, _ = sample_od_points("addresses.geojson")

    sim = simulate_flows(
        gb,
        edge_groups,
        network.main_mask,
        od_points,
        od_streets,
        od_sides,
        max_snap_m=MAX_SNAP_DISTANCE_M,
    )

    checks = run_quality_checks(boundary)

    with step("export_sidewalk_roads"):
        sidewalk_road_stats = export_sidewalk_roads(
            "sidewalk_roads_raw.geojson",
            boundary=boundary,
            separate_candidates_path=SEPARATE_CANDIDATES_FILE,
        )

    with step("compute_crossing_tag_stats"):
        crossing_tag_stats = compute_crossing_tag_stats("highways.geojson", boundary=boundary)

    report_skipped_geometries()

    save_stats(
        routed=sim.routing.routed,
        total_routed_distance=sim.routing.total_routed_distance,
        n_od_points=len(sim.od_points),
        n_od_pairs=len(sim.od_pairs),
        rejected_near=sim.rejected_near,
        rejected_far=sim.rejected_far,
        routing_time_s=sim.routing.routing_time_s,
        graph_stats=graph_stats,
        flow_stats=sim.flow_stats,
        sidewalk_gap_stats=checks["sidewalk_gaps"],
        sidewalk_road_stats=sidewalk_road_stats,
        missing_crossing_stats=checks["missing_crossings"],
        crossing_tag_stats=crossing_tag_stats,
        footway_connectivity_stats=checks["footway_connectivity_candidates"],
        tactile_paving_stats=checks["tactile_paving_issues"],
        network_stats=network_stats,
        od_sampling_stats=sim.od_sampling_stats,
    )

    with step("export_routing_graph"):
        export_routing_graph(
            gb.node_list,
            gb.nodes_gdf,
            gb.edges.tuples,
            gb.edges.weights,
            gb.edges.lengths,
            gb.edges.highways,
            gb.edges.geoms,
            gb.edges.cycleway_nf,
            gb.edges.foot_tags,
            edge_levels=gb.edges.levels,
        )

    print(f"\nTotal time: {time.time() - t0:.1f}s")

    print_summary()


if __name__ == "__main__":
    main()
