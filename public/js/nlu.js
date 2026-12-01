/*
 * ClassLog NLU — runs fully on-device, no API keys.
 * Turns a teacher's spoken note (English / Hindi / Hinglish, Latin or Devanagari)
 * into: students, topic, subject, mistake, severity, follow-up, clean English.
 * Works in the browser (window.NLU) and in Node (module.exports) for tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NLU = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- Devanagari -> Latin ---------------- */
  const VOWELS = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri', 'ऑ': 'o', 'ऍ': 'e' };
  const MATRAS = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॅ': 'e', 'ॉ': 'o' };
  const CONS = {
    'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
    'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
    'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
    'ष': 'sh', 'स': 's', 'ह': 'h', 'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'फ़': 'f', 'ड़': 'r', 'ढ़': 'rh', 'य़': 'y'
  };
  const NUKTA = { 'क': 'q', 'ख': 'kh', 'ग': 'g', 'ज': 'z', 'फ': 'f', 'ड': 'r', 'ढ': 'rh' };
  const DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };
  const isDeva = (c) => c >= 'ऀ' && c <= 'ॿ';

  function transliterate(str) {
    if (!/[ऀ-ॿ]/.test(str)) return str;
    let out = '';
    const ch = Array.from(str.normalize('NFC'));
    for (let i = 0; i < ch.length; i++) {
      const c = ch[i];
      if (CONS[c]) {
        let base = CONS[c];
        let j = i + 1;
        if (ch[j] === '़') { base = NUKTA[c] || base; j++; }
        const nx = ch[j];
        if (nx && MATRAS[nx]) { out += base + MATRAS[nx]; i = j; }
        else if (nx === '्') { out += base; i = j; }
        else {
          // schwa deletion at end of word
          const wordEnd = !nx || !isDeva(nx) || nx === '।';
          out += wordEnd ? base : base + 'a';
          i = j - 1;
        }
      } else if (VOWELS[c]) out += VOWELS[c];
      else if (MATRAS[c]) out += MATRAS[c];
      else if (c === 'ं' || c === 'ँ') out += 'n';
      else if (c === 'ः') out += 'h';
      else if (c === '।' || c === '॥') out += '.';
      else if (DIGITS[c]) out += DIGITS[c];
      else if (c === '़' || c === '्') continue;
      else out += c;
    }
    return out;
  }

  /* ---------------- text helpers ---------------- */
  const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, ek: 1, do: 2, teen: 3, char: 4, paanch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10 };

  function normalize(text) {
    return transliterate(String(text || ''))
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/[“”"]/g, ' ')
      .replace(/([,.;!?])/g, ' $1 ')
      .replace(/[^a-z0-9',.;!?/\- ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  const words = (s) => normalize(s).replace(/[,.;!?]/g, ' ').split(' ').filter(Boolean);
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const titleCase = (s) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());

  function phonetic(word) {
    let w = String(word).toLowerCase().replace(/[^a-z]/g, '');
    if (!w) return '';
    w = w
      .replace(/ction/g, 'ksan').replace(/[st]ion/g, 'san').replace(/ph/g, 'f').replace(/bh/g, 'b').replace(/kh/g, 'k').replace(/gh/g, 'g')
      .replace(/th/g, 't').replace(/dh/g, 'd').replace(/sh/g, 's').replace(/chh/g, 'c').replace(/ch/g, 'c')
      .replace(/jh/g, 'j').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 'j')
      .replace(/w/g, 'v').replace(/v/g, 'b')
      .replace(/ai/g, 'a').replace(/au/g, 'o').replace(/ee|ie|ea|ey$|y$/g, 'i').replace(/oo|ou/g, 'u').replace(/aa/g, 'a')
      .replace(/(.)h/g, '$1')
      .replace(/(.)\1+/g, '$1');
    if (w.length > 3) w = w.replace(/e$/, '');
    return w;
  }

  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }
  const sim = (a, b) => (!a || !b ? 0 : 1 - lev(a, b) / Math.max(a.length, b.length));
  function soundSim(a, b) {
    const pa = phonetic(a), pb = phonetic(b);
    if (!pa || !pb) return 0;
    if (pa === pb) return 1;
    return Math.max(sim(pa, pb), sim(a, b) - 0.05);
  }

  /* ---------------- vocabulary ---------------- */
  const SUBJECTS = [
    { name: 'Maths', keys: ['maths', 'math', 'mathematics', 'ganit', 'mats'] },
    { name: 'Science', keys: ['science', 'vigyan', 'physics', 'chemistry', 'biology'] },
    { name: 'English', keys: ['english', 'angrezi'] },
    { name: 'Hindi', keys: ['hindi'] },
    { name: 'Social Science', keys: ['social science', 'social studies', 'social', 'sst', 'history', 'geography', 'civics'] },
    { name: 'Computer', keys: ['computer', 'computers', 'computer science'] },
  ];

  const T = (topic, subject, keys) => ({ topic, subject, keys });
  const TOPICS = [
    T('Fractions', 'Maths', ['fraction', 'fractions', 'denominator', 'denominators', 'numerator', 'numerators', 'bhinn', 'bhinna', 'improper fraction', 'mixed fraction', 'mixed number']),
    T('Decimals', 'Maths', ['decimal', 'decimals', 'decimal point', 'dashamlav']),
    T('Area and perimeter', 'Maths', ['area', 'perimeter', 'kshetrafal', 'parimap']),
    T('Mensuration', 'Maths', ['volume', 'surface area', 'cylinder', 'cuboid', 'mensuration']),
    T('Algebra', 'Maths', ['algebra', 'variable', 'variables', 'algebraic expression', 'like terms', 'bijganit']),
    T('Linear equations', 'Maths', ['equation', 'equations', 'linear equation', 'linear equations', 'samikaran', 'solve for x', 'transposing', 'transpose']),
    T('Integers', 'Maths', ['integer', 'integers', 'negative number', 'negative numbers', 'number line', 'minus sign', 'negative sign']),
    T('Percentage', 'Maths', ['percent', 'percentage', 'percentages', 'pratishat']),
    T('Ratio and proportion', 'Maths', ['ratio', 'ratios', 'proportion', 'anupat']),
    T('Profit and loss', 'Maths', ['profit', 'loss', 'discount', 'cost price', 'selling price', 'labh', 'hani']),
    T('Interest', 'Maths', ['simple interest', 'compound interest', 'byaj']),
    T('Exponents and powers', 'Maths', ['exponent', 'exponents', 'power', 'powers', 'indices']),
    T('Squares and roots', 'Maths', ['square root', 'square roots', 'squares', 'cube root', 'cube roots', 'varg', 'vargmool']),
    T('LCM and HCF', 'Maths', ['lcm', 'hcf', 'gcd', 'factor', 'factors', 'multiples', 'prime factorisation', 'prime factorization', 'prime numbers']),
    T('Angles and lines', 'Maths', ['angle', 'angles', 'protractor', 'parallel lines', 'kon']),
    T('Triangles', 'Maths', ['triangle', 'triangles', 'pythagoras', 'tribhuj', 'congruence']),
    T('Circles', 'Maths', ['circle', 'circles', 'radius', 'diameter', 'circumference', 'vritt']),
    T('Data handling', 'Maths', ['bar graph', 'pie chart', 'mean median', 'median', 'average', 'data handling', 'histogram']),
    T('Multiplication', 'Maths', ['multiplication', 'multiply', 'multiplying', 'times table', 'times tables', 'tables', 'guna', 'pahada', 'pahade']),
    T('Division', 'Maths', ['division', 'divide', 'dividing', 'long division', 'remainder', 'bhag', 'quotient']),
    T('Addition and subtraction', 'Maths', ['carry over', 'carrying', 'borrowing', 'subtraction', 'subtract', 'addition', 'ghatana', 'jodna']),
    T('Word problems', 'Maths', ['word problem', 'word problems', 'story sums', 'sawal samajhna']),
    T('Polynomials', 'Maths', ['polynomial', 'polynomials', 'factorisation', 'factorization', 'quadratic', 'quadratics']),
    T('Coordinate geometry', 'Maths', ['coordinate', 'coordinates', 'x axis', 'y axis', 'plotting points']),
    T('Trigonometry', 'Maths', ['trigonometry', 'sine', 'cosine', 'tangent', 'sin theta', 'cos theta']),
    T('Photosynthesis', 'Science', ['photosynthesis', 'chlorophyll', 'prakash sanshleshan']),
    T('Cells', 'Science', ['cell', 'cells', 'nucleus', 'mitochondria', 'cell wall', 'cell membrane']),
    T('Force and motion', 'Science', ['force', 'motion', 'speed', 'velocity', 'acceleration', 'newton', 'friction']),
    T('Electricity', 'Science', ['electricity', 'circuit', 'circuits', 'current', 'voltage', 'resistance', 'ohm']),
    T('Light', 'Science', ['light', 'reflection', 'refraction', 'mirror', 'lens', 'prakash']),
    T('Acids and bases', 'Science', ['acid', 'acids', 'acids and bases', 'litmus', 'ph scale']),
    T('Chemical reactions', 'Science', ['chemical equation', 'chemical equations', 'balancing', 'chemical reaction', 'chemical reactions']),
    T('Atoms and molecules', 'Science', ['atom', 'atoms', 'molecule', 'molecules', 'valency', 'atomic number']),
    T('Magnetism', 'Science', ['magnet', 'magnets', 'magnetic']),
    T('Sound', 'Science', ['sound', 'frequency', 'pitch', 'amplitude']),
    T('Human body', 'Science', ['digestion', 'respiration', 'heart', 'blood', 'digestive system', 'nervous system']),
    T('Units and measurement', 'Science', ['units', 'si unit', 'si units', 'measurement']),
    T('Diagrams and labelling', 'Science', ['diagram', 'diagrams', 'labelling', 'labeling']),
    T('Tenses', 'English', ['tense', 'tenses', 'past tense', 'present tense', 'future tense', 'past participle']),
    T('Spelling', 'English', ['spelling', 'spellings', 'spell', 'misspells', 'misspelled', 'misspelt']),
    T('Articles', 'English', ['article', 'articles']),
    T('Subject-verb agreement', 'English', ['subject verb agreement', 'subject-verb agreement', 'singular plural', 'singular and plural']),
    T('Punctuation', 'English', ['punctuation', 'full stop', 'full stops', 'comma', 'commas', 'capital letter', 'capital letters', 'apostrophe']),
    T('Reading comprehension', 'English', ['comprehension', 'reading', 'read aloud', 'unseen passage', 'reading fluency']),
    T('Writing', 'English', ['essay', 'essays', 'letter writing', 'paragraph', 'composition', 'story writing']),
    T('Pronunciation', 'English', ['pronunciation', 'pronounce', 'pronounces', 'speaking']),
    T('Vocabulary', 'English', ['vocabulary', 'meanings', 'synonyms', 'antonyms', 'word meanings']),
    T('Prepositions', 'English', ['preposition', 'prepositions']),
    T('Active and passive voice', 'English', ['passive voice', 'active voice', 'active passive']),
    T('Direct and indirect speech', 'English', ['indirect speech', 'direct speech', 'reported speech', 'narration']),
    T('Matra', 'Hindi', ['matra', 'matras', 'maatra', 'maatraen']),
    T('Hindi grammar', 'Hindi', ['vyakaran', 'sangya', 'sarvanam', 'kriya', 'visheshan', 'ling', 'vachan']),
    T('Map work', 'Social Science', ['map', 'maps', 'map work', 'latitude', 'longitude', 'naksha']),
    T('Dates and events', 'Social Science', ['history dates', 'timeline']),
    T('Constitution', 'Social Science', ['constitution', 'fundamental rights', 'parliament']),
    T('Handwriting', '', ['handwriting', 'likhawat', 'writing neatly', 'neatness']),
    T('Attention in class', '', ['attention', 'distracted', 'dhyan', 'focus', 'concentration', 'not listening']),
    T('Homework', '', ['homework', 'grihkarya', 'home work']),
  ];

  const SPECIFIC_EN = ['forgot', 'forgets', 'forget', 'forgetting', 'mixed', 'mixes', 'mixing', 'confused', 'confuses', 'confusing', 'wrote', 'writes', 'uses', 'used', 'reverses', 'reversed', 'skips', 'skipped', 'skip', 'misread', 'misreads', 'misspells', 'misspelled', 'misspelt', "can't", 'cant', 'cannot', "couldn't", 'couldnt', "doesn't", 'doesnt', "didn't", 'didnt', 'unable', 'ignores', 'ignored', 'missed', 'misses', 'adds', 'added', 'subtracts', 'subtracted', 'multiplies', 'multiplied', 'divides', 'divided', 'puts', 'placed', 'places', 'gets', 'got', 'made', 'makes', 'keeps', 'kept', 'copied', 'copies', 'guessed', 'guesses', 'swapped', 'swaps', 'swap', 'dropped', 'drops', 'loses', 'lost', 'messes', 'messed', 'interchanges', 'interchanged', 'calculates', 'calculated', 'applied', 'applies', 'leaves', 'left', 'reads', 'spells', 'pronounced', 'counts', 'counted', 'wrong', 'incorrect', 'incorrectly', 'mistake', 'mistakes', 'error', 'errors', 'careless'];
  const SPECIFIC_SPLIT = new Set(SPECIFIC_EN.filter((w) => !['wrong', 'incorrect', 'incorrectly', 'mistake', 'mistakes', 'error', 'errors', 'careless', 'left', 'lost'].includes(w)));
  const SPECIFIC_HI = /\b(bhool|bhul|bhoolta|bhulta|bhoolti|galat|galati|galti|galtiyan|ulta|ulte|samajh nahi|samjh nahi|samajh nahin|yaad nahi|yaad nahin|confuse|mix kar|chhod deta|chhod deti|chod deta|chod deti|nahi kar pata|nahi kar paata|nahi kar pati|nahi likh|nahi padh|nahin kar|gadbad)\b/;
  const SPECIFIC_RX = new RegExp('\\b(' + SPECIFIC_EN.join('|') + '|does not|did not|do not|is not able|was not able|not able|never)\\b');
  const GENERIC_RX = /\b(struggled|struggles|struggle|struggling|difficulty|difficulties|trouble|problem|problems|issue|issues|weak|poor|confusion|dikkat|dikkath|pareshani|takleef|kamzor|kamjor|samasya|slow|unclear|not clear|doubt|doubts|needs help|need help)\b/;
  const FU_START = new Set(['needs', 'need', 'should', 'must', 'requires', 'require', 'give', 'assign', 'call', 'inform', 'meet', 'seat', 'recommend', 'suggest', 'plan', 'revise', 'reteach', 're-teach', 'remedial', 'send']);
  const FU_HI_RX = /((?:extra |aur |zyada |more |thodi |thoda )?(?:practice|revision|worksheet|worksheets|homework|abhyas|dobara)[a-z ]*?(?:chahiye|karwani hai|karwana hai|karwani|karwana|karwao|karao|dena hai|deni hai|do|ki zarurat hai|zaroori hai))\b/;

  const SEVERITY = {
    serious: /\b(serious|seriously|very weak|bahut kamzor|completely|totally|bilkul|kuch nahi|nothing|at all|fails|failed|failing|major|urgent|always|every time|again and again|baar baar|repeatedly|hamesha|zero|very poor|very bad|very low|far behind)\b/,
    minor: /\b(minor|small|silly|careless|slight|slightly|thoda|thodi|once|sometimes|kabhi kabhi|little|bit|occasionally|chhoti)\b/,
  };

  const STOP = new Set(('a an the and or but so to of in on at for with by from up down is are was were be been am has have had do does did not no yes it its this that these those he she him her his they them their we our you your i me my class section subject today yesterday week month both also very more less much many some all any each every one two three four five six seven eight nine ten again still just only even then than when what which who whom whose why how where there here can could would should will shall may might must need needs needed said says say tell told ask asked about after before during while if else maybe quite really too extra practice help struggled struggles struggle trouble problem problems issue issues mistake mistakes error errors wrong right correct incorrect sir madam miss teacher student students child children boy girl kids kid ' +
    'ko ne ka ki ke mein me main hai hain tha thi the ho hota hoti aur ya par lekin bhi to toh se tak wala wali wale woh wo vo ye yeh isko usko unko inko iska uska unka inka kya kaun kab kaise kyun bahut thoda thodi zyada kam bilkul nahi nahin na haan han ji accha acha theek thik sahi galat dikkat pareshani problem kamzor jata jati jaata jaati gaya gayi raha rahi rahe karta karti karte kar diya diye chahiye zarurat baar phir dobara abhi aaj kal hafte hafta mahine sab dono').split(' '));

  const NAME_FOLLOW = new Set(['ko', 'ne', 'ka', 'ki', 'ke', 'is', 'was', 'has', 'had', 'did', 'does', 'keeps', 'kept', 'always', 'also', 'still', 'needs', 'need', 'and', 'aur', 'both', 'dono', 'often', 'usually', 'again', 'struggled', 'struggles', 'mein', 'me']);

  const KNOWN = new Set([...STOP]);
  SPECIFIC_EN.forEach((w) => KNOWN.add(w));
  TOPICS.forEach((t) => t.keys.forEach((k) => k.split(' ').forEach((w) => KNOWN.add(w))));
  SUBJECTS.forEach((s) => s.keys.forEach((k) => k.split(' ').forEach((w) => KNOWN.add(w))));
  ('adding subtracting finding find common denominator answer answers question questions sum sums steps step method formula sign signs place value value values number numbers digit digits table tables line lines unit units word words sentence sentences page book notebook copy board exam test marks homework classwork reading writing speaking listening work working solve solved solving explain explained understand understood concept concepts basic basics carry borrow bracket brackets order point points grade grades fast quickly slowly properly carefully attention seat front parents parent call note notes save done change undo delete topic severity follow up followup okay ok hello hi please thanks thank class').split(' ').forEach((w) => KNOWN.add(w));

  /* ---------------- roster matching ---------------- */
  function studentKeys(s) {
    const parts = s.name.toLowerCase().split(/\s+/).filter(Boolean);
    const first = parts[0] || '';
    const last = parts.length > 1 ? parts[parts.length - 1] : '';
    const nicks = (s.nicknames || []).map((n) => normalize(n)).filter(Boolean);
    return { first, last, full: parts.join(' '), singles: [first, ...nicks.filter((n) => !n.includes(' '))], multi: nicks.filter((n) => n.includes(' ')) };
  }

  /**
   * Find students mentioned in text.
   * Returns { matches: [{studentId, start, end, score}], ambiguous: [{token, options:[ids]}], used:Set<int> }
   */
  function findStudents(text, roster) {
    const toks = words(text);
    const used = new Set();
    const matches = [];
    const ambiguous = [];
    if (!roster || !roster.length) return { matches, ambiguous, used, toks };
    const keyed = roster.map((s) => ({ s, k: studentKeys(s) }));

    for (let i = 0; i < toks.length; i++) {
      if (used.has(i)) continue;
      const tok = toks[i];
      const next = toks[i + 1] || '';
      if (tok.length < 3 && !keyed.some(({ k }) => k.singles.includes(tok))) continue;
      if (/^\d/.test(tok)) continue;

      // bigram (first + last, or multi-word nickname)
      let bigramHits = [];
      if (next) {
        const bg = tok + ' ' + next;
        for (const { s, k } of keyed) {
          const cands = [k.full, ...k.multi].filter((x) => x.includes(' '));
          let best = 0;
          for (const c of cands) {
            if (c === bg) best = Math.max(best, 1.05);
            else {
              const [a, b] = c.split(' ');
              const sc = (soundSim(tok, a) + soundSim(next, b)) / 2;
              if (sc >= 0.82) best = Math.max(best, sc);
            }
          }
          if (best) bigramHits.push({ id: s.id, score: best, raw: best > 1 });
        }
      }
      if (bigramHits.length) {
        bigramHits.sort((a, b) => b.score - a.score);
        const top = bigramHits[0];
        const close = bigramHits.filter((h) => h.score >= top.score - 0.04);
        if (top.raw || close.length === 1) {
          matches.push({ studentId: top.id, start: i, end: i + 1, score: top.score });
          used.add(i); used.add(i + 1); i++;
          continue;
        }
      }

      const isStop = STOP.has(tok);
      const hits = [];
      for (const { s, k } of keyed) {
        let best = 0, raw = false;
        for (const c of k.singles) {
          if (!c) continue;
          if (c === tok) { best = 1.1; raw = true; break; }
          if (isStop || KNOWN.has(tok)) continue;
          best = Math.max(best, soundSim(tok, c));
        }
        if (best >= 0.75) hits.push({ id: s.id, score: best, raw });
      }
      if (!hits.length) continue;
      hits.sort((a, b) => b.score - a.score);
      const raws = hits.filter((h) => h.raw);
      if (raws.length === 1) {
        matches.push({ studentId: raws[0].id, start: i, end: i, score: 1 });
        used.add(i);
        continue;
      }
      if (raws.length > 1) {
        // same first name: last name may follow
        const byLast = raws.filter((h) => { const k = studentKeys(roster.find((s) => s.id === h.id)); return k.last && soundSim(next, k.last) >= 0.8; });
        if (byLast.length === 1) { matches.push({ studentId: byLast[0].id, start: i, end: i + 1, score: 1 }); used.add(i); used.add(i + 1); i++; continue; }
        ambiguous.push({ token: tok, options: raws.map((h) => h.id), start: i });
        used.add(i);
        continue;
      }
      const close = hits.filter((h) => h.score >= hits[0].score - 0.25);
      if (close.length > 1) {
        ambiguous.push({ token: tok, options: close.slice(0, 3).map((h) => h.id), start: i });
      } else {
        matches.push({ studentId: hits[0].id, start: i, end: i, score: hits[0].score });
      }
      used.add(i);
    }
    // de-duplicate (same student twice)
    const seen = new Set();
    const uniq = matches.filter((m) => (seen.has(m.studentId) ? false : seen.add(m.studentId)));
    return { matches: uniq, ambiguous, used, toks };
  }

  function findUnknownName(toks, used) {
    for (let i = 0; i < toks.length; i++) {
      if (used.has(i)) continue;
      const t = toks[i];
      if (t.length < 3 || !/^[a-z]+$/.test(t) || KNOWN.has(t)) continue;
      if (TOPICS.some((tp) => tp.keys.some((k) => soundSim(k, t) >= 0.85))) continue;
      const nx = toks[i + 1] || '';
      const pv = toks[i - 1] || '';
      const followsName = NAME_FOLLOW.has(nx) || SPECIFIC_SPLIT.has(nx) || GENERIC_RX.test(nx) || FU_START.has(nx);
      const joined = (pv === 'and' || pv === 'aur') && used.has(i - 2);
      if ((i === 0 && followsName) || joined || ((pv === 'and' || pv === 'aur') && i <= 3 && followsName)) return titleCase(t);
    }
    return null;
  }

  /* ---------------- topic & subject ---------------- */
  function findSubject(norm) {
    for (const s of SUBJECTS) for (const k of s.keys) if (new RegExp('\\b' + k + '\\b').test(norm)) return s.name;
    return null;
  }

  function findTopic(norm, subjectHint) {
    let best = null;
    for (const t of TOPICS) {
      for (const k of t.keys) {
        const idx = norm.search(new RegExp('\\b' + k.replace(/[-/]/g, '.') + '\\b'));
        if (idx >= 0) {
          const score = k.length + (subjectHint && t.subject === subjectHint ? 10 : 0);
          if (!best || score > best.score) best = { topic: t.topic, subject: t.subject, score, idx };
        }
      }
    }
    if (best) return best;
    // fuzzy single words (handles "fraikshan" from Devanagari, accent slips)
    const toks = norm.split(' ').filter((w) => w.length >= 5);
    for (const t of TOPICS) {
      for (const k of t.keys) {
        if (k.includes(' ') || k.length < 5) continue;
        for (const w of toks) {
          if (STOP.has(w)) continue;
          const sc = soundSim(w, k);
          if (sc >= 0.8 && (!best || sc > best.score)) best = { topic: t.topic, subject: t.subject, score: sc, fuzzyWord: w };
        }
      }
    }
    return best;
  }

  /* ---------------- Hinglish -> English ---------------- */
  const PHRASES = [
    [/^(.+?) ko (?:(.+?) (?:mein|me|main|men) )?(?:bahut |thodi |thoda |kaafi |kafi |bohot )?(?:dikkat|dikkath|pareshani|problem|takleef|samasya|confusion) (?:hai|hoti hai|thi|ho rahi hai|aati hai|aa rahi hai)$/, (m, a, b) => (b ? `${a} has difficulty with ${b}` : `${a} has difficulty`)],
    [/^(.+?) (?:mein|me|main|men) (?:bahut |thodi |thoda |kaafi |kafi |bohot )?(?:dikkat|dikkath|pareshani|problem|takleef|samasya|confusion) (?:hai|hoti hai|thi|ho rahi hai|aati hai|aa rahi hai)$/, (m, a) => `difficulty with ${a}`],
    [/^(.+?) (?:bhool|bhul) (?:ja(?:a)?ta|ja(?:a)?ti|gaya|gayi|gaye|jaate|jate)(?: hai| hain| tha| thi)?$/, (m, a) => `forgets ${a}`],
    [/^(.+?) (?:bhoolta|bhulta|bhoolti|bhulti)(?: hai| tha| thi)?$/, (m, a) => `forgets ${a}`],
    [/^(.+?) (?:samajh|samjh|samaj) (?:nahi|nahin|nai) (?:aata|aati|aaya|aayi|ata|ati|aya|pata|paata|pati|paya)(?: hai| tha| thi)?$/, (m, a) => `does not understand ${a}`],
    [/^(.+?) (?:yaad|yad) (?:nahi|nahin) (?:rehta|rehti|rakhta|rakhti|hai|hota)(?: hai)?$/, (m, a) => `does not remember ${a}`],
    [/^(.+?) (?:galat|wrong) (?:karta|karti|karte|likhta|likhti|likhte|kiya|likha|kar deta|kar deti|leta|leti)(?: hai| hain| tha| thi)?$/, (m, a) => `gets ${a} wrong`],
    [/^(.+?) (?:mein|me|main|men) (?:galti|galtiyan|galati|mistake|mistakes) (?:karta|karti|karte|kiya|ki|kar raha|kar rahi)(?: hai| hain| tha| thi)?$/, (m, a) => `makes mistakes in ${a}`],
    [/^(.+?) (?:mix|confuse|gadbad) (?:kar deta|kar deti|ho jata|ho jati|ho jaata|ho jaati|karta|karti|kar diya|ho gaya|ho gayi)(?: hai| tha| thi)?$/, (m, a) => `mixes up ${a}`],
    [/^(.+?) (?:ulta|ulte) (?:likhta|likhti|likhte|likha|padhta|padhti)(?: hai| tha| thi)?$/, (m, a) => `writes ${a} reversed`],
    [/^(.+?) (?:chhod|chod) (?:deta|deti|dete|diya|diye)(?: hai| tha| thi)?$/, (m, a) => `skips ${a}`],
    [/^(.+?) (?:nahi|nahin) (?:kar|likh|padh|bol|bana|nikal) (?:pata|paata|pati|paati|paya|payi|sakta|sakti)(?: hai| tha| thi)?$/, (m, a) => {
      const v = (m.match(/(kar|likh|padh|bol|bana|nikal) (?:pata|paata|pati|paati|paya|payi|sakta|sakti)/) || [])[1];
      const map = { kar: 'do', likh: 'write', padh: 'read', bol: 'say', bana: 'make', nikal: 'find' };
      return `cannot ${map[v] || 'do'} ${a}`;
    }],
  ];
  const GLOSS = {
    mein: 'in', me: 'in', men: 'in', main: 'in', aur: 'and', ya: 'or', lekin: 'but', par: 'but', bhi: 'also', bahut: 'very', thoda: 'a little', thodi: 'a little',
    kamzor: 'weak', kamjor: 'weak', sawal: 'questions', sawaal: 'questions', jawab: 'answers', chinh: 'sign', nishan: 'sign', bhinn: 'fractions', bhinna: 'fractions',
    dashamlav: 'decimals', ghatana: 'subtraction', jodna: 'addition', guna: 'multiplication', bhag: 'division', pahada: 'tables', pahade: 'tables',
    nahi: 'not', nahin: 'not', kabhi: 'sometimes', hamesha: 'always', dobara: 'again', phir: 'again', abhi: 'still', kaafi: 'quite', kafi: 'quite',
    padhai: 'studies', likhna: 'writing', padhna: 'reading', ghar: 'home', kaam: 'work', dikkat: 'difficulty', pareshani: 'difficulty', takleef: 'difficulty',
    chahiye: 'needed', zarurat: 'need', baar: 'times', galat: 'wrong', sahi: 'correct', galti: 'mistake', galtiyan: 'mistakes', ulta: 'reversed', jaldi: 'quickly',
    dhyan: 'attention', yaad: 'remember', samajh: 'understand', likhawat: 'handwriting', abhyas: 'practice', grihkarya: 'homework', kshetrafal: 'area', parimap: 'perimeter',
    karwani: '', karwana: '', karwao: '', karao: '', dena: 'give', deni: 'give', isko: '', usko: '', unko: '', inko: '', iska: 'their', uska: 'their', unka: 'their',
    hai: '', hain: '', tha: '', thi: '', ho: '', ko: '', ne: '', ka: 'of', ki: 'of', ke: 'of', se: 'from', woh: 'they', wo: 'they', vo: 'they', ye: 'this', yeh: 'this',
    dono: 'both', sab: 'all', ek: 'one', do: 'two', jata: '', jati: '', jaata: '', jaati: '', gaya: '', gayi: '', karta: '', karti: '', raha: '', rahi: '', bilkul: 'completely',
  };
  const HINDI_MARKERS = new Set(['hai', 'hain', 'ko', 'ne', 'mein', 'nahi', 'nahin', 'aur', 'tha', 'thi', 'ka', 'ki', 'ke', 'kya', 'kaun', 'haan', 'bahut', 'dikkat', 'chahiye', 'bhool', 'samajh', 'galat', 'galti', 'isko', 'usko', 'batao', 'dikhao', 'theek', 'karta', 'karti', 'jata', 'jati', 'wala', 'wali']);

  function detectLang(text) {
    if (/[ऀ-ॿ]/.test(text)) return 'hi';
    const w = words(text);
    if (!w.length) return 'en';
    const h = w.filter((x) => HINDI_MARKERS.has(x)).length;
    return h >= 2 || h / w.length > 0.2 ? 'hi' : 'en';
  }

  function toEnglish(text) {
    let t = normalize(text).replace(/\s+([,.;!?])/g, '$1').trim();
    const pieces = t.split(/([,.;!?])/);
    const out = pieces.map((p) => {
      let s = p.trim();
      if (!s || /^[,.;!?]$/.test(s)) return p;
      s = s.replace(/\b(practice|revision|worksheet|worksheets|homework) (?:ki )?(?:zarurat|zaroorat) hai\b/g, 'needs $1');
      s = s.replace(/\b(extra |more |zyada |aur )?(practice|revision|worksheets?|homework|abhyas) (?:chahiye|karwani hai|karwana hai|karwani|karwana|karwao|karao|deni hai|dena hai)\b/g, (m, a, b) => `needs ${(a && a.trim() !== 'aur' ? (a.trim() === 'zyada' ? 'more ' : a) : a && a.trim() === 'aur' ? 'more ' : '')}${b === 'abhyas' ? 'practice' : b}`);
      s = s.replace(/\bbaar baar\b/g, 'repeatedly').replace(/\bkabhi kabhi\b/g, 'sometimes').replace(/\bbilkul nahi(n)?\b/g, 'not at all').replace(/\btheek se nahi(n)?\b/g, 'not properly').replace(/\bdhyan nahi(n)? (deta|deti|dete)( hai)?\b/g, 'does not pay attention').replace(/\bconfuse (ho jata|ho jati|ho jaata|ho jaati|hota|hoti) hai\b/g, 'gets confused');
      for (const [rx, fn] of PHRASES) {
        if (rx.test(s)) { s = s.replace(rx, fn); break; }
      }
      s = s.split(' ').map((w) => (Object.prototype.hasOwnProperty.call(GLOSS, w) ? GLOSS[w] : w)).filter((w) => w !== '').join(' ');
      return ' ' + s;
    });
    return cap(out.join('').replace(/\s+([,.;!?])/g, '$1').replace(/\s+/g, ' ').trim());
  }

  /* ---------------- span extraction ---------------- */
  const LEAD_JUNK = /^(?:,|and|aur|also|both|dono|he|she|they|wo|woh|vo|ne|ko|ki|ka|ke|has|have|had|is|was|that|which|who|but|lekin|then|so|usually|isko|usko|unko|ye|yeh|today|aaj|in class|class mein)\s+/;
  function stripLead(s) { let prev; do { prev = s; s = s.replace(LEAD_JUNK, ''); } while (s !== prev); return s; }
  function stripTrail(s) { return s.replace(/\s+(and|aur|but|he|she|they|also|so|lekin|,)$/g, '').replace(/\s+(and|aur|but|he|she|they|also|so|lekin)$/g, ''); }

  function extractSpans(norm, nameIdx) {
    // remove name tokens
    const tokens = norm.split(' ');
    let wi = -1;
    const kept = tokens.map((t) => {
      if (/^[,.;!?]$/.test(t)) return t;
      wi++;
      return nameIdx.has(wi) ? '' : t;
    }).filter((t) => t !== '');
    const text = kept.join(' ');
    const segs = text.split(/\s*[,.;!?]\s*/).map((s) => s.trim()).filter(Boolean);
    const pieces = [];
    for (const seg of segs) {
      const toks = seg.split(' ');
      // follow-up split
      let j = toks.findIndex((t, k) => k > 0 && FU_START.has(t) && !(t === 'needs' || t === 'need') ? true : k > 0 && (t === 'needs' || t === 'need') && toks[k + 1] !== 'help');
      let main = toks, fu = null;
      if (j > 0) { main = toks.slice(0, j); fu = toks.slice(j); }
      else if (FU_START.has(toks[0]) && !(toks[1] === 'help')) { main = []; fu = toks; }
      let mainStr = main.join(' ');
      const hm = mainStr.match(FU_HI_RX);
      if (hm && !fu) { fu = hm[1].split(' '); mainStr = mainStr.replace(hm[1], '').trim(); }
      if (mainStr) {
        const mt = mainStr.split(' ');
        const k = mt.findIndex((t, idx) => idx > 0 && (SPECIFIC_SPLIT.has(t) || (['does', 'did', 'do', 'never'].includes(t) && (t === 'never' || mt[idx + 1] === 'not'))));
        if (k > 0) { pieces.push({ kind: 'other', text: mt.slice(0, k).join(' ') }); pieces.push({ kind: 'main', text: mt.slice(k).join(' ') }); }
        else pieces.push({ kind: 'main', text: mainStr });
      }
      if (fu) pieces.push({ kind: 'fu', text: fu.join(' ') });
    }
    for (const p of pieces) {
      if (p.kind === 'fu') continue;
      if (SPECIFIC_RX.test(p.text) || SPECIFIC_HI.test(p.text)) p.kind = 'specific';
      else if (GENERIC_RX.test(p.text)) p.kind = 'generic';
      else p.kind = 'other';
    }
    return pieces;
  }

  function cleanPhrase(s) {
    s = stripTrail(stripLead(s.trim()));
    return s;
  }

  function cleanFollowUp(s) {
    let e = toEnglish(cleanPhrase(s)).toLowerCase();
    e = e.replace(/^(he |she |they )?(needs|need|needed|requires|require|should|must)\s+(to\s+)?(get\s+|do\s+|have\s+)?/, '')
      .replace(/^(give|assign)\s+(him|her|them)\s+/, 'give ')
      .replace(/\s+(needed|is needed)$/, '')
      .trim();
    return cap(e);
  }

  /* ---------------- commands ---------------- */
  const YES = /^(yes|yeah|yep|yup|ya|yes please|save|save it|save that|save karo|save kar do|ok|okay|ok save|okay save|haan|han|ha|haa|haan ji|ji|ji haan|theek hai|thik hai|sahi hai|correct|confirm|confirmed|right|yes save|go ahead|kar do|perfect)$/;
  const NO = /^(no|nope|cancel|nahi|nahin|na|nah|discard|wrong|galat|galat hai|don't save|dont save|mat karo|rehne do)$/;
  const UNDO = /\b(undo|delete that|delete it|delete this|remove that|remove it|delete last|delete the last( one| note)?|scratch that|hatao|hata do|mita do|cancel that)\b/;
  const DONE = /^(done|i'm done|im done|i am done|finish|finished|that's all|thats all|that is all|bas|bas itna|ho gaya|ho gya|khatam|end|end session|stop|stop listening|all done)$/;
  const FIELD_ALIASES = { topic: 'topic', chapter: 'topic', student: 'student', name: 'student', mistake: 'mistake', problem: 'mistake', error: 'mistake', issue: 'mistake', severity: 'severity', level: 'severity', 'follow up': 'followUp', 'follow-up': 'followUp', followup: 'followUp', 'next step': 'followUp', action: 'followUp', subject: 'subject' };
  const FIELD_RX = '(topic|chapter|student|name|mistake|problem|error|issue|severity|level|follow up|follow-up|followup|next step|action|subject)';

  function parseSeverity(v) {
    const s = normalize(v);
    if (/(serious|high|major|urgent|severe|critical|red|bahut)/.test(s)) return 'Serious';
    if (/(minor|low|small|light|green|chhota|thoda)/.test(s)) return 'Minor';
    if (/(practice|medium|moderate|mid|needs|yellow|normal)/.test(s)) return 'Needs practice';
    return null;
  }

  function parseCommand(text) {
    const n = normalize(text).replace(/[,.;!?]/g, ' ').replace(/\s+/g, ' ').trim();
    const t = n.replace(/^(please|ok|okay|haan|yes|no|nahi|arre|umm|um|uh)\s+(?=\S)/, (m) => (/(yes|ok|okay|haan)/.test(m) && YES.test(n) ? m : ''));
    if (!n) return { type: 'empty' };
    if (DONE.test(n)) return { type: 'done' };
    if (YES.test(n)) return { type: 'yes' };
    if (NO.test(n)) return { type: 'no' };
    if (UNDO.test(n) && n.split(' ').length <= 6) return { type: 'undo' };
    let m = t.match(new RegExp('^(?:no\\s+)?(?:change|set|make|update|edit|correct|badlo|badal do)\\s+(?:the\\s+)?' + FIELD_RX + '\\s+(?:to|as|into|is|ko)?\\s*(.+)$'));
    if (!m) m = t.match(new RegExp('^(?:no\\s+)?(?:the\\s+)?' + FIELD_RX + '\\s+(?:should be|is|ko|to)\\s+(.+?)(?:\\s+(?:karo|kar do|badlo|change karo))?$'));
    if (!m) m = t.match(new RegExp('^' + FIELD_RX + '\\s+(.+?)\\s+(?:karo|kar do|badlo|change karo)$'));
    if (m) return { type: 'change', field: FIELD_ALIASES[m[1]], value: m[2].trim() };
    if (/^(add|add as new|add new|add new student|add him|add her|new|new student|naya|naya student|naya add karo|add karo)$/.test(n)) return { type: 'addNew' };
    if (/^(pick|pick from( the)? list|show( the)? list|list|choose|choose from( the)? list|list dikhao)$/.test(n)) return { type: 'pickList' };

    // class / subject context: "class 8b maths", "8 b science"
    const n2 = n.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, (w) => NUMBER_WORDS[w]);
    const cm = n2.match(/\b(?:class|klaas|kaksha|grade|std|standard)\s*(\d{1,2})\s*(?:th\s*)?-?\s*([a-h])?\b/) || n2.match(/^(\d{1,2})\s*-?\s*([a-h])\b/) || n2.match(/^(?:class\s*)?(\d{1,2})([a-h])\b/);
    const subj = findSubject(n);
    if (cm && n.split(' ').length <= 7) {
      return { type: 'context', section: cm[1] + (cm[2] ? cm[2].toUpperCase() : ''), subject: subj };
    }
    if (subj && n.split(' ').length <= 3 && /^(?:subject\s+)?(?:now\s+)?/.test(n) && !GENERIC_RX.test(n)) return { type: 'context', section: null, subject: subj };

    // queries
    const isQ = /^(what|which|who|whose|show|list|tell|give me|how many|how is|how's|kya|kaun|kin|kis|kiski|kiske|kiska|summary|class summary|most common)\b/.test(n) || /\?\s*$/.test(String(text)) || /\b(batao|bataiye|dikhao|dikhaiye)\b/.test(n);
    if (isQ) {
      let days = null;
      if (/\b(this week|is hafte|is week|last 7 days|past week|last week)\b/.test(n)) days = 7;
      else if (/\b(today|aaj)\b/.test(n)) days = 1;
      else if (/\b(this month|is mahine|last month|past month|30 days)\b/.test(n)) days = 30;
      if (/\b(most common|common mistakes|class summary|summary|overall|sabse zyada|top mistakes)\b/.test(n)) return { type: 'query', kind: 'summary', days };
      return { type: 'query', kind: 'auto', days };
    }
    return { type: 'note' };
  }

  /* ---------------- note extraction ---------------- */
  function parseNote(text, roster, ctx) {
    ctx = ctx || {};
    const norm = normalize(text);
    const { matches, ambiguous, used, toks } = findStudents(text, roster);
    const nameIdx = new Set(used);
    const subjMention = findSubject(norm);
    const topicHit = findTopic(norm, ctx.subject || subjMention);
    const subject = (topicHit && topicHit.subject) || subjMention || ctx.subject || '';

    const pieces = extractSpans(norm, nameIdx);
    const spec = pieces.filter((p) => p.kind === 'specific').map((p) => cleanPhrase(p.text)).filter(Boolean);
    const gen = pieces.filter((p) => p.kind === 'generic').map((p) => cleanPhrase(p.text)).filter(Boolean);
    const fus = pieces.filter((p) => p.kind === 'fu').map((p) => cleanFollowUp(p.text)).filter(Boolean);

    let mistakeRaw = spec.length ? spec.join(', ') : gen.length ? gen.join(', ') : '';
    let mistake = mistakeRaw ? toEnglish(mistakeRaw) : '';
    mistake = mistake.replace(/^(has|have|had)\s+/i, '');
    mistake = cap(mistake.replace(/\s+/g, ' ').trim());
    if (mistake && mistake.split(' ').length < 2 && !spec.length) mistake = '';

    let severity = 'Needs practice';
    if (SEVERITY.serious.test(norm)) severity = 'Serious';
    else if (SEVERITY.minor.test(norm)) severity = 'Minor';

    const unknownName = matches.length || ambiguous.length ? findUnknownName(toks, used) : findUnknownName(toks, used);

    if (topicHit && topicHit.fuzzyWord) {
      const rx = new RegExp('\\b' + topicHit.fuzzyWord + '\\b', 'gi');
      mistake = mistake.replace(rx, topicHit.topic.toLowerCase());
    }
    let english = buildEnglish(text, norm, nameIdx, matches, roster);
    if (topicHit && topicHit.fuzzyWord) english = english.replace(new RegExp('\\b' + topicHit.fuzzyWord + '\\b', 'gi'), topicHit.topic.toLowerCase());
    return {
      students: matches.map((m) => m.studentId),
      ambiguous,
      unknownName: unknownName && !matches.length && !ambiguous.length ? unknownName : (unknownName && (matches.length || ambiguous.length) ? unknownName : null),
      topic: topicHit ? topicHit.topic : '',
      subject,
      mistake,
      severity,
      followUp: fus.join('; '),
      original: String(text).trim(),
      english,
      lang: detectLang(text),
    };
  }

  function buildEnglish(text, norm, nameIdx, matches, roster) {
    if (detectLang(text) !== 'hi' || !matches.length) return toEnglish(text);
    let wi = -1;
    const rest = norm.split(' ').filter((t) => { if (/^[,.;!?]$/.test(t)) return true; wi++; return !nameIdx.has(wi); }).join(' ')
      .replace(/^(?:and |aur |dono |both |ko |ne )+/, '').replace(/^(?:ko|ne)\s+/, '');
    const names = matches.map((m) => (roster.find((s) => s.id === m.studentId) || {}).name).filter(Boolean).map((n) => n.split(' ')[0]);
    let e = toEnglish(rest);
    if (/^(has )?difficulty/i.test(e)) e = e.replace(/^(has )?difficulty/i, (names.length > 1 ? 'have' : 'has') + ' difficulty');
    else if (/^(forgets|does not|gets|makes|mixes|writes|skips|cannot|needs)\b/i.test(e)) e = e.charAt(0).toLowerCase() + e.slice(1);
    else return toEnglish(text);
    return names.join(' and ') + ' ' + e;
  }

  /** Short answer to "which student?" or a disambiguation question. */
  function resolveChoice(text, options, roster) {
    const n = normalize(text);
    const ord = [/\b(first|pehla|pehle|pahla|1st|one|number one|ek)\b/, /\b(second|doosra|dusra|dusre|2nd|two|number two|do)\b/, /\b(third|teesra|tisra|3rd|three)\b/];
    for (let i = 0; i < ord.length && i < options.length; i++) if (ord[i].test(n)) return options[i];
    const subset = roster.filter((s) => options.includes(s.id));
    const { matches } = findStudents(text, subset);
    if (matches.length) return matches[0].studentId;
    // try last names
    let best = null;
    for (const s of subset) {
      const k = studentKeys(s);
      for (const w of words(text)) {
        const sc = Math.max(soundSim(w, k.last || ''), soundSim(w, k.first));
        if (sc >= 0.75 && (!best || sc > best.sc)) best = { id: s.id, sc };
      }
    }
    return best ? best.id : null;
  }

  return { normalize, transliterate, phonetic, soundSim, findStudents, findTopic, findSubject, parseCommand, parseNote, parseSeverity, resolveChoice, toEnglish, detectLang, TOPICS, SUBJECTS };
});
