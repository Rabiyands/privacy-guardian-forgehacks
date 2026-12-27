# Support NER weights

`support-epoch6.bin` is the trained spaCy NER network from the
support-ticket fine-tuning experiment. It loads over
en_core_web_sm 3.8.0 using spaCy 3.8.16. The moves and component configuration
match stock. The training data consists of author-written fictional scenarios.
The accompanying license and source notices are from the base model package.

The worker checks the file hash before loading. If absent, the unmodified
stock network remains active and the health reason is `ready_stock`. If
present but corrupt, the worker reports a model load failure. No network
request is made. The normal health reason is `ready`.
