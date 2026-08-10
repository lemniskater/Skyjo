# Skyjo

Online Skyjo you can play with friends over a room code. Next.js on Vercel,
Supabase for state and live sync.

## How it's put together

The rules live in `lib/engine.ts` as a pure, dependency-free module — no
network, no framework, no randomness you can't seed. `lib/engine.test.ts`
plays 100 full games against it and checks after every single action that all
150 cards are still accounted for.

Everything else exists to get that engine safely in front of several browsers
at once:

- **The server is the only place the game state exists.** Clients send intent
  (`{ type: "place", index: 7 }`), never card values. A move is rejected if it
  isn't your turn, isn't legal, or isn't signed with the secret the server
  issued you at join time.
- **Face-down cards never reach the browser.** Every response goes through
  `redact()`, which replaces hidden cards with `{ up: false }`. You cannot
  cheat by opening devtools, because your opponents' cards were never sent.
- **Two tables, on purpose.** `rooms` holds the real state with RLS on and no
  policies, so only the service-role key can touch it. `room_pings` is a
  public "something changed" bell with no game data in it — that's what
  browsers subscribe to over Realtime, and then they refetch their own
  redacted view.
- **Writes use an optimistic version check**, so two players clicking at the
  same instant can't overwrite each other. Clients also poll every 5s, so the
  game still works if the websocket drops.

## Setup

**1. Supabase.** Create a free project, open the SQL editor, paste in
`supabase/schema.sql`, run it.

**2. Environment.** Copy `.env.example` to `.env.local` and fill in the three
values from Project Settings → API:

```
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
```

The service role key bypasses RLS. It's only read in server code — never
prefix it with `NEXT_PUBLIC_`.

**3. Run it.**

```bash
npm install
npm test      # 100 simulated games
npm run dev
```

**4. Deploy.** Push to GitHub, import the repo at vercel.com, and add the same
three variables (plus `CRON_SECRET`, any random string) under Settings →
Environment Variables. Vercel detects Next.js on its own, including the daily
cron job in `vercel.json` that clears idle rooms; there's nothing else to
configure.

## Rules implemented

- 150-card deck: five −2s, ten −1s, fifteen 0s, ten each of 1–12
- 3×4 grid per player, two cards turned up to start, highest sum opens
- Take the discard (must swap) or draw (swap, or throw away and flip one)
- Three matching face-up cards in a column are removed from the grid
- Round ends when a player's grid is fully face up; everyone else gets one
  last turn
- The closer's score doubles unless it's *strictly* the lowest — a tie counts
  against them, and a score of zero or less is never doubled
- Cards revealed at the end still clear matching columns
- Game ends when someone reaches 100; lowest total wins
- From round two on, the previous round's closer opens

## Things you might want to add

- A rate limit on room creation
- Reconnect grace / kicking players who leave mid-round
- Sound, and a "last move" highlight on opponents' grids
