# Stack Lab — falling-block puzzle study with a KL-budgeted experience director

Web study (static site, GitHub Pages): participants play an original falling-block puzzle (9 × 18 field, own visual
design) for 45 s practice + 2 × 90 s, one game with the fair generator (uniform i.i.d. pieces) and one with the
AI director, plus an optional 60 s bonus game. Researcher: Ahyun Lee, Assistant Professor, Department of
Intelligence Media Engineering, Hanbat National University (ahyun@hanbat.ac.kr).

## Method in one paragraph
At every spawn the director chooses the piece that enters the preview. It estimates, by short Monte-Carlo rollouts
with an online-fitted player model (Boltzmann over a linear placement heuristic; skill = inverse temperature),
the experience utility Q(c) of each candidate piece: realised suspense (sum of squared changes of the belief
P(reach the line goal in time)) plus a pull of that belief toward 0.6. It samples from pi(c) ∝ pi0(c) exp(eta Q(c)) and caps the
cumulative KL(pi || pi0) at a budget B on every play-through. By the chain rule and Pinsker's inequality, no test on
the piece sequence (by the player or an auditor) separates directed from fair play with advantage above sqrt(B/2).

Conditions (one per participant, against fair, order randomised): `kl_low` B=0.3, `kl_high` B=2.5,
`greedy` (argmax, no budget).

## Files
| path | what |
|---|---|
| `index.html`, `css/`, `js/app.js` | study flow (consent, how-to, practice, games, questions, bonus, upload, debrief) |
| `js/core.js` | rules, player model, belief observer, director (shared with the simulations) |
| `js/game.js` | real-time game loop and telemetry |
| `js/config.js` | **edit before the study**: phase (pilot/main), data endpoint, IRB number/contact, durations, conditions |
| `js/engine.js` | generated browser bundle of core.js + game.js (`node tools/build.mjs`) |
| `apps_script/` | Google Apps Script data receiver + setup steps |
| `sim/` | node simulations (`sim_director.mjs`) and the browser tests (`browser_test.mjs` bots, `human_path_test.mjs` real key events) |

## Test modes (URL flags)
`?debug` director HUD · `?bot` auto-play and auto-answer · `?fast` short games · `?cond=kl_high&order=fair-first`
fixed assignment · `?endpoint=URL` override the data endpoint. Runs with any of `debug/bot/fast` are marked `test`.

## Local run
Double-click `index.html` (works from file://). After editing `js/core.js` or `js/game.js` run `node tools/build.mjs`
to regenerate `js/engine.js` (the browser bundle). `js/config.js` and `js/app.js` are plain scripts: no build needed.
