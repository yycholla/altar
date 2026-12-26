# Altar roadmap

Work down this list in order. Keep the human merge decision and independent evaluation across every stage. Mark a stage complete when its controls work through the CLI and desk and have regression tests.

## Implementation status

- Merge now revalidates the verdict, records the decision and supports rejudging without a new agent. The CLI integration test covers simultaneous merge and rejudge attempts. Merge intent is durable before Git moves. Recovery tests cover unchanged, integrated and divergent targets.
- Project defaults work in the CLI and desk. Both interfaces set instructions and remove individual overrides. Root checks, guards and requested limits apply across projects. The desk shows effective policy, version, exception reasons and compliance history. Exceptions expire per repository, base and named root check.
- Altar checks its own CLI build alongside desktop and web builds. Six profiles add entry builds, native and public signature review, guarded paths and shared checks. Changed contract text, prohibited locked dependencies, new cross-boundary calls and benchmark regressions now have gate checks.
- Assay compares listed functions and their assumed callees, records both reports and binds verdicts to the binary. Optional discovery includes reverse callers. Assay with call support was tested against live AnTT. Root and project coverage thresholds and explicit adoption of integer and Boolean regression cases are available.

- Task specifications snapshot independent acceptance checks, manual review items and path scope for CLI and desk jobs. Follow-ups retain the specification until merge. The desk edits automated and manual criteria, and judgments include structured evidence per criterion.

- Agent admission, per-process resource limits, incremental log reads, token masking, recovery and web operator permissions are implemented. Root policy divides process-tree memory and hard tmpfs allowances across slots, reserves cumulative spend and expires finished logs with `altar prune` or the optional daily timer.

- Optional independent review uses a fresh sandbox and requires human approval in the CLI and desk. Automatic repairs share a time and spending allowance and stop on repeated failures or regression.

- Project metrics cover attempts, first verdicts, repairs, follow-ups, reported spend per merge, approvals, review time, verdict changes and proof counts. Project settings show a summary and a quality report with weekly results, recurring failures, agent and model costs, and follow-up actions. The gate and metrics flag inconsistent reruns of individual checks and tests. Operator-reported deliveries, failures and reverts appear in gate history and project totals.

- Local releases validate the integrated branch against merge evidence, build a versioned Linux executable and inventory its dependencies. Installation and rollback have disposable smoke tests. Named build checks can publish multiple programs and asset trees. Owners can start releases and record delivery from the desk. Optional SSH signatures cover artifact checksums, provenance and dependency inventory. Signed outputs are rebuilt for comparison and include a CycloneDX SBOM. Signer rotation and revocation are supported. Deployment journals reconcile interrupted promotion and rollback. Named environments require signed releases and support promotion, health checks, command adapters and automatic rollback from the CLI and owner desk.

- P2 analytics and review now cover historical delivery trends, project comparisons, failure groups, line comments, review history and per-round criterion approvals. The versioned Blood task suite supports offline calibration and explicit agent evaluations.

- P3 operations include local job notifications, optional user timers, Git and Altar state snapshots and isolated recovery drills. See the README for restore boundaries and scheduling.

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

## Second roadmap — improve factory decisions

Keep human merge approval. Test each implementation through the Altar CLI and keep recommendations advisory until there is evidence for automation.

| Priority | Work | Acceptance |
| --- | --- | --- |
| P0 | Operational rollout | Schedule notifications, retention, backups and restore drills. Report missing repositories and verify restored records. |
| P0 | Factory evaluation | Run the versioned suite with a live agent. Preserve comparable quality, cost coverage and regression results. |
| P1 | Agent selection | Compare project-specific agent, model and effort history. Show sample size, first-pass results and price coverage. Abstain on insufficient evidence. |
| P1 | Failure analysis | Group recurring problems across attempts, identify affected jobs and suggest concrete corrective actions. |
| P1 | Project health | Surface unresolved failures, unstable checks, proof coverage and changes in quality over time. |
| P2 | Task orchestration | Model dependencies, parallel execution and coordinated integration. |
| P2 | Continuous verification | Recheck affected projects after toolchain, dependency and policy changes. |
| P3 | Controlled autonomy | Evaluate narrowly scoped automation against observed safety and quality thresholds. |

### P2 and P3 implementation

- Task orchestration uses `tools/altar-flow` to run dependency graphs and gate a combined review branch. Target integration stays with a person.
- Continuous verification uses `tools/altar-verify` and an optional timer for operator-selected projects and dependency inputs.
- Controlled autonomy starts with `tools/altar-pilot`. It evaluates allowlisted diagnostic retests against project health, recent gate evidence and a durable attempt limit. The default is a preview. Automatic merge remains deferred.
