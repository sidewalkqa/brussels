export function createTicket() {
  return { waiting: false, outdated: false, cancel: () => false };
}

export function createSharedReads() {
  const running = new Map();

  function read(key, start) {
    const known = running.get(key);
    if (known) return known.promise;
    const entry = { ticket: createTicket() };
    running.set(key, entry);
    entry.promise = start(entry.ticket).finally(() => {
      if (running.get(key) === entry) running.delete(key);
    });
    return entry.promise;
  }

  function dropWaiting(wanted = () => false) {
    for (const [key, { ticket }] of running) {
      if (!wanted(key) && ticket.cancel()) running.delete(key);
    }
  }

  function forgetSent() {
    for (const [key, { ticket }] of running) {
      if (ticket.waiting) continue;
      ticket.outdated = true;
      running.delete(key);
    }
  }

  return { read, dropWaiting, forgetSent };
}
