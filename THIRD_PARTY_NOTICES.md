# License scope

Daily's original code is licensed under the [Apache License, Version 2.0](LICENSE).

Historically, Daily vendored Plane source under `upstream/plane`, which retained its upstream licenses and copyright notices (`upstream/plane/LICENSE.txt` and `upstream/plane/COPYRIGHT.txt`). Per [ADR-004](docs/decisions/004-retire-legacy-code-and-rebuild-core.md), that legacy directory has been retired from the active working tree and preserved only under Git protection tag `archive/pre-code-cleanup-2026-12-27`. References to Plane types from Daily packages do not change the license of those types.

Third-party dependencies and any files carrying separate license notices remain subject to their respective terms.
