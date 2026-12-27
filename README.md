# Privacy Guardian

**ForgeHacks December 2026 · AI + Cybersecurity · Chrome prototype for Windows**

A support agent needs to send engineering a checkout error. The ticket also
contains a customer's name, email and account ID. Privacy Guardian helps the
agent pick what to remove while keeping the useful line, **HTTP 502 on /checkout**.

## Try it in Chrome

1. Extract the project to a short path such as `C:\PG`. Use Windows 11,
   Chrome and 64-bit Python 3.12. First setup downloads the pinned dependencies.
2. Open **Start Privacy Guardian.cmd**. Follow [the pairing guide](START_HERE.md)
   to load the unpacked extension, connect the helper and run the protection check.
3. Open **Private Composer** and choose **Try a fictional ticket**. Compare
   Engineering with External AI. The company can be useful to an engineer.
4. Choose **Preview changes**. Check both copies of the email, the customer ID
   and the intact HTTP error. Choose **Apply and recheck**. Read the output.
   Try **Undo edit**. Nothing is sent by this example.
5. [Try a paused Send](START_HERE.md#try-a-pause-in-a-local-form) with a fictional code.

**Use fictional data only.** Checks can miss credentials, mask ordinary words
or leave private text after a recheck. Zero matches never guarantees a clean draft.

## What runs on the device

A Manifest V3 extension sends supported drafts to a paired Python helper on
loopback. A fine-tuned spaCy model recognizes names and organizations in English
support text. Local rules check structured values and context, including selected
Malay phrases. The review policy decides when to pause a supported Send.
Composer separately suggests edits for the intended recipient. In fallback
mode, JavaScript rules still run but the model is unavailable. No hosted AI
service is needed for scanning.

Websites can read their own editors before submission. Some editors and send
paths are unsupported. Use Composer before pasting into another site. Optional
history, Windows recovery and clipboard operations have separate privacy implications.
Keep the local pairing file private.

## What changed during ForgeHacks

The pre-existing 0.6.29 extension already included a local helper, structured
checks, optional stock spaCy, a badge, score-based review, individual edits,
undo and demo pages. Event additions include the support model fine-tuned on
fictional examples, contextual pauses, nickname and reference checks, grouped
editing, Private Composer, file inspection, local recovery, recipient sharing,
reports, guided setup and the redesigned review UI. AI coding tools assisted
development. The application uses local inference for its own AI feature.

## Test evidence and limits

The earlier build b4ba4f9 failed independent quality control. In a targeted
fictional test, 22 of 64 drafts that should have paused reached a local receiver
unchanged in hybrid mode, and 25 of 64 did in fallback. Both modes let all
24 intended sends through. This revision adds recognition for formatted codes
and labelled copies. The independent test was not repeated. These counts describe
the earlier build and do not estimate real-world accuracy.

After setup, with Node.js available, run the included public regressions from PowerShell.

```powershell
.\.venv\Scripts\python.exe -m unittest tests.test_public_disclosures tests.test_reliability
node --test (Get-ChildItem tests -Filter "*.test.mjs").FullName
```

## Source

This is a focused snapshot of extension 0.6.31 from development revision
`9f737b2cbbcd79f08cf6730f777fdf7ea7e24522`. The runtime files are unchanged. It includes the local helper,
shared rules, fictional browser fixture, setup scripts and selected public tests.
The judge guide is tailored for this snapshot. Development history, local profiles,
pairing data and independent test cases are excluded.

See [dependency notices](submission/licences.md) and the
[model notes](helper/models/README.md).
