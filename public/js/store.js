/* ClassLog storage: everything stays in this browser (localStorage + IndexedDB for audio). */
(function () {
  'use strict';
  const KEY = 'classlog.v1';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const daysAgo = (n, h = 11) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 20, 0, 0); return d.toISOString(); };

  function sample() {
    const S = (name, roll, nick) => ({ id: 'st-' + roll, name, roll, section: '8B', nicknames: nick || [] });
    const students = [
      S('Ravi Kumar', 14, ['Ravi', 'Rabi']),
      S('Ravin Das', 15, ['Ravin']),
      S('Priya Sharma', 21, ['Priyu']),
      S('Aman Verma', 3, []),
      S('Sneha Patil', 27, []),
      S('Arjun Reddy', 5, []),
      S('Fatima Shaikh', 9, ['Fatu']),
      S('Rohan Mehta', 23, []),
      S('Ananya Iyer', 2, ['Anu']),
      S('Karthik Nair', 11, ['Karthi']),
    ];
    const N = (studentId, date, topic, mistake, severity, followUp, original, english) => ({
      id: uid(), studentId, date, section: '8B', subject: 'Maths', topic, mistake, severity, followUp, original, english, audioId: null, sample: true,
    });
    const notes = [
      N('st-14', daysAgo(2), 'Fractions', 'Forgot common denominator', 'Needs practice', 'Extra practice',
        'Ravi struggled with adding fractions, forgot common denominator, needs extra practice',
        'Ravi struggled with adding fractions, forgot common denominator, needs extra practice'),
      N('st-21', daysAgo(3), 'Area and perimeter', 'Mixes up area and perimeter', 'Needs practice', 'Practice with drawn shapes',
        'Priya ko area aur perimeter mein confusion hai, dono mix kar deti hai, drawn shapes ke saath practice chahiye',
        'Priya has confusion between area and perimeter, mixes them up, needs practice with drawn shapes'),
      N('st-5', daysAgo(5), 'Integers', 'Gets the minus sign wrong repeatedly', 'Serious', 'Extra practice; check again next week',
        'Arjun ko integers mein bahut dikkat hai, minus sign baar baar galat karta hai',
        'Arjun has a lot of difficulty with integers, gets the minus sign wrong repeatedly'),
    ];
    return { students, notes, pending: [], unclear: [], settings: { lang: 'en-IN', tts: true, keepAudio: true, ctx: { section: '8B', subject: 'Maths' } } };
  }

  let data = null;
  const Store = {
    uid,
    load() {
      try { data = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { data = null; }
      if (!data || !Array.isArray(data.students)) { data = sample(); Store.save(); }
      data.pending = data.pending || []; data.unclear = data.unclear || [];
      data.settings = Object.assign({ lang: 'en-IN', tts: true, keepAudio: true, ctx: { section: null, subject: null } }, data.settings || {});
      return data;
    },
    get d() { return data; },
    save() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { console.warn('save failed', e); } },
    reset() { data = sample(); Store.save(); return AudioDB.clear(); },
    wipe() { data = { students: [], notes: [], pending: [], unclear: [], settings: Object.assign({}, data.settings, { ctx: { section: null, subject: null } }) }; Store.save(); return AudioDB.clear(); },
    student(id) { return data.students.find((s) => s.id === id); },
    addStudent({ name, roll, section, nicknames }) {
      name = String(name || '').trim().replace(/\s+/g, ' ');
      if (!name) return null;
      const tc = name.replace(/\b([a-z])/g, (m) => m.toUpperCase());
      let r = parseInt(roll, 10);
      if (!r) r = data.students.filter((s) => !section || s.section === section).reduce((m, s) => Math.max(m, s.roll || 0), 0) + 1;
      const s = { id: 'st-' + uid(), name: tc, roll: r, section: (section || '').toUpperCase(), nicknames: (nicknames || []).map((x) => x.trim()).filter(Boolean) };
      data.students.push(s); Store.save(); return s;
    },
    deleteStudent(id) {
      const gone = data.notes.filter((n) => n.studentId === id);
      data.students = data.students.filter((s) => s.id !== id);
      data.notes = data.notes.filter((n) => n.studentId !== id);
      Store.save();
      gone.forEach((n) => n.audioId && !data.notes.some((m) => m.audioId === n.audioId) && AudioDB.del(n.audioId));
    },
    addNotes(rows) { data.notes.push(...rows); Store.save(); },
    deleteNote(id) {
      const n = data.notes.find((x) => x.id === id);
      data.notes = data.notes.filter((x) => x.id !== id); Store.save();
      if (n && n.audioId && !data.notes.some((m) => m.audioId === n.audioId)) AudioDB.del(n.audioId);
    },
  };

  const AudioDB = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((res, rej) => {
        if (!('indexedDB' in window)) return rej(new Error('no idb'));
        const r = indexedDB.open('classlog-audio', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('clips');
        r.onsuccess = () => { this._db = r.result; res(r.result); };
        r.onerror = () => rej(r.error);
      });
    },
    async tx(mode, fn) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const t = db.transaction('clips', mode); const st = t.objectStore('clips');
        const req = fn(st); t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error);
      });
    },
    put(id, blob) { return this.tx('readwrite', (s) => s.put(blob, id)).catch(() => null); },
    get(id) { return this.tx('readonly', (s) => s.get(id)).catch(() => null); },
    del(id) { return this.tx('readwrite', (s) => s.delete(id)).catch(() => null); },
    clear() { return this.tx('readwrite', (s) => s.clear()).catch(() => null); },
  };

  window.Store = Store;
  window.AudioDB = AudioDB;
})();
