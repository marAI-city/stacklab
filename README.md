# Stack Lab — falling-block puzzle study with a KL-budgeted experience director

Web study (static site, GitHub Pages): participants play an original falling-block puzzle (9 × 18 field, own visual
design) for 45 s practice + 2 × 90 s, one game with the fair generator (uniform i.i.d. pieces) and one with the
AI director, plus an optional 60 s bonus game. Researcher: Ahyun Lee, Assistant Professor, Department of
Intelligence Media Engineering, Hanbat National University (ahyun@hanbat.ac.kr).

## Method in one paragraph
At every spawn the director chooses the piece that enters the preview. Short Monte-Carlo rollouts with an online-fitted
player model give the utility Q(c) of each candidate: realised suspense (sum of squared changes of the modelled chance to
reach the line goal, a logistic model fitted to simulated games) plus a pull of that chance toward 0.6. The director samples
from pi(c) ∝ exp(eta Q(c)); the cumulative KL(pi || uniform) never exceeds a budget B on any play-through, which bounds what
any observer of the pieces can detect. Conditions: `kl_low` B=5, `kl_high` B=20, `greedy` (argmax, no budget), each
against the fair game in random order. A full board is emptied and play resumes after 3 s, so every game lasts 90 s.
The player model (skill and slip rate, estimated online) and the simulated players were revised after a five-person pilot; a guided key
practice precedes the 45 s practice game.

## Files
| path | what |
|---|---|
| `index.html`, `css/`, `js/app.js` | study flow (consent, how-to, practice, games, questions, bonus, upload, debrief) |
| `js/core.js` | rules, player model, belief observer, director (shared with the simulations) |
| `js/game.js` | real-time game loop and telemetry |
| `js/config.js` | **edit before the study**: phase (pilot/main), data endpoint, IRB number/contact, durations, conditions |
| `js/engine.js` | generated browser bundle of core.js + game.js (`node tools/build.mjs`) |
| `apps_script/` | Google Apps Script data receiver + setup steps |
| `sim/` | simulations in the real engine (`engine_effect.mjs`, `fit_belief.mjs`; results `sweep_v050.json`) and the browser tests (`browser_test.mjs` bots, `human_path_test.mjs` real key events) |

## Test modes (URL flags)
`?debug` director HUD · `?bot` auto-play and auto-answer · `?fast` short games · `?cond=kl_high&order=fair-first`
fixed assignment · `?endpoint=URL` override the data endpoint. Runs with any of `debug/bot/fast` are marked `test`.

## Local run
Double-click `index.html` (works from file://). After editing `js/core.js` or `js/game.js` run `node tools/build.mjs`
to regenerate `js/engine.js` (the browser bundle). `js/config.js` and `js/app.js` are plain scripts: no build needed.
