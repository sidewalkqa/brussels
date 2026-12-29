export function createCandidateFilter({ roadTypes, separateOnly = null }) {
  return {
    accepts: ({ highway, separate }) => roadTypes.accepts(highway) && (!separateOnly?.isOn() || separate === true),
  };
}
