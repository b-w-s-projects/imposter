(function () {
  'use strict';
  const L = window.IMP;
  const BANK = window.WORDS.CATEGORIES;
  const SESSION_KEY = 'imp-session-v1';
  const SETUP_KEY = 'imp-setup-v1';
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- storage ----------
  function read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; } }
  function write(key, v) { try { v == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)); } catch (_) {} }

  let s = read(SESSION_KEY);
  if (!L.isValid(s)) s = null;
  const save = () => write(SESSION_KEY, s);

  // Setup form state survives resets so the same group can play again quickly.
  const saved = read(SETUP_KEY) || {};
  const form = {
    names: Array.isArray(saved.names) && saved.names.length ? saved.names : ['', '', ''],
    cats: Array.isArray(saved.cats) ? saved.cats.filter((c) => BANK[c]) : Object.keys(BANK),
    imposters: saved.imposters || 1,
    narrator: !!saved.narrator,
  };
  if (!form.cats.length) form.cats = Object.keys(BANK);
  const saveForm = () => write(SETUP_KEY, form);

  // ---------- screens ----------
  const SCREENS = ['setup', 'narrate', 'pass', 'cardScreen', 'clues', 'voteScreen', 'outScreen', 'guessScreen', 'result'];
  function show(id) {
    SCREENS.forEach((x) => ($(x).hidden = x !== id));
    // The menu is for mid-round; the card screen stays clean so nothing distracts from the secret.
    $('menuBtn').hidden = !['narrate', 'pass', 'clues', 'voteScreen', 'outScreen', 'guessScreen'].includes(id);
    window.scrollTo(0, 0);
  }

  function render() {
    if (!s) return renderSetup();
    const r = s.round;
    if (!r) return startRound();
    // Rounds saved by an older version have no elimination state yet.
    if (r.word) { if (!Array.isArray(r.out)) r.out = []; if (!Array.isArray(r.caught)) r.caught = []; r.lap = r.lap || 1; }
    // Never resume onto a secret card after a reload: drop back to the pass screen.
    const phase = r.phase === 'card' ? 'pass' : r.phase;
    ({ narrate: renderNarrate, pass: renderPass, clues: renderClues, vote: renderVote, out: renderOut, guess: renderGuess, result: renderResult })[phase]();
  }

  // Players taking part in the current round (excludes the narrator).
  const roundPlayers = () => (s.round && s.round.players) || s.players;

  // ---------- setup ----------
  const nameCount = () => form.names.map(L.cleanName).filter(Boolean).length;

  function renderSetup() {
    show('setup');
    const list = $('playerList');
    list.innerHTML = '';
    form.names.forEach((n, i) => {
      const row = document.createElement('div');
      row.className = 'player-row';
      row.innerHTML = `<span class="num">${i + 1}</span>
        <input type="text" maxlength="16" placeholder="Player ${i + 1}" value="${esc(n)}" autocapitalize="words" spellcheck="false" enterkeyhint="next" />
        <button type="button" class="remove" aria-label="Remove player ${i + 1}">×</button>`;
      const input = row.querySelector('input');
      input.addEventListener('input', () => { form.names[i] = input.value; saveForm(); updateSetupMeta(); });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const next = list.querySelectorAll('input')[i + 1];
        next ? next.focus() : input.blur();
      });
      row.querySelector('.remove').addEventListener('click', () => {
        form.names.splice(i, 1);
        while (form.names.length < L.MIN_PLAYERS) form.names.push('');
        saveForm(); renderSetup();
      });
      row.querySelector('.remove').disabled = form.names.length <= L.MIN_PLAYERS;
      list.appendChild(row);
    });
    $('addPlayer').disabled = form.names.length >= L.MAX_PLAYERS;

    const cats = $('catList');
    cats.innerHTML = '';
    Object.entries(BANK).forEach(([name, c]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (form.cats.includes(name) ? ' on' : '');
      b.setAttribute('aria-pressed', form.cats.includes(name));
      b.innerHTML = `<span>${c.icon}</span>${esc(name)}`;
      b.addEventListener('click', () => {
        form.cats = form.cats.includes(name) ? form.cats.filter((x) => x !== name) : form.cats.concat(name);
        saveForm(); renderSetup();
      });
      cats.appendChild(b);
    });
    $('allCats').textContent = form.cats.length === Object.keys(BANK).length ? 'Clear' : 'Select all';
    $('narratorMode').checked = form.narrator;
    $('catCard').hidden = form.narrator; // the narrator supplies the word, so categories don't apply
    updateSetupMeta();
  }

  function updateSetupMeta() {
    const n = nameCount();
    const max = L.maxImposters(Math.max(L.playingCount(n, form.narrator), L.MIN_PLAYERS));
    if (form.imposters > max) form.imposters = max;
    $('playerCount').textContent = `${n} of ${L.MAX_PLAYERS}`;
    $('maxImp').textContent = max;
    $('impCount').textContent = form.imposters;
    $('impMinus').disabled = form.imposters <= 1;
    $('impPlus').disabled = form.imposters >= max;
    $('setupError').textContent = '';
  }

  $('addPlayer').addEventListener('click', () => {
    if (form.names.length >= L.MAX_PLAYERS) return;
    form.names.push('');
    saveForm(); renderSetup();
    const inputs = $('playerList').querySelectorAll('input');
    inputs[inputs.length - 1].focus();
  });
  $('allCats').addEventListener('click', () => {
    form.cats = form.cats.length === Object.keys(BANK).length ? [] : Object.keys(BANK);
    saveForm(); renderSetup();
  });
  $('narratorMode').addEventListener('change', (e) => { form.narrator = e.target.checked; saveForm(); renderSetup(); });
  $('impMinus').addEventListener('click', () => { form.imposters--; saveForm(); updateSetupMeta(); });
  $('impPlus').addEventListener('click', () => { form.imposters++; saveForm(); updateSetupMeta(); });

  $('startBtn').addEventListener('click', () => {
    const err = L.validateSetup(form.names, form.cats, form.imposters, form.narrator);
    if (err) { $('setupError').textContent = err; buzz(30); return; }
    document.activeElement && document.activeElement.blur();
    s = L.newSession(form.names, form.cats, form.imposters, form.narrator);
    startRound();
  });

  // ---------- round ----------
  function startRound() {
    if (s.narrator) {
      s.round = { phase: 'narrate' };
      save();
      return renderNarrate();
    }
    L.deal(s, BANK);
    s.round.phase = 'pass';
    save();
    renderPass();
  }

  // ---------- narrator ----------
  function renderNarrate() {
    show('narrate');
    const who = L.currentNarrator(s);
    $('narrateRound').textContent = `Round ${s.rounds + 1}`;
    $('narrateName').textContent = who;
    $('customWord').value = '';
    $('customCat').value = '';
    $('narrateError').textContent = '';
    const pick = $('narratorPick');
    pick.innerHTML = '';
    s.players.forEach((p, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (p === who ? ' on' : '');
      b.setAttribute('aria-pressed', p === who);
      b.textContent = p;
      b.addEventListener('click', () => { s.narratorIndex = i; save(); renderNarrate(); });
      pick.appendChild(b);
    });
  }
  $('customWord').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('customCat').focus(); } });
  $('customCat').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('customCat').blur(); } });
  $('dealBtn').addEventListener('click', () => {
    const word = $('customWord').value.trim();
    if (!word) { $('narrateError').textContent = 'Type a secret word first'; buzz(30); $('customWord').focus(); return; }
    document.activeElement && document.activeElement.blur();
    L.deal(s, BANK, undefined, { word, category: $('customCat').value });
    $('customWord').value = '';
    $('customCat').value = '';
    s.round.phase = 'pass';
    save();
    renderPass();
  });

  const catLabel = (r) => r.category || `${r.narrator}'s pick`;

  function renderPass() {
    const r = s.round;
    const name = roundPlayers()[r.revealIndex];
    show('pass');
    $('passStep').textContent = `Player ${r.revealIndex + 1} of ${roundPlayers().length}`;
    $('passAvatar').textContent = name.charAt(0).toUpperCase();
    $('passName').textContent = name;
    $('revealName').textContent = name;
  }

  $('revealBtn').addEventListener('click', () => {
    const r = s.round;
    const card = L.cardFor(s, roundPlayers()[r.revealIndex]);
    r.phase = 'card';
    save();
    const el = $('secret');
    if (card.imposter) {
      el.className = 'secret imposter';
      el.innerHTML = `<span class="kicker">Shh…</span>
        <span class="word">You're the imposter</span>
        <span class="cat">Listen to the clues, blend in, and try to work out the word.</span>`;
    } else {
      el.className = 'secret crew';
      el.innerHTML = `<span class="kicker">${esc(catLabel(r))}</span>
        <span class="word">${esc(card.word)}</span>
        <span class="cat">Find the imposter. Don't make it too easy.</span>`;
    }
    show('cardScreen');
    buzz(10);
  });

  $('hideBtn').addEventListener('click', () => {
    const r = s.round;
    $('secret').innerHTML = '';
    r.revealIndex += 1;
    if (r.revealIndex >= roundPlayers().length) { r.phase = 'clues'; save(); renderClues(); }
    else { r.phase = 'pass'; save(); renderPass(); }
  });

  function renderClues() {
    const r = s.round;
    show('clues');
    const bits = [`Round ${s.rounds + 1}`];
    if (r.lap > 1) bits.push(`Clue round ${r.lap}`);
    if (r.narrator) bits.push(`Narrator: ${r.narrator}`);
    $('clueRound').textContent = bits.join(' · ');
    $('starterName').textContent = r.starter;
    const ps = L.active(s);
    const start = Math.max(0, ps.indexOf(r.starter));
    const order = ps.map((_, i) => ps[(start + i) % ps.length]);
    $('order').classList.toggle('two-col', order.length > 6);
    $('order').innerHTML = order.map((p, i) => `<li${i ? '' : ' class="first"'}><span class="num">${i + 1}</span><span class="nm">${esc(p)}</span></li>`).join('');
    const gone = [...r.out, ...r.caught];
    $('outList').hidden = !gone.length;
    $('outList').innerHTML = gone.length ? '<li class="lbl">Out</li>' + gone.map((p) => `<li>${esc(p)}</li>`).join('') : '';
  }
  $('toVote').addEventListener('click', () => { s.round.phase = 'vote'; s.round.pick = null; save(); renderVote(); });

  // ---------- vote: one player out per vote ----------
  function renderVote() {
    const r = s.round;
    show('voteScreen');
    const hiding = r.imposters.length - r.caught.length;
    $('voteHint').textContent = (r.caught.length ? `${hiding} imposter${hiding === 1 ? ' is' : 's are'} still hiding. ` : '')
      + 'Talk it over, then tap the player the group votes out.';
    const list = $('voteList');
    list.innerHTML = '';
    L.active(s).forEach((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      const on = r.pick === p;
      b.className = 'vote' + (on ? ' on' : '');
      b.setAttribute('aria-pressed', on);
      b.innerHTML = `<span class="avatar sm">${esc(p.charAt(0).toUpperCase())}</span><span class="vname">${esc(p)}</span><span class="tick" aria-hidden="true"></span>`;
      b.addEventListener('click', () => { r.pick = on ? null : p; save(); renderVote(); });
      list.appendChild(b);
    });
    $('lockVote').disabled = !r.pick;
    $('lockVote').textContent = r.pick ? `Vote out ${r.pick}` : 'Lock in vote';
  }

  $('lockVote').addEventListener('click', () => {
    const r = s.round;
    if (!r.pick) return;
    const outcome = L.voteOut(s, r.pick);
    r.pick = null;
    buzz(outcome === 'crew-out' || outcome === 'imposter-wins' ? 40 : 25);
    r.phase = outcome === 'caught' ? 'guess' : outcome === 'imposter-wins' ? 'result' : 'out';
    save();
    render();
  });

  // ---------- voted out, round goes on ----------
  function renderOut() {
    const r = s.round;
    const name = r.lastOut;
    const wasImp = r.imposters.includes(name);
    show('outScreen');
    $('outBadge').className = 'badge ' + (wasImp ? 'good' : 'neutral');
    $('outBadge').textContent = wasImp ? 'Caught one!' : 'Wrong person';
    $('outAvatar').textContent = name.charAt(0).toUpperCase();
    $('outTitle').textContent = wasImp ? `${name} was an imposter` : `${name} was not the imposter`;
    const left = L.active(s).length;
    const hiding = r.imposters.length - r.caught.length;
    $('outSub').textContent = wasImp
      ? `${name} sits out. ${hiding} more imposter${hiding === 1 ? '' : 's'} to find. ${left} players left.`
      : `${name} sits out. ${left} players left. Everyone gives a new clue, then vote again.`;
  }
  $('nextLap').addEventListener('click', () => { s.round.phase = 'clues'; save(); renderClues(); });

  // ---------- guess ----------
  function renderGuess() {
    const r = s.round;
    show('guessScreen');
    $('caughtTitle').textContent = r.imposters.length === 1
      ? `${r.imposters[0]} was the imposter`
      : `${r.imposters.join(' & ')} were the imposters`;
    $('peekWord').hidden = false;
    $('guessWord').hidden = true;
    $('guessBtns').hidden = true;
    $('guessWord').innerHTML = `<span class="muted">${esc(catLabel(r))}</span><b>${esc(r.word)}</b>`;
  }
  $('peekWord').addEventListener('click', () => {
    $('peekWord').hidden = true;
    $('guessWord').hidden = false;
    $('guessBtns').hidden = false;
  });
  const endGuess = (correct) => { L.guess(s, correct); s.round.phase = 'result'; save(); renderResult(); };
  $('guessRight').addEventListener('click', () => endGuess(true));
  $('guessWrong').addEventListener('click', () => endGuess(false));

  // ---------- result ----------
  function renderResult() {
    const r = s.round;
    show('result');
    const who = r.imposters.map(esc).join(' & ');
    const verb = r.imposters.length === 1 ? 'was' : 'were';
    const nOut = (r.out || []).length;
    const outNote = nOut ? ` (${nOut} crew voted out)` : '';
    const head = {
      crew: ['good', 'Crew wins', `Caught ${who}, and the word stayed safe.`],
      'imposter-hidden': ['bad', 'Imposter wins', `${who} outlasted the crew${outNote}.`],
      'imposter-guessed': ['bad', 'Imposter wins', `${who} got caught but guessed the word${outNote}.`],
    }[r.result];
    $('banner').className = 'banner ' + head[0];
    $('banner').innerHTML = `<span class="kicker">${head[1]}</span>
      <span class="word">${esc(r.word)}</span>
      <span class="cat">${esc(catLabel(r))} · ${head[2]}</span>`;

    $('roundsPlayed').textContent = `${s.rounds} ${s.rounds === 1 ? 'round' : 'rounds'}`;
    $('split').innerHTML = `<div><b>${s.crewWins}</b><span>Crew wins</span></div><div><b>${s.imposterWins}</b><span>Imposter wins</span></div>`;
    const inRound = roundPlayers();
    const lastPoints = (p) => !inRound.includes(p) ? 0
      : r.result === 'crew' ? (r.imposters.includes(p) ? 0 : L.POINTS_CREW) : (r.imposters.includes(p) ? L.imposterPrize(r) : 0);
    $('standings').innerHTML = L.standings(s).map((p, i) => {
      const gain = lastPoints(p.name);
      return `<li class="${r.imposters.includes(p.name) ? 'was-imp' : ''}">
        <span class="rank">${i + 1}</span>
        <span class="sname"><span>${esc(p.name)}${r.imposters.includes(p.name) ? '<span class="tag">imposter</span>' : ''}${p.name === r.narrator ? '<span class="tag narr">narrator</span>' : ''}</span>
          ${statLine(p)}</span>
        ${gain ? `<span class="gain">+${gain}</span>` : ''}
        <span class="pts">${p.points}</span>
      </li>`;
    }).join('');
  }

  function statLine(p) {
    const bits = [];
    if (p.imposter) bits.push(`Imposter ${p.imposter}× · won ${p.imposterWins}`);
    if (p.votedOut) bits.push(`Wrongly voted out ${p.votedOut}×`);
    if (p.narrated) bits.push(`Narrated ${p.narrated}×`);
    return bits.length ? `<small>${bits.join(' · ')}</small>` : '';
  }

  // Next round: the narrator seat moves to the next player. Skip keeps the same narrator.
  $('nextRound').addEventListener('click', () => {
    if (s.narrator) s.narratorIndex = ((s.narratorIndex || 0) + 1) % s.players.length;
    startRound();
  });

  // ---------- reset ----------
  const confirm = $('confirm');
  $('resetBtn').addEventListener('click', () => { confirm.hidden = false; });
  $('confirmNo').addEventListener('click', () => { confirm.hidden = true; });
  confirm.addEventListener('click', (e) => { if (e.target === confirm) confirm.hidden = true; });
  const menu = $('menu');
  $('menuBtn').addEventListener('click', () => { menu.hidden = false; });
  $('menuClose').addEventListener('click', () => { menu.hidden = true; });
  menu.addEventListener('click', (e) => { if (e.target === menu) menu.hidden = true; });
  $('skipRound').addEventListener('click', () => { menu.hidden = true; startRound(); });
  $('menuReset').addEventListener('click', () => { menu.hidden = true; confirm.hidden = false; });

  $('confirmYes').addEventListener('click', () => {
    confirm.hidden = true;
    s = null;
    save();
    renderSetup();
  });

  function buzz(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (_) {} }

  render();
})();
