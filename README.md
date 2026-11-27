# Imposter

Pass-the-phone party game for iPhone. Everyone sees the secret word except the imposter;
give clues, vote, and the caught imposter gets one guess at the word. Optional narrator
mode: one person types the word each round and sits out; the seat rotates. Tracks points per
player, crew vs. imposter wins, and rounds for the session.

Static HTML/CSS/JS, no build step. Game data is stored only in the browser's localStorage.
Imposters and words are picked with `crypto.getRandomValues` (unbiased).

- `npm test` checks the rules, scoring and fairness in `logic.js`
- `npm run icons` regenerates the home-screen icons
- Words live in `words.js`
