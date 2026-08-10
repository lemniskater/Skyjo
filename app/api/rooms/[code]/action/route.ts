import { NextResponse } from "next/server";
import {
  RuleError,
  discardHeld,
  drawCard,
  flipInitial,
  flipOwn,
  nextRound,
  place,
  redact,
  startRound,
  takeDiscard,
} from "@/lib/engine";
import { loadRoom, mutateRoom } from "@/lib/db";
import { authenticate } from "@/lib/auth";
import { normaliseCode } from "@/lib/ids";
import { fail } from "@/lib/respond";
import type { GameState } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Action =
  | { type: "start" }
  | { type: "flipInitial"; index: number }
  | { type: "takeDiscard" }
  | { type: "draw" }
  | { type: "place"; index: number }
  | { type: "discardHeld" }
  | { type: "flipOwn"; index: number }
  | { type: "nextRound" };

function gridIndex(value: unknown): number {
  const i = Number(value);
  if (!Number.isInteger(i) || i < 0 || i > 11) throw new RuleError("That isn't one of your spaces.");
  return i;
}

/**
 * Every move in the game funnels through here. The client sends intent only —
 * it never sends card values, and it can't act for anyone but itself.
 */
export async function POST(req: Request, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code: raw } = await ctx.params;
    const code = normaliseCode(raw);

    const row = await loadRoom(code);
    if (!row) return NextResponse.json({ error: "That room code doesn't exist." }, { status: 404 });
    const me = authenticate(row.state, req);

    const action = (await req.json()) as Action;

    const apply = (s: GameState) => {
      switch (action.type) {
        case "start":
          if (s.hostId !== me.id) throw new RuleError("Only the host can start the game.");
          if (s.phase !== "lobby") throw new RuleError("The game has already started.");
          startRound(s);
          break;
        case "flipInitial":
          flipInitial(s, me.id, gridIndex(action.index));
          break;
        case "takeDiscard":
          takeDiscard(s, me.id);
          break;
        case "draw":
          drawCard(s, me.id);
          break;
        case "place":
          place(s, me.id, gridIndex(action.index));
          break;
        case "discardHeld":
          discardHeld(s, me.id);
          break;
        case "flipOwn":
          flipOwn(s, me.id, gridIndex(action.index));
          break;
        case "nextRound":
          if (s.hostId !== me.id) throw new RuleError("Only the host can deal the next round.");
          nextRound(s);
          break;
        default:
          throw new RuleError("Unknown move.");
      }
    };

    const state = await mutateRoom(code, apply);
    return NextResponse.json({ state: redact(state, me.id) });
  } catch (err) {
    return fail(err);
  }
}
