'use strict';

// The Story editor's "Use competitive moves" (story-editor-page.js): the four moves a trainer's Pokémon knows from the
// moves Pokémon Showdown's players give its species most, picked as the game's Difficulty → Competitive movesets picks
// them (its host/randomizer.c set_moves), so a Pokémon the editor fills in battles as that setting would have it:
// - the four most used it can know at its level (a level-up move from the level it's learned at, a TM, HM, tutor or egg
//   move at any) that the game has with these settings, in order of use;
// - with fewer than four, the rest its latest level-up moves;
// - at least one that does damage: else the most used one that does takes the fourth place (the next free one, with
//   fewer), or its latest level-up move that does;
// - `careful` (Colosseum, a team with a Shadow Pokémon): none that can make its own partner faint, so the Shadow
//   Pokémon doesn't before the player snags it.
// `list`: [move, level, …] most used first (main.js storySets); `own`: its four latest level-up moves at its level;
// `known(move)`: the game has it now. null when it can know none of the list's (the game then keeps its moves).
(function (root) {
  function pick({ list, level, own = [0, 0, 0, 0], known = () => true, attack = new Set(), partner = new Set(), careful = false }) {
    if (!list?.length) return null;
    const unsafe = move => careful && partner.has(move);
    const chosen = [];
    let damaging = false, spare = 0;
    for (let i = 0; i + 1 < list.length; i += 2) {
      const move = list[i];
      if (list[i + 1] > level || !known(move) || unsafe(move)) continue;
      if (chosen.length < 4) { chosen.push(move); damaging ||= attack.has(move); }
      else if (!spare && attack.has(move)) spare = move;
    }
    if (!chosen.length) return null;
    for (let j = 3; j >= 0 && !spare; j--) if (own[j] && !chosen.includes(own[j]) && attack.has(own[j]) && !unsafe(own[j])) spare = own[j];
    for (let j = 3; j >= 0 && chosen.length < 4; j--) {
      if (own[j] && !chosen.includes(own[j]) && !unsafe(own[j])) { chosen.push(own[j]); damaging ||= attack.has(own[j]); }
    }
    if (!damaging && spare) chosen[Math.min(chosen.length, 3)] = spare;
    while (chosen.length < 4) chosen.push(0);
    return chosen;
  }

  const api = { pick };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.coloCompetitiveMoves = api;
})(typeof globalThis === 'object' ? globalThis : this);
