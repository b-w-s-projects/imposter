/* Pure game + session logic. No DOM — shared by app.js and the tests.
 * All randomness goes through randInt(), which uses crypto.getRandomValues with rejection
 * sampling so every player is equally likely to be the imposter. */
(function (root) {
  const MIN_PLAYERS = 3;
  const MAX_PLAYERS = 12;
  const POINTS_CREW = 1;      // each crewmate when every imposter is caught and the word is safe
  const POINTS_IMPOSTER = 2;  // each imposter when they survive the vote or guess the word

  const cryptoObj = (typeof globalThis !== 'undefined' && globalThis.crypto) || require('crypto').webcrypto;

  /** Uniform integer in [0, n). */
  function randInt(n) {
    if (!Number.isInteger(n) || n < 1) throw new RangeError('n must be a positive integer');
    const limit = Math.floor(0x100000000 / n) * n; // reject the biased tail
    const buf = new Uint32Array(1);
    let x;
    do { cryptoObj.getRandomValues(buf); x = buf[0]; } while (x >= limit);
    return x % n;
  }

  /** k distinct indices from [0, n), uniformly (partial Fisher–Yates). */
  function sample(n, k, rand = randInt) {
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < k; i++) {
      const j = i + rand(n - i);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, k);
  }

  function maxImposters(playerCount) {
    // Imposters must stay a clear minority.
    return Math.max(1, Math.floor((playerCount - 1) / 2));
  }

  function cleanName(name) {
    return String(name || '').trim().replace(/\s+/g, ' ').slice(0, 16);
  }

  /** Validate setup. Returns an error string, or '' if ok. */
  function validateSetup(names, categories, imposters) {
    const list = names.map(cleanName).filter(Boolean);
    if (list.length < MIN_PLAYERS) return `Add at least ${MIN_PLAYERS} players`;
    if (list.length > MAX_PLAYERS) return `At most ${MAX_PLAYERS} players`;
    const lower = list.map((n) => n.toLowerCase());
    if (new Set(lower).size !== lower.length) return 'Each player needs a different name';
    if (!categories.length) return 'Pick at least one category';
    if (imposters < 1 || imposters > maxImposters(list.length)) return 'Too many imposters for this group';
    return '';
  }

  function newSession(names, categories, imposters) {
    const players = names.map(cleanName).filter(Boolean);
    return {
      players,
      categories: categories.slice(),
      imposters,
      scores: Object.fromEntries(players.map((p) => [p, { points: 0, imposter: 0, imposterWins: 0 }])),
      rounds: 0,
      crewWins: 0,
      imposterWins: 0,
      used: [],                                      // "Category|Word" already dealt this session
      round: null,
    };
  }

  /** Pick a word not yet used this session (resets the pool once everything has been used). */
  function pickWord(s, bank, rand = randInt) {
    let pool = [];
    for (const c of s.categories) for (const w of bank[c].words) pool.push([c, w]);
    let fresh = pool.filter(([c, w]) => !s.used.includes(c + '|' + w));
    if (!fresh.length) { s.used = []; fresh = pool; }
    const [category, word] = fresh[rand(fresh.length)];
    s.used.push(category + '|' + word);
    return { category, word };
  }

  /** Deal a new round: word, imposters, a random first clue-giver.
   *  Anyone can go first, imposters included: it makes for funny rounds. */
  function deal(s, bank, rand = randInt) {
    const { category, word } = pickWord(s, bank, rand);
    const imposters = sample(s.players.length, s.imposters, rand).map((i) => s.players[i]);
    s.round = {
      category, word, imposters,
      revealIndex: 0,                 // whose turn it is to look at the phone
      starter: s.players[rand(s.players.length)],
      votes: null, caught: null, guessed: null, result: null,
    };
    return s.round;
  }

  /** What a given player sees on the reveal card. Imposters get nothing: no word, no category,
   *  and not who the other imposters are. */
  function cardFor(s, player) {
    const r = s.round;
    if (r.imposters.includes(player)) return { imposter: true };
    return { imposter: false, category: r.category, word: r.word };
  }

  /** Record the group's vote (array of player names, one per imposter). Returns true if every imposter was caught. */
  function vote(s, accused) {
    const r = s.round;
    r.votes = accused.slice();
    r.caught = r.imposters.every((p) => accused.includes(p));
    if (!r.caught) finish(s, 'imposter-hidden');
    return r.caught;
  }

  /** After a successful vote, the imposters get one guess at the word. */
  function guess(s, correct) {
    s.round.guessed = !!correct;
    finish(s, correct ? 'imposter-guessed' : 'crew');
  }

  function finish(s, result) {
    const r = s.round;
    r.result = result;
    s.rounds += 1;
    for (const p of r.imposters) s.scores[p].imposter += 1;
    if (result === 'crew') {
      s.crewWins += 1;
      for (const p of s.players) if (!r.imposters.includes(p)) s.scores[p].points += POINTS_CREW;
    } else {
      s.imposterWins += 1;
      for (const p of r.imposters) { s.scores[p].points += POINTS_IMPOSTER; s.scores[p].imposterWins += 1; }
    }
  }

  /** Players sorted by points (desc), ties keep entry order. */
  function standings(s) {
    return s.players.map((p, i) => ({ name: p, i, ...s.scores[p] }))
      .sort((a, b) => b.points - a.points || a.i - b.i);
  }

  function isValid(s) {
    try {
      return Array.isArray(s.players) && s.players.length >= MIN_PLAYERS &&
        Array.isArray(s.categories) && s.categories.length > 0 &&
        s.players.every((p) => s.scores[p]) && Number.isInteger(s.rounds) && Array.isArray(s.used);
    } catch (_) { return false; }
  }

  const api = {
    MIN_PLAYERS, MAX_PLAYERS, POINTS_CREW, POINTS_IMPOSTER,
    randInt, sample, maxImposters, cleanName, validateSetup,
    newSession, pickWord, deal, cardFor, vote, guess, standings, isValid,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IMP = api;
})(this);
