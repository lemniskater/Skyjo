import { NextResponse } from "next/server";
import { deleteIdleRooms } from "@/lib/db";
import { fail } from "@/lib/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Vercel Cron hits this daily. Drops rooms nobody has touched in a day. */
export async function GET(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const deleted = await deleteIdleRooms(DAY_MS);
    return NextResponse.json({ deleted: deleted.length });
  } catch (err) {
    return fail(err);
  }
}
