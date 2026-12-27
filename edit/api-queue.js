const NULL_BODY = new Set([101, 103, 204, 205, 304]);
const FOLLOW_UP_MS = 50;

export class ApiTimeoutError extends Error {
  constructor() {
    super("OSM API timed out");
    this.name = "ApiTimeoutError";
  }
}

function abortError() {
  try { return new DOMException("The operation was aborted.", "AbortError"); } catch {
    const err = new Error("The operation was aborted.");
    err.name = "AbortError";
    return err;
  }
}

async function readBody(response, onData) {
  const chunks = [];
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks);
    onData();
    chunks.push(value);
  }
}

async function buffered(response, onData) {
  const body = NULL_BODY.has(response.status) || !response.body ? null : await readBody(response, onData);
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

function watchSilence(outer, ms) {
  const controller = new AbortController();
  const forward = () => controller.abort(outer.reason);
  let timer = null;
  const watch = {
    signal: controller.signal,
    expired: null,
    heard() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        watch.expired = new ApiTimeoutError();
        controller.abort(watch.expired);
      }, ms);
    },
    stop() {
      clearTimeout(timer);
      if (outer) outer.removeEventListener("abort", forward);
    },
  };
  if (outer) outer.addEventListener("abort", forward, { once: true });
  watch.heard();
  return watch;
}

async function fetchBuffered(fetchImpl, input, init, signal, silenceMs) {
  if (!silenceMs) return buffered(await fetchImpl(input, init), () => {});
  const watch = watchSilence(signal, silenceMs);
  try {
    return await buffered(await fetchImpl(input, { ...init, signal: watch.signal }), watch.heard);
  } catch (err) {
    throw watch.expired || err;
  } finally {
    watch.stop();
  }
}

export function limitConcurrency(fetchImpl, { max = 2, matches = () => true, onWaiting = () => {}, urgent = () => false, silenceMs = () => 0, onStart = () => {} } = {}) {
  let running = 0;
  const waiting = [];
  const report = () => onWaiting(waiting.length);
  const next = () => {
    while (running < max && waiting.length) {
      running += 1;
      const job = waiting.shift();
      if (job.ticket) job.ticket.waiting = false;
      job.start();
    }
    report();
  };
  const enqueue = (job) => {
    const place = job.urgent ? waiting.findIndex(other => !other.urgent) : -1;
    waiting.splice(place < 0 ? waiting.length : place, 0, job);
    if (job.ticket) Object.assign(job.ticket, { waiting: true, cancel: job.cancel });
    next();
  };
  return function limitedFetch(input, init) {
    const url = typeof input === "string" ? input : input && input.url;
    if (!matches(url)) return fetchImpl(input, init);
    const method = (init && init.method) || (input && input.method) || "GET";
    const signal = (init && init.signal) || (input && input.signal) || null;
    if (signal && signal.aborted) return Promise.reject(abortError());
    return new Promise((resolve, reject) => {
      const job = { urgent: urgent(url, method), ticket: init && init.ticket };
      job.cancel = () => {
        const i = waiting.indexOf(job);
        if (i < 0) return false;
        waiting.splice(i, 1);
        report();
        reject(abortError());
        return true;
      };
      job.start = async () => {
        if (signal) signal.removeEventListener("abort", job.cancel);
        onStart(url, method);
        try {
          resolve(await fetchBuffered(fetchImpl, input, init, signal, silenceMs(url, method)));
        } catch (err) {
          reject(err);
        } finally {
          running -= 1;
          if (job.urgent) setTimeout(next, FOLLOW_UP_MS);
          else next();
        }
      };
      if (signal) signal.addEventListener("abort", job.cancel, { once: true });
      enqueue(job);
    });
  };
}
