// HOLLOW MOUNTAIN v2 - save/load. Versioned JSON in localStorage.
// Owner: core builder. Contract: docs/design/architecture.md ("js/save.js + js/main.js").
// Schema: {version, base: MS.base.serialize(), settings}. The world is NOT saved
// (fresh seed per run). Any v1-era save key is ignored and left in place.
'use strict';
window.MS = window.MS || {};

MS.save = (function () {
  // Live settings. volume is the user setting; entropy is captured once at
  // first boot and runCounter increments per depart - together they derive
  // deterministic per-run seeds (see main.js).
  const settings = { volume: 0.7, entropy: 0, runCounter: 0 };

  function noteLegacyKeys() {
    // A v1 save (different key) may exist; ignore it, leave it untouched.
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.indexOf('hollow-mountain-save') === 0 && key !== MS.config.saveKey) {
          MS.log('info', 'save', 'legacy save key present, ignoring', { key });
        }
      }
    } catch (e) { /* storage unavailable: nothing to note */ }
  }

  function load() {
    noteLegacyKeys();
    let raw = null;
    try {
      raw = localStorage.getItem(MS.config.saveKey);
    } catch (e) {
      MS.log('warn', 'save', 'localStorage unavailable on load', { err: String(e) });
      return null;
    }
    if (raw === null || raw === '') {
      MS.log('info', 'save', 'no save present');
      return null;
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      MS.log('warn', 'save', 'corrupt save JSON, starting fresh', { err: String(e) });
      return null;
    }
    if (!data || typeof data !== 'object' || typeof data.version !== 'string') {
      MS.log('warn', 'save', 'save payload malformed, starting fresh', { got: typeof data });
      return null;
    }
    // v2 line: accept any 2.x save under this key.
    if (data.version.split('.')[0] !== MS.config.version.split('.')[0]) {
      MS.log('warn', 'save', 'save version incompatible, starting fresh',
        { saveVersion: data.version, gameVersion: MS.config.version });
      return null;
    }
    if (data.settings && typeof data.settings === 'object') {
      const s = data.settings;
      if (typeof s.volume === 'number' && isFinite(s.volume)) {
        settings.volume = MS.util.clamp(s.volume, 0, 1);
      }
      if (typeof s.entropy === 'number' && isFinite(s.entropy)) {
        settings.entropy = s.entropy >>> 0;
      }
      if (typeof s.runCounter === 'number' && isFinite(s.runCounter) && s.runCounter >= 0) {
        settings.runCounter = Math.floor(s.runCounter);
      }
    }
    const result = {
      base: (data.base && typeof data.base === 'object') ? data.base : null,
      settings: settings,
    };
    MS.log('info', 'save', 'save loaded', {
      version: data.version,
      hasBase: !!result.base,
      volume: settings.volume,
      runCounter: settings.runCounter,
    });
    return result;
  }

  function store() {
    let base = null;
    try {
      if (MS.base && typeof MS.base.serialize === 'function') base = MS.base.serialize();
    } catch (e) {
      MS.log('error', 'save', 'base.serialize failed, save skipped', { err: String(e) });
      return false;
    }
    if (!base) {
      MS.log('warn', 'save', 'store called before base ready, skipped');
      return false;
    }
    const payload = {
      version: MS.config.version,
      savedAt: new Date().toISOString(),
      base: base,
      settings: {
        volume: MS.util.clamp(settings.volume, 0, 1),
        entropy: settings.entropy >>> 0,
        runCounter: Math.max(0, Math.floor(settings.runCounter)),
      },
    };
    let json;
    try {
      json = JSON.stringify(payload);
    } catch (e) {
      MS.log('error', 'save', 'save payload not serializable', { err: String(e) });
      return false;
    }
    try {
      localStorage.setItem(MS.config.saveKey, json);
      MS.log('debug', 'save', 'stored', { savedAt: payload.savedAt, bytes: json.length });
      return true;
    } catch (e) {
      // Quota exceeded or storage disabled: drop the persisted log tail to
      // make room and retry once, then give up gracefully.
      MS.log('warn', 'save', 'localStorage write failed, retrying without log tail', { err: String(e) });
      try {
        localStorage.removeItem(MS.config.logKey);
        localStorage.setItem(MS.config.saveKey, json);
        MS.log('info', 'save', 'stored after clearing log tail');
        return true;
      } catch (e2) {
        MS.log('warn', 'save', 'localStorage write failed (quota?), save skipped', { err: String(e2) });
        return false;
      }
    }
  }

  function reset() {
    MS.log('warn', 'save', 'reset requested - clearing save and reloading');
    MS.log.flush();
    try {
      localStorage.removeItem(MS.config.saveKey);
      localStorage.removeItem(MS.config.logKey);
    } catch (e) {
      MS.log('warn', 'save', 'could not clear localStorage on reset', { err: String(e) });
    }
    location.reload();
  }

  return { load, store, reset, settings };
})();
