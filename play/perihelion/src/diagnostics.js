const KEY = 'perihelion.diagnostics.v1';
const MAX_ENTRIES = 1800;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

export class Diagnostics {
  constructor() {
    this.session = globalThis.crypto?.randomUUID?.() || `session-${Date.now()}`;
    this.entries = [];
    this.dirty = false;
    this.storageAvailable = true;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '[]');
      this.entries = Array.isArray(saved) ? saved.filter(e => Number.isFinite(e.time) && e.time > Date.now() - MAX_AGE).slice(-MAX_ENTRIES) : [];
    } catch (error) { this.storageAvailable = false; console.warn('Diagnostics storage unavailable:', error.message); }
    this.log('info', 'app', 'session.start', { retention: '1800 events / 7 days' });
    this.timer = setInterval(() => this.flush(), 4000);
    window.addEventListener('pagehide', () => { this.log('info', 'app', 'session.suspend'); this.flush(); });
    document.addEventListener('visibilitychange', () => { this.log('info', 'app', 'visibility.change', { state: document.visibilityState }); this.flush(); });
    window.addEventListener('error', e => this.log('error', 'app', 'runtime.error', { message: e.message, file: e.filename, line: e.lineno }));
    window.addEventListener('unhandledrejection', e => this.log('error', 'app', 'promise.rejection', { message: String(e.reason) }));
  }
  log(severity, component, operation, data = {}) {
    this.entries.push({ time: Date.now(), timestamp: new Date().toISOString(), severity, component, operation, session: this.session, ...data });
    if (this.entries.length > MAX_ENTRIES) this.entries.splice(0, this.entries.length - MAX_ENTRIES);
    this.dirty = true;
    if (severity === 'error') { console.error(`[${component}] ${operation}`, data); this.flush(); }
  }
  flush() {
    if (!this.dirty) return;
    this.entries = this.entries.filter(e => e.time > Date.now() - MAX_AGE).slice(-MAX_ENTRIES);
    try { localStorage.setItem(KEY, JSON.stringify(this.entries)); this.dirty = false; this.storageAvailable = true; }
    catch (error) { if (this.storageAvailable) console.warn('Diagnostics could not be persisted:', error.message); this.storageAvailable = false; }
  }
  export() { return JSON.stringify({ session: this.session, storageAvailable: this.storageAvailable, entries: this.entries }, null, 2); }
}
