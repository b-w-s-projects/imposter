/* Pure game + session logic. No DOM — shared by app.js and the tests.
 * All randomness goes through randInt(), which uses crypto.getRandomValues with rejection
 * sampling so every player is equally likely to be the imposter. */
(function (root) {
  const MIN_PLAYERS = 3;
  const MAX_PLAYERS = 12;
  const POINTS_CREW = 1;      // each crewmate when every imposter is caught and the word is safe
  const POINTS_IMPOSTER = 2;  // each imposter when they outlast the crew or guess the word
  const POINTS_PER_OUT = 1;   // imposter bonus for each crewmate the group wrongly voted out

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

  /** Players who actually play a round: everyone, minus the narrator when narrator mode is on. */
  function playingCount(total, narrator) { return total - (narrator ? 1 : 0); }

  /** Validate setup. Returns an error string, or '' if ok. */
  function validateSetup(names, categories, imposters, narrator = false) {
    const list = names.map(cleanName).filter(Boolean);
    const min = MIN_PLAYERS + (narrator ? 1 : 0);
    if (list.length < min) return narrator ? `Narrator mode needs at least ${min} people` : `Add at least ${min} players`;
    if (list.length > MAX_PLAYERS) return `At most ${MAX_PLAYERS} players`;
    const lower = list.map((n) => n.toLowerCase());
    if (new Set(lower).size !== lower.length) return 'Each player needs a different name';
    if (!narrator && !categories.length) return 'Pick at least one category';
    if (imposters < 1 || imposters > maxImposters(playingCount(list.length, narrator))) return 'Too many imposters for this group';
    return '';
  }

  function newSession(names, categories, imposters, narrator = false) {
    const players = names.map(cleanName).filter(Boolean);
    return {
      players,
      categories: categories.slice(),
      imposters,
      narrator: !!narrator,                          // one person picks the word each round and sits out
      narratorIndex: 0,                              // rotates one seat each round
      scores: Object.fromEntries(players.map((p) => [p, { points: 0, imposter: 0, imposterWins: 0, narrated: 0, votedOut: 0 }])),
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

  /** Who narrates the current round (narrator mode only). */
  function currentNarrator(s) {
    return s.narrator ? s.players[((s.narratorIndex || 0) % s.players.length + s.players.length) % s.players.length] : null;
  }

  /** Deal a new round: word, imposters, and a fully shuffled speaking order.
   *  Anyone can go first, imposters included: it makes for funny rounds.
   *  In narrator mode pass { word, category } typed by the narrator; the narrator sits the round out. */
  function deal(s, bank, rand = randInt, custom = null) {
    const narrator = currentNarrator(s);
    let category, word;
    if (s.narrator) {
      word = String((custom && custom.word) || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      category = String((custom && custom.category) || '').trim().replace(/\s+/g, ' ').slice(0, 30);
      if (!word) throw new Error('narrator must provide a word');
    } else {
      ({ category, word } = pickWord(s, bank, rand));
    }
    const players = s.players.filter((p) => p !== narrator);
    const imposters = sample(players.length, s.imposters, rand).map((i) => players[i]);
    s.round = {
      category, word, imposters, players, narrator,
      revealIndex: 0,                 // whose turn it is to look at the phone
      order: sample(players.length, players.length, rand).map((i) => players[i]), // speaking order, shuffled each round
      starter: null,                  // set below: first in the order
      firstStarter: null,
      lap: 1,                         // clue lap; a new lap starts after each vote that doesn't end the round
      out: [],                        // crewmates voted out (sit out the rest of the round)
      caught: [],                     // imposters voted out so far
      lastOut: null, guessed: null, result: null,
    };
    s.round.starter = s.round.firstStarter = s.round.order[0];
    return s.round;
  }

  /** What a given player sees on the reveal card. Imposters get nothing: no word, no category,
   *  and not who the other imposters are. */
  function cardFor(s, player) {
    const r = s.round;
    if (r.imposters.includes(player)) return { imposter: true };
    return { imposter: false, category: r.category, word: r.word };
  }

  /** Players still in the round (not voted out, not caught), in this round's speaking order. */
  function active(s) {
    const r = s.round;
    return (r.order || r.players).filter((p) => !(r.out || []).includes(p) && !(r.caught || []).includes(p));
  }

  /** The group votes one player out. Returns what happened:
   *  'crew-out'      a crewmate is out; another clue lap starts
   *  'imposter-out'  an imposter is out but more remain; another clue lap starts
   *  'caught'        every imposter is out; they get one guess at the word
   *  'imposter-wins' only as many crew as imposters remain, so the imposters win
   *  Every new lap keeps the first lap's shuffled order, skipping whoever is out. */
  function voteOut(s, name) {
    const r = s.round;
    r.out = r.out || []; r.caught = r.caught || [];
    if (!active(s).includes(name)) throw new Error('not an active player');
    r.lastOut = name;
    let outcome;
    if (r.imposters.includes(name)) {
      r.caught.push(name);
      outcome = r.caught.length === r.imposters.length ? 'caught' : 'imposter-out';
    } else {
      r.out.push(name);
      s.scores[name].votedOut = (s.scores[name].votedOut || 0) + 1;
      const left = active(s);
      const crewLeft = left.filter((p) => !r.imposters.includes(p)).length;
      outcome = crewLeft <= left.length - crewLeft ? 'imposter-wins' : 'crew-out';
    }
    if (outcome === 'imposter-wins') finish(s, 'imposter-hidden');
    else if (outcome !== 'caught') {
      r.lap += 1;
      if (r.order) r.starter = active(s)[0];
      else { // rounds saved before the shuffled order existed: go around the seating from the first speaker
        const left = active(s), at = r.players.indexOf(r.firstStarter || r.starter);
        for (let k = 0; k < r.players.length; k++) {
          const p = r.players[(at + k) % r.players.length];
          if (left.includes(p)) { r.starter = p; break; }
        }
      }
    }
    return outcome;
  }

  /** Points each imposter earns when the imposters win this round. */
  function imposterPrize(r) { return POINTS_IMPOSTER + POINTS_PER_OUT * (r.out || []).length; }

  /** After a successful vote, the imposters get one guess at the word. */
  function guess(s, correct) {
    s.round.guessed = !!correct;
    finish(s, correct ? 'imposter-guessed' : 'crew');
  }

  function finish(s, result) {
    const r = s.round;
    r.result = result;
    const players = r.players || s.players;
    s.rounds += 1;
    if (r.narrator) s.scores[r.narrator].narrated = (s.scores[r.narrator].narrated || 0) + 1;
    for (const p of r.imposters) s.scores[p].imposter += 1;
    if (result === 'crew') {
      s.crewWins += 1;
      for (const p of players) if (!r.imposters.includes(p)) s.scores[p].points += POINTS_CREW;
    } else {
      s.imposterWins += 1;
      const prize = imposterPrize(r);
      for (const p of r.imposters) { s.scores[p].points += prize; s.scores[p].imposterWins += 1; }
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
        Array.isArray(s.categories) && (s.narrator || s.categories.length > 0) &&
        s.players.every((p) => s.scores[p]) && Number.isInteger(s.rounds) && Array.isArray(s.used);
    } catch (_) { return false; }
  }

  const api = {
    MIN_PLAYERS, MAX_PLAYERS, POINTS_CREW, POINTS_IMPOSTER, POINTS_PER_OUT,
    randInt, sample, maxImposters, playingCount, cleanName, validateSetup,
    newSession, pickWord, currentNarrator, deal, cardFor, active, voteOut, imposterPrize, guess, standings, isValid,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IMP = api;
})(this);
