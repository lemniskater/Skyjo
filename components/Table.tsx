"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card, PlayerGrid } from "./Cards";
import {
  ApiError,
  type Seat,
  joinRoom,
  readSeat,
  rememberedName,
  saveSeat,
  useGame,
} from "@/lib/client";
import type { PublicPlayer, PublicSlot, PublicState } from "@/lib/engine";

export default function Table({ code }: { code: string }) {
  const [seat, setSeat] = useState<Seat | null>(null);
  const [resolved, setResolved] = useState(false);

  useEffect(() => {
    const stored = readSeat(code);
    if (stored) {
      // Confirm the seat is still ours before we start playing from it.
      joinRoom(code, stored.name, stored)
        .then((res) => {
          const next = { playerId: res.playerId, secret: res.secret, name: stored.name };
          saveSeat(code, next);
          setSeat(next);
        })
        .catch(() => setSeat(null))
        .finally(() => setResolved(true));
    } else {
      setResolved(true);
    }
  }, [code]);

  if (!resolved) {
    return (
      <div className="shell">
        <p className="eyebrow">Finding your seat…</p>
      </div>
    );
  }

  if (!seat) return <JoinPanel code={code} onSeated={setSeat} />;
  return <Game code={code} seat={seat} />;
}

/* ------------------------------------------------------------------ */

function JoinPanel({ code, onSeated }: { code: string; onSeated: (s: Seat) => void }) {
  const [name, setName] = useState(rememberedName());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!name.trim()) {
      setError("Enter a name so everyone knows who you are.");
      return;
    }
    setBusy(true);
    try {
      const res = await joinRoom(code, name.trim(), readSeat(code));
      const seat = { playerId: res.playerId, secret: res.secret, name: name.trim() };
      saveSeat(code, seat);
      onSeated(seat);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't join that room.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shell">
      <div className="hero">
        <p className="eyebrow">Joining room</p>
        <div className="code-chip" style={{ display: "inline-block", marginTop: 8 }}>
          {code}
        </div>
      </div>
      <div className="panel" style={{ maxWidth: 380, margin: "24px auto 0" }}>
        {error && <div className="notice">{error}</div>}
        <input
          className="field"
          value={name}
          maxLength={14}
          placeholder="Your name"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <button className="btn primary" style={{ width: "100%" }} onClick={submit} disabled={busy}>
          {busy ? "Taking a seat…" : "Take a seat"}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Game({ code, seat }: { code: string; seat: Seat }) {
  const { state, error, setError, live, busy, act } = useGame(code, seat);
  const [copied, setCopied] = useState(false);

  const me = useMemo(
    () => state?.players.find((p) => p.id === state.you) ?? null,
    [state],
  );

  if (!state || !me) {
    return (
      <div className="shell">
        <p className="eyebrow">Loading the table…</p>
      </div>
    );
  }

  const myTurn = state.turnPlayerId === me.id;
  const seated = state.players.findIndex((p) => p.id === me.id);
  const others = [
    ...state.players.slice(seated + 1),
    ...state.players.slice(0, seated),
  ];

  /* --- what can I click on my own grid right now? ------------------ */
  function canPick(_index: number, slot: PublicSlot): boolean {
    if (busy || slot === null) return false;
    const faceUp = "v" in slot;
    if (state!.phase === "flip2") return !me!.ready && !faceUp;
    if (!myTurn) return false;
    if (state!.mustFlip) return !faceUp;
    if (state!.held !== null) return true;
    return false;
  }

  function pick(index: number) {
    if (state!.phase === "flip2") return act({ type: "flipInitial", index });
    if (state!.mustFlip) return act({ type: "flipOwn", index });
    if (state!.held !== null) return act({ type: "place", index });
  }

  async function copyInvite() {
    const url = `${window.location.origin}/room/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this link and send it to your friends:", url);
    }
  }

  return (
    <div className="shell">
      <div className="topbar">
        <Link href="/" className="eyebrow" style={{ textDecoration: "none" }}>
          ← Skyjo
        </Link>
        <div className="code-chip">{code}</div>
        <button className="btn ghost" onClick={copyInvite}>
          {copied ? "Link copied" : "Copy invite link"}
        </button>
        <span style={{ marginLeft: "auto" }} className="eyebrow">
          <span className={`dot ${live ? "" : "off"}`} />{" "}
          {live ? "Live" : "Reconnecting"}
          {state.round > 0 && ` · Round ${state.round}`}
        </span>
      </div>

      {error && (
        <div className="notice" role="status" onClick={() => setError(null)}>
          {error}
        </div>
      )}

      {state.phase === "lobby" && <Lobby state={state} me={me} busy={busy} act={act} />}

      {state.phase !== "lobby" && (
        <>
          {others.length > 0 && (
            <div className="opponents">
              {others.map((p) => (
                <SeatCard key={p.id} player={p} state={state} />
              ))}
            </div>
          )}

          <Piles state={state} myTurn={myTurn} busy={busy} act={act} />

          <Prompt state={state} me={me} myTurn={myTurn} />

          <div className={`seat you ${myTurn ? "active" : ""}`}>
            <div className="seat-head">
              <span className="seat-name">{me.name}</span>
              <span className="tag">You</span>
              {state.closerId === me.id && <span className="tag">Closed</span>}
              <span className="seat-score">{me.total}</span>
            </div>
            <PlayerGrid grid={me.grid} canPick={canPick} onPick={pick} />
          </div>
        </>
      )}

      {(state.phase === "roundEnd" || state.phase === "gameOver") && (
        <RoundOver state={state} me={me} busy={busy} act={act} />
      )}

      {state.round > 0 && <Scoreboard state={state} />}

      {state.log.length > 0 && (
        <div className="panel">
          <p className="eyebrow" style={{ marginBottom: 8 }}>
            Table talk
          </p>
          <ul className="log">
            {state.log.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Lobby({
  state,
  me,
  busy,
  act,
}: {
  state: PublicState;
  me: PublicPlayer;
  busy: boolean;
  act: (m: { type: "start" }) => void;
}) {
  const isHost = me.isHost;
  return (
    <div className="panel" style={{ textAlign: "center" }}>
      <p className="eyebrow">Waiting room</p>
      <h2 style={{ margin: "8px 0 16px" }}>
        {state.players.length} {state.players.length === 1 ? "player" : "players"} at the table
      </h2>
      <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", marginBottom: 20 }}>
        {state.players.map((p) => (
          <span key={p.id} className="btn" style={{ cursor: "default" }}>
            {p.name}
            {p.isHost && " ★"}
          </span>
        ))}
      </div>
      {isHost ? (
        <button
          className="btn primary"
          disabled={busy || state.players.length < 2}
          onClick={() => act({ type: "start" })}
        >
          {state.players.length < 2 ? "Waiting for one more player" : "Deal the first round"}
        </button>
      ) : (
        <p style={{ color: "var(--muted)" }}>
          Share the room code. The host deals when everyone's in.
        </p>
      )}
    </div>
  );
}

function SeatCard({ player, state }: { player: PublicPlayer; state: PublicState }) {
  const active = state.turnPlayerId === player.id;
  return (
    <div className={`seat ${active ? "active" : ""}`}>
      <div className="seat-head">
        <span className="seat-name">{player.name}</span>
        {state.phase === "flip2" && player.ready && <span className="tag">Ready</span>}
        {state.closerId === player.id && <span className="tag">Closed</span>}
        <span className="seat-score">{player.total}</span>
      </div>
      <PlayerGrid grid={player.grid} />
    </div>
  );
}

function Piles({
  state,
  myTurn,
  busy,
  act,
}: {
  state: PublicState;
  myTurn: boolean;
  busy: boolean;
  act: (m: { type: "draw" } | { type: "takeDiscard" } | { type: "discardHeld" }) => void;
}) {
  const choosing = myTurn && state.held === null && !state.mustFlip && state.phase === "playing";

  return (
    <div className="piles">
      <div className="pile">
        <span className="pile-label">Draw · {state.drawCount}</span>
        {choosing ? (
          <button
            className="card down pick"
            disabled={busy}
            onClick={() => act({ type: "draw" })}
            aria-label="Draw the top card"
          />
        ) : (
          <Card faceUp={false} />
        )}
      </div>

      {state.held !== null && (
        <div className="held-slot">
          <span className="pile-label">In hand</span>
          <Card value={state.held} />
          {state.heldFrom === "draw" && (
            <button className="btn ghost" disabled={busy} onClick={() => act({ type: "discardHeld" })}>
              Throw it away
            </button>
          )}
        </div>
      )}

      <div className="pile">
        <span className="pile-label">Discard · {state.discardCount}</span>
        {state.discardTop === null ? (
          <div className="card empty" />
        ) : choosing ? (
          <button
            className={`card pick ${cardTone(state.discardTop)}`}
            disabled={busy}
            onClick={() => act({ type: "takeDiscard" })}
            aria-label={`Take the ${state.discardTop} from the discard pile`}
          >
            {state.discardTop}
          </button>
        ) : (
          <Card value={state.discardTop} />
        )}
      </div>
    </div>
  );
}

function cardTone(v: number): string {
  if (v === -2) return "vn2";
  if (v === -1) return "vn1";
  if (v === 0) return "vz";
  if (v <= 4) return "vlow";
  if (v <= 8) return "vmid";
  return "vhigh";
}

function Prompt({
  state,
  me,
  myTurn,
}: {
  state: PublicState;
  me: PublicPlayer;
  myTurn: boolean;
}) {
  let text: React.ReactNode = null;

  if (state.phase === "flip2") {
    const flipped = me.grid.filter((c) => c && "v" in c).length;
    text = me.ready ? (
      "Waiting for everyone else to turn over two cards."
    ) : (
      <>
        Turn over <strong>{2 - flipped}</strong> more {2 - flipped === 1 ? "card" : "cards"}.
      </>
    );
  } else if (state.phase === "playing") {
    if (!myTurn) {
      const who = state.players.find((p) => p.id === state.turnPlayerId)?.name ?? "…";
      text = <>Waiting on <strong>{who}</strong>.</>;
    } else if (state.mustFlip) {
      text = "Turn over one of your face-down cards.";
    } else if (state.held !== null) {
      text =
        state.heldFrom === "discard"
          ? "Choose a card to swap it with."
          : "Swap it into your grid, or throw it away.";
    } else {
      text = "Take the top discard, or draw a card.";
    }
  }

  return <p className="prompt">{text}</p>;
}

function RoundOver({
  state,
  me,
  busy,
  act,
}: {
  state: PublicState;
  me: PublicPlayer;
  busy: boolean;
  act: (m: { type: "nextRound" }) => void;
}) {
  const over = state.phase === "gameOver";
  const best = Math.min(...state.players.map((p) => p.total));
  const winners = state.players.filter((p) => p.total === best);

  return (
    <div className="panel" style={{ textAlign: "center" }}>
      <p className="eyebrow">{over ? "Game over" : `Round ${state.round} scored`}</p>
      <h2 style={{ margin: "8px 0 14px" }}>
        {over
          ? winners.length === 1
            ? `${winners[0].name} wins on ${best}`
            : `Tied on ${best}`
          : "Everyone's cards are face up."}
      </h2>

      {state.results && (
        <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", marginBottom: 16 }}>
          {state.results.map((r) => {
            const p = state.players.find((x) => x.id === r.playerId)!;
            return (
              <span key={r.playerId} className="btn" style={{ cursor: "default" }}>
                {p.name} <strong>+{r.scored}</strong>
                {r.doubled && <span style={{ color: "var(--danger)" }}> (doubled)</span>}
              </span>
            );
          })}
        </div>
      )}

      {over ? (
        <Link href="/" className="btn primary" style={{ textDecoration: "none" }}>
          Start a new game
        </Link>
      ) : me.isHost ? (
        <button className="btn primary" disabled={busy} onClick={() => act({ type: "nextRound" })}>
          Deal round {state.round + 1}
        </button>
      ) : (
        <p style={{ color: "var(--muted)" }}>Waiting for the host to deal the next round.</p>
      )}
    </div>
  );
}

function Scoreboard({ state }: { state: PublicState }) {
  const rounds = Math.max(...state.players.map((p) => p.rounds.length), 0);
  const best = Math.min(...state.players.map((p) => p.total));

  return (
    <div className="panel">
      <p className="eyebrow" style={{ marginBottom: 10 }}>
        Scores · first to {state.targetScore} ends it, lowest total wins
      </p>
      <div style={{ overflowX: "auto" }}>
        <table className="board">
          <thead>
            <tr>
              <th>Player</th>
              {Array.from({ length: rounds }, (_, i) => (
                <th key={i}>R{i + 1}</th>
              ))}
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {state.players.map((p) => (
              <tr key={p.id} className={p.total === best && rounds > 0 ? "leader" : ""}>
                <td>{p.name}</td>
                {Array.from({ length: rounds }, (_, i) => (
                  <td key={i}>{p.rounds[i] ?? "—"}</td>
                ))}
                <td>
                  <strong>{p.total}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
