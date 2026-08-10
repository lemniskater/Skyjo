// Pure Skyjo rules engine. No I/O, no framework imports.
// The server is the only place this runs, so hidden card values never
// reach the client except through redact().

export const ROWS = 3;
export const COLS = 4;
export const GRID_SIZE = ROWS * COLS; // 12
export const TARGET_SCORE = 100;

export type Slot = { v: number; up: boolean } | null;

export interface Player {
  id: string;
  secret: string;
  name: string;
  grid: Slot[];
  total: number;
  rounds: number[];
  seatedAt: number;
}

export type Phase = "lobby" | "flip2" | "playing" | "roundEnd" | "gameOver";
export type DrawSource = "draw" | "discard";

export interface RoundResult {
  playerId: string;
  raw: number;
  doubled: boolean;
  scored: number;
}

export interface GameState {
  code: string;
  hostId: string;
  phase: Phase;
  players: Player[];
  drawPile: number[];
  discard: number[];
  turn: number;
  /** Card currently in the active player's hand, mid-turn. */
  held: number | null;
  heldFrom: DrawSource | null;
  /** True once the held card was thrown away — the player must now flip. */
  mustFlip: boolean;
  closerId: string | null;
  finalTurns: number | null;
  /** Set between rounds: the previous round's closer opens the next one. */
  starterId: string | null;
  round: number;
  results: RoundResult[] | null;
  log: string[];
}

/* ------------------------------------------------------------------ */
/* Deck                                                                */
/* ------------------------------------------------------------------ */

export function buildDeck(): number[] {
  const deck: number[] = [];
  for (let i = 0; i < 5; i++) deck.push(-2);
  for (let i = 0; i < 10; i++) deck.push(-1);
  for (let i = 0; i < 15; i++) deck.push(0);
  for (let v = 1; v <= 12; v++) for (let i = 0; i < 10; i++) deck.push(v);
  return deck; // 150 cards
}

export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ------------------------------------------------------------------ */
/* Lobby                                                               */
/* ------------------------------------------------------------------ */

export function createGame(code: string): GameState {
  return {
    code,
    hostId: "",
    phase: "lobby",
    players: [],
    drawPile: [],
    discard: [],
    turn: 0,
    held: null,
    heldFrom: null,
    mustFlip: false,
    closerId: null,
    finalTurns: null,
    starterId: null,
    round: 0,
    results: null,
    log: [],
  };
}

export function addPlayer(
  s: GameState,
  id: string,
  secret: string,
  name: string,
): void {
  if (s.phase !== "lobby") throw new RuleError("This game has already started.");
  if (s.players.length >= 8) throw new RuleError("This room is full (8 players max).");
  if (s.players.some((p) => p.name.toLowerCase() === name.toLowerCase()))
    throw new RuleError("Someone here is already using that name.");
  s.players.push({
    id,
    secret,
    name,
    grid: new Array(GRID_SIZE).fill(null),
    total: 0,
    rounds: [],
    seatedAt: Date.now(),
  });
  if (!s.hostId) s.hostId = id;
}

export class RuleError extends Error {}

/* ------------------------------------------------------------------ */
/* Round setup                                                         */
/* ------------------------------------------------------------------ */

export function startRound(s: GameState, rng: () => number = Math.random): void {
  if (s.players.length < 2) throw new RuleError("You need at least 2 players.");
  const deck = shuffle(buildDeck(), rng);
  for (const p of s.players) {
    p.grid = [];
    for (let i = 0; i < GRID_SIZE; i++) p.grid.push({ v: deck.pop()!, up: false });
  }
  s.drawPile = deck;
  s.discard = [s.drawPile.pop()!];
  s.phase = "flip2";
  s.held = null;
  s.heldFrom = null;
  s.mustFlip = false;
  s.closerId = null;
  s.finalTurns = null;
  s.results = null;
  s.round += 1;
  s.log = [`Round ${s.round} — everyone turn over two cards.`];
}

/** How many cards this player has already turned face up. */
function faceUpCount(p: Player): number {
  return p.grid.filter((c) => c && c.up).length;
}

export function flipInitial(s: GameState, playerId: string, index: number): void {
  if (s.phase !== "flip2") throw new RuleError("Not the opening flip.");
  const p = mustFindPlayer(s, playerId);
  if (faceUpCount(p) >= 2) throw new RuleError("You've already turned over two.");
  const slot = p.grid[index];
  if (!slot) throw new RuleError("That space is empty.");
  if (slot.up) throw new RuleError("That card is already face up.");
  slot.up = true;

  if (s.players.every((q) => faceUpCount(q) >= 2)) {
    const named = s.starterId ? s.players.findIndex((q) => q.id === s.starterId) : -1;
    if (named >= 0) {
      // From round two on, whoever ended the last round opens this one.
      s.turn = named;
      s.log.push(`${s.players[named].name} starts.`);
    } else {
      // Opening round: highest sum of the two revealed cards goes first.
      let best = 0;
      let bestSum = -Infinity;
      s.players.forEach((q, i) => {
        const sum = q.grid.reduce((t, c) => t + (c && c.up ? c.v : 0), 0);
        if (sum > bestSum) {
          bestSum = sum;
          best = i;
        }
      });
      s.turn = best;
      s.log.push(`${s.players[best].name} starts with ${bestSum}.`);
    }
    s.starterId = null;
    s.phase = "playing";
  }
}

/* ------------------------------------------------------------------ */
/* Turns                                                               */
/* ------------------------------------------------------------------ */

function mustFindPlayer(s: GameState, id: string): Player {
  const p = s.players.find((x) => x.id === id);
  if (!p) throw new RuleError("You're not in this game.");
  return p;
}

function requireTurn(s: GameState, playerId: string): Player {
  if (s.phase !== "playing") throw new RuleError("The game isn't running.");
  const p = s.players[s.turn];
  if (!p || p.id !== playerId) throw new RuleError("It's not your turn.");
  return p;
}

/** Refill the draw pile from the discard, keeping the visible top card. */
function refillDraw(s: GameState, rng: () => number): void {
  if (s.drawPile.length > 0) return;
  const top = s.discard.pop();
  s.drawPile = shuffle(s.discard, rng);
  s.discard = top === undefined ? [] : [top];
  s.log.push("Discard pile reshuffled into the draw pile.");
}

export function takeDiscard(s: GameState, playerId: string): void {
  requireTurn(s, playerId);
  if (s.held !== null) throw new RuleError("You're already holding a card.");
  if (s.discard.length === 0) throw new RuleError("The discard pile is empty.");
  s.held = s.discard.pop()!;
  s.heldFrom = "discard";
  s.mustFlip = false;
}

export function drawCard(
  s: GameState,
  playerId: string,
  rng: () => number = Math.random,
): void {
  requireTurn(s, playerId);
  if (s.held !== null) throw new RuleError("You're already holding a card.");
  refillDraw(s, rng);
  if (s.drawPile.length === 0) throw new RuleError("No cards left to draw.");
  s.held = s.drawPile.pop()!;
  s.heldFrom = "draw";
  s.mustFlip = false;
}

/** Put the held card into the grid; the card it replaces goes face up on the discard. */
export function place(s: GameState, playerId: string, index: number): void {
  const p = requireTurn(s, playerId);
  if (s.held === null) throw new RuleError("Take a card first.");
  if (s.mustFlip) throw new RuleError("You threw that card away — now turn one of yours over.");
  const slot = p.grid[index];
  if (!slot) throw new RuleError("That space is empty.");
  s.discard.push(slot.v);
  p.grid[index] = { v: s.held, up: true };
  s.log.push(`${p.name} swapped in a ${fmt(s.held)}.`);
  s.held = null;
  s.heldFrom = null;
  clearColumns(s, p);
  endTurn(s);
}

/** Throw the drawn card away. Only legal for a card taken from the draw pile. */
export function discardHeld(s: GameState, playerId: string): void {
  const p = requireTurn(s, playerId);
  if (s.held === null) throw new RuleError("Take a card first.");
  if (s.heldFrom !== "draw")
    throw new RuleError("A card taken from the discard pile has to go into your grid.");
  if (!p.grid.some((c) => c && !c.up))
    throw new RuleError("All your cards are face up — this one has to go into your grid.");
  s.discard.push(s.held);
  s.log.push(`${p.name} threw away a ${fmt(s.held)}.`);
  s.held = null;
  s.heldFrom = null;
  s.mustFlip = true;
}

/** Turn over one of your own face-down cards, ending your turn. */
export function flipOwn(s: GameState, playerId: string, index: number): void {
  const p = requireTurn(s, playerId);
  if (!s.mustFlip) throw new RuleError("You can only turn a card over after throwing one away.");
  const slot = p.grid[index];
  if (!slot) throw new RuleError("That space is empty.");
  if (slot.up) throw new RuleError("That card is already face up.");
  slot.up = true;
  s.log.push(`${p.name} turned over a ${fmt(slot.v)}.`);
  s.mustFlip = false;
  clearColumns(s, p);
  endTurn(s);
}

function fmt(v: number): string {
  return v > 0 ? String(v) : String(v);
}

/** Three matching face-up cards in a column are removed from the grid. */
function clearColumns(s: GameState, p: Player): number[] {
  const cleared: number[] = [];
  for (let c = 0; c < COLS; c++) {
    const idx = [c, c + COLS, c + COLS * 2];
    const cards = idx.map((i) => p.grid[i]);
    if (cards.every((x) => x && x.up) && cards[0]!.v === cards[1]!.v && cards[1]!.v === cards[2]!.v) {
      for (const i of idx) {
        s.discard.push(p.grid[i]!.v);
        p.grid[i] = null;
      }
      cleared.push(c);
      s.log.push(`${p.name} cleared a column of ${fmt(cards[0]!.v)}s.`);
    }
  }
  return cleared;
}

function allUp(p: Player): boolean {
  return p.grid.every((c) => c === null || c.up);
}

function endTurn(s: GameState): void {
  const cur = s.players[s.turn];

  if (s.closerId !== null) {
    s.finalTurns = (s.finalTurns ?? 0) - 1;
    if (s.finalTurns <= 0) {
      endRound(s);
      return;
    }
  } else if (allUp(cur)) {
    s.closerId = cur.id;
    s.finalTurns = s.players.length - 1;
    s.log.push(`${cur.name} is out — everyone else gets one last turn.`);
  }

  s.turn = (s.turn + 1) % s.players.length;
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

function endRound(s: GameState): void {
  for (const p of s.players) {
    for (const c of p.grid) if (c) c.up = true;
    clearColumns(s, p);
  }

  const raw = s.players.map((p) => p.grid.reduce((t, c) => t + (c ? c.v : 0), 0));
  const closerIdx = s.players.findIndex((p) => p.id === s.closerId);

  // The player who ended the round doubles their score unless it is strictly
  // the lowest. No penalty on a score of zero or less.
  let penalise = false;
  if (closerIdx >= 0 && raw[closerIdx] > 0) {
    penalise = raw.some((v, i) => i !== closerIdx && v <= raw[closerIdx]);
  }

  s.results = s.players.map((p, i) => {
    const doubled = i === closerIdx && penalise;
    const scored = doubled ? raw[i] * 2 : raw[i];
    p.rounds.push(scored);
    p.total += scored;
    return { playerId: p.id, raw: raw[i], doubled, scored };
  });

  if (penalise) s.log.push(`${s.players[closerIdx].name} didn't finish lowest — score doubled.`);

  s.held = null;
  s.heldFrom = null;
  s.mustFlip = false;
  s.phase = s.players.some((p) => p.total >= TARGET_SCORE) ? "gameOver" : "roundEnd";
}

export function nextRound(s: GameState, rng: () => number = Math.random): void {
  if (s.phase !== "roundEnd") throw new RuleError("The round isn't over.");
  const closer = s.closerId;
  startRound(s, rng);
  // The player who ended the last round opens the next one.
  s.starterId = closer;
}

/* ------------------------------------------------------------------ */
/* Redaction — the only shape the client is ever allowed to see        */
/* ------------------------------------------------------------------ */

export type PublicSlot = { v: number; up: true } | { up: false } | null;

export interface PublicPlayer {
  id: string;
  name: string;
  grid: PublicSlot[];
  total: number;
  rounds: number[];
  isHost: boolean;
  ready: boolean;
}

export interface PublicState {
  code: string;
  phase: Phase;
  round: number;
  players: PublicPlayer[];
  turnPlayerId: string | null;
  drawCount: number;
  discardTop: number | null;
  discardCount: number;
  held: number | null;
  heldFrom: DrawSource | null;
  mustFlip: boolean;
  closerId: string | null;
  results: RoundResult[] | null;
  log: string[];
  you: string;
  targetScore: number;
}

export function redact(s: GameState, viewerId: string): PublicState {
  const turnPlayer = s.phase === "playing" ? s.players[s.turn] : null;
  const isViewersTurn = turnPlayer?.id === viewerId;
  return {
    code: s.code,
    phase: s.phase,
    round: s.round,
    players: s.players.map((p) => ({
      id: p.id,
      name: p.name,
      grid: p.grid.map((c) => (c === null ? null : c.up ? { v: c.v, up: true } : { up: false })),
      total: p.total,
      rounds: p.rounds,
      isHost: p.id === s.hostId,
      ready: p.grid.filter((c) => c && c.up).length >= 2,
    })),
    turnPlayerId: turnPlayer?.id ?? null,
    drawCount: s.drawPile.length,
    discardTop: s.discard.length ? s.discard[s.discard.length - 1] : null,
    discardCount: s.discard.length,
    held: isViewersTurn ? s.held : null,
    heldFrom: isViewersTurn ? s.heldFrom : null,
    mustFlip: isViewersTurn ? s.mustFlip : false,
    closerId: s.closerId,
    results: s.results,
    log: s.log.slice(-12),
    you: viewerId,
    targetScore: TARGET_SCORE,
  };
}
