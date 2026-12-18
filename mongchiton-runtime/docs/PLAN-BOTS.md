# Plan: world bots that play like other players

Status: **decisions D1-D6 answered; T1 and T2 are ready.** Nothing is implemented.

## Goal

- **Outcome:** with one human online, the world feels inhabited. A configurable number of bot
  characters are logged in and **play the game the way a player does**: they start at level 1,
  follow the quest chain (talk to the NPC, accept, go kill/collect/find, come back, hand in, take
  the next one), grind between quests when they are under-levelled, die and revive, spend points and
  wear better gear as they level, chat a little, answer team and friend requests, and show up
  wherever the client lists players (AOI, scene player list, rankings, friend presence). To the
  client a bot is an ordinary player.
- **Constraints:**
  - `client/` and `client-readable/` stay untouched. No client patch is needed: the client already
    draws other players from S103/S105/S108 and the panels.
  - A bot goes through the **same server code as a human**. It sends the C-packets a client would
    send and receives the S-packets a client would get. No second copy of movement, combat or
    quest rules.
  - Bots are **local rules** (like `solo-rules.json`). Names, chat lines and behaviour are authored
    and marked local. No monster, quest or item data is invented.
  - The human player's experience comes first. Bots never take the player's quest mobs or drops,
    never start PK, and pause when no human is online.
  - Off with one switch (`BOTS=0`, or `bots.enabled:false`). Production behaviour with bots off is
    unchanged byte for byte.
  - The test suite stays green at every task. Spawning tests get their own ports.
- **Non-goals (this plan):** LLM-driven chat, bots that trade or run stalls, guild wars, bots in
  dungeons with the player, replacing the existing Liên Đấu arena bots (`arena.cjs`), any
  production/multi-human server use.
- **Budget:** 6 tasks of work, one at a time. Each task ends with `npm test` green and a short
  in-browser check. At most 3 attempts on any one failing step, then stop and report. At most 2
  replans before asking the user.

## What the code already gives us (verified 2026-12-18)

| Piece | Where | Use for bots |
|---|---|---|
| Arena bots: puppet actors drawn as players (S103 kind 1), greedy step, skill 50000 | `gameplay/arena.cjs` 215-325 | Proof that the client draws a server-made player fine. Too thin for world bots: not in `clients`, not a role, invisible to team/friend/ranking |
| Stand-ins: saved characters on a reserved account that can't log in | `gameplay/solo.cjs`, `data/solo-rules.json` | Pattern for the bot account (`#bot`) |
| Auto-play (treo máy): target choice, skill rotation, cast via the real cast path, loot, supply | `gameplay/auto.cjs` | The bot's combat brain, as is |
| Per-socket dispatch: hello, scene ready, walk, portal, chat, then `gameplay.handle` | `app.cjs` 552-800, **inside the `wss.on("connection")` closure** | Must be pulled out into a function so a bot can feed it frames (T1) |
| `send(ws, …)` only needs `readyState`, `bufferedAmount`, `send(buf)` | `app.cjs` 391 | A virtual socket only needs these three plus `close()` |
| Quests run entirely on the server: C300 talk, C302 accept, C303 talk objective, C304 hand in; S321/S322 carry every definition and progress; each objective has `sceneId`, `x`, `y` | `gameplay/tasks.cjs`, `data/tasks.json` (541 quests, 409 main) | The bot's quest brain reads the same S321/S322 a client gets and sends the same C-packets. Objective kinds in the catalog: 231 kill (1), 240 find NPC (2), 91 collect (3), 4 catch mount (8), 3 generic (52/53) |
| Quest spawns: elite targets spawned privately next to whoever holds the quest | `gameplay/quest-spawns.cjs` | A bot gets its own private spawn, so it never competes with the player for those 69 quests |
| Collision grid with `canStep` / `solid` | `map/collision.cjs` | Input for a pathfinder |
| Scene graph: `scenes.get(id).trans` portals | `resolved-data/scene/*.json` | Travel between maps |

**Gaps found:**
1. **No pathfinder.** The human client paths for itself. Auto-play asks the client to walk with
   S1135 (`auto.cjs` "move to target"), and monster AI and arena bots step greedily, so they get
   stuck on walls. Bots need A* on the grid, plus BFS over portals between scenes.
2. **Login needs a session token** (`/api/login` ticket, then hello C1). A bot needs an internal
   attach path that does the same work without a token.
3. **Things the client normally answers:** S102 (enter scene) → C2 scene ready; S1135 → walk; death
   prompt → C801; S437 team invite → accept; S405 friend request → C394.

## Design (recommended: virtual client)

A bot = a saved role on account `#bot` + a `VirtualSocket` + a `Brain`.

```
BotManager (server/src/bots/manager.cjs)
  ├─ spawn / despawn, population target per scene band, pause when 0 humans
  ├─ VirtualSocket  { readyState:1, bufferedAmount:0, send(buf) → brain.inbox, close() }
  │     joins `clients`, goes through attach(ws, role) and dispatch(ws, frames) from app.cjs
  └─ Brain (server/src/bots/brain.cjs), ticked every 250 ms, a goal stack:
        quest  ─ pick the next quest (main chain first, by premise; side quests in level range)
               ├ go to acceptNpc (path + portals) → C300 → C302
               ├ per objective: kill → travel to objective scene/x,y, auto-play limited to that cfgId
               │                find → walk to NPC → C300 → C303
               │                collect → hunt the `drop.monsters`, loot via auto-play
               │                buy (kind 9) → shop NPC; catch (8), generic (52/53) → abandon, try another
               └ go to endNpc → C300 → C304 → next quest (S324 chain at the same NPC)
        grind  ─ under the next quest's level: hunt a map in range until it is reached
        town   ─ rest, sell/repair, idle walk, chat; also the "between sessions" look
        reacts to inbox: S102→C2, S1135→path+walk, death→C801, invites→accept, chat→maybe reply
        human pacing: dialog "reading" pauses, a few idle stops, not every bot at the optimum
```

Quest progress is ordinary role state (`role.tasks`), so a bot's quest log, rewards and EXP all go
through `tasks.cjs` unchanged. The bot learns quest definitions the same way the client does, from
the S321 it receives, and never reads `tasks.json` directly, so it cannot do anything a player can't.

Rejected alternative: **extend the arena puppet actors** to the world. Cheaper, but a puppet is not
in `clients` and has no role in the systems, so team, friend, chat, ranking and PK would each need a
special case. That is a second copy of the rules, which the constraints rule out.

## Decisions (answered by the user, 2026-12-18)

| id | question | decision |
|----|----------|----------|
| D1 | How many bots? | The user asked for this Mac's limit first; measured below. **Default 50, configurable, hard cap 150.** At most 20 bots on any one scene, so the player's browser never has to draw a crowd |
| D2 | Do bots keep progress, and how fast do they grow? | **Free.** Saved roles, normal EXP (no `expScale`, no level cap). They may outgrow the player |
| D3 | Rankings, friends, team, marriage, master? | **Yes** to rankings, friends and team. Marriage and mentor keep using the existing stand-ins |
| D4 | PK | **Never first.** On a PK map a bot fights back when hit |
| D5 | Chat | **Canned Vietnamese lines** (local file), plus a reply when the player says its name |
| D6 | Level spread | **Normal distribution with the player at the 10th percentile** (90% of bots are above the player). See "Level distribution" |

### D1 measurement: what this Mac can carry

Apple M4, 16 GB, Node 26. Fake players connected over real WebSockets, walked to monsters with a
BFS on the server's own collision grid, and fought with auto-play (S109/S214 seen; 254 of 300
gained EXP in the run). **Everyone was on one scene (20001) and in view of each other: the worst
case.** Each step was measured over 30 s. CPU is the server process (Node runs the game logic on one
core). Latency is an HTTP round trip to `/healthz` through the same event loop, so it is how long a
player's packet waits.

| players | server CPU (one core) | RSS | latency p50 / p95 / max | packets/s to clients |
|---:|---:|---:|---|---:|
| 0 | 1% | 110 MB | 1.9 / 2.3 / 3 ms | 0 |
| 25 | 17% | 145 MB | 1.5 / 3.6 / 12 ms | 4,342 |
| 50 | 26% | 162 MB | 1.1 / 4.6 / 13 ms | 12,771 |
| 100 | 34% | 185 MB | 0.5 / 6.8 / 23 ms | 35,140 |
| 150 | 44% | 189 MB | 0.5 / 17 / 40 ms | 65,351 |
| 200 | 58% | 228 MB | 0.5 / 33 / 72 ms | 99,284 |
| 300 | 84% | 278 MB | 16 / 83 / 318 ms | 159,092 |

Memory never matters. The cost is packets, and it grows with how many characters see each other
(roughly n² on one scene). Up to 100 the server stays smooth (p95 under 10 ms). 150-200 is playable
with some jitter. 300 on one scene lags (p95 83 ms, spikes of 300 ms). Bots spread over many maps
cost much less than this, and a bot's virtual socket skips the WebSocket send, so the real numbers
will be lower. The other limit is the **browser**, which has to draw every character in view. That
is why the per-scene cap of 20 matters more than the total.

Found while measuring (for T4): `C1121 [1]` while auto-play is already on only unpauses it and keeps
the old centre (`auto.cjs` keeps `a.x/a.y` when `ws.auto.scene === r.scene`). A bot that moved to a
new spot must send `C1121 [0]` then `[1]`, as a player does by toggling the button. Auto-play only
looks within 20 tiles of that centre, so a bot must first walk to the monsters, and straight-line
walking hits walls. The pathfinder (T2) is therefore required. The load-test client (BFS + auto)
is a working prototype of both.

### Level distribution (D6)

When a bot is created, its level is drawn from a normal distribution placed so that the player's
current level `L` sits at the 10th percentile:

```
sigma = max(5, 0.2 * L)
mu    = L + 1.2816 * sigma        (1.2816 = z of the 90th percentile)
level = clamp(round(normal(mu, sigma)), 1, 200)
```

| player level L | sigma | mu | about 80% of new bots between |
|---:|---:|---:|---|
| 1 | 5 | 7 | 1 and 14 |
| 10 | 5 | 16 | 10 and 23 |
| 30 | 6 | 38 | 30 and 45 |
| 60 | 12 | 75 | 60 and 91 |
| 100 | 20 | 126 | 100 and 151 |

`sigma` and the percentile are local values in `bots.json`. A bot created at level N gets what a
player of level N would have: the main-chain quests below N marked done, the gear tier and skills
for N, and its potential points spent. Bots grow freely (D2), so the distribution applies to new
bots only (first start, a raised count, or a replacement). It is not enforced afterwards.

## Done when

- [ ] `BOTS=0` (or bots disabled): the full test suite passes, and served bytes and packets are
      unchanged from today.
- [ ] With the defaults, 50 bots log in within 10 s of the first human login and show in the scene
      player list (C432/S439) and the ranking panel.
- [ ] A bot walks from Tương Dương to a hunting map through portals, never stands inside a wall,
      kills monsters with the real cast path and gains EXP. This is checked by a spawning test that
      watches its S105/S109 packets.
- [ ] A bot that dies revives (C801) and goes back to hunting.
- [ ] A new bot finishes the first 10 main quests on its own (accept, kill/find/collect, hand in),
      seen in its `role.tasks.completed` and its S324 results, in a spawning test.
- [ ] Over a 1-hour run with 50 bots, no bot is stuck: each one has completed a quest, gained a
      level or changed map in the last 15 minutes (stuck detector logs and resets it otherwise).
- [ ] A quest kind the bot can't do (8, 51-53) is abandoned or skipped. It never blocks the bot.
- [ ] A team invite to a bot is accepted, and the bot follows the leader and attacks the leader's target.
- [ ] Bots never kill a mob of the player's current quest within the player's view, and never pick
      up the player's protected drops (spawning test).
- [ ] 50 bots spread as configured: `/healthz` round-trip p95 under 10 ms and server CPU under 30% on
      this Mac (measured with fake players: 4.6 ms and 26% for 50 on one scene). 150 bots: p95 under 40 ms.
- [ ] New bots' levels follow D6: over 1,000 draws, 10% ± 2% are at or below the player's level.
- [ ] With 0 humans online, bots stop ticking. A save holds their last state.
- [ ] `docs/BOTS.md` and `docs/SOLO-PLAY.md` describe the rules, every local value is in
      `server/data/bots.json`, and admin can set the count and see each bot.

## Tasks

| id | title | status | depends_on | output | attempts | blocker |
|----|-------|--------|------------|--------|----------|---------|
| T1 | Pull per-socket handling out of the WS closure: `attach(ws, role)` (hello without a token) and `dispatch(ws, frames)`; the WS handler calls them. No behaviour change | ready | – | `app.cjs` refactor, existing tests green, new test that a fake socket can attach and move | 0 | |
| T2 | Pathfinding: A* on the collision grid (8-way, client `canStep`) and BFS across scene portals; encodes C10061 routes (≤120 steps, nibble directions) | pending | – (parallel with T1) | `map/pathfind.cjs` + unit tests on real scenes (Tương Dương, a hunting map) | 0 | |
| T3 | Bot core: `bots.json` (local), `#bot` account and role creation (name list, sect, sex, look), `VirtualSocket`, `BotManager` spawn/despawn/pause, Brain states town-idle + travel, answers S102→C2 | pending | T1, T2 | `server/src/bots/*`, spawning test (own port): bots appear, walk, change maps | 0 | |
| T4 | Hunting and growth: map choice by level from spawn data, auto-play config/start (C1120/C1121) with an optional cfgId filter, S1135 → path walk, death → C801, potential points, gear tier by level (reuse admin gear-set action), auto stop+start when moving to a new spot; keeps off the player's quest mobs and drops | pending | T3 | Brain grind state, tests for kill, EXP, revive, no-steal | 0 | |
| T5 | **Quests**: quest brain on top of T4. Learns definitions from S321/S322, picks the next quest (main chain by premise, then side quests in range), walks to NPCs, C300/C302/C303/C304, kill/collect via the T4 hunt with a target filter, buy (kind 9) at the shop, abandons kinds it can't do, follows S324 chains, grinds when under-levelled, stuck detector. D6 level draw and the catch-up for a bot created above level 1 | pending | T4 | Brain quest state, spawning test: a fresh bot clears the first 10 main quests | 0 | |
| T6 | Social: team invite accept + follow/assist, friend accept, chat lines and name mention reply, rankings presence, PK fight-back only | pending | T3 (T4 for assist) | Brain social handlers, `bots-chat.json`, tests | 0 | |
| T7 | Ops and docs: admin card (count, list with current quest/level, kick/respawn), `/healthz` bot count, 50- and 150-bot 1-hour soak (perf + stuck check), `docs/BOTS.md`, `SOLO-PLAY.md` update, README changelog | pending | T5, T6 | Admin UI, docs, perf and soak numbers recorded | 0 | |

Order: T1 and T2 can run side by side (different files). Then T3 → T4 → T5. T6 can start after T3
next to T4/T5 (it touches only social handlers), and T7 comes last. Each task is one commit, pushed to
`origin` (anhcvt/vlcm) only when the user asks.

## Risks and how each is handled

| Risk | Handling |
|---|---|
| T1 refactor breaks a subtle ordering (promise chain, `continue` inside the batch loop, kicks) | Move the code verbatim into a function and keep the WS handler's queue and budget around it. The 721 existing tests are the gate |
| Code that assumes a real socket (`ws.close`, `bufferedAmount`, `ping`, `maxConnections`, rate budget) | `VirtualSocket` implements the subset. Bots are not counted against `maxConnections` and skip the rate budget. `grep readyState/close(` audit in T3 |
| Cost: every tick loop walks `clients`, and every AOI move sends to observers | Brain ticks at 250 ms, not 50. A virtual socket's `send` decodes only the packet ids the brain listens to and drops the rest. Perf check in T6 |
| Bots steal kills/drops and the game feels worse | Hunting spots are chosen away from the player's position, quest mobs are excluded, and drop protection already exists (`drops.cjs`). Tested in T4 |
| Bots doing the same quest as the player crowd its field monsters | Field mobs respawn in 5 s (local rule). A bot on the player's current quest scene keeps 15+ tiles away from the player, or does another quest first. The 69 elite quests use private spawns, so there is no contention there |
| A quest needs something the bot can't see from packets (an item from an unusual source, an NPC on a scene with no path) | Stuck detector: no objective progress for 10 minutes → abandon (if `canAbandon`) or skip to another quest, and log the quest id for review |
| Bots flood the rankings (D2: they grow freely, D6: 90% start above the player) | Intended. The ranking panel shows the bots; a bots-off switch hides them again |
| Too many characters in the player's view for the browser | Per-scene cap (20) in `bots.json`; the manager moves extra bots to other maps of the same level band |
| Save file grows | 20 roles are small (a role is a few KB). `--reset` clears them like everything else |

## Progress

0/7 tasks complete · T1, T2 ready · verification not started

## Change log

- 2026-12-18: user answered D1-D6. D1 settled by a load test (fake players fighting on one scene,
  25-300): default 50, cap 150, 20 per scene. D2 free growth (EXP scale and level cap dropped). D6
  normal distribution with the player at the 10th percentile. Done-when and risks updated, and two
  auto-play findings (stop+start to move the centre, the pathfinder is required) added to T4.

- 2026-12-18: the user wants bots to do quests and play like a player. Quests became the bot's main
  loop: new task T5 (quest brain), old T5/T6 renumbered T6/T7, decision D6 (start spread), three new
  done-when checks (first 10 main quests, no stuck bot over an hour, unsupported kinds skipped) and
  two risks (quest monster crowding, stuck quests).

- 2026-12-18: first draft, after reading `arena.cjs`, `auto.cjs`, `solo.cjs`, `app.cjs` dispatch and
  `docs/SOLO-PLAY.md`.
