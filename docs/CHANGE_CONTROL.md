# Change Control

## Authority
The project owner approves scope, architecture, security posture, and any mainnet capital enablement. Technical implementation must follow the committed baseline.

## Change request template
- ID and title
- Problem/opportunity and rationale
- Proposed change
- Affected modules, interfaces, data schemas, and chains
- Alternatives considered
- Security/threat-model impact
- Financial and operational impact
- Test and migration plan
- Rollback plan
- Acceptance criteria
- Owner decision and date

## Workflow
1. Submit a written change request.
2. Analyze module, API, data, security, cost, and schedule impact.
3. Reject duplicate responsibilities or unnecessary new modules.
4. Obtain owner approval for baseline changes.
5. Update MASTER_BLUEPRINT and ROADMAP before implementation.
6. Implement in a reviewable commit/PR.
7. Run tests and record evidence.
8. Mark accepted only after criteria pass.

## Versioning
Architecture changes use semantic versioning: major for breaking boundaries or safety posture, minor for compatible capabilities, patch for clarifications and non-breaking corrections. Keep a dated decision log for material choices.

## Prohibited shortcuts
No silent scope expansion, no mock-to-live relabeling, no bypassing risk/authorization gates, and no declaring a phase complete without evidence.
