# Data receiver setup (Google Apps Script, about 5 minutes)

GitHub Pages only serves the page; it cannot store data, and a web page cannot write into a Google Drive folder
anonymously (even one shared "anyone with the link can edit"). This small script runs **as the researcher** and saves
each submission into the researcher's Drive folder. The folder therefore does **not** need to be shared; keep it
"Restricted" so participants cannot read or change each other's data.

1. Open https://script.google.com and click **New project**.
2. Delete the editor content, paste all of `Code.gs`, and set `FOLDER_ID` to the folder ID
   (the part after `/folders/` in the folder link). Save (Ctrl+S).
3. In the function list at the top choose **setup** and click **Run**. Approve the permission prompt
   (your own script shows "Google hasn't verified this app": Advanced → Go to project (unsafe) → Allow).
   The log shows `OK`, and a spreadsheet `StackLab_sessions` appears in the folder.
4. **Deploy → New deployment → ⚙ Select type: Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy.
5. Copy the Web app URL (`https://script.google.com/macros/s/.../exec`) and put it in `js/config.js` → `ENDPOINT`
   (or send it to whoever maintains the site).

What is stored
- `StackLab_sessions` (sheet `sessions_v3`): one summary row per participant.
- One JSON file per participant (`<pid>.json`; test runs `TEST_<pid>.json`) with every key press, piece placement,
  director decision and answer.
- No names, emails or IP addresses are sent.

After editing `Code.gs` later: **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy** (same URL).

## Updating to v0.3 (required once before collecting data)
v0.3 reserves a cell (condition x order) for each started session under the script lock, so people who start at the same
time are still spread evenly; a cell is released 20 minutes after an unfinished start. Only valid sessions (QC1-QC4 passed)
count as filled. Summary rows go to a new sheet `sessions_v3` with QC, repeat and input-count columns.
1. Open the Apps Script project, replace all code with the new `Code.gs` (keep your `FOLDER_ID`). Save.
2. **Deploy > Manage deployments > edit (pencil) > Version: New version > Deploy.** The /exec URL stays the same.
3. Check: opening the /exec URL shows `"v":3`; `/exec?counts=1&pool=pilot` shows completed and reserved sessions per cell.
Until this is done the site still works, but assignment only looks at completed sessions and summary rows use the old columns.
A reservation holds only a random session id, the cell and an expiry time.

## Updating to v4 (site v0.3.1)
Fixes the time-away rule QC2: event times exclude pauses, so the old script always computed 0 s; the site now logs the real
length of each pause. Text that starts with `=`, `+`, `-` or `@` is stored as text, never as a formula. Same steps as above; the
/exec URL then shows `"v":4`. Until then everything is stored correctly, but the qc2, qc_ok and blur columns of the sheet
ignore time away (the analysis script computes them from the JSON files).

Local test of this script without Google: `node sim/receiver_emulator.mjs stress`.
