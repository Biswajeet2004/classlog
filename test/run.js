// Parser tests: node test/run.js
const assert = require('assert');
const NLU = require('../public/js/nlu.js');
const roster = [
  ['Ravi Kumar', 14, ['Ravi', 'Rabi']], ['Ravin Das', 15, ['Ravin']], ['Priya Sharma', 21, ['Priyu']], ['Aman Verma', 3, []],
  ['Sneha Patil', 27, []], ['Arjun Reddy', 5, []], ['Fatima Shaikh', 9, ['Fatu']], ['Rohan Mehta', 23, []], ['Ananya Iyer', 2, ['Anu']], ['Karthik Nair', 11, ['Karthi']],
].map(([name, roll, nicknames]) => ({ id: 'st-' + roll, name, roll, section: '8B', nicknames }));
const nm = (ids) => ids.map((id) => roster.find((s) => s.id === id).name);
const ctx = { section: '8B', subject: 'Maths' };
let pass = 0;
const test = (name, fn) => { fn(); pass++; console.log('ok -', name); };

test('class + subject command', () => assert.deepStrictEqual(NLU.parseCommand('Class 8B, maths'), { type: 'context', section: '8B', subject: 'Maths' }));
test('spec example note', () => {
  const r = NLU.parseNote('Ravi struggled with adding fractions, forgot common denominator, needs extra practice', roster, ctx);
  assert.deepStrictEqual(nm(r.students), ['Ravi Kumar']);
  assert.strictEqual(r.topic, 'Fractions'); assert.strictEqual(r.mistake, 'Forgot common denominator');
  assert.strictEqual(r.severity, 'Needs practice'); assert.strictEqual(r.followUp, 'Extra practice');
});
test('no punctuation (typical speech output)', () => {
  const r = NLU.parseNote('ravi struggled with adding fractions forgot common denominator needs extra practice', roster, ctx);
  assert.strictEqual(r.mistake, 'Forgot common denominator'); assert.strictEqual(r.followUp, 'Extra practice');
});
test('Hinglish note keeps original + English', () => {
  const r = NLU.parseNote('Ravi ko fractions mein dikkat hai, he forgets to find the common denominator', roster, ctx);
  assert.deepStrictEqual(nm(r.students), ['Ravi Kumar']); assert.strictEqual(r.topic, 'Fractions');
  assert.strictEqual(r.english, 'Ravi has difficulty with fractions, he forgets to find the common denominator');
});
test('Devanagari note', () => {
  const r = NLU.parseNote('रवि को फ्रैक्शन में दिक्कत है', roster, ctx);
  assert.deepStrictEqual(nm(r.students), ['Ravi Kumar']); assert.strictEqual(r.topic, 'Fractions');
});
test('two students -> two rows', () => {
  const r = NLU.parseNote('Priya and Aman both mixed up area and perimeter', roster, ctx);
  assert.deepStrictEqual(nm(r.students), ['Priya Sharma', 'Aman Verma']); assert.strictEqual(r.topic, 'Area and perimeter');
});
test('similar-sounding names ask', () => {
  const r = NLU.parseNote('Ravine forgot to carry over in subtraction', roster, ctx);
  assert.strictEqual(r.students.length, 0); assert.deepStrictEqual(nm(r.ambiguous[0].options).sort(), ['Ravi Kumar', 'Ravin Das']);
  assert.strictEqual(NLU.resolveChoice('Ravin Das', r.ambiguous[0].options, roster), 'st-15');
  assert.strictEqual(NLU.resolveChoice('the first one', ['st-14', 'st-15'], roster), 'st-14');
});
test('accent spelling matches by sound', () => {
  const r = NLU.parseNote('Karthi does not pay attention, call parents', roster, ctx);
  assert.deepStrictEqual(nm(r.students), ['Karthik Nair']); assert.strictEqual(r.followUp, 'Call parents');
});
test('unknown student', () => assert.strictEqual(NLU.parseNote('Kabir forgot the formula for area', roster, ctx).unknownName, 'Kabir'));
test('missing student', () => { const r = NLU.parseNote('forgot common denominator again', roster, ctx); assert.strictEqual(r.students.length, 0); assert.ok(!r.unknownName); });
test('missing mistake', () => assert.strictEqual(NLU.parseNote('Sneha', roster, ctx).mistake, ''));
test('severity serious from Hinglish', () => {
  const r = NLU.parseNote('Arjun ko integers mein bahut dikkat hai, minus sign baar baar galat karta hai, extra practice chahiye', roster, ctx);
  assert.strictEqual(r.severity, 'Serious'); assert.strictEqual(r.topic, 'Integers'); assert.strictEqual(r.followUp, 'Extra practice');
});
test('commands', () => {
  ['yes', 'save', 'haan', 'theek hai'].forEach((w) => assert.strictEqual(NLU.parseCommand(w).type, 'yes'));
  ['undo', 'delete that'].forEach((w) => assert.strictEqual(NLU.parseCommand(w).type, 'undo'));
  assert.strictEqual(NLU.parseCommand('done').type, 'done');
  assert.deepStrictEqual(NLU.parseCommand('change topic to decimals'), { type: 'change', field: 'topic', value: 'decimals' });
  assert.strictEqual(NLU.parseCommand('Who struggled with fractions this week?').days, 7);
  assert.strictEqual(NLU.parseCommand('What problems does Ravi have?').type, 'query');
});
console.log(`\n${pass} tests passed`);
