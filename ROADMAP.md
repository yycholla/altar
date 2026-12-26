# Altar roadmap

Work down this list in order. Keep the human merge decision and independent evaluation across every stage. Mark a stage complete when its controls work through the CLI and desk and have regression tests.

## Implementation status

- Merge now revalidates the verdict, records the decision and supports rejudging without a new agent. The CLI integration test covers simultaneous merge and rejudge attempts. Test interrupted writes next.
- Project defaults work in the CLI and desk. The CLI also sets instructions and removes individual overrides. Root checks, guards and requested limits apply across projects. Add an effective policy view and per-field inheritance controls to the desk.
- Altar checks its own CLI build alongside desktop and web builds. Six profiles add entry builds, native and public signature review, guarded paths and shared checks. Full contract comparisons, architecture and performance checks remain open.
- Assay compares listed functions and their assumed callees, records both reports and binds verdicts to the binary. Changed-function discovery, reverse caller selection, independent referee support and automatic regression test generation remain open.

- Task specifications snapshot independent acceptance checks, manual review items and path scope for CLI and desk jobs. Follow-ups retain the specification until merge.

- Agent admission, per-process resource limits, incremental log reads, token masking, recovery and web operator permissions are implemented. Aggregate quotas, log expiry and spending across manually started tasks remain open.

- Optional independent review uses a fresh sandbox and requires human approval in the CLI and desk. Automatic repairs share a time and spending allowance and stop on repeated failures or regression.

- Project metrics cover attempts, first verdicts, repairs, follow-ups, reported spend per merge, approvals, review time, verdict changes and proof counts. Project settings show a summary. The gate and metrics flag inconsistent reruns of individual checks and tests. Operator-reported deliveries, failures and reverts appear in gate history and project totals.

- Local releases validate the integrated branch against merge evidence, build a versioned Linux executable and inventory its dependencies. Installation and rollback have disposable smoke tests. Named build checks can publish multiple programs and asset trees. Owners can start releases and record delivery from the desk. Deployment adapters remain deferred.

## Delivery order

1. **Trustworthy merge.** Require the latest valid verdict for the exact commit, base, toolchain and rules. Refuse stale, malformed or failed evidence. Bind approvals to the reviewed findings. Record the operator, time and reason. Test repeated judgments and concurrent decisions.
2. **Project settings and root policy.** Keep mandatory conventions outside candidate repositories. Combine them with the base commit's checks and guards. Show effective settings and provenance. Support per-project branch, agent, model, effort, budget, time and instructions in CLI and desk. Enforce root ceilings before work starts.
3. **Engineering conventions.** Require executable builds. Add profiles for libraries, CLIs, servers, desktop apps, compilers and verifiers. Check public APIs, dependencies, FFI, contracts, architectural boundaries, tests and performance against the base.
4. **Assay integration.** Pin verifier versions in verdicts. Collect structured claims, assumptions, coverage and counterexamples for changed code and dependencies. Block confirmed failures, flag lost proofs, distinguish unsupported and unproved claims, and stop on required tool failure or verifier disagreement. Preserve counterexamples as tests.
5. **Acceptance criteria.** Capture intended behavior, scope and independent acceptance tests before implementation. Report each criterion against evidence.
6. **Reliable execution.** Bound memory, disk, output, concurrency and spending. Stream logs incrementally, reconcile interrupted jobs, redact and expire logs, and separate operator and approver roles.
7. **Review and repair.** Add optional independent review and bounded follow-ups. Stop on repeated failures, regression or exhausted shared budget. Preserve attempt history and prohibit overrides of blocking failures.
8. **Factory metrics.** Track first-pass success, retries, cost per accepted change, review time, flaky checks, exceptions, proof coverage, reverts and delivery outcomes by project.
9. **Release management.** Validate after integration. Produce versioned bundles, checksums, dependency inventories and provenance linking artifacts to tasks. Smoke-test installation and rollback before adding deployment adapters.

Defer autonomous merging, distributed scheduling, general plugin infrastructure and additional languages until the core controls are dependable.
