import { NextResponse } from "next/server";
import { addPlayer, createGame, redact } from "@/lib/engine";
import { insertRoom, loadRoom } from "@/lib/db";
import { cleanName, roomCode, token } from "@/lib/ids";
import { fail } from "@/lib/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Open a new table and seat the host. */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const name = cleanName(body?.name);
    if (!name) return NextResponse.json({ error: "Enter a name first." }, { status: 400 });

    let code = "";
    for (let i = 0; i < 8; i++) {
      const candidate = roomCode();
      if (!(await loadRoom(candidate))) {
        code = candidate;
        break;
      }
    }
    if (!code) return NextResponse.json({ error: "Couldn't find a free room code." }, { status: 503 });

    const id = token();
    const secret = token();
    const state = createGame(code);
    addPlayer(state, id, secret, name);
    await insertRoom(code, state);

    return NextResponse.json({ code, playerId: id, secret, state: redact(state, id) });
  } catch (err) {
    return fail(err);
  }
}
