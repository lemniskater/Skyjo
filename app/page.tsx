"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, createRoom, joinRoom, rememberedName, saveSeat } from "@/lib/client";

/** Each letter wears one rung of the game's colour ladder, cold to hot. */
const WORDMARK = [
  { letter: "S", tone: "vn2" },
  { letter: "K", tone: "vz" },
  { letter: "Y", tone: "vlow" },
  { letter: "J", tone: "vmid" },
  { letter: "O", tone: "vhigh" },
];

const TONE_INK: Record<string, string> = {
  vn2: "#2a5cc0",
  vz: "#62bae4",
  vlow: "#4ca33c",
  vmid: "#efbb2a",
  vhigh: "#dc4630",
};

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState(rememberedName());
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"create" | "join" | null>(null);

  async function create() {
    if (!name.trim()) return setError("Enter a name first.");
    setBusy("create");
    setError(null);
    try {
      const res = await createRoom(name.trim());
      saveSeat(res.code, { playerId: res.playerId, secret: res.secret, name: name.trim() });
      router.push(`/room/${res.code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't open a room.");
      setBusy(null);
    }
  }

  async function join() {
    if (!name.trim()) return setError("Enter a name first.");
    const target = code.trim().toUpperCase();
    if (target.length < 4) return setError("Room codes are four characters.");
    setBusy("join");
    setError(null);
    try {
      const res = await joinRoom(target, name.trim());
      saveSeat(res.code, { playerId: res.playerId, secret: res.secret, name: name.trim() });
      router.push(`/room/${res.code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't join that room.");
      setBusy(null);
    }
  }

  return (
    <div className="shell">
      <div className="hero">
        <div className="wordmark" aria-label="Skyjo">
          {WORDMARK.map((l, i) => (
            <span
              key={l.letter}
              style={{ color: TONE_INK[l.tone], animationDelay: `${i * 70}ms` }}
              aria-hidden
            >
              {l.letter}
            </span>
          ))}
        </div>
        <p className="tagline">
          Twelve cards each, face down. Swap the bad ones out before someone else
          goes out first. Lowest score after everyone crosses 100 wins.
        </p>
      </div>

      {error && <div className="notice" style={{ maxWidth: 460, margin: "22px auto 0" }}>{error}</div>}

      <div style={{ maxWidth: 460, margin: "26px auto 0" }}>
        <input
          className="field"
          value={name}
          maxLength={14}
          placeholder="Your name"
          aria-label="Your name"
          onChange={(e) => setName(e.target.value)}
        />

        <div className="forms">
          <div className="panel" style={{ margin: 0 }}>
            <p className="eyebrow" style={{ marginBottom: 10 }}>
              Start a table
            </p>
            <button
              className="btn primary"
              style={{ width: "100%" }}
              onClick={create}
              disabled={busy !== null}
            >
              {busy === "create" ? "Dealing…" : "Open a room"}
            </button>
            <p style={{ color: "var(--muted)", fontSize: 13, margin: "10px 0 0" }}>
              You'll get a four-letter code to send your friends.
            </p>
          </div>

          <div className="panel" style={{ margin: 0 }}>
            <p className="eyebrow" style={{ marginBottom: 10 }}>
              Join a table
            </p>
            <input
              className="field code-field"
              value={code}
              maxLength={4}
              placeholder="CODE"
              aria-label="Room code"
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === "Enter" && join()}
            />
            <button
              className="btn"
              style={{ width: "100%" }}
              onClick={join}
              disabled={busy !== null}
            >
              {busy === "join" ? "Joining…" : "Sit down"}
            </button>
          </div>
        </div>
      </div>

      <div className="rules" style={{ maxWidth: 460, margin: "34px auto 0" }}>
        <h3>How a turn works</h3>
        <ul>
          <li>Take the top discard and swap it into your grid, or draw blind.</li>
          <li>A drawn card can instead be thrown away — then turn one of yours over.</li>
          <li>Three matching cards in a column leave your grid entirely. That's zero points.</li>
          <li>
            Go out first and you double your score unless it's the lowest at the table.
          </li>
        </ul>
      </div>
    </div>
  );
}
