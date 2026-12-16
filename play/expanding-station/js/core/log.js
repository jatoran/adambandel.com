/*
 * Structured, durable diagnostic log.
 *
 * Every entry: { ts, t, level, session, component, event, op?, data? }.
 * Entries are mirrored to the console and persisted to localStorage in batches.
 * Rollover: the stored ring keeps at most MAX_ENTRIES entries and MAX_BYTES of JSON (oldest dropped first).
 * Retention: entries older than RETENTION_MS are pruned on load.
 * Export: SS.log.exportFile() downloads the stored log plus unflushed entries as JSON.
 */
(function () {
  'use strict';

  const SS = (window.SS = window.SS || {});

  const STORAGE_KEY = 'expanding-station.game.log.v1';
  const MAX_ENTRIES = 5000;
  const MAX_BYTES = 1500000;
  const RETENTION_MS = 7 * 24 * 3600 * 1000;
  const FLUSH_MS = 2000;
  const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
  const CONSOLE_LEVEL = LEVELS.info;

  const sessionId = (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)).toUpperCase();
  let opCounter = 0;
  let stored = loadStored();
  let pending = [];
  let storageOk = true;

  function loadStored() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const cutoff = Date.now() - RETENTION_MS;
      return parsed.filter((e) => e && Date.parse(e.ts) >= cutoff);
    } catch (err) {
      console.warn('[log] stored log unreadable, starting fresh', err);
      return [];
    }
  }

  function safeData(data) {
    if (data === undefined) return undefined;
    try {
      return JSON.parse(JSON.stringify(data));
    } catch (err) {
      return { unserializable: String(data) };
    }
  }

  function write(level, component, event, data, op) {
    const entry = {
      ts: new Date().toISOString(),
      t: Math.round(performance.now()),
      level,
      session: sessionId,
      component,
      event,
    };
    if (op) entry.op = op;
    const d = safeData(data);
    if (d !== undefined) entry.data = d;
    pending.push(entry);

    if (LEVELS[level] >= CONSOLE_LEVEL) {
      const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
      fn(`[${component}] ${event}${op ? ' #' + op : ''}`, d === undefined ? '' : d);
    }
    if (pending.length > 400) flush();
  }

  function trim(list) {
    if (list.length > MAX_ENTRIES) list = list.slice(list.length - MAX_ENTRIES);
    let json = JSON.stringify(list);
    while (json.length > MAX_BYTES && list.length > 10) {
      list = list.slice(Math.ceil(list.length * 0.2));
      json = JSON.stringify(list);
    }
    return { list, json };
  }

  function flush() {
    if (!pending.length) return;
    stored = stored.concat(pending);
    pending = [];
    let { list, json } = trim(stored);
    stored = list;
    if (!storageOk) return;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        localStorage.setItem(STORAGE_KEY, json);
        return;
      } catch (err) {
        // Quota pressure: drop the oldest half and retry.
        stored = stored.slice(Math.floor(stored.length / 2));
        json = JSON.stringify(stored);
      }
    }
    storageOk = false;
    console.error('[log] localStorage unavailable; log is console-only for this session');
  }

  function newOp(prefix) {
    opCounter += 1;
    return `${prefix || 'op'}-${opCounter.toString(36)}`;
  }

  function child(component) {
    return {
      debug: (event, data, op) => write('debug', component, event, data, op),
      info: (event, data, op) => write('info', component, event, data, op),
      warn: (event, data, op) => write('warn', component, event, data, op),
      error: (event, data, op) => write('error', component, event, data, op),
    };
  }

  function exportFile() {
    flush();
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), session: sessionId, entries: stored }, null, 1)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expanding-station-log-${sessionId}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    write('info', 'log', 'exported', { entries: stored.length });
  }

  setInterval(flush, FLUSH_MS);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });

  const sys = child('system');
  window.addEventListener('error', (ev) => {
    sys.error('uncaught-error', {
      message: ev.message,
      source: ev.filename,
      line: ev.lineno,
      col: ev.colno,
      stack: ev.error && ev.error.stack,
    });
    flush();
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const r = ev.reason;
    sys.error('unhandled-rejection', { message: r && r.message ? r.message : String(r), stack: r && r.stack });
    flush();
  });

  SS.log = {
    sessionId,
    child,
    newOp,
    flush,
    exportFile,
    entries: () => stored.concat(pending),
  };

  sys.info('session-start', {
    userAgent: navigator.userAgent,
    screen: { w: screen.width, h: screen.height, dpr: window.devicePixelRatio },
    storedEntries: stored.length,
  });
})();
