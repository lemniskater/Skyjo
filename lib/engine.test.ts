import * as E from "./engine.ts";

function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) {
    failures++;
    console.error("  FAIL:", msg);
  }
}

// --- deck composition -------------------------------------------------
{
  const d = E.buildDeck();
  check(d.length === 150, `deck should be 150, got ${d.length}`);
  const count = (v: number) => d.filter((x) => x === v).length;
  check(count(-2) === 5, "five -2s");
  check(count(-1) === 10, "ten -1s");
  check(count(0) === 15, "fifteen 0s");
  check(count(7) === 10, "ten 7s");
  // 5*-2 + 10*-1 + 15*0 + 10*(1+..+12) = -10 - 10 + 0 + 780 = 760
  check(d.reduce((a, b) => a + b, 0) === 760, `deck sum should be 760, got ${d.reduce((a, b) => a + b, 0)}`);
}

// --- conservation invariant: every card is always somewhere -----------
function totalCards(s: E.GameState): number {
  let n = s.drawPile.length + s.discard.length + (s.held !== null ? 1 : 0);
  for (const p of s.players) n += p.grid.filter((c) => c !== null).length;
  return n;
}

// --- full self-play ---------------------------------------------------
function playGame(seed: number, nPlayers: number) {
  const rng = mulberry32(seed);
  const s = E.createGame("TEST");
  for (let i = 0; i < nPlayers; i++) E.addPlayer(s, `p${i}`, `s${i}`, `Player${i}`);
  E.startRound(s, rng);

  let guard = 0;
  while (s.phase !== "gameOver" && guard++ < 40000) {
    if (s.phase === "flip2") {
      for (const p of s.players) {
        while (p.grid.filter((c) => c && c.up).length < 2) {
          const opts = p.grid.map((c, i) => (c && !c.up ? i : -1)).filter((i) => i >= 0);
          E.flipInitial(s, p.id, opts[Math.floor(rng() * opts.length)]);
          if (s.phase !== "flip2") break;
        }
        if (s.phase !== "flip2") break;
      }
      check(s.phase === "playing", "flip2 should advance to playing");
      continue;
    }

    if (s.phase === "roundEnd") {
      check(s.results !== null, "roundEnd must have results");
      E.nextRound(s, rng);
      continue;
    }

    // playing: one action
    const me = s.players[s.turn];
    const before = totalCards(s);
    const down = me.grid.map((c, i) => (c && !c.up ? i : -1)).filter((i) => i >= 0);
    const filled = me.grid.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);

    // Greedy-ish bot: take a good discard, otherwise draw.
    const top = s.discard[s.discard.length - 1];
    if (s.discard.length > 0 && top <= 3 && rng() < 0.7) {
      E.takeDiscard(s, me.id);
      const worst = filled
        .filter((i) => me.grid[i]!.up)
        .sort((a, b) => me.grid[b]!.v - me.grid[a]!.v)[0];
      E.place(s, me.id, worst !== undefined && me.grid[worst]!.v > top ? worst : filled[Math.floor(rng() * filled.length)]);
    } else {
      E.drawCard(s, me.id, rng);
      const held = s.held!;
      check(held !== null, "held card after draw");
      if (held <= 4 || down.length === 0) {
        E.place(s, me.id, filled[Math.floor(rng() * filled.length)]);
      } else {
        E.discardHeld(s, me.id);
        check(s.mustFlip === true, "mustFlip after discarding drawn card");
        E.flipOwn(s, me.id, down[Math.floor(rng() * down.length)]);
      }
    }

    check(totalCards(s) === before, `card conservation broken (${before} -> ${totalCards(s)})`);
    check(totalCards(s) === 150, `total cards should be 150, got ${totalCards(s)}`);
  }

  check(s.phase === "gameOver", `game should finish, ended in ${s.phase} after ${guard} steps`);
  check(s.players.some((p) => p.total >= 100), "someone must reach 100");
  check(
    s.players.every((p) => p.rounds.length === s.round),
    "every player scored every round",
  );
  return s;
}

console.log("Deck checks done.");
for (const n of [2, 3, 5, 8]) {
  for (let seed = 1; seed <= 25; seed++) playGame(seed * 7919, n);
  console.log(`Self-play OK: ${n} players x 25 games`);
}

// --- specific rule checks --------------------------------------------
{
  // Column clearing
  const s = E.createGame("C");
  E.addPlayer(s, "a", "x", "A");
  E.addPlayer(s, "b", "x", "B");
  E.startRound(s, mulberry32(5));
  s.phase = "playing";
  s.turn = 0;
  const p = s.players[0];
  p.grid[0] = { v: 9, up: true };
  p.grid[4] = { v: 9, up: true };
  p.grid[8] = { v: 3, up: false };
  s.held = 9;
  s.heldFrom = "draw";
  E.place(s, "a", 8);
  check(p.grid[0] === null && p.grid[4] === null && p.grid[8] === null, "matching column removed");
}

{
  // Closer penalty: doubled when not strictly lowest
  const s = E.createGame("P");
  E.addPlayer(s, "a", "x", "A");
  E.addPlayer(s, "b", "x", "B");
  E.startRound(s, mulberry32(9));
  s.phase = "playing";
  s.turn = 0;
  s.players[0].grid = new Array(12).fill(null).map((_, i) => (i === 0 ? { v: 8, up: true } : null));
  s.players[1].grid = new Array(12).fill(null).map((_, i) => (i === 0 ? { v: 5, up: true } : null));
  s.closerId = "a";
  s.finalTurns = 1;
  s.held = 12; // A ends on 12, B on 5 -> A did not finish lowest
  s.heldFrom = "draw";
  E.place(s, "a", 0); // ends round
  check(s.results !== null, "results produced");
  const ra = s.results!.find((r) => r.playerId === "a")!;
  check(ra.doubled === true, "closer with higher score is doubled");
  check(ra.scored === ra.raw * 2, "doubled score is 2x raw");
}

{
  // No penalty when closer's score is zero or negative
  const s = E.createGame("N");
  E.addPlayer(s, "a", "x", "A");
  E.addPlayer(s, "b", "x", "B");
  E.startRound(s, mulberry32(11));
  s.phase = "playing";
  s.turn = 0;
  s.players[0].grid = new Array(12).fill(null).map((_, i) => (i === 0 ? { v: -2, up: true } : null));
  s.players[1].grid = new Array(12).fill(null).map((_, i) => (i === 0 ? { v: -5, up: true } : null));
  s.closerId = "a";
  s.finalTurns = 1;
  s.held = -2;
  s.heldFrom = "draw";
  E.place(s, "a", 0);
  const ra = s.results!.find((r) => r.playerId === "a")!;
  check(ra.doubled === false, "negative closer score is never doubled");
}

{
  // Redaction must not leak face-down values
  const s = E.createGame("R");
  E.addPlayer(s, "a", "secret-a", "A");
  E.addPlayer(s, "b", "secret-b", "B");
  E.startRound(s, mulberry32(3));
  const pub = E.redact(s, "a");
  const json = JSON.stringify(pub);
  check(!json.includes("secret-a") && !json.includes("secret-b"), "secrets never serialised");
  const hidden = pub.players.flatMap((p) => p.grid).filter((c) => c && !("v" in c));
  check(hidden.length > 0, "there are hidden cards");
  check(
    pub.players.every((p) => p.grid.every((c) => c === null || "up" in c)),
    "grid slots redacted",
  );
  check(!("drawPile" in (pub as object)), "draw pile contents not exposed");
}

{
  // Turn enforcement
  const s = E.createGame("T");
  E.addPlayer(s, "a", "x", "A");
  E.addPlayer(s, "b", "x", "B");
  E.startRound(s, mulberry32(13));
  s.phase = "playing";
  s.turn = 0;
  let threw = false;
  try {
    E.drawCard(s, "b", mulberry32(1));
  } catch {
    threw = true;
  }
  check(threw, "off-turn draw rejected");

  // Cannot throw away a card taken from the discard pile
  E.takeDiscard(s, "a");
  threw = false;
  try {
    E.discardHeld(s, "a");
  } catch {
    threw = true;
  }
  check(threw, "discard-sourced card cannot be thrown away");
}


{
  // A tie also counts against the closer
  const s = E.createGame("TIE");
  E.addPlayer(s, "a", "x", "A");
  E.addPlayer(s, "b", "x", "B");
  E.startRound(s, mulberry32(21));
  s.phase = "playing";
  s.turn = 0;
  s.players[0].grid = new Array(12).fill(null).map((_, i) => (i === 0 ? { v: 1, up: true } : null));
  s.players[1].grid = new Array(12).fill(null).map((_, i) => (i === 0 ? { v: 6, up: true } : null));
  s.closerId = "a";
  s.finalTurns = 1;
  s.held = 6;
  s.heldFrom = "draw";
  E.place(s, "a", 0);
  const ra = s.results!.find((r) => r.playerId === "a")!;
  check(ra.raw === 6, `closer raw should be 6, got ${ra.raw}`);
  check(ra.doubled === true, "a tie is not strictly lowest -> doubled");
  check(ra.scored === 12, "tied closer scores double");
}

{
  // Closer who is strictly lowest keeps their score
  const s = E.createGame("WIN");
  E.addPlayer(s, "a", "x", "A");
  E.addPlayer(s, "b", "x", "B");
  E.startRound(s, mulberry32(23));
  s.phase = "playing";
  s.turn = 0;
  s.players[0].grid = new Array(12).fill(null).map((_, i) => (i === 0 ? { v: 9, up: true } : null));
  s.players[1].grid = new Array(12).fill(null).map((_, i) => (i === 0 ? { v: 8, up: true } : null));
  s.closerId = "a";
  s.finalTurns = 1;
  s.held = 2;
  s.heldFrom = "draw";
  E.place(s, "a", 0);
  const ra = s.results!.find((r) => r.playerId === "a")!;
  check(ra.doubled === false, "strictly lowest closer is not doubled");
  check(ra.scored === 2, "closer keeps raw score");
}

{
  // Revealing at round end still clears matching columns
  const s = E.createGame("REV");
  E.addPlayer(s, "a", "x", "A");
  E.addPlayer(s, "b", "x", "B");
  E.startRound(s, mulberry32(31));
  s.phase = "playing";
  s.turn = 0;
  s.players[0].grid = new Array(12).fill(null).map((_, i) => (i === 0 ? { v: 4, up: true } : null));
  s.players[1].grid = new Array(12).fill(null);
  s.players[1].grid[1] = { v: 11, up: false };
  s.players[1].grid[5] = { v: 11, up: false };
  s.players[1].grid[9] = { v: 11, up: true };
  s.closerId = "a";
  s.finalTurns = 1;
  s.held = 1;
  s.heldFrom = "draw";
  E.place(s, "a", 0);
  const rb = s.results!.find((r) => r.playerId === "b")!;
  check(rb.raw === 0, `revealed 11-column should clear, got ${rb.raw}`);
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
