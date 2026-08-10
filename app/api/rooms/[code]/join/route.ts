import { NextResponse } from "next/server";
import { addPlayer, redact } from "@/lib/engine";
import { loadRoom, mutateRoom } from "@/lib/db";
import { cleanName, normaliseCode, token } from "@/lib/ids";
import { fail } from "@/lib/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Take a seat, or pick your seat back up after a refresh. */
export async function POST(req: Request, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code: raw } = await ctx.params;
    const code = normaliseCode(raw);
    const body = await req.json();
    const name = cleanName(body?.name);

    const existing = await loadRoom(code);
    if (!existing) return NextResponse.json({ error: "That room code doesn't exist." }, { status: 404 });

    // Rejoining: the browser still holds a valid seat for this room.
    const priorId = String(body?.playerId ?? "");
    const priorSecret = String(body?.secret ?? "");
    const seat = existing.state.players.find((p) => p.id === priorId && p.secret === priorSecret);
    if (seat) {
      return NextResponse.json({
        code,
        playerId: seat.id,
        secret: seat.secret,
        state: redact(existing.state, seat.id),
      });
    }

    if (!name) return NextResponse.json({ error: "Enter a name first." }, { status: 400 });

    const id = token();
    const secret = token();
    const state = await mutateRoom(code, (s) => addPlayer(s, id, secret, name));
    return NextResponse.json({ code, playerId: id, secret, state: redact(state, id) });
  } catch (err) {
    return fail(err);
  }
}
