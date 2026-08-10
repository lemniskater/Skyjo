import type { GameState } from "./engine";

export class AuthError extends Error {}

/** A player proves who they are with a secret the server issued at join time. */
export function authenticate(state: GameState, req: Request) {
  const id = req.headers.get("x-skyjo-id") ?? "";
  const secret = req.headers.get("x-skyjo-secret") ?? "";
  const player = state.players.find((p) => p.id === id);
  if (!player || player.secret !== secret) {
    throw new AuthError("You're not seated at this table.");
  }
  return player;
}
