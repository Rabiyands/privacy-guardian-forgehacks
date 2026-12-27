# Privacy Guardian

**Chrome extension for Windows · ForgeHacks December 2026 · AI + Cybersecurity**

A support agent needs to tell engineering that checkout failed with `HTTP 502`. The same ticket includes a customer’s name, email and account ID. Privacy Guardian checks the draft on the agent’s computer and lets them choose what the recipient sees.

[Download the source ZIP](https://github.com/Rabiyands/privacy-guardian-forgehacks/archive/refs/heads/main.zip) · [Windows setup](START_HERE.md) · [Screenshot walkthrough](submission/walkthrough.md) · [Test results and limits](#test-results-and-limits)

> **Prototype for fictional data.** Some sensitive details can pass through or remain after a recheck. Read the whole draft before sharing it.

![Private Composer in Chrome showing a fictional checkout ticket, six suggested edits and a choice between Engineering and External AI](submission/screens/01-Composer.png)

## Try it in Chrome

1. Extract the ZIP to a short path such as `C:\PG`. Use Windows 11, Chrome and 64-bit Python 3.12. First setup downloads the pinned dependencies.
2. Double-click **Start Privacy Guardian.cmd**. Follow [the pairing guide](START_HERE.md) to load the unpacked extension, connect the helper and run the protection check.
3. In **Private Composer**, select **Try a fictional ticket**. Compare **Engineering** with **External AI**. An engineer may need the company name to debug an integration. The external AI preset suggests hiding it.
4. Select **Preview changes**. Both copies of the same email should get the same label. Check the error and route, then choose **Apply and recheck**. Review the output and try **Undo edit**.
5. [Try a paused Send](START_HERE.md#try-a-pause-in-a-local-form) with a fictional one-time code. Check that hiding the code still leaves you in charge of sending.

| In the sample ticket | External AI preview |
| --- | --- |
| Customer · Mira Zafri | `[PERSON_1]` |
| Customer ID · CX-90813 | `[REFERENCE_1]` |
| Email · demo@example.test | `[EMAIL_1]` |
| Reply to demo@example.test | Reply to `[EMAIL_1]` |
| HTTP 502 on /checkout | HTTP 502 on /checkout |

## How the checks work

| Component | Role |
| --- | --- |
| [Private Composer](extension/composer.mjs) | Checks text before it reaches another site. Suggests edits based on the recipient and lets the user inspect the result. |
| [Local model](helper/models/README.md) | A paired Python helper runs spaCy on the same computer. The model was fine-tuned on fictional support tickets to recognize English names and organizations. |
| [Shared rules](shared/structured_rules.json) | Check formats and nearby wording for references, email addresses, one-time codes and other values, including selected Malay phrases. |
| [Review policy](shared/policy.mjs) | Separately decides when a supported Send action needs review. If the helper is offline, JavaScript rules still run with reduced coverage. |

Scanning needs no hosted AI service. A website can already read its own editor before Send. Use Composer first when the original text should stay off a site. Some editors and send paths are unsupported. Keep the pairing file private. Optional history, Windows recovery and clipboard operations can retain data.

## What changed during ForgeHacks

The pre-existing **0.6.29** extension included a local helper, structured checks, optional stock spaCy, a badge, score-based review, individual edits, undo and demo pages.

**Event work** added the support model, contextual pauses, nickname and reference checks, grouped edits, Private Composer, file inspection, local recovery, recipient sharing, reports, guided setup and the redesigned review panel. AI coding tools assisted development.

## Test results and limits

The **0.6.31** development checks included 39 fictional browser examples in each of two modes, hybrid and fallback. Both runs passed. The checks covered the supported form and Composer. This revision added recognition for formatted codes and explicitly labelled copies of credentials.

**Earlier independent testing found missed credentials.** On build `b4ba4f9`, 22 of 64 drafts that should have paused reached a local test receiver unchanged in hybrid mode. In fallback mode 25 did. Both modes allowed all 24 intended sends. Some Composer rechecks found zero matches despite private text remaining. That independent test has not been repeated on this revision. These targeted results do not establish real-world accuracy.

After setup, with Node.js available, run the included public regression tests from PowerShell.

```powershell
.\.venv\Scripts\python.exe -m unittest tests.test_public_disclosures tests.test_reliability
node --test (Get-ChildItem tests -Filter "*.test.mjs").FullName
```

## Source and attribution

The application files match development revision `9f737b2cbbcd79f08cf6730f777fdf7ea7e24522`. This judging copy includes the extension, Python helper, shared rules, local demo pages, setup scripts, selected public tests and model weights. It excludes development history, local profiles, pairing data and independent test cases.

[Dependency notices](submission/licences.md) · [Model license](helper/models/LICENSE) · [Model sources](helper/models/LICENSES_SOURCES)
