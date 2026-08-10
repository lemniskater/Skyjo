import { type SupabaseClient, createClient } from "@supabase/supabase-js";
import type { GameState } from "./engine";

let client: SupabaseClient | null = null;

/**
 * Server-only client, built on first use so a build without env vars still
 * succeeds. The service role key must never reach the browser.
 */
export function admin(): SupabaseClient {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy .env.example to .env.local and fill it in.",
    );
  }
  client = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

export async function loadRoom(
  code: string,
): Promise<{ state: GameState; version: number } | null> {
  const { data, error } = await admin()
    .from("rooms")
    .select("state, version")
    .eq("code", code)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { state: data.state as GameState, version: data.version as number };
}

export async function insertRoom(code: string, state: GameState): Promise<void> {
  const { error } = await admin().from("rooms").insert({ code, state, version: 0 });
  if (error) throw error;
  await admin().from("room_pings").upsert({ code, version: 0, updated_at: new Date().toISOString() });
}

/**
 * Read, change, write — with an optimistic version check so two players
 * acting at the same instant can't overwrite each other.
 */
export async function mutateRoom(
  code: string,
  apply: (state: GameState) => void,
): Promise<GameState> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await loadRoom(code);
    if (!row) throw new NotFound("That room code doesn't exist.");

    const next = structuredClone(row.state);
    apply(next); // rule violations throw and abort before any write

    const version = row.version + 1;
    const { data, error } = await admin()
      .from("rooms")
      .update({ state: next, version, updated_at: new Date().toISOString() })
      .eq("code", code)
      .eq("version", row.version)
      .select("code");

    if (error) throw error;
    if (data && data.length > 0) {
      await ring(code, version);
      return next;
    }
    // Someone else wrote first. Re-read and try again.
    await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
  }
  throw new Conflict("The table is busy — try that again.");
}

/** Nudge every subscribed client to refetch. Never blocks the move. */
async function ring(code: string, version: number): Promise<void> {
  try {
    await admin()
      .from("room_pings")
      .upsert({ code, version, updated_at: new Date().toISOString() });
  } catch {
    // Clients poll as a fallback, so a failed ping is not fatal.
  }
}

/** Delete rooms (and their ping rows) untouched for longer than maxAgeMs. */
export async function deleteIdleRooms(maxAgeMs: number): Promise<string[]> {
  const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
  const { data, error } = await admin()
    .from("rooms")
    .delete()
    .lt("updated_at", cutoff)
    .select("code");
  if (error) throw error;

  const codes = (data ?? []).map((row) => row.code as string);
  if (codes.length > 0) {
    await admin().from("room_pings").delete().in("code", codes);
  }
  return codes;
}

export class NotFound extends Error {}
export class Conflict extends Error {}
