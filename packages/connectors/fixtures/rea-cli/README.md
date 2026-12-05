# REA CLI protocol fixture

`rea-fixture.mjs` is a deterministic local executable used by connector tests. It models the documented REA CLI boundary without claiming to be the REA implementation.

- `--version --json` emits version metadata.
- `analyze-javascript-application /absolute/path --json` emits snake_case Evidence fields on stdout.
- `--fail` emits a structured `invalid_request` error and exits non-zero.

The fixture does not contact a provider or inspect a target. Real compatibility remains dependent on the installed `rea` executable and should be checked with `checkReaCliCompatibility` before configuring a workspace.
