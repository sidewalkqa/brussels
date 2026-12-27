export function createGraphLoader({ fetchGraph, prepare }) {
  let ready = null;
  let pending = null;

  function load() {
    if (ready) return Promise.resolve(ready);
    pending ??= fetchGraph()
      .then((data) => {
        ready = prepare(data);
        return ready;
      })
      .finally(() => { pending = null; });
    return pending;
  }

  return { load };
}
