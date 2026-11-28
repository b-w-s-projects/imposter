const test = require('node:test');
const assert = require('node:assert');
const L = require('../logic.js');
const { CATEGORIES } = require('../words.js');

const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'];
const ALL = Object.keys(CATEGORIES);

test('word bank: every category has words, no duplicates within a category', () => {
  for (const [name, c] of Object.entries(CATEGORIES)) {
    assert.ok(c.words.length >= 15, `${name} has enough words`);
    assert.strictEqual(new Set(c.words).size, c.words.length, `${name} has no duplicates`);
  }
});

test('randInt stays in range and covers every value', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) { const x = L.randInt(7); assert.ok(x >= 0 && x < 7); seen.add(x); }
  assert.strictEqual(seen.size, 7);
});

test('imposter choice is fair across players (chi-square sanity check)', () => {
  const n = 5, trials = 25000, counts = Array(n).fill(0);
  for (let i = 0; i < trials; i++) counts[L.sample(n, 1)[0]]++;
  const exp = trials / n;
  const chi = counts.reduce((a, c) => a + (c - exp) ** 2 / exp, 0);
  assert.ok(chi < 18.47, `chi-square ${chi.toFixed(2)} below p=0.001 cutoff (df=4)`);
});

test('sample returns distinct indices', () => {
  for (let i = 0; i < 500; i++) {
    const s = L.sample(6, 3);
    assert.strictEqual(new Set(s).size, 3);
    s.forEach((x) => assert.ok(x >= 0 && x < 6));
  }
});

test('setup validation', () => {
  assert.match(L.validateSetup(['A', 'B', ''], ALL, 1), /at least 3/);
  assert.match(L.validateSetup(['A', 'b', 'a '], ALL, 1), /different name/);
  assert.match(L.validateSetup(NAMES, [], 1), /category/);
  assert.match(L.validateSetup(NAMES, ALL, 3), /Too many/);
  assert.strictEqual(L.validateSetup(NAMES, ALL, 2), '');
  assert.strictEqual(L.maxImposters(3), 1);
  assert.strictEqual(L.maxImposters(5), 2);
  assert.strictEqual(L.maxImposters(7), 3);
});

test('deal: crew see the word; imposters get no word, category or partner names', () => {
  const s = L.newSession(NAMES, ['Food'], 2);
  const r = L.deal(s, CATEGORIES);
  assert.strictEqual(r.imposters.length, 2);
  assert.ok(CATEGORIES.Food.words.includes(r.word));
  for (const p of NAMES) {
    const card = L.cardFor(s, p);
    if (r.imposters.includes(p)) assert.deepStrictEqual(card, { imposter: true });
    else assert.deepStrictEqual(card, { imposter: false, category: 'Food', word: r.word });
  }
});

test('first clue-giver is random across all players, imposters included', () => {
  const firsts = new Set(); let imposterFirst = 0;
  for (let i = 0; i < 400; i++) {
    const s = L.newSession(NAMES, ALL, 1);
    const r = L.deal(s, CATEGORIES);
    firsts.add(r.starter);
    if (r.imposters.includes(r.starter)) imposterFirst++;
  }
  assert.strictEqual(firsts.size, NAMES.length);
  assert.ok(imposterFirst > 0, 'an imposter sometimes goes first');
});

test('words do not repeat within a session until the pool runs out', () => {
  const s = L.newSession(NAMES, ['Holidays'], 1);
  const total = CATEGORIES.Holidays.words.length;
  const seen = new Set();
  for (let i = 0; i < total; i++) seen.add(L.deal(s, CATEGORIES).word);
  assert.strictEqual(seen.size, total);
  L.deal(s, CATEGORIES); // pool resets instead of failing
  assert.strictEqual(s.used.length, 1);
});

function rigged(s, imposters) { L.deal(s, CATEGORIES); s.round.imposters = imposters; return s.round; }

test('speaking order is a full shuffle each round, not just a random first speaker', () => {
  const orders = new Set(), seconds = {};
  for (let k = 0; k < 2000; k++) {
    const s = L.newSession(NAMES, ALL, 1);
    const r = L.deal(s, CATEGORIES);
    assert.deepStrictEqual([...r.order].sort(), [...NAMES].sort());
    assert.strictEqual(r.starter, r.order[0]);
    orders.add(r.order.join());
    if (r.order[0] === 'Ann') seconds[r.order[1]] = 1;
  }
  assert.ok(orders.size > 100, 'many different orders');
  assert.deepStrictEqual(Object.keys(seconds).sort(), ['Bob', 'Cat', 'Dan', 'Eve'], 'anyone can follow anyone');
});

test('wrong vote: crewmate sits out, next lap keeps the same shuffled order', () => {
  for (let k = 0; k < 100; k++) {
    const s = L.newSession(NAMES, ALL, 1);
    rigged(s, ['Cat']);
    s.round.order = ['Dan', 'Ann', 'Eve', 'Bob', 'Cat']; s.round.starter = 'Dan';
    assert.strictEqual(L.voteOut(s, 'Bob'), 'crew-out');
    assert.strictEqual(s.round.lap, 2);
    assert.deepStrictEqual(L.active(s), ['Dan', 'Ann', 'Eve', 'Cat']);
    assert.strictEqual(s.round.starter, 'Dan');
    assert.strictEqual(s.rounds, 0, 'round still going');
    assert.strictEqual(s.scores.Bob.votedOut, 1);
    assert.throws(() => L.voteOut(s, 'Bob'), 'cannot vote out someone already out');
  }
});

test('if the first speaker is voted out, the next one in the order starts', () => {
  const s = L.newSession(NAMES, ALL, 1);
  rigged(s, ['Ann']);
  s.round.order = ['Eve', 'Cat', 'Ann', 'Dan', 'Bob']; s.round.starter = 'Eve';
  L.voteOut(s, 'Eve');
  assert.strictEqual(s.round.starter, 'Cat');
  assert.deepStrictEqual(L.active(s), ['Cat', 'Ann', 'Dan', 'Bob']);
});

test('imposter wins once only one crewmate is left; +2 plus 1 per crewmate voted out', () => {
  const s = L.newSession(NAMES, ALL, 1);
  rigged(s, ['Cat']);
  assert.strictEqual(L.voteOut(s, 'Ann'), 'crew-out');
  assert.strictEqual(L.voteOut(s, 'Bob'), 'crew-out');
  assert.strictEqual(L.voteOut(s, 'Dan'), 'imposter-wins'); // Cat + Eve left
  assert.strictEqual(s.round.result, 'imposter-hidden');
  assert.strictEqual(s.scores.Cat.points, 2 + 3);
  assert.strictEqual(s.scores.Cat.imposterWins, 1);
  assert.strictEqual(s.scores.Eve.points, 0);
  assert.strictEqual(s.rounds, 1);
  assert.strictEqual(s.imposterWins, 1);
});

test('three players: one wrong vote hands the imposter the win', () => {
  const s = L.newSession(['Ann', 'Bob', 'Cat'], ALL, 1);
  rigged(s, ['Ann']);
  assert.strictEqual(L.voteOut(s, 'Bob'), 'imposter-wins');
  assert.strictEqual(s.scores.Ann.points, 3);
});

test('imposter caught and misses the word: every crewmate +1, including those voted out', () => {
  const s = L.newSession(NAMES, ALL, 1);
  rigged(s, ['Cat']);
  L.voteOut(s, 'Bob');
  assert.strictEqual(L.voteOut(s, 'Cat'), 'caught');
  assert.strictEqual(s.rounds, 0, 'not scored until the guess');
  L.guess(s, false);
  assert.strictEqual(s.round.result, 'crew');
  for (const p of NAMES) assert.strictEqual(s.scores[p].points, p === 'Cat' ? 0 : 1);
  assert.strictEqual(s.scores.Cat.imposter, 1);
  assert.strictEqual(s.crewWins, 1);
});

test('imposter caught but guesses the word: imposter wins, keeps the voted-out bonus', () => {
  const s = L.newSession(NAMES, ALL, 1);
  rigged(s, ['Ann']);
  L.voteOut(s, 'Eve');
  L.voteOut(s, 'Ann');
  L.guess(s, true);
  assert.strictEqual(s.round.result, 'imposter-guessed');
  assert.strictEqual(s.scores.Ann.points, 3);
  assert.strictEqual(s.scores.Bob.points, 0);
});

test('first try catch: imposter guess fails, crew +1', () => {
  const s = L.newSession(NAMES, ALL, 1);
  rigged(s, ['Dan']);
  assert.strictEqual(L.voteOut(s, 'Dan'), 'caught');
  L.guess(s, false);
  assert.strictEqual(s.scores.Ann.points, 1);
  assert.strictEqual(s.scores.Dan.points, 0);
});

test('two imposters: round continues after the first is caught, both must be caught', () => {
  const s = L.newSession(['A', 'B', 'C', 'D', 'E', 'F', 'G'], ALL, 2);
  rigged(s, ['A', 'D']);
  assert.strictEqual(L.voteOut(s, 'A'), 'imposter-out');
  assert.ok(!L.active(s).includes('A'));
  assert.ok(L.active(s).includes(s.round.starter));
  assert.strictEqual(L.voteOut(s, 'B'), 'crew-out');
  assert.strictEqual(L.voteOut(s, 'D'), 'caught');
  L.guess(s, false);
  for (const p of ['B', 'C', 'E', 'F', 'G']) assert.strictEqual(s.scores[p].points, 1);
});

test('two imposters win when they equal the crew left', () => {
  const s = L.newSession(['A', 'B', 'C', 'D', 'E'], ALL, 2);
  rigged(s, ['A', 'B']);
  assert.strictEqual(L.voteOut(s, 'C'), 'imposter-wins'); // A, B vs D, E
  assert.strictEqual(s.scores.A.points, 3);
  assert.strictEqual(s.scores.B.points, 3);
});

test('standings sort by points, ties keep seating order', () => {
  const s = L.newSession(NAMES, ALL, 1);
  rigged(s, ['Eve']); L.voteOut(s, 'Ann'); L.voteOut(s, 'Bob'); L.voteOut(s, 'Cat');
  assert.deepStrictEqual(L.standings(s).map((p) => p.name), ['Eve', 'Ann', 'Bob', 'Cat', 'Dan']);
});

test('isValid accepts a real session and rejects junk', () => {
  assert.ok(L.isValid(L.newSession(NAMES, ALL, 1)));
  for (const v of [null, {}, { players: ['a'] }, 'x']) assert.ok(!L.isValid(v));
});

// ---------- narrator mode ----------

test('narrator setup: needs 4 people, no categories required, imposter cap uses players minus narrator', () => {
  assert.match(L.validateSetup(['A', 'B', 'C'], [], 1, true), /at least 4/);
  assert.strictEqual(L.validateSetup(['A', 'B', 'C', 'D'], [], 1, true), '');
  assert.match(L.validateSetup(['A', 'B', 'C', 'D', 'E'], [], 2, true), /Too many/); // 4 playing -> max 1
  assert.strictEqual(L.validateSetup(['A', 'B', 'C', 'D', 'E', 'F'], [], 2, true), ''); // 5 playing -> max 2
  assert.ok(L.isValid(L.newSession(NAMES, [], 1, true)));
});

test('narrator round: uses the typed word, narrator sits out of cards, imposters and first clue', () => {
  for (let i = 0; i < 200; i++) {
    const s = L.newSession(NAMES, [], 1, true);
    s.narratorIndex = 2; // Cat narrates
    const r = L.deal(s, CATEGORIES, undefined, { word: '  Hot   air balloon ', category: ' Things ' });
    assert.strictEqual(r.narrator, 'Cat');
    assert.strictEqual(r.word, 'Hot air balloon');
    assert.strictEqual(r.category, 'Things');
    assert.deepStrictEqual(r.players, ['Ann', 'Bob', 'Dan', 'Eve']);
    assert.ok(!r.imposters.includes('Cat'));
    assert.notStrictEqual(r.starter, 'Cat');
  }
});

test('narrator round requires a word; category is optional', () => {
  const s = L.newSession(NAMES, [], 1, true);
  assert.throws(() => L.deal(s, CATEGORIES, undefined, { word: '   ' }));
  const r = L.deal(s, CATEGORIES, undefined, { word: 'Tacos' });
  assert.strictEqual(r.category, '');
});

test('narrator scores nothing on a crew win and is counted as having narrated', () => {
  const s = L.newSession(NAMES, [], 1, true);
  s.narratorIndex = 0; // Ann narrates
  L.deal(s, CATEGORIES, undefined, { word: 'Tacos' });
  s.round.imposters = ['Eve'];
  L.voteOut(s, 'Bob');
  assert.ok(!L.active(s).includes('Ann'), 'narrator is never in play');
  L.voteOut(s, 'Eve');
  L.guess(s, false);
  assert.strictEqual(s.scores.Ann.points, 0);
  assert.strictEqual(s.scores.Ann.narrated, 1);
  for (const p of ['Bob', 'Cat', 'Dan']) assert.strictEqual(s.scores[p].points, 1);
  assert.strictEqual(s.scores.Eve.points, 0);
});

test('currentNarrator rotates around the table', () => {
  const s = L.newSession(NAMES, [], 1, true);
  const seen = [];
  for (let i = 0; i < 6; i++) { seen.push(L.currentNarrator(s)); s.narratorIndex = (s.narratorIndex + 1) % s.players.length; }
  assert.deepStrictEqual(seen, ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Ann']);
  assert.strictEqual(L.currentNarrator(L.newSession(NAMES, ALL, 1)), null);
});
