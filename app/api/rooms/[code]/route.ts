import { NextResponse } from "next/server";
import { redact } from "@/lib/engine";
import { loadRoom } from "@/lib/db";
import { authenticate } from "@/lib/auth";
import { normaliseCode } from "@/lib/ids";
import { fail } from "@/lib/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The current table, with every card this player isn't allowed to see stripped out. */
export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const row = await loadRoom(normaliseCode(code));
    if (!row) return NextResponse.json({ error: "That room code doesn't exist." }, { status: 404 });
    const player = authenticate(row.state, req);
    return NextResponse.json({ state: redact(row.state, player.id), version: row.version });
  } catch (err) {
    return fail(err);
  }
}
