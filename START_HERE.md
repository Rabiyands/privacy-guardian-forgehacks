# Privacy Guardian | Local demonstration

A browser extension and local Python helper that check supported browser drafts
and let users review or redact sensitive details before sending.

## Start on Windows without typing commands

Use Windows 11, Google Chrome and **Python 3.12 x64** with the Python launcher
installed. If needed, get the 64-bit Windows installer from
[Python.org](https://www.python.org/downloads/windows/). A Python 3.12 x64
installation already on PATH also works. Chrome must allow Developer mode
and unpacked extensions. No code editor or Node.js is needed. Keep Windows
security checks on. Extract the entire project to a short writable private
folder such as `C:\PG`. Avoid shared or synced folders.

1. Double-click **Start Privacy Guardian.cmd**. On first use, read the
   download notice. Press **Y**, then **Enter** to let setup install
   the pinned packages and English model in this folder's `.venv`.
   Downloads from PyPI, its file host and GitHub require Internet access
   and may take several minutes. **Enter** alone cancels. Wait for four
   fictional findings.
2. In Chrome, open `chrome://extensions`. Turn on **Developer mode**,
   select **Load unpacked**, and choose the **extension** folder printed
   in the launcher. In Chrome’s extensions menu open **Privacy Guardian →
   Start setup**. Choose **Copy ID** in step 1, or copy the 32-letter ID
   from the extension card. Paste it in the launcher when asked and press
   **Enter**. If the extension is already loaded, skip loading it again.
3. Keep the launcher open and wait for `Uvicorn running` on
   `127.0.0.1:8000`. Return to step 1 in Setup. Select **Choose file**
   and import the file shown in the launcher, ending in
   `.local\pairing.json`. Keep its contents private. Skip the manual
   terminal commands when the launcher is running.
4. Choose **Check helper connection**. Look for **Verified** under Connect.
   Choose **Turn protection on**, then **Run protection check**.
   **Setup complete** means the sample check ran both format and English
   language checks. This tests the scan mode only.
5. Select **Try Private Composer → Try a fictional ticket**. This needs
   no demo server. To try a website form, use the optional step below.

**Basic check passed** means the English contextual check did not run.
Names, organisations and places may go unchecked. Check the launcher
and pairing. Under **Settings → What gets checked**, verify that **Look
for names and places in English text** is enabled. Save any changes and retry.
Browser-only checks cannot save settings, recover saved labels or
encrypt and open recipient files.

**Next time**, use the same Windows account, Chrome profile and project
folder. Double-click the same launcher. It checks the existing
installation, keeps your settings and reuses the existing pairing. Open
**Test protection** in the popup to run a fresh check, or **Reconnect**
if the helper is unavailable. If installation checks fail, you choose
whether to retry installation. To stop the helper,
press **Ctrl+C** in its window. If Windows asks whether to terminate the
batch job, confirm. The launcher does not run at sign-in.

**If startup stops**

- For a missing Python version, install Python 3.12 x64 with the launcher.
  For a long path, missing files or a damaged environment, keep the old
  folder and extract a fresh copy to a shorter writable location. Do not
  copy `.venv` or delete `.local`, which holds settings and recovery data.
- If port 8000 is busy, try **Check helper connection** with your existing
  helper. Stop only your own previous helper before retrying. The launcher
  cannot tell which program owns a busy port.
- If the extension ID changed, or a pairing is invalid, the launcher never
  replaces it automatically. Use the original extension or the deliberate
  re-pairing step below. Keep the project in place after loading it.

## Manual PowerShell alternative

1. Use a short writable folder such as `C:\PG` and open PowerShell there,
   beside README.md. Setup reserves space for nested Python packages by
   limiting the full project path to 120 Windows path units. For a length
   warning or WinError 206, extract a fresh copy to a shorter path and
   rerun setup there. Do not move an existing `.venv`.
2. Skip this step if the README setup check already passed. Otherwise run

   ```powershell
   py -3.12 scripts/setup_check.py
   ```

   A network connection is needed to download dependencies at setup time.
   The check expects four fictional findings. Leave this folder in place.
   The extension folder in this package is already built. To rebuild its
   generated assets: `.\.venv\Scripts\python.exe scripts/build_extension.py`.

3. In Chrome, open `chrome://extensions`, turn on **Developer mode**, click
   **Load unpacked**, and choose the extracted `extension` folder. Copy the
   extension ID shown in Chrome. For a clean demo, use a separate Chrome profile.

4. In the project PowerShell window, replace YOUR_EXTENSION_ID with that ID.
   Run the first command only for initial pairing. Run the second to
   start the helper.

   ```powershell
   .\.venv\Scripts\python.exe -m helper.pair --extension-id YOUR_EXTENSION_ID
   .\.venv\Scripts\python.exe -m helper
   ```

   Keep that window open. In the extension popup choose **Start setup**, then
   **Choose file** and import `.local/pairing.json` from this folder. Select **Check helper connection**,
   **Turn protection on**, then **Run protection check**. Do not share the
   pairing file. Only if you intend to replace a changed or invalid pairing,
   stop the helper, repeat the pairing command with the current extension ID
   and append `--rotate`. This invalidates the old token. Restart the helper
   and import the new file.


## Try a pause in a local form

In a second PowerShell window in the project folder, run
` .\.venv\Scripts\python.exe scripts/serve_fixture.py` and visit
<http://127.0.0.1:8765/fixture.html>. Keep the helper running.

Replace the message with **My OTP is 487213**. This is fictional. Choose Send.
The review should pause the form while the receiver count stays at zero.
Hide the code, review the edited draft and use Undo to restore the example.
Close the review to edit again. For a benign comparison try **See you at lunch!**
The test page receives the message locally. Stop each server with Ctrl+C.

The demo uses ports 8000 and 8765 on this computer. The extension only needs
the local demo site for this exercise. Use a fresh Chrome profile and fictional
text. A website can read the content of its own editor before Send.
