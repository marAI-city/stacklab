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
- `StackLab_sessions` (sheet `sessions`): one summary row per participant.
- One JSON file per participant (`<pid>.json`; test runs `TEST_<pid>.json`) with every key press, piece placement,
  director decision and answer.
- No names, emails or IP addresses are sent.

After editing `Code.gs` later: **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy** (same URL).

## Updating to v0.2 (required once)
v0.2 adds new questionnaire fields, writes summary rows to a new sheet `sessions_v2`, and answers
`GET ?counts=1` with the number of completed sessions per (condition | order) cell for balanced assignment.
1. Open the Apps Script project, replace all code with the new `Code.gs` (keep your `FOLDER_ID`). Save.
2. **Deploy → Manage deployments → ✏ (edit) → Version: New version → Deploy.** The /exec URL stays the same.
Until this is done the site still works: every full JSON file is saved, but summary rows go to the old sheet with old
columns and assignment falls back to simple randomisation.
