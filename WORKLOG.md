# Work log

### 2026-12-23 — project start (pivot from the fighting-game study, see 20261221_EC_PrefMPC/WORKLOG.md 39-41)
1. Reason for the pivot: AI-vs-AI fighting-game clips are not legible to lay viewers (unknown characters/moves), so the
   experience the controller tries to steer cannot be felt or measured; holistic "fun" utility also failed to beat
   simple baselines in the engine. New stage: an original falling-block puzzle (instantly legible: stack height =
   danger, line goal = progress) where the director controls the piece generator (chance node) under a KL budget.
2. Built the web study (static site for GitHub Pages): `js/core.js` (rules, player model, belief observer, director),
   `js/game.js` (real-time loop, telemetry), `js/app.js` (flow, rendering, keyboard + touch, probes, surveys, upload,
   debrief), `js/config.js` (researcher info filled in English; endpoint/IRB number still empty).
   Own design to avoid copying protected expression of a specific game: 9 x 18 field, own colours/cell style, own name.
3. Data: one JSON per participant (consent time, assignment, per-piece log with board code, director decisions with Q,
   pi, KL, eta, belief, player-model beta, key events, probes, blur pauses, questionnaires, demographics, bonus choice)
   + summary row; receiver = Google Apps Script (`apps_script/Code.gs`), idempotent on retries, local-storage resend.
4. Headless Chrome end-to-end test via CDP (`sim/browser_test.mjs`, `?bot&fast&debug`): full flow consent -> debrief in
   46 s, 83 KB data. Director decision ~10 ms in the browser.
5. IRB exemption package written as a doc (Claude Docs: "Stack Lab IRB 심의면제 신청 자료"): document list, exemption
   basis (시행규칙 제13조 — article text still to be verified at law.go.kr), form answers, consent text, all measures,
   recruitment notice, debrief, checklist.
6. Director simulation with bot players (`sim/sim_director.mjs`, results `sim/sim_v0.txt`).
7. Site runs from file:// (classic scripts + `js/engine.js` bundle from `tools/build.mjs`); `PHASE` flag (pilot/main).
8. Fewer questions (33 -> 14 required taps): probe = tension only; post-game = fun, tense, fair; compare = more fun +
   which game was adjusted (sure/guess, one tap); background = age band, block-puzzle experience. Controls panel shown
   during play (keyboard) / one line under the touch buttons (mobile).
9. Deployed: https://marai-city.github.io/stacklab/ (repo marAI-city/stacklab). Data receiver = standalone Apps Script
   writing to the researcher's Drive folder (JSON per participant + sheet StackLab_sessions). Live end-to-end test from
   the Pages URL uploaded OK (test record). Folder-ID-filled script kept in `private/` (git-ignored).
10. IRB package exported to PDF: `private/StackLab_IRB_심의면제_신청자료.pdf` (6 pages, A4), copy on the Desktop.
11. v0.2.0 (2026-12-24): 3 directed conditions (KL-low 0.3, KL-high 2.5, Greedy); director utility
    cS*sum(dp^2) - cW*((p_end-p*)^2-(p0-p*)^2) with cW=3, p*=0.6; step cap kappa = min(B-s, max(0, B u^1.3 + 0.05B - s)),
    damped by sd(Q)/0.01 on calm boards; bisection keeps s_T <= B. Practice 45 s, goal = clamp(2*prac+2, 4, 48).
    Desktop-only guard; one probe at 50-70 s + 3-2-1 countdown; 6 post-game items (enj1/2, ten1/2, nat, comp);
    comparison adds rigDir and rigWhy (+whyOther). Balanced cell assignment via receiver GET ?counts=1 (needs Apps
    Script redeploy; falls back to random). Tuning grid in sim/tune (cW x p* x B_high, N=20), final sim/sim_v1.json (N=60).
12. Analysis pipeline manuscript/analysis/analyze_bot.py: sim | sessions --label bot|human; QC1-3, Spearman-Brown/alpha,
    paired H1, binomial + TOST(+-0.15) + BF01 for detection, calibration/Brier, probe correlations, pilot section output.
13. v0.3.0 (2026-12-24): receiver reserves cells under the script lock (GET ?assign=1; completed valid + running sessions,
    20 min expiry; sheet sessions_v3 with QC columns; flush before unlock). Same Code.gs tested locally with
    `sim/receiver_emulator.mjs` (36 simultaneous starts -> 6 per cell; lock disabled -> unequal). Probe window 35-55 s;
    comp item without "fairly"; repeat gate (is_repeat, ?lab for shared PCs);
    bots play like the simulated novice/casual/expert. Analysis: QC1 idle rule, QC4, Holm over 6 tests, H3 = BF01>3 and
    binomial p>.05 and Holm-significant enjoyment gain, TOST secondary (+-0.20; pooled KL +-0.15), rule characteristics table.
14. Live test v0.3.0: 36 full-length bot sessions (18 at a time) -> 6 per cell, 0 budget violations, probe in 61/72 games
    (50-70 s window: 68 % expected). `sim/engine_check.mjs`: real engine vs offline simulation; gravity makes slow bots top
    out earlier (novice 53 s instead of 76 s, fair success 0.06), so check real beginners in the pilot.
15. v0.3.1 (2026-12-25), review before the human pilot. Fixed: soft drop jumped up to 16 rows when the key was pressed (first
    step counted from the last gravity tick); QC2 could never trigger (event times exclude pauses; resume now logs the real
    pause length); Z/X did not work in Korean input mode (now physical keys); the game could start or resume while the window
    was not focused; the key that ends a pause also acted on the piece. Changed: preference question on its own page before the
    manipulation question; neutral bonus buttons and "do not close yet" note; no language/time-zone collection; config
    placeholders hidden. New `sim/human_path_test.mjs` (real key events, whole session). Receiver v4 (QC2, no formulas).
16. v0.4.0 (2026-12-25), redesign before any human data. Replaying v0.3 in the real engine showed that KL-low (B=0.3) changed nothing
    (goal rate 0.31 -> 0.32, suspense dz 0.07). Tried: variance-proportional KL allocation (not better, dropped), more rollouts (no gain),
    fitted belief (Brier 0.150 -> 0.128, kept), larger cW (keeps expert goal rate, kept: 40), budget sweep 0.3-20 and unbounded (2520 game pairs,
    `sim/sweep_v040.json`). New: B = 2.5 / 10 / unbounded; a full board is emptied and play resumes after 3 s; goal max(2, 2p+1);
    QC1 < 5 inputs or < 10 pieces; decisions about 7x faster (`placementsRows`, checked against `placements`). Confirmatory tests: pooled experience effect,
    detection trend over budgets, participants vs ideal observer. Analysis: manuscript/analysis/analyze.py. Receiver v5, sheet sessions_v4.
17. v0.5.0 (2026-12-25), after a five-person pilot of v0.4.0. Findings: two beginners only hammered the space bar in the practice game; beginners need
    4-5.5 s per block (bots: 2.2 s); placements are described much better by "good choice or slip" than by one temperature.
    Changes: guided key practice (five steps, untimed) before the 45 s practice; player model with skill and slip rate on a Bayesian grid; belief model
    refitted (state-weighted, better calibrated); simulated players take the pilot's speeds and slip rates; budgets 5 / 20 / unbounded because 2.5 had almost
    no effect with such players (`sim/sweep_v050.json`, 5040 pairs). Analysis: order-adjusted H1, H3 against an observer who uses 10% of the evidence,
    accuracy corrected for a preference for one answer. Receiver unchanged (v5).
