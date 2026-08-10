# Skyjo — project notes for Claude

Online multiplayer Skyjo. Next.js (App Router) on Vercel, Supabase for state
and live sync. Players share a four-character room code.

## Commands

```bash
npm install
npm test          # 100 simulated games against the rules engine
npm run dev       # http://localhost:3000
npm run build
```

`npm test` runs `lib/engine.test.ts` under `node --experimental-strip-types`,
so it needs Node 22+ and no build step.

## Layout

```
lib/engine.ts      pure rules — no imports, no I/O, no framework
lib/engine.test.ts self-play harness + rule assertions
lib/db.ts          Supabase access, optimistic version checks
lib/auth.ts        per-player secret check
lib/client.ts      browser: seat storage, API calls, live-sync hook
app/api/rooms/     create / read / join / act
components/        Table.tsx (game screen), Cards.tsx (grid + animations)
supabase/schema.sql
```

## Invariants — do not break these

**1. Face-down card values never leave the server.** Every response passes
through `redact()` in `lib/engine.ts`, which turns hidden cards into
`{ up: false }`. If you add a field to `GameState`, decide explicitly whether
it belongs in `PublicState`. Sending the raw state to the client would let
anyone read their opponents' cards from devtools. This is the single most
important property of the codebase.

**2. `lib/engine.ts` stays pure.** No `fetch`, no Supabase, no React, no
`next/*`. It takes an optional seeded `rng` so games are reproducible. Keeping
it pure is what makes `npm test` possible — don't import framework code into
it to save a few lines.

**3. The client sends intent, never data.** Moves look like
`{ type: "place", index: 7 }`. The server decides what card that is. Never
accept a card value, a score, or a player id from the request body — the
player id comes from the authenticated header.

**4. Every write goes through `mutateRoom()`.** It re-reads, applies, and
writes with a version check so simultaneous moves can't clobber each other.
Don't write to the `rooms` table directly.

**5. `SUPABASE_SERVICE_ROLE_KEY` is server-only.** It bypasses RLS. Never
prefix it with `NEXT_PUBLIC_`, never import `lib/db.ts` from a client
component.

**6. Two tables, deliberately.** `rooms` has RLS on with *no policies*, so the
anon key can't read it. `room_pings` is a public change-notification bell with
no game data in it — that's what browsers subscribe to. Don't "simplify" this
by adding a read policy to `rooms` or by broadcasting state over Realtime.

## After changing rules

Run `npm test`. The harness asserts after **every action** that all 150 cards
are still accounted for across grids, draw pile, discard, and hand. If you add
a rule, add an assertion for it — the fiddly ones are:

- The closer's score doubles only if it is *not strictly* the lowest. A tie
  counts against them, and a score of zero or less is never doubled.
- Columns of three matching face-up cards are removed — including columns that
  only complete when everything is revealed at the end of a round.
- From round two on, the previous round's closer opens, not the highest-sum
  player.

## Environment

`.env.local`, from `.env.example`:

```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
```

`lib/db.ts` builds its client lazily, so `npm run build` works without them.

## Style

Hand-written CSS in `app/globals.css` — no Tailwind. Card colours follow the
physical game: blues are good, red is bad. UI copy is sentence case, plain
verbs, and says what will happen ("Take a seat", not "Submit").
