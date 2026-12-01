/* ClassLog app: voice loop, conversation flow, screens, export. */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LOW_CONFIDENCE = 0.5;

  const D = Store.load();
  const S = { // runtime state
    view: 'record', lastLang: 'en', pending: null, session: { batches: [] }, answerFor: 'record',
  };

  /* ---------------- replies (English / Hindi) ---------------- */
  const L = {
    ready: { en: (c) => `${c}. Ready.`, hi: (c) => `${c}. तैयार हूँ।` },
    saved: { en: () => 'Saved.', hi: () => 'सेव हो गया।' },
    discarded: { en: () => 'Okay, not saved.', hi: () => 'ठीक है, सेव नहीं किया।' },
    deletedLast: { en: (n) => `Deleted the last note for ${n}.`, hi: (n) => `${n} का पिछला note delete कर दिया।` },
    nothingToUndo: { en: () => 'There is nothing to undo.', hi: () => 'Undo करने के लिए कुछ नहीं है।' },
    unclear: { en: () => "I couldn't hear that clearly, please repeat.", hi: () => 'मुझे साफ़ सुनाई नहीं दिया, please दोबारा बोलिए।' },
    whichStudent: { en: () => 'Which student was this about?', hi: () => 'यह किस student के बारे में था?' },
    whatMistake: { en: (n, t) => `What mistake did ${n} make${t ? ' in ' + t.toLowerCase() : ''}?`, hi: (n, t) => `${n} ने${t ? ' ' + t + ' में' : ''} क्या गलती की?` },
    didYouMean: { en: (o) => `Did you mean ${o}?`, hi: (o) => `क्या आपका मतलब ${o} है?` },
    unknown: { en: (n) => `I don't have a student named ${n}. Add as new, or pick from the list?`, hi: (n) => `${n} नाम का कोई student नहीं है। नया add करूँ, या list से चुनें?` },
    pickName: { en: () => 'Which student? Say the name.', hi: () => 'कौन सा student? नाम बोलिए।' },
    confirm: { en: (x) => `${x} Save?`, hi: (x) => `${x} सेव करूँ?` },
    sayOptions: { en: (o) => `Please say ${o}.`, hi: (o) => `Please ${o} बोलिए।` },
    saveOrChange: { en: () => 'Say save, change, or delete.', hi: () => 'Save, change या delete बोलिए।' },
    nothingPending: { en: () => 'Nothing to save yet. Tell me about a student.', hi: () => 'अभी सेव करने को कुछ नहीं है। किसी student के बारे में बताइए।' },
    summary: { en: (n, m) => `${n} note${n === 1 ? '' : 's'} saved for ${m} student${m === 1 ? '' : 's'}.`, hi: (n, m) => `${m} students के लिए ${n} notes सेव हुए।` },
    noClass: { en: () => 'Say your class and subject first, like "Class 8B, maths".', hi: () => 'पहले class और subject बोलिए, जैसे "Class 8B, maths"।' },
    offline: { en: () => 'No internet. I recorded it and marked it pending.', hi: () => 'Internet नहीं है। Recording pending में रख दी है।' },
    added: { en: (n, r) => `Added ${n}, roll ${r}.`, hi: (n, r) => `${n}, roll ${r} add कर दिया।` },
    changed: { en: () => 'Changed.', hi: () => 'बदल दिया।' },
  };
  const t = (key, ...a) => (L[key][S.lastLang] || L[key].en)(...a);

  /* ---------------- helpers ---------------- */
  const ctx = () => D.settings.ctx || { section: null, subject: null };
  const ctxLabel = () => { const c = ctx(); return [c.section ? 'Class ' + c.section : null, c.subject].filter(Boolean).join(', ') || 'No class set'; };
  const roster = () => { const c = ctx(); const inSec = D.students.filter((s) => c.section && s.section === c.section); return inSec.length ? inSec : D.students; };
  const stName = (id) => { const s = Store.student(id); return s ? s.name : 'Unknown'; };
  const stFirst = (id) => stName(id).split(' ')[0];
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const sevCls = (s) => (s === 'Serious' ? 'Serious' : s === 'Minor' ? 'Minor' : 'Needs');
  const joinOr = (arr, w = 'or') => (arr.length <= 1 ? arr.join('') : arr.slice(0, -1).join(', ') + ` ${w} ` + arr[arr.length - 1]);
  const withinDays = (iso, days) => !days || Date.now() - new Date(iso).getTime() <= days * 86400000;

  function toast(msg, ms = 2600) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (el.hidden = true), ms); }

  /* ---------------- speech output ---------------- */
  let voices = [];
  function loadVoices() { try { voices = speechSynthesis.getVoices(); } catch (e) { voices = []; } }
  if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }

  function reply(text, opts = {}) {
    const el = $('#reply'); el.textContent = text; el.classList.toggle('warn', !!opts.warn);
    if (S.view === 'review' && opts.mirror !== false) { /* answers render in review */ }
  }

  function say(text, opts = {}) {
    reply(text, opts);
    return new Promise((resolve) => {
      if (!D.settings.tts || !('speechSynthesis' in window)) { resolve(); afterSpeak(); return; }
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        const lang = /[ऀ-ॿ]/.test(text) ? 'hi-IN' : 'en-IN';
        u.lang = lang; u.rate = 1.02;
        const v = voices.find((x) => x.lang === lang) || voices.find((x) => x.lang && x.lang.startsWith(lang.slice(0, 2)));
        if (v) u.voice = v;
        V.speaking = true; setMic();
        if (V.rec) { try { V.rec.abort(); } catch (e) { /* */ } }
        let done = false;
        const fin = () => { if (done) return; done = true; V.speaking = false; resolve(); afterSpeak(); };
        u.onend = fin; u.onerror = fin;
        setTimeout(fin, 1500 + text.length * 85); // safety net: some browsers never fire onend
        speechSynthesis.speak(u);
      } catch (e) { V.speaking = false; resolve(); afterSpeak(); }
    });
  }
  function afterSpeak() { setMic(); if (V.active && !V.rec) setTimeout(listen, 250); }

  /* ---------------- speech input ---------------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const V = { active: false, rec: null, speaking: false, stream: null, recorder: null, chunks: [], offlineRec: null, mode: 'record' };

  function setMic() {
    const mic = $('#mic'); const ask = $('#askMic');
    let cls = 'idle', status = 'Tap once. Hands-free until you say "done".';
    if (V.offlineRec) { cls = 'recording'; status = 'Offline: recording… tap again to stop.'; }
    else if (V.active && V.speaking) { cls = 'speaking'; status = 'Speaking…'; }
    else if (V.active) { cls = 'listening'; status = 'Listening… say "done" to finish.'; }
    else if (!navigator.onLine) status = 'Offline: tap to record a note for later.';
    [mic, ask].forEach((b) => { b.className = b.className.replace(/\b(idle|listening|speaking|recording)\b/g, '').trim() + ' ' + cls; });
    $('#micStatus').textContent = status;
    mic.setAttribute('aria-label', V.active ? 'Stop listening' : 'Start voice logging');
  }

  async function ensureStream() {
    if (!D.settings.keepAudio || V.stream || !navigator.mediaDevices || !window.MediaRecorder) return V.stream;
    try { V.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { V.stream = null; }
    return V.stream;
  }
  function startClip() {
    if (!V.stream || !window.MediaRecorder) return;
    try { V.chunks = []; V.recorder = new MediaRecorder(V.stream); V.recorder.ondataavailable = (e) => e.data.size && V.chunks.push(e.data); V.recorder.start(); } catch (e) { V.recorder = null; }
  }
  function stopClip() {
    return new Promise((res) => {
      const r = V.recorder; V.recorder = null;
      if (!r || r.state === 'inactive') return res(null);
      r.onstop = () => res(V.chunks.length ? new Blob(V.chunks, { type: r.mimeType || 'audio/webm' }) : null);
      try { r.stop(); } catch (e) { res(null); }
    });
  }
  function releaseStream() { if (V.stream) { V.stream.getTracks().forEach((tr) => tr.stop()); V.stream = null; } }

  async function startSession(mode) {
    V.mode = mode || 'record';
    if (!navigator.onLine) return toggleOfflineRecording();
    if (!SR) {
      reply('Voice input needs Chrome or Edge (Android or desktop). You can type below meanwhile.', { warn: true });
      $(V.mode === 'review' ? '#askInput' : '#typeInput').focus();
      return;
    }
    V.active = true; setMic();
    await ensureStream();
    if (V.mode === 'record' && !ctx().section) reply('Listening. Say your class and subject, like "Class 8B, maths".');
    else if (V.mode === 'record') reply(`${ctxLabel()}. Listening…`);
    listen();
  }
  function stopSession() {
    V.active = false;
    if (V.rec) { try { V.rec.abort(); } catch (e) { /* */ } }
    V.rec = null; stopClip(); releaseStream(); setMic();
  }

  function listen() {
    if (!V.active || V.speaking || V.rec) return;
    const rec = new SR();
    rec.lang = D.settings.lang || 'en-IN';
    rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 3;
    let finalText = '', conf = 0, alts = [];
    rec.onstart = () => { setMic(); startClip(); };
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) { finalText += r[0].transcript; conf = r[0].confidence; alts = Array.from(r).map((a) => a.transcript); }
        else interim += r[0].transcript;
      }
      showTranscript(finalText || interim, !!finalText);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { V.active = false; reply('Microphone is blocked. Allow mic access in the browser, or type below.', { warn: true }); }
      else if (e.error === 'network') { V.active = false; reply('Speech service unreachable. Tap the mic to record offline; it will be processed later.', { warn: true }); setNet(false); }
      else if (e.error === 'audio-capture' && V.stream) { releaseStream(); D.settings.keepAudio = false; Store.save(); toast('This phone cannot record and transcribe together, so audio keeping is off.'); }
    };
    rec.onend = async () => {
      const blob = await stopClip();
      if (V.rec === rec) V.rec = null;
      if (finalText.trim()) await handleUtterance(finalText.trim(), conf, blob, alts);
      if (V.active && !V.speaking && !V.rec) setTimeout(listen, 120);
      setMic();
    };
    V.rec = rec;
    try { rec.start(); } catch (e) { V.rec = null; setTimeout(listen, 400); }
  }

  function showTranscript(text, final) { const el = $('#transcript'); el.textContent = text ? `“${text}”` : ''; el.classList.toggle('final', final); }

  /* ---------------- offline capture ---------------- */
  async function toggleOfflineRecording() {
    if (V.offlineRec) { V.offlineRec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = []; const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop()); V.offlineRec = null; setMic();
        const blob = new Blob(chunks, { type: r.mimeType || 'audio/webm' });
        const id = Store.uid(); await AudioDB.put('a-' + id, blob);
        D.pending.push({ id, audioId: 'a-' + id, at: new Date().toISOString(), ctx: Object.assign({}, ctx()) }); Store.save();
        renderQueue(); say(t('offline'));
      };
      r.start(); V.offlineRec = r; setMic(); reply('Recording offline… tap the mic again when you finish the note.');
    } catch (e) { reply('Could not open the microphone. Allow mic access and try again.', { warn: true }); }
  }

  async function processPending(id) {
    const p = D.pending.find((x) => x.id === id); if (!p) return;
    if (!navigator.onLine) return toast('Still offline. Try again when connected.');
    if (!SR) return toast('Voice processing needs Chrome or Edge. Play it and type the note instead.');
    const blob = await AudioDB.get(p.audioId); if (!blob) return toast('Audio not found.');
    if (p.ctx && p.ctx.section) D.settings.ctx = Object.assign({}, p.ctx);
    renderCtx();
    reply('Transcribing the pending note… keep the volume up.');
    const url = URL.createObjectURL(blob); const audio = new Audio(url);
    const rec = new SR(); rec.lang = D.settings.lang; rec.interimResults = false; rec.continuous = true;
    let text = '', conf = 0;
    rec.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) { text += ' ' + e.results[i][0].transcript; conf = e.results[i][0].confidence; } };
    let started = false;
    try {
      // Newer Chrome can transcribe an audio track directly; older ones listen through the mic while the clip plays.
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const src = ac.createMediaElementSource(audio); const dest = ac.createMediaStreamDestination();
      src.connect(dest); src.connect(ac.destination);
      try { rec.start(dest.stream.getAudioTracks()[0]); started = true; } catch (e) { /* fallthrough */ }
    } catch (e) { /* */ }
    if (!started) { try { rec.start(); } catch (e) { return toast('Could not start transcription.'); } }
    audio.onended = () => setTimeout(() => { try { rec.stop(); } catch (e) { /* */ } }, 600);
    rec.onend = async () => {
      URL.revokeObjectURL(url);
      if (!text.trim()) { reply('Could not transcribe that clip. Play it and say or type the note again.', { warn: true }); return; }
      D.pending = D.pending.filter((x) => x.id !== id); Store.save(); renderQueue();
      showTranscript(text.trim(), true);
      await handleUtterance(text.trim(), conf, null, [], p.audioId);
    };
    audio.play().catch(() => {});
  }

  /* ---------------- conversation ---------------- */
  async function handleUtterance(text, conf, blob, alts, existingAudioId) {
    S.lastLang = NLU.detectLang(text);
    showTranscript(text, true);
    const cmd = NLU.parseCommand(text);

    if (conf > 0 && conf < LOW_CONFIDENCE && cmd.type === 'note') {
      const id = Store.uid();
      if (blob) await AudioDB.put('u-' + id, blob);
      D.unclear.unshift({ id, audioId: blob ? 'u-' + id : null, text, conf, at: new Date().toISOString() });
      D.unclear = D.unclear.slice(0, 10); Store.save(); renderQueue();
      return say(t('unclear'), { warn: true });
    }
    if (cmd.type === 'empty') return;
    if (cmd.type === 'done') return wrapUp();
    if (cmd.type === 'query' || (V.mode === 'review' && cmd.type === 'note' && !S.pending)) return answerQuery(text, cmd);
    if (S.pending) return handlePending(cmd, text, blob, alts, existingAudioId);

    switch (cmd.type) {
      case 'context': {
        const c = Object.assign({}, ctx());
        if (cmd.section) c.section = cmd.section;
        if (cmd.subject) c.subject = cmd.subject;
        D.settings.ctx = c; Store.save(); renderCtx(); S.session = { batches: [] }; renderSession();
        return say(t('ready', ctxLabel()));
      }
      case 'undo': return undoLast();
      case 'yes': case 'no': case 'change': return say(t('nothingPending'));
      case 'addNew': case 'pickList': return say(t('nothingPending'));
      default: return newNote(text, blob, alts, existingAudioId);
    }
  }

  async function newNote(text, blob, alts, existingAudioId) {
    const c = ctx();
    let parsed = NLU.parseNote(text, roster(), c);
    if (!parsed.students.length && alts && alts.length > 1) {
      for (const a of alts.slice(1)) { const p2 = NLU.parseNote(a, roster(), c); if (p2.students.length) { parsed = p2; break; } }
    }
    let audioId = existingAudioId || null;
    if (!audioId && blob) { audioId = 'a-' + Store.uid(); await AudioDB.put(audioId, blob); }
    const draft = Object.assign(parsed, { audioId, date: new Date().toISOString(), section: c.section || '', subject: parsed.subject || c.subject || '' });
    return progress(draft);
  }

  function progress(d) {
    if (d.ambiguous && d.ambiguous.length) {
      const a = d.ambiguous[0];
      S.pending = { type: 'disambig', draft: d, options: a.options };
      renderCard();
      return say(t('didYouMean', joinOr(a.options.map(stName))));
    }
    if (!d.students.length) {
      if (d.unknownName) { S.pending = { type: 'unknown', draft: d, name: d.unknownName }; renderCard(); return say(t('unknown', d.unknownName)); }
      S.pending = { type: 'askStudent', draft: d }; renderCard(); return say(t('whichStudent'));
    }
    if (!d.mistake) {
      S.pending = { type: 'askMistake', draft: d }; renderCard();
      return say(t('whatMistake', joinOr(d.students.map(stFirst), 'and'), d.topic));
    }
    S.pending = { type: 'confirm', draft: d }; renderCard();
    return say(t('confirm', confirmLine(d)));
  }

  function confirmLine(d) {
    const who = d.students.length === 1
      ? `${stName(d.students[0])}, roll ${(Store.student(d.students[0]) || {}).roll}.`
      : `${joinOr(d.students.map(stName), 'and')}.`;
    return `${who} ${d.topic || 'No topic'}. ${d.mistake}.`.replace(/\.\./g, '.');
  }

  async function handlePending(cmd, text, blob, alts, existingAudioId) {
    const p = S.pending; const d = p.draft;
    if (cmd.type === 'undo' || (cmd.type === 'no' && p.type !== 'unknown')) { S.pending = null; renderCard(); return say(t('discarded')); }

    if (p.type === 'disambig') {
      const id = NLU.resolveChoice(text, p.options, D.students);
      if (!id) return say(t('sayOptions', joinOr(p.options.map(stName))));
      if (!d.students.includes(id)) d.students.push(id);
      d.ambiguous.shift();
      return progress(d);
    }
    if (p.type === 'unknown') {
      if (cmd.type === 'addNew') {
        const s = Store.addStudent({ name: p.name, section: ctx().section || '' });
        d.students.push(s.id); d.unknownName = null; renderRoster(); renderStudents();
        await say(t('added', s.name, s.roll));
        return progress(d);
      }
      if (cmd.type === 'pickList' || cmd.type === 'no') { S.pending = { type: 'askStudent', draft: d, showList: true }; renderCard(); return say(t('pickName')); }
      const f = NLU.findStudents(text, roster());
      if (f.matches.length) { d.students.push(...f.matches.map((m) => m.studentId)); d.unknownName = null; return progress(d); }
      return say(t('unknown', p.name));
    }
    if (p.type === 'askStudent') {
      const f = NLU.findStudents(text, roster());
      if (f.ambiguous.length) { d.ambiguous = f.ambiguous; return progress(d); }
      if (f.matches.length) { d.students.push(...f.matches.map((m) => m.studentId)); d.unknownName = null; return progress(d); }
      const unk = NLU.parseNote(text, roster(), ctx()).unknownName || (text.split(' ').length <= 2 ? text.trim().replace(/\b([a-z])/g, (m) => m.toUpperCase()) : null);
      if (unk) { d.unknownName = unk; return progress(d); }
      return say(t('pickName'));
    }
    if (p.type === 'askMistake') {
      const extra = NLU.parseNote(text, roster(), ctx());
      d.mistake = extra.mistake || NLU.toEnglish(text);
      if (!d.topic && extra.topic) { d.topic = extra.topic; d.subject = extra.subject || d.subject; }
      if (extra.severity !== 'Needs practice') d.severity = extra.severity;
      if (extra.followUp && !d.followUp) d.followUp = extra.followUp;
      d.original = `${d.original} / ${text}`; d.english = `${d.english} / ${extra.english}`;
      return progress(d);
    }
    if (p.type === 'confirm') {
      if (cmd.type === 'yes') return saveDraft(d);
      if (cmd.type === 'change') { applyChange(d, cmd.field, cmd.value); renderCard(); if (d.ambiguous && d.ambiguous.length) return progress(d); return say(`${t('changed')} ${t('confirm', confirmLine(d))}`); }
      return say(t('saveOrChange'));
    }
  }

  function applyChange(d, field, value) {
    switch (field) {
      case 'topic': { const h = NLU.findTopic(NLU.normalize(value), d.subject); d.topic = h ? h.topic : NLU.toEnglish(value).replace(/\b([a-z])/g, (m) => m.toUpperCase()); if (h && h.subject) d.subject = h.subject; break; }
      case 'student': { const f = NLU.findStudents(value, roster()); if (f.matches.length) d.students = f.matches.map((m) => m.studentId); else if (f.ambiguous.length) { d.students = []; d.ambiguous = f.ambiguous; } break; }
      case 'mistake': d.mistake = NLU.toEnglish(value); break;
      case 'severity': d.severity = NLU.parseSeverity(value) || d.severity; break;
      case 'followUp': d.followUp = NLU.toEnglish(value); break;
      case 'subject': d.subject = NLU.findSubject(NLU.normalize(value)) || value; break;
      default: break;
    }
  }

  async function saveDraft(d) {
    const rows = d.students.map((sid) => ({
      id: Store.uid(), studentId: sid, date: d.date, section: d.section || (Store.student(sid) || {}).section || '', subject: d.subject || '',
      topic: d.topic || 'General', mistake: d.mistake, severity: d.severity, followUp: d.followUp || '', original: d.original, english: d.english, audioId: d.audioId || null,
    }));
    Store.addNotes(rows);
    S.session.batches.push(rows.map((r) => r.id));
    S.pending = null; renderCard(); renderSession(); renderStudents(); renderCommon();
    return say(t('saved'));
  }

  function undoLast() {
    const last = S.session.batches.pop();
    if (!last) return say(t('nothingToUndo'));
    const names = last.map((id) => { const n = D.notes.find((x) => x.id === id); return n ? stName(n.studentId) : ''; }).filter(Boolean);
    last.forEach((id) => Store.deleteNote(id));
    renderSession(); renderStudents(); renderCommon();
    return say(t('deletedLast', joinOr(names, 'and')));
  }

  async function wrapUp() {
    const ids = S.session.batches.flat();
    const notes = D.notes.filter((n) => ids.includes(n.id));
    const studs = new Set(notes.map((n) => n.studentId));
    let msg = t('summary', notes.length, studs.size);
    if (S.pending) { msg += S.lastLang === 'hi' ? ' एक note सेव नहीं हुआ।' : ' One unfinished note was not saved.'; S.pending = null; renderCard(); }
    V.active = false; if (V.rec) { try { V.rec.abort(); } catch (e) { /* */ } V.rec = null; }
    renderSession();
    $('#sessionList').scrollIntoView({ behavior: 'smooth', block: 'start' });
    await say(msg);
    stopSession();
  }

  /* ---------------- queries ---------------- */
  async function answerQuery(text, cmd) {
    const days = cmd.days || null;
    const norm = NLU.normalize(text);
    const when = days === 7 ? ' this week' : days === 1 ? ' today' : days === 30 ? ' this month' : '';
    showView('review');
    if (cmd.kind === 'summary') {
      const groups = commonMistakes(days || 0).slice(0, 3);
      renderCommon(days || 0);
      if (!groups.length) return renderAnswer('Most common mistakes', [], say(`No notes${when} yet.`));
      const line = groups.map((g) => `${g.topic}, ${g.mistake.toLowerCase()}, ${g.count}`).join('; ');
      renderAnswer(`Most common mistakes${when}`, groups.flatMap((g) => g.notes));
      return say(`Top mistakes${when}: ${line}.`);
    }
    const f = NLU.findStudents(text, D.students);
    if (f.ambiguous.length && !f.matches.length) {
      const opts = f.ambiguous[0].options;
      S.pending = null;
      renderAnswer('Which student?', [], null, opts);
      return say(t('didYouMean', joinOr(opts.map(stName))));
    }
    if (f.matches.length) {
      const id = f.matches[0].studentId;
      const notes = D.notes.filter((n) => n.studentId === id && withinDays(n.date, days)).sort((a, b) => b.date.localeCompare(a.date));
      renderAnswer(`${stName(id)}${when}`, notes, null, null, id);
      if (!notes.length) return say(`${stName(id)} has no notes${when}.`);
      const top = notes.slice(0, 3).map((n) => `${n.topic}: ${n.mistake.toLowerCase()}`).join('; ');
      return say(`${stName(id)} has ${notes.length} note${notes.length > 1 ? 's' : ''}${when}. ${top}.`);
    }
    if (/\b(serious|urgent|gambhir)\b/.test(norm)) {
      const notes = D.notes.filter((n) => n.severity === 'Serious' && withinDays(n.date, days));
      const names = [...new Set(notes.map((n) => stName(n.studentId)))];
      renderAnswer(`Serious issues${when}`, notes);
      return say(names.length ? `${names.length} student${names.length > 1 ? 's have' : ' has'} serious issues${when}: ${joinOr(names, 'and')}.` : `No serious issues${when}.`);
    }
    const topic = NLU.findTopic(norm, ctx().subject);
    if (topic) {
      const notes = D.notes.filter((n) => n.topic === topic.topic && withinDays(n.date, days)).sort((a, b) => b.date.localeCompare(a.date));
      const names = [...new Set(notes.map((n) => stName(n.studentId)))];
      renderAnswer(`${topic.topic}${when}`, notes);
      return say(names.length ? `${names.length} student${names.length > 1 ? 's' : ''} struggled with ${topic.topic.toLowerCase()}${when}: ${joinOr(names, 'and')}.` : `Nobody struggled with ${topic.topic.toLowerCase()}${when}.`);
    }
    renderAnswer('Not sure what to look up', []);
    return say('Ask about a student or a topic, like "What problems does Ravi have?"');
  }

  function commonMistakes(days) {
    const map = new Map();
    D.notes.filter((n) => withinDays(n.date, days)).forEach((n) => {
      const key = (n.topic + '|' + n.mistake).toLowerCase();
      const k2 = [...map.keys()].find((k) => k.split('|')[0] === key.split('|')[0] && NLU.soundSim(k.split('|')[1].replace(/\s/g, ''), key.split('|')[1].replace(/\s/g, '')) > 0.8) || key;
      if (!map.has(k2)) map.set(k2, { topic: n.topic, mistake: n.mistake, count: 0, students: new Set(), notes: [] });
      const g = map.get(k2); g.count++; g.students.add(n.studentId); g.notes.push(n);
    });
    return [...map.values()].sort((a, b) => b.count - a.count || b.students.size - a.students.size);
  }

  function topicCounts(days) {
    const m = new Map();
    D.notes.filter((n) => withinDays(n.date, days)).forEach((n) => { const g = m.get(n.topic) || { topic: n.topic, count: 0, students: new Set() }; g.count++; g.students.add(n.studentId); m.set(n.topic, g); });
    return [...m.values()].sort((a, b) => b.count - a.count);
  }

  /* ---------------- rendering ---------------- */
  function renderCtx() { $('#ctxChip').textContent = ctxLabel(); }

  function renderCard() {
    const el = $('#card'); const p = S.pending;
    if (!p) { el.innerHTML = ''; return; }
    const d = p.draft;
    const who = d.students.length ? d.students.map((id) => { const s = Store.student(id); return s ? `${esc(s.name)} <span class="muted">(roll ${esc(s.roll)})</span>` : ''; }).join(', ') : '<span class="muted">?</span>';
    const fields = `<dl class="fields">
      <dt>Student</dt><dd>${who}</dd>
      <dt>Subject</dt><dd>${esc(d.subject || '—')}</dd>
      <dt>Topic</dt><dd>${esc(d.topic || '—')}</dd>
      <dt>Mistake</dt><dd>${esc(d.mistake || '?')}</dd>
      <dt>Severity</dt><dd><span class="sev ${sevCls(d.severity)}">${esc(d.severity)}</span></dd>
      <dt>Follow-up</dt><dd>${esc(d.followUp || '—')}</dd>
    </dl>`;
    let head = 'Check this note', actions = '', hint = '';
    if (p.type === 'confirm') {
      actions = `<button class="choice" data-say="save">✓ Save</button><button class="choice" data-say="delete that">✕ Delete</button>`;
      hint = 'Say "save", or fix it: "change topic to decimals", "change severity to serious", "change student to Priya".';
    } else if (p.type === 'disambig') {
      head = 'Which student?';
      actions = p.options.map((id) => `<button class="choice" data-pick="${esc(id)}">${esc(stName(id))}</button>`).join('');
    } else if (p.type === 'unknown') {
      head = `New name: ${esc(p.name)}`;
      actions = `<button class="choice" data-say="add as new">＋ Add as new</button><button class="choice" data-say="pick from list">Pick from list</button>`;
    } else if (p.type === 'askStudent') {
      head = 'Which student?';
      actions = roster().map((s) => `<button class="choice" data-pick="${esc(s.id)}">${esc(s.name)}</button>`).join('');
    } else if (p.type === 'askMistake') {
      head = 'What was the mistake?'; hint = 'Say the mistake, for example "forgot to carry over".';
    }
    el.innerHTML = `<div class="card"><h3>${head}</h3>${fields}<div class="actions">${actions}</div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}
      <div class="hint">Heard: “${esc(d.original)}”${d.audioId ? ` <button class="play" data-audio="${esc(d.audioId)}">▶ Replay</button>` : ''}</div></div>`;
  }

  function noteLine(n, withName = true) {
    return `<div class="who">${withName ? esc(stName(n.studentId)) + ' · ' : ''}${esc(n.topic)} <span class="sev ${sevCls(n.severity)}">${esc(n.severity)}</span></div>
      <div class="what">${esc(n.mistake)}${n.followUp ? ` <span class="muted">→ ${esc(n.followUp)}</span>` : ''}</div>`;
  }

  function renderSession() {
    const ids = S.session.batches.flat();
    const notes = D.notes.filter((n) => ids.includes(n.id));
    const studs = new Set(notes.map((n) => n.studentId));
    $('#sessionCount').textContent = notes.length ? `· ${notes.length} notes, ${studs.size} students` : '';
    $('#sessionList').innerHTML = notes.length
      ? notes.slice().reverse().map((n) => `<li>${noteLine(n)}</li>`).join('')
      : '<li class="muted empty">Notes you save will appear here.</li>';
  }

  function renderQueue() {
    const box = $('#queueBox');
    if (!D.pending.length && !D.unclear.length) { box.innerHTML = ''; return; }
    let h = '';
    if (D.pending.length) {
      h += `<div class="queue"><h3>Recorded offline</h3>${D.pending.map((p) => `<div class="queue-item"><span class="tag">Pending</span> <span>${fmtDate(p.at)} ${new Date(p.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
        <button class="play" data-audio="${esc(p.audioId)}">▶</button>
        <button class="btn small" data-process="${esc(p.id)}" ${navigator.onLine ? '' : 'disabled'}>Process</button>
        <button class="del" data-delpending="${esc(p.id)}" aria-label="Delete">🗑</button></div>`).join('')}</div>`;
    }
    if (D.unclear.length) {
      h += `<div class="queue"><h3>Not saved: unclear audio</h3>${D.unclear.map((u) => `<div class="queue-item"><span class="tag unclear">Unclear</span> <span class="muted">“${esc(u.text)}”</span>
        ${u.audioId ? `<button class="play" data-audio="${esc(u.audioId)}">▶</button>` : ''}
        <button class="del" data-delunclear="${esc(u.id)}" aria-label="Delete">🗑</button></div>`).join('')}</div>`;
    }
    box.innerHTML = h;
  }

  function notesTable(notes, showStudent = true, deletable = false) {
    if (!notes.length) return '<p class="muted">No notes.</p>';
    return `<div class="table-wrap"><table><thead><tr>${showStudent ? '<th>Student</th>' : ''}<th>Date</th><th>Subject</th><th>Topic</th><th>Mistake</th><th>Severity</th><th>Follow-up</th><th>Original voice note</th>${deletable ? '<th></th>' : ''}</tr></thead><tbody>
      ${notes.map((n) => `<tr>${showStudent ? `<td data-l="Student"><b>${esc(stName(n.studentId))}</b></td>` : ''}<td data-l="Date">${fmtDate(n.date)}</td><td data-l="Subject">${esc(n.subject)}</td><td data-l="Topic">${esc(n.topic)}</td><td data-l="Mistake"><b>${esc(n.mistake)}</b></td>
        <td data-l="Severity"><span class="sev ${sevCls(n.severity)}">${esc(n.severity)}</span></td><td data-l="Follow-up">${esc(n.followUp || '—')}</td>
        <td data-l="Voice note">${esc(n.original)}${n.english && n.english !== n.original ? `<span class="orig">EN: ${esc(n.english)}</span>` : ''}${n.audioId ? ` <button class="play" data-audio="${esc(n.audioId)}">▶</button>` : ''}</td>
        ${deletable ? `<td data-l=""><button class="del" data-delnote="${esc(n.id)}" aria-label="Delete note">🗑</button></td>` : ''}</tr>`).join('')}
      </tbody></table></div>`;
  }

  function renderAnswer(title, notes, _p, options, studentId) {
    const el = $('#answer');
    let h = `<h3>${esc(title)}</h3>`;
    if (options) h += `<div class="actions">${options.map((id) => `<button class="choice" data-ask="What problems does ${esc(stName(id))} have?">${esc(stName(id))}</button>`).join(' ')}</div>`;
    h += notesTable(notes, !studentId);
    if (studentId) h += `<p><button class="link" data-open="${esc(studentId)}">Open ${esc(stName(studentId))}'s sheet →</button></p>`;
    el.innerHTML = h;
    if (S.view !== 'review') showView('review');
  }

  function renderCommon(days) {
    if (days === undefined) days = parseInt(($('.filters .pill.active') || {}).dataset ? $('.filters .pill.active').dataset.days : '7', 10);
    const groups = commonMistakes(days).slice(0, 6);
    const topics = topicCounts(days).slice(0, 6);
    if (!groups.length) { $('#common').innerHTML = '<p class="muted">No notes in this period.</p>'; return; }
    const max = groups[0].count;
    const tmax = topics[0].count;
    $('#common').innerHTML = groups.map((g) => `<div class="bar-row"><span class="label">${esc(g.mistake)}</span><span class="count">${g.count}</span>
        <div class="bar"><span style="width:${Math.round((g.count / max) * 100)}%"></span></div>
        <span class="sub">${esc(g.topic)} · ${[...g.students].map(stName).map(esc).join(', ')}</span></div>`).join('')
      + `<h2 class="section-title">By topic</h2>` + topics.map((g) => `<div class="bar-row"><span class="label">${esc(g.topic)}</span><span class="count">${g.count}</span>
        <div class="bar"><span style="width:${Math.round((g.count / tmax) * 100)}%"></span></div><span class="sub">${g.students.size} student${g.students.size > 1 ? 's' : ''}</span></div>`).join('');
  }

  function renderStudents() {
    const q = NLU.normalize($('#studentSearch').value || '');
    const list = D.students.slice().sort((a, b) => (a.section || '').localeCompare(b.section || '') || a.roll - b.roll)
      .filter((s) => !q || s.name.toLowerCase().includes(q) || String(s.roll) === q);
    $('#studentList').innerHTML = list.length ? list.map((s) => {
      const notes = D.notes.filter((n) => n.studentId === s.id).sort((a, b) => b.date.localeCompare(a.date));
      const last = notes[0];
      return `<li><button data-open="${esc(s.id)}"><span class="nm">${esc(s.name)} <span class="muted">· roll ${esc(s.roll)}${s.section ? ' · ' + esc(s.section) : ''}</span></span><span class="count">${notes.length}</span>
        <span class="meta">${last ? `${esc(last.topic)}: ${esc(last.mistake)} <span class="sev ${sevCls(last.severity)}">${esc(last.severity)}</span>` : 'No notes yet'}</span></button></li>`;
    }).join('') : '<li class="muted">No students. Add your roster in ⚙ settings.</li>';
    if (S.openStudent) openSheet(S.openStudent, true);
  }

  function openSheet(id, silent) {
    const s = Store.student(id);
    if (!s) { S.openStudent = null; $('#sheet').hidden = true; $('#studentList').hidden = false; return; }
    S.openStudent = id;
    const notes = D.notes.filter((n) => n.studentId === id).sort((a, b) => b.date.localeCompare(a.date));
    $('#sheet').innerHTML = `<button class="link" data-close-sheet>← All students</button>
      <div class="sheet-head"><h2>${esc(s.name)} <span class="muted small">roll ${esc(s.roll)}${s.section ? ' · ' + esc(s.section) : ''}</span></h2>
      <button class="btn small ghost" data-csv-student="${esc(id)}">⬇ CSV</button></div>
      ${notesTable(notes, false, true)}
      <div class="row-actions"><button class="btn small danger" data-delstudent="${esc(id)}">Delete ${esc(s.name.split(' ')[0])} and all notes</button></div>`;
    $('#sheet').hidden = false; $('#studentList').hidden = true;
    if (!silent) { showView('students'); window.scrollTo(0, 0); }
  }

  function renderRoster() {
    const list = D.students.slice().sort((a, b) => (a.section || '').localeCompare(b.section || '') || a.roll - b.roll);
    $('#rosterTable').innerHTML = `<div class="table-wrap"><table><thead><tr><th>Roll</th><th>Name</th><th>Section</th><th>Nicknames</th><th></th></tr></thead><tbody>
      ${list.map((s) => `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td>${esc(s.section)}</td><td>${esc((s.nicknames || []).join(' / '))}</td><td><button class="del" data-delstudent="${esc(s.id)}" aria-label="Delete">🗑</button></td></tr>`).join('')}
      </tbody></table></div><p class="muted small">${list.length} students</p>`;
  }

  function showView(v) {
    S.view = v;
    ['record', 'review', 'students', 'settings'].forEach((x) => { $('#view-' + x).hidden = x !== v; });
    $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
    if (v === 'students') renderStudents();
    if (v === 'review') renderCommon();
    if (v === 'settings') renderRoster();
  }

  function setNet(online) {
    const b = $('#netBadge'); b.textContent = online ? 'Online' : 'Offline'; b.className = 'net ' + (online ? 'online' : 'offline');
    setMic(); renderQueue();
    if (online && D.pending.length) toast(`Back online. ${D.pending.length} pending note${D.pending.length > 1 ? 's' : ''} ready to process.`, 4000);
  }

  /* ---------------- export ---------------- */
  const COLS = ['Date', 'Subject', 'Topic', 'Mistake', 'Severity', 'Follow-up', 'Original voice note', 'English version'];
  const rowOf = (n) => [new Date(n.date).toLocaleDateString('en-IN'), n.subject, n.topic, n.mistake, n.severity, n.followUp, n.original, n.english];
  const csvCell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  const stamp = () => new Date().toISOString().slice(0, 10);

  function exportCsv(studentId) {
    const notes = D.notes.filter((n) => !studentId || n.studentId === studentId).sort((a, b) => a.date.localeCompare(b.date));
    const head = ['Student', 'Roll', 'Section', ...COLS];
    const lines = [head, ...notes.map((n) => { const s = Store.student(n.studentId) || {}; return [s.name, s.roll, s.section, ...rowOf(n)]; })].map((r) => r.map(csvCell).join(','));
    const nm = studentId ? `classlog-${(stName(studentId)).replace(/\s+/g, '-')}-${stamp()}.csv` : `classlog-all-notes-${stamp()}.csv`;
    download(nm, new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  }

  function exportXlsx() {
    if (!window.XLSX) return toast('Excel export is still loading, try again in a second.');
    const wb = XLSX.utils.book_new();
    const summary = [['Topic', 'Mistake', 'Times noted', 'Students']].concat(commonMistakes(0).map((g) => [g.topic, g.mistake, g.count, [...g.students].map(stName).join(', ')]));
    const ws0 = XLSX.utils.aoa_to_sheet(summary); ws0['!cols'] = [{ wch: 22 }, { wch: 40 }, { wch: 12 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(wb, ws0, 'Class summary');
    const all = [['Student', 'Roll', 'Section', ...COLS]].concat(D.notes.slice().sort((a, b) => a.date.localeCompare(b.date)).map((n) => { const s = Store.student(n.studentId) || {}; return [s.name, s.roll, s.section, ...rowOf(n)]; }));
    const ws1 = XLSX.utils.aoa_to_sheet(all); ws1['!cols'] = [{ wch: 18 }, { wch: 6 }, { wch: 8 }, { wch: 11 }, { wch: 10 }, { wch: 20 }, { wch: 36 }, { wch: 14 }, { wch: 24 }, { wch: 50 }, { wch: 50 }];
    XLSX.utils.book_append_sheet(wb, ws1, 'All notes');
    const used = new Set(['Class summary', 'All notes']);
    D.students.slice().sort((a, b) => a.roll - b.roll).forEach((s) => {
      const notes = D.notes.filter((n) => n.studentId === s.id).sort((a, b) => a.date.localeCompare(b.date));
      let nm = `${s.roll} ${s.name}`.replace(/[\\/?*[\]:]/g, '').slice(0, 31); let k = 2;
      while (used.has(nm)) nm = `${nm.slice(0, 28)} ${k++}`; used.add(nm);
      const ws = XLSX.utils.aoa_to_sheet([COLS, ...notes.map(rowOf)]);
      ws['!cols'] = [{ wch: 11 }, { wch: 10 }, { wch: 20 }, { wch: 36 }, { wch: 14 }, { wch: 24 }, { wch: 50 }, { wch: 50 }];
      XLSX.utils.book_append_sheet(wb, ws, nm);
    });
    XLSX.writeFile(wb, `classlog-${stamp()}.xlsx`);
  }

  /* ---------------- roster import ---------------- */
  function importLines(text) {
    let n = 0;
    text.split(/\r?\n/).forEach((line) => {
      const parts = line.split(/,|\t/).map((x) => x.trim());
      if (!parts[0] || /^name$/i.test(parts[0])) return;
      Store.addStudent({ name: parts[0], roll: parts[1], section: parts[2] || ctx().section || '', nicknames: (parts[3] || '').split('/') });
      n++;
    });
    renderRoster(); renderStudents(); toast(`Added ${n} student${n === 1 ? '' : 's'}.`);
  }

  /* ---------------- events ---------------- */
  let playing = null;
  async function play(id) {
    const blob = await AudioDB.get(id); if (!blob) return toast('Audio not available.');
    if (playing) { playing.pause(); }
    playing = new Audio(URL.createObjectURL(blob)); playing.play().catch(() => toast('Could not play audio.'));
  }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button, [data-open]'); if (!b) return;
    const ds = b.dataset;
    if (b.id === 'mic') { if (V.offlineRec || !navigator.onLine) return toggleOfflineRecording(); return V.active ? stopSession() : startSession('record'); }
    if (b.id === 'askMic') { return V.active ? stopSession() : startSession('review'); }
    if (ds.view) { showView(ds.view); return; }
    if (ds.say) { return handleUtterance(ds.say, 1, null, []); }
    if (ds.pick) { const p = S.pending; if (!p) return; const d = p.draft; if (!d.students.includes(ds.pick)) d.students.push(ds.pick); if (p.type === 'disambig') d.ambiguous.shift(); d.unknownName = null; return progress(d); }
    if (ds.ask) { return handleUtterance(ds.ask, 1, null, []); }
    if (ds.audio) return play(ds.audio);
    if (ds.open) { $('#sheet').hidden = true; return openSheet(ds.open); }
    if (b.hasAttribute('data-close-sheet')) { S.openStudent = null; $('#sheet').hidden = true; $('#studentList').hidden = false; return; }
    if (ds.csvStudent) return exportCsv(ds.csvStudent);
    if (ds.delnote) { if (confirm('Delete this note?')) { Store.deleteNote(ds.delnote); openSheet(S.openStudent, true); renderSession(); renderCommon(); } return; }
    if (ds.delstudent) { const s = Store.student(ds.delstudent); if (s && confirm(`Delete ${s.name} and all their notes? This cannot be undone.`)) { Store.deleteStudent(ds.delstudent); S.openStudent = null; renderRoster(); renderStudents(); renderSession(); renderCommon(); } return; }
    if (ds.process) return processPending(ds.process);
    if (ds.delpending) { const p = D.pending.find((x) => x.id === ds.delpending); D.pending = D.pending.filter((x) => x.id !== ds.delpending); Store.save(); if (p) AudioDB.del(p.audioId); renderQueue(); return; }
    if (ds.delunclear) { const u = D.unclear.find((x) => x.id === ds.delunclear); D.unclear = D.unclear.filter((x) => x.id !== ds.delunclear); Store.save(); if (u && u.audioId) AudioDB.del(u.audioId); renderQueue(); return; }
    if (b.classList.contains('pill')) { $$('.filters .pill').forEach((x) => x.classList.toggle('active', x === b)); renderCommon(parseInt(ds.days, 10)); }
  });

  $('#typeForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#typeInput').value.trim(); if (!v) return; $('#typeInput').value = ''; V.mode = 'record'; handleUtterance(v, 1, null, []); });
  $('#askForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#askInput').value.trim(); if (!v) return; $('#askInput').value = ''; const cmd = NLU.parseCommand(v); answerQuery(v, cmd.type === 'query' ? cmd : { type: 'query', kind: 'auto', days: cmd.days || null }); });
  $('#ctxChip').addEventListener('click', () => { showView('record'); reply('Say your class and subject, like "Class 8B, maths". Or type it below.'); });
  $('#settingsBtn').addEventListener('click', () => showView('settings'));
  $('#backFromSettings').addEventListener('click', () => showView('record'));
  $('#studentSearch').addEventListener('input', () => { S.openStudent = null; $('#sheet').hidden = true; $('#studentList').hidden = false; renderStudents(); });
  $('#exportXlsx').addEventListener('click', exportXlsx);
  $('#exportCsv').addEventListener('click', () => exportCsv());
  $('#addStudentForm').addEventListener('submit', (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    const s = Store.addStudent({ name: f.get('name'), roll: f.get('roll'), section: f.get('section') || ctx().section || '', nicknames: String(f.get('nicknames') || '').split('/') });
    if (s) { e.target.reset(); renderRoster(); renderStudents(); toast(`Added ${s.name}.`); }
  });
  $('#bulkImport').addEventListener('click', () => { importLines($('#bulkText').value); $('#bulkText').value = ''; });
  $('#bulkFile').addEventListener('change', async (e) => { const file = e.target.files[0]; if (file) importLines(await file.text()); e.target.value = ''; });
  $('#langSelect').addEventListener('change', (e) => { D.settings.lang = e.target.value; Store.save(); toast('Speech language saved.'); });
  $('#ttsToggle').addEventListener('change', (e) => { D.settings.tts = e.target.checked; Store.save(); });
  $('#audioToggle').addEventListener('change', (e) => { D.settings.keepAudio = e.target.checked; Store.save(); });
  $('#loadSample').addEventListener('click', async () => { if (!confirm('Replace everything with the sample class (10 students, 3 notes)?')) return; await Store.reset(); location.reload(); });
  $('#wipeAll').addEventListener('click', async () => { if (!confirm('Delete ALL students, notes and audio from this device? This cannot be undone.')) return; await Store.wipe(); location.reload(); });
  window.addEventListener('online', () => setNet(true));
  window.addEventListener('offline', () => setNet(false));

  /* ---------------- init ---------------- */
  $('#langSelect').value = D.settings.lang; $('#ttsToggle').checked = !!D.settings.tts; $('#audioToggle').checked = !!D.settings.keepAudio;
  renderCtx(); renderSession(); renderQueue(); setNet(navigator.onLine); setMic();
  if (ctx().section) reply(`${ctxLabel()}. Tap the mic and speak a note.`);
  if (!SR) reply('Voice input needs Chrome or Edge. You can still type notes below to try it.', { warn: true });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

  // exposed for automated tests
  window.ClassLog = { handleUtterance: (txt, conf = 1) => handleUtterance(txt, conf, null, []), state: S, data: D };
})();
