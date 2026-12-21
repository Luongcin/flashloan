# Contributing

## Before changing code
1. Read [MASTER_BLUEPRINT.md](docs/MASTER_BLUEPRINT.md) and the relevant module specification.
2. Keep changes within existing module boundaries unless an approved change request says otherwise.
3. Never let mock data be mistaken for live data.
4. Never commit secrets, private keys, seed phrases, or production credentials.

## Required checks
Run formatting, lint, type checking, unit tests, and relevant Solidity/security tests introduced by the implementation. Record commands and results in the pull request.

## Pull request checklist
- [ ] Scope and affected modules are clear.
- [ ] Inputs, outputs, errors, and units are documented.
- [ ] Live-data provenance and freshness are preserved.
- [ ] Financial calculations use integer base units.
- [ ] Security and failure paths are tested.
- [ ] No secrets or generated local artifacts are committed.
- [ ] Acceptance criteria and docs are updated.
