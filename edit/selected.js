export function selectedWayId(detail) {
  return detail.way?.id ?? detail.wayId ?? null;
}
