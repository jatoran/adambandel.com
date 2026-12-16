const KEY = 'palimpsest.journal.v1';
const LIMIT = 400;
const RETENTION = 7 * 24 * 60 * 60 * 1000;
let journal = [];
let timer;
const session = globalThis.crypto?.randomUUID?.() ?? `session-${Date.now()}`;
try {
  const stored = JSON.parse(globalThis.localStorage?.getItem(KEY) || '[]');
  if (Array.isArray(stored)) journal = stored.filter(e => e && Date.now() - Date.parse(e.timestamp) < RETENTION).slice(-LIMIT);
} catch { /* A corrupt diagnostic journal must not prevent startup. */ }
export function log(operation, detail = {}, level = 'info', component = 'game') {
  journal.push({ timestamp: new Date().toISOString(), level, component, operation, session, ...detail });
  if (journal.length > LIMIT) journal.splice(0, journal.length - LIMIT);
  if (level === 'error') console.error(`[Palimpsest:${operation}]`, detail);
  clearTimeout(timer);
  timer = setTimeout(flushLogs, 500);
}
export function flushLogs() {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(journal)); } catch { /* Full or denied storage remains exportable in memory. */ }
}
export function getLogs() { return journal.slice(); }
if (typeof window !== 'undefined') {
  window.addEventListener('error', e => log('uncaught.error', { message: e.message, source: e.filename, line: e.lineno }, 'error'));
  window.addEventListener('unhandledrejection', e => log('uncaught.rejection', { message: String(e.reason) }, 'error'));
  window.addEventListener('pagehide', () => { log('session.end'); flushLogs(); });
}
