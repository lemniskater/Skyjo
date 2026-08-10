"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import type { PublicState } from "./engine";

export interface Seat {
  playerId: string;
  secret: string;
  name: string;
}

/* ------------------------------------------------------------------ */
/* Seat storage                                                        */
/* ------------------------------------------------------------------ */

const seatKey = (code: string) => `skyjo:seat:${code}`;

export function readSeat(code: string): Seat | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(seatKey(code));
    return raw ? (JSON.parse(raw) as Seat) : null;
  } catch {
    return null;
  }
}

export function saveSeat(code: string, seat: Seat): void {
  try {
    window.localStorage.setItem(seatKey(code), JSON.stringify(seat));
    window.localStorage.setItem("skyjo:name", seat.name);
  } catch {
    /* private browsing — the seat just won't survive a refresh */
  }
}

export function rememberedName(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem("skyjo:name") ?? "";
  } catch {
    return "";
  }
}

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */

export class ApiError extends Error {}

async function call<T>(path: string, init: RequestInit = {}, seat?: Seat | null): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (seat) {
    headers["x-skyjo-id"] = seat.playerId;
    headers["x-skyjo-secret"] = seat.secret;
  }
  const res = await fetch(path, { ...init, headers, cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body?.error ?? "That didn't work. Try again.");
  return body as T;
}

export function createRoom(name: string) {
  return call<{ code: string; playerId: string; secret: string; state: PublicState }>(
    "/api/rooms",
    { method: "POST", body: JSON.stringify({ name }) },
  );
}

export function joinRoom(code: string, name: string, seat?: Seat | null) {
  return call<{ code: string; playerId: string; secret: string; state: PublicState }>(
    `/api/rooms/${code}/join`,
    {
      method: "POST",
      body: JSON.stringify({ name, playerId: seat?.playerId, secret: seat?.secret }),
    },
  );
}

/* ------------------------------------------------------------------ */
/* Live sync                                                           */
/* ------------------------------------------------------------------ */

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Anon key only. This client can read the change bell and nothing else. */
const bell =
  supabaseUrl && supabaseAnon
    ? createClient(supabaseUrl, supabaseAnon, {
        auth: { persistSession: false },
        realtime: { params: { eventsPerSecond: 5 } },
      })
    : null;

export type Move =
  | { type: "start" }
  | { type: "flipInitial"; index: number }
  | { type: "takeDiscard" }
  | { type: "draw" }
  | { type: "place"; index: number }
  | { type: "discardHeld" }
  | { type: "flipOwn"; index: number }
  | { type: "nextRound" };

export function useGame(code: string, seat: Seat | null) {
  const [state, setState] = useState<PublicState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const seatRef = useRef(seat);
  seatRef.current = seat;

  const refresh = useCallback(async () => {
    const s = seatRef.current;
    if (!s) return;
    try {
      const body = await call<{ state: PublicState }>(`/api/rooms/${code}`, {}, s);
      setState(body.state);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
    }
  }, [code]);

  const act = useCallback(
    async (move: Move) => {
      const s = seatRef.current;
      if (!s) return;
      setBusy(true);
      try {
        const body = await call<{ state: PublicState }>(
          `/api/rooms/${code}/action`,
          { method: "POST", body: JSON.stringify(move) },
          s,
        );
        setState(body.state);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "That didn't work. Try again.");
        void refresh();
      } finally {
        setBusy(false);
      }
    },
    [code, refresh],
  );

  useEffect(() => {
    if (!seat) return;
    void refresh();

    // Realtime tells us *that* something changed; we then refetch our own
    // redacted view. The table row itself is never broadcast.
    const channel = bell
      ?.channel(`skyjo:${code}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "room_pings", filter: `code=eq.${code}` },
        () => void refresh(),
      )
      .subscribe((status) => setLive(status === "SUBSCRIBED"));

    // Fallback so the game still works if the socket drops.
    const poll = setInterval(() => void refresh(), 5000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);

    return () => {
      clearInterval(poll);
      window.removeEventListener("focus", onFocus);
      if (channel) void bell?.removeChannel(channel);
    };
  }, [code, seat, refresh]);

  return { state, error, setError, live, busy, act, refresh };
}
