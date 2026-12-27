# Technology and third-party notices

Dependency inventory for the source checkout. The runtime requirements are in
[requirements.txt](../requirements.txt) and [requirements-ner.txt](../requirements-ner.txt).
Versions below refer to the tested Windows build. Licence summaries come
from installed package metadata and licence files. Preserve their original
texts when preparing a distribution.

## Components

| Layer | Technology | Role |
| --- | --- | --- |
| Browser | Chromium Manifest V3, JavaScript, HTML, CSS | Editor checks, local review UI, structured fallback and edits |
| Local service | Python 3.12, FastAPI 0.142.4, Uvicorn 0.54.0 | Paired loopback endpoint and isolated model worker |
| NLP | spaCy 3.8.16, en_core_web_sm 3.8.0, Thinc and NumPy | CPU inference and support-specific fine-tuning |
| Document Inspector | defusedxml 0.7.1 (PSFL), Pillow 13.0.0 (MIT-CMU), pypdf 7.4.2 (BSD-3-Clause), pywin32 312 (PSF) | Bounded local parsing and Windows job limits |
| Recipient sharing | pyrage 1.4.0 (MIT) | Rust age bindings for binary X25519 recipient files |
| Detection | Shared JSON rules, Python and JavaScript matchers | Reference formats, category switches, overlap resolution and risk scoring |
| Regression tests | Python unittest and Node test runner | Exact spans, warning comparisons and extension rules |

The contextual policy uses the existing Python and JavaScript runtimes.
The grouped logistic experiment used Python standard-library code and
was excluded from the runtime. The workspace retains the epoch-six model.
Document inspection and encrypted file sharing add the dependencies listed below.

## Included model

The repository includes modified NER weights derived from Explosion's
MIT-licensed en_core_web_sm 3.8.0. See the [model description](../helper/models/README.md),
[MIT notice](../helper/models/LICENSE) and [source acknowledgements](../helper/models/LICENSES_SOURCES).
Keep both notices with the weights. The support training examples are
author-written fiction. The upstream model's source acknowledgements cover
OntoNotes, ClearNLP and WordNet. No upstream training corpus is supplied.
The original model package is a separate setup download pinned by hash.

## Dependencies installed at setup

These lists cover the two runtime requirement files. The environment and
third-party wheels are outside the proposed source package. Full licence
files are available in the installed packages, usually under
`.venv/Lib/site-packages/<package>.dist-info`. For pyrage, the MIT text is
in `pyrage-1.4.0.dist-info/licenses/LICENSE`. Keep the individual bundled
notices in the pywin32 wheel as well.

| Licence | Packages |
| --- | --- |
| MIT | annotated-doc, annotated-types, anyio, catalogue, charset-normalizer, cloudpathlib, confection, cymem, en-core-web-sm, fastapi, h11, markdown-it-py, mdurl, murmurhash, preshed, pydantic, pydantic_core, pyrage 1.4.0, rich, setuptools, smart_open, spacy, spacy-legacy, spacy-loggers, srsly, thinc, typer, typing-inspection, urllib3, wasabi, weasel |
| MIT-CMU | Pillow 13.0.0 |
| BSD 3-Clause | blis, click, colorama, httpcore, httpx, idna, Jinja2, MarkupSafe, pypdf 7.4.2, starlette, uvicorn |
| PSFL | defusedxml 0.7.1 |
| PSF | pywin32 312 |
| BSD 2-Clause | Pygments, wrapt |
| Apache-2.0 | opentelemetry-api, requests |
| Apache-2.0 or BSD 2-Clause | packaging |
| ISC | shellingham |
| MPL-2.0 | certifi |
| MPL-2.0 and MIT | tqdm |
| PSF-2.0 | typing_extensions |
| BSD 3-Clause, 0BSD, MIT, Zlib and CC0-1.0 | numpy, see the wheel's additional bundled notices |

Python, Node.js and the browser are separately installed tools. The
engineering harness uses Playwright Core under Apache-2.0. Neither the
automation runtime nor a browser binary is part of the extension.
GLiNER was evaluated separately and is excluded from the demo and its
requirements. Before sharing, check the actual distribution against
this inventory and confirm permission for the existing code and brand
assets. No project-level licence is selected for this submission.
