# Data receiver setup (Google Apps Script, about 10 minutes)

The game site on GitHub Pages is static, so it cannot store data by itself. A small Google Apps Script web app receives
each participant's data when they press the final submit step and stores it in your own Google account.

1. In Google Drive, create a folder (e.g. `StackLab_data`). Open it and copy the ID from the URL
   (`https://drive.google.com/drive/folders/<THIS_PART>`).
2. Create a new Google Sheet (e.g. `StackLab_sessions`). Menu **Extensions > Apps Script**.
3. Replace the editor content with `Code.gs` from this folder. Set `FOLDER_ID` to the folder ID. Save.
4. **Deploy > New deployment > type: Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy and authorize
   (Google shows an "unverified app" warning for your own script: Advanced > Go to project).
5. Copy the Web app URL (ends with `/exec`) into `js/config.js` → `ENDPOINT: "https://script.google.com/macros/s/.../exec"`.
6. Test: open the site with `?fast&bot` once. A row should appear in sheet `sessions` and a file `TEST_<pid>.json` in the folder.
   Test runs are marked `test = TRUE`; delete them before the real study.

Notes
- Each participant = one summary row (sheet) + one full JSON file (all key presses, piece placements, director decisions).
- The script never receives names, emails or IP addresses. Google stores the files in your account; state this in the IRB form.
- After editing `Code.gs`, use **Deploy > Manage deployments > Edit > Version: New version** so the same URL keeps working.
