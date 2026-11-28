# Imposter

Pass-the-phone party game for iPhone. Everyone sees the secret word except the imposter;
give clues and vote one player out at a time; a wrong vote sends that crewmate to sit out and clues go around again, until the imposter is caught (then gets one guess at the word) or only one crewmate is left. Optional narrator
mode: one person types the word each round and sits out; the seat rotates. Tracks points per
player, crew vs. imposter wins, and rounds for the session.

Static HTML/CSS/JS, no build step. Game data is stored only in the browser's localStorage.
Imposters and words are picked with `crypto.getRandomValues` (unbiased).

- `npm test` checks the rules, scoring and fairness in `logic.js`
- `npm run icons` regenerates the home-screen icons
- Words live in `words.js`
