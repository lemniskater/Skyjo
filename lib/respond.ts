import { NextResponse } from "next/server";
import { RuleError } from "./engine";
import { AuthError } from "./auth";
import { Conflict, NotFound } from "./db";

/** Turn a thrown error into a message a player can actually act on. */
export function fail(err: unknown) {
  if (err instanceof RuleError) return NextResponse.json({ error: err.message }, { status: 400 });
  if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 403 });
  if (err instanceof NotFound) return NextResponse.json({ error: err.message }, { status: 404 });
  if (err instanceof Conflict) return NextResponse.json({ error: err.message }, { status: 409 });
  console.error(err);
  return NextResponse.json({ error: "Something went wrong on our side." }, { status: 500 });
}
