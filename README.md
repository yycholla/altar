# altar

[Development roadmap](ROADMAP.md)

altar gives a task on a Blood project to Claude Code, Codex or pi and decides whether the result may merge. The two parts are separate: the gate judges any commit, whoever wrote it. Nothing merges until you say so.

```sh
blood build altar.main -o altar
./altar gate my-branch --base main --repo ~/Projects/thing
./altar status my-branch --base main --repo ~/Projects/thing
./altar run "Add a --quiet flag" --repo ~/Projects/thing --budget 2
```

Use [`altar desk`](#the-window) for the desktop window or [`altar web`](#in-a-browser) for the browser interface. Both launch the corresponding program beside `altar`. Use `altar desk JOB` to open a job or `altar desk new` to start a new chat.

The optional commands `altar flow`, `altar ops`, `altar pilot` and `altar verify` look for the matching `altar-*` script beside `altar`, then in its `tools/` directory. Pass `--help` to see each tool’s options. When running from a checkout without `altar` on your PATH, use the tool’s `--altar ./altar` option for calls back to the CLI.

It needs Linux, Git, [bubblewrap](https://github.com/containers/bubblewrap) and Blood in `~/.blood`. The packages in the project's `package.lock` are fetched before a sandbox starts, see [below](#how-it-works).

During development, use `blood test -k 'part of a test name'` or `desk/build test -k 'part of a test name'`. For a local integration run, build the CLI with `blood build altar.main -o altar` and run `tests/factory.sh --all`. Two workers run isolated fixtures and report every failure. Without `--all` the runner selects only the factory fixtures. The merge gate still checks, lints, runs the complete suite and builds the release targets.

For Altar's own gate, prepare the separate desk package from a trusted checkout. All three window checks need the test dependencies too. Run `tools/prepare-desk-cache` on a connected host, then `tools/prepare-desk-cache --offline` to check the cache. The gate mounts that cache read-only. A missing package can appear as `pkg: package errno 30` even when a local build works.

For an offline gate host, transfer the complete prepared cache (including hidden files and `git/`) from a trusted machine. Choose a fresh destination and keep the same environment when starting Altar.

```sh
export BLOOD_PKG_CACHE="$HOME/.cache/blood/altar-pkgs"
tools/prepare-desk-cache --import /path/to/transferred/pkgs
tools/prepare-desk-cache --offline
```

| Exit | Meaning |
|---|---|
| 0 | pass |
| 1 | fail |
| 2 | the gate could not run |
| 3 | nothing failed, but a person must approve what is listed |
| 4 | `status` only: no verdict counts for this commit and base |
| 5 | `run` only: the agent failed or changed nothing, so there is no commit |

## Install and update the CLI

After building, choose one destination. The default matches the user services in `tools/systemd`.

```sh
./altar install                       # ~/.local/bin/altar
./altar install --system              # /usr/local/bin/altar, needs write access
./altar install --bin-dir /opt/bin    # a directory you choose
```

Altar prints an `export PATH` command if your shell would miss the new executable or find a different one first. Run it in your shell and add it to your shell profile if you want it to persist. Altar leaves shell files alone.

To update, build a trusted checkout and use either command below. Repeat `--system` or `--bin-dir DIR` if you used it at installation.

```sh
blood build altar.main -o altar
altar update --from ./altar          # run the installed CLI
# Or run the new build directly
./altar update
```

Without `--from`, the source is always the running executable. Running the installed copy again reports that it is already installed. There is no network lookup. Use only trusted builds because the installer runs the staged CLI to check it before switching files. A failed check leaves the old executable in place. Existing symlinks and executables without the Altar installer marker are refused. Move a manually installed older copy aside before the first install.

This installs only the Linux CLI and requires Python 3. For the desk, web app and verified bundles, see [Local releases](#local-releases). Run `tests/cli-install.sh` after building to exercise installation and updates in a temporary home.

## Running an agent

`run` needs `socat` and one of these programs, which `altar agents` lists with their models and what is wrong with them:

| Agent | Login | Budget |
|---|---|---|
| `claude`, Claude Code | Run `claude setup-token` once and save the token in `~/.config/altar/claude-token`, readable only by you. | Claude Code keeps to it. |
| `codex` | Your own, from `codex login`. | None. Codex reports only tokens, so just the time limits it. |
| `pi` | Your own, from `pi auth login PROVIDER`, or an API key. You have to choose a model. | altar stops it when the cost that pi reports has reached it. |

```sh
./altar run "Add a --quiet flag" --agent codex --model MODEL --effort high --speed fast
./altar agents                  # asks each program what it can do
./altar settings                # what a new job gets
./altar set agent codex         # also budget, minutes, and codex.model, codex.effort, codex.speed
./altar add ~/Projects/thing    # offers the project in the window, and forget takes it off the list
```

To generate chat titles and branch names, choose **Model for chat titles and branch names** in Settings or run `./altar set claude.small_model haiku`. Use `codex.small_model` or `pi.small_model` for those agents. Choose an ID from `./altar agents`. Pi needs the same provider as the coding model. Add `--repo PATH` for just one project. Set the value to `default` to turn naming off.

After a successful task and any independent review, Altar gives the first 4096 bytes of the task to the selected model in an empty sandbox. The extra call uses up to 30 seconds of the remaining job time and shares its budget. The first job names the chat. Each generated branch uses the form `altar/short-title-JOB`. If naming is off or fails, the chat uses the first task line and the branch uses `altar/JOB`. The original task stays in the conversation.

A flag takes precedence over project settings, then global settings, then the program's own default. The word `default` asks for the last. A follow-up keeps the agent, model, effort and speed of the job before it. The settings are in `~/.config/altar/settings.json`. Fast mode costs more, and only some models have it.

On the Gate tab, expand a failed Blood test and choose **Rerun failed test**. Altar runs only that test in a fresh sandbox at the job’s saved commit. The latest rerun appears beside the original failure. Choose **Run the gate again** to update the verdict before merging.

The CLI accepts the full test name including its namespace, for example `./altar retest JOB "tiny.same prefix"`. Add `--json` for the result. Exit codes are 0 for a pass, 1 for a failure and 2 when the rerun could not finish.

Then, with a job:

```sh
./altar tell JOB "Call it --silent instead"   # while the agent works
./altar diff JOB                              # what it has changed so far, --whole for full files
./altar stop JOB                              # ends it, and nothing is committed
./altar run "Also document it" --after JOB    # a new agent goes on from the result
./altar merge JOB                             # merge on GitHub or fast-forward locally
```

1. The agent gets a copy of the base commit in a sandbox. The base comes from `--base`, then the configured branch, then the default branch advertised by origin (or the only remote), then the checked out branch. Altar fetches the tracked branch, or the same branch name on the default remote, before preparing the isolated checkout. Your checkout, index and branches stay as they are. A base without a `package.blood` or `workspace.blood` at its top is refused before an agent starts, because the gate could never pass it.
2. It works until it is done, its budget (`--budget`, 2 dollars) is spent or its time (`--minutes`, 30) is up.
3. What it leaves becomes one commit on a new branch, by default `altar/JOB`. New empty files at the top level are left out, because Claude Code's own sandbox leaves some there.
4. The gate judges that commit. Exit codes are the gate's.

An agent reads a message at its next step. With `--after`, the new agent gets the files, the task, the report and the gate's complaints of the finished job. The gate judges the whole change since the first base, not only the last step. After a merge, the merged branch is the new base.

For local PRs, `merge` only fast-forwards. It refuses a commit that the gate failed, one that needs approval unless you add `--approve`, and one whose base branch has moved since the job started.

The sandbox can write only the copy and temporary folders. It can read `/usr`, the toolchain, the package cache, the Blood skill and the [dependencies declared by active checks](#a-projects-own-checks). Its only connection is a tunnel to the one server of its model, such as `api.anthropic.com`. Codex runs without your connected apps, its plugins and its web search, and pi without extensions. Of a login that can be renewed, only the part that ends soon goes into the sandbox. altar never reads the agent's `.git`, refuses nested Git folders, and refuses to commit files that contain the agent's login.

Each job keeps `job.json` and the agent's log in `~/.local/state/altar/jobs/JOB`. A job that still says `running` when altar is gone was interrupted.

## GitHub pull requests

With a standard GitHub.com HTTPS or SSH remote and an authenticated `gh`, Altar automatically pushes each new judged revision to `altar/pr-JOB` and opens a GitHub PR. This includes revisions awaiting approval or with failed checks. Follow-ups and rebases update that PR using the last published commit as a lease. If another person changes the branch, Altar stops. A publication failure stays visible on the PR. Rejudge to retry.

The PR overview and Gate tab show the GitHub link, merge status, check summary, review decision and up to five recent comments or reviews when available. Local review comments and approvals stay in Altar. **Merge on GitHub** and `altar merge JOB` check the local gate and approvals, verify the target and PR head, then ask GitHub to merge that exact head. GitHub enforces branch rules. Altar prefers a merge commit, then squash, then rebase as permitted by the repository. GitHub PRs bypass the local merge queue.

When the target moves, Altar rebases an open PR and runs its gate again without being asked, as long as a desk or `altar-web` is running. It works on one PR per target at a time, and starts no other while one is up to date and ready to merge, because that merge would void the next verdict. The PR says which one it waits for. Merge it, archive it or request changes, and the next one follows. So a row of open PRs costs about one extra gate each instead of one for every merge.

If the change conflicts with the target, an agent resolves it within your budget and time limit. The gate judges the result and you still decide on the merge. Altar skips PRs that the gate refused, that have changes requested or that are archived, and it tries each PR once per state of the target. **Rebase and rerun gate** remains for doing it at once or trying again. Turn it off under **GitHub pull requests** in the settings or with `altar set auto_rebase off`, for one project with `--repo DIR`.

While the desk runs it checks linked, unarchived PRs about once a minute. `altar pr JOB` refreshes without rebasing. After a merge on GitHub, Altar verifies the resulting merge commit on the remote branch and fast-forwards the local target. Local edits, divergent history or a target open in a different worktree can leave sync pending. Altar keeps the original reviewed SHA and records the integrated SHA separately. A new job uses the fetched target even if the local branch is still behind.

## Publishing a local merge

Jobs created before GitHub integration, projects without GitHub and local-only bases retain the local workflow.

After a direct or queued merge, choose **Check remote** on the pull request overview or Gate tab. Web publishing requires an owner. The CLI equivalent is `altar remote JOB`. It fetches the local target’s configured Git upstream, checks whether it already contains the merged commit and previews the destination and commit range. Publishing includes earlier unpublished commits through that job and excludes later work.

- For a protected GitHub.com branch, **Push and open PR** publishes a separate branch and opens or reuses a GitHub pull request. The remote target stays unchanged. GitHub still enforces its checks and reviews.
- For a GitHub.com branch confirmed unprotected, **Push to target** fast-forwards the tracked branch.
- For other hosts or unavailable protection data, **Push review branch** publishes only a separate branch. Open the review on the host. GitHub detection uses authenticated `gh` with standard HTTPS or SSH URLs.

The CLI prints a confirmation command, `altar remote JOB --publish TOKEN`. A changed destination, remote tip or action requires a fresh preview. Altar refuses divergent history, conflicting review branches, mirror remotes and different fetch and push URLs. If PR creation fails after the branch is pushed, repeat the preview and confirmation to retry. The local merge remains intact.

## Pull requests and the merge queue

Each chat opens a local pull request with its first job. Follow-ups and rebases add revisions. A follow-up after a merge starts another PR. The first job ID identifies the PR, and each revision keeps its own diff, gate result and review comments. No forge account or remote is required.

```sh
./altar pr JOB                  # history, current revision ID, queue status and diff
./altar pr JOB --json           # includes each revision and its reviews
./altar queue JOB1 JOB2 JOB3   # approve these exact passing revisions in this order
```

For local PRs, open **Pull request → Overview** and choose **Add to merge queue** on each passing revision. Review the ordered list, remove any unwanted entries, then choose **Approve and merge**. Only web owners can submit. The desk runs the queue in the background. The CLI waits for completion. Both update the local target branch only.

A queue takes distinct PRs for one repository and branch. Use the latest job ID from each PR. Altar reuses a current passing verdict when the base still matches. It replays stale changes onto the preceding candidate and runs up to three gates concurrently. For A, B and C, the candidates are A, A+B and A+B+C. Altar waits for the batch, then revalidates each verdict against the actual target, rules and toolchain before fast-forwarding in order. If the target moves during testing, Altar rebuilds the remaining candidates up to three times.

A conflict, changed review round, failed gate, new approval request or required independent review stops the queue. Even a clean replay needs review if a changed file’s old or new contents, mode or path differ from what was approved. Earlier merges stand. Later speculative commits never become PR heads. Read the stop reason on **Pull request → Overview** or with `altar pr JOB`, resolve the issue and submit the remaining revisions again. An interrupted queue also requires fresh submission. The queue never starts an agent or carries manual approvals to another commit.

## Agent limits

Set `max_agents` in root policy to limit concurrent agent jobs sharing this state folder. Zero means unlimited. Altar refuses a new agent when all slots are busy. Judging does not count against the limit. Altar checks process IDs, boot identity and process start times so that an interrupted job releases its slot.

For an interrupted job, choose *Recover* or run `altar recover JOB`. An interrupted agent becomes a failed job. An interrupted judgment retains its commit and loses its verdict. Use *Rejudge* to obtain a new one. An interrupted merge records approval before the branch moves. Recovery checks the target history, restores a merged job if it contains the candidate, requires a fresh judgment if the target stayed at the base, and stops on divergence. Recovery refuses a live process and leaves the working files alone.

The runner and desk read new log bytes from the last complete line. The runner stops a job whose stdout or stderr log exceeds `max_log_mib` (default 64, range 1–64). This is checked between polls and after exit, so a burst can exceed it. Altar masks the exact login token in normal text logs at completion. Live, interrupted, oversized or malformed logs may contain secrets. Protect the state directory.

Root policy can also set `max_file_mib` (size of each regular file) and `max_address_mib` (virtual address space per process). Both default to zero, disabled. Positive values use Linux `prlimit` for the agent sandbox. Runtimes may reserve much more address space than physical memory.

Additional root limits default to zero, which disables them.

- `max_memory_mib` and `max_disk_mib` divide the allowance evenly across `max_agents` slots. Configure at least one MiB per slot. Memory uses a systemd user scope with swap disabled, so a working user manager and memory controller are required. A bounded agent shares one sized Linux tmpfs across its checkout, home, compiler cache and temporary files. This limits allocated blocks even during bursts. The runner checks apparent size before export to catch sparse files. The host checkout updates on export, so live diffs can lag until the agent finishes in this mode. Host logs and export staging are separate from the tmpfs. Log limits remain sampled. Budget enough memory for the tmpfs and agent together. Agents cannot create further user namespaces. These controls cover agents, excluding gate builds and stored history.
- `max_spend_usd` limits admission across all projects in the state directory. The admission lock reserves each requested budget, including follow-ups. Completed jobs count reported positive cost, or their reservation when cost is unknown. Old jobs without either contribute zero. Unpriced harnesses cannot start under this limit. Provider reporting and enforcement determine actual charges.
- `log_retention_days` enables manual expiry with `altar prune`. It removes only standard output and error logs for agents and reviewers on finished jobs old enough to expire. It preserves job records, verdicts and active work. Job summaries may still contain sensitive text. For daily expiry, install the service and timer from `tools/systemd/` in the operator's user unit directory and enable `altar-prune.timer`. The template expects `~/.local/bin/altar` and the same config and state paths as the desk. A zero retention period disables removal even when scheduled.

## Task acceptance

For a new text task, type the first prompt and choose **Draft criteria** to have the selected agent propose acceptance criteria. **Send** still starts work directly. The planner sees the base checkout and task. Altar discards its edits and accepts one to eight short descriptions. The owner can choose **Human**, **Agent** or **Test** for each item before approving. Only the owner can add commands or request a reviewer at this step. No implementation starts until an owner chooses **Approve and start**. **Reject criteria** ends the proposal without starting work.

The CLI offers the same choice. Run `altar propose "Add quiet mode"` and read the criteria and job ID. A valid proposal exits with code 3 while awaiting a decision. Run `altar implement JOB --approve` or `altar reject JOB`. Each proposal takes one decision. If the base moved, reject the proposal and draft another. Planning and implementation share one sidebar conversation and keep separate time and spending limits. Implementation starts from the original prompt and approved criteria. The default is human review. To assign methods from the CLI, add `--criteria JSON` to `implement JOB --approve` using the format below. Include every proposed name exactly once and omit scope and repair settings.

The dashboard shows pending, approved and rejected totals. Its approval rate uses decided proposals only. Open a project's **Quality** tab for the prompt, criteria and decision on each proposal. Both `altar dashboard` and `altar metrics` include the `proposals` log with job IDs, reviewer names and timestamps. Planning contributes to reported spending and token totals and is counted separately from implementation attempts.

To supply your own criteria, choose **+ Criterion** for each requirement. Enter the behavior and choose **Human** for manual sign-off, **Test** for a required command, or **Agent** for a score with evidence. Click the minimum to cycle from 1 through 10 (default 8). Click the reviewer to choose the same agent, Claude or pi for all scored items. The JSON specification below also supports path restrictions, repairs and independent review. Use one input method per task.

Gate JSON includes a `criteria` array. Each entry gives the name, state, command, explanation and available output. Scope lists changed paths. Automated checks retain the last 500 bytes per output stream, and appear as skipped when compilation prevents execution. Manual review stays in the `ask` state until the merge decision, which is stored separately.

Supply an operator-written JSON file with `altar run "Add quiet mode" --spec /path/to/quiet.json`. Keep it outside the repository so the agent cannot see the test code. In the desk or CLI, a new task can instead end with a line containing only `---altar---` followed by the same JSON.

```json
{
  "allow": ["cli", "tests"],
  "deny": ["tests/golden"],
  "checks": [
    {"name": "quiet mode suppresses stdout", "run": "blood build -o /tmp/app && /tmp/app --quiet > /tmp/out && test ! -s /tmp/out"}
  ],
  "review": ["Help text explains when errors are still printed"],
  "reviewer": "claude",
  "agent_review": [{"name": "Diagnostics identify the failing input", "minimum": 8}]
}
```

Give at least one automated check, scored criterion or manual review item. Each path names a repository-relative file or directory. Omit `allow` to permit all paths except exclusions. Exclusions take precedence, including for deleted files. Altar compares the entire change since the base.

The agent gets the descriptions and scope. Altar saves the specification before starting the job. Each automated check must run, must block on failure and cannot request extra host reads. Checks run independently in offline sandboxes. Write assertions directly in the check to keep them independent of scripts the agent can edit. Manual items require approval. Keep secrets out of specifications.

Scored items share a fresh reviewer session. Each score must meet its minimum out of ten. Missing, malformed or insufficient scores fail the gate. Rejudging uses the stored report for that commit. Both the implementer and reviewer must report spending (Claude or pi). Omit `reviewer` to reuse the implementation agent and model.

Set `"independent_review": true` to require a person to read the reviewer report before approval. The reviewer sees the candidate, diff, task and criteria in a separate sandbox. Altar discards its edits and shows its report in the CLI and desk gate. An incomplete review stops publication of the branch. This additional human approval cannot override failures. Both sessions share the time and dollar limits. Use a harness that reports spending (Claude or pi).

Set `"repairs": 2` to allow up to two automatic follow-ups on a new task (default zero, maximum five). Each gets a new job and branch and inherits the original criteria. A second repair requires fewer failures, no new failures or approval items and no lost passes. Gate errors, missing spend, exhausted time or dollars and a moving base stop the loop. Manual follow-ups start a new allowance without automatic retries. JSON returns the last job. Follow `after` for prior attempts. Only a person can merge.

Use `altar gate COMMIT --spec FILE` and `altar status COMMIT --spec FILE` for standalone judgments. The last verdict for a commit and base supersedes older ones. A different specification cannot authorize a merge. Rejudging and follow-ups before merge reuse the saved criteria. A new task after merge starts without them.

## Project defaults

In Settings, choose a project to edit its defaults. Switch back with *Edit global defaults*. The CLI also accepts a directory inside a project. Altar stores only the keys you set for that checkout, using the absolute Git root as its name. Other keys follow global changes.

```sh
./altar set agent codex --repo .
./altar set minutes 20 --repo .
./altar set branch main --repo .
./altar set instructions "Keep the command line interface stable." --repo .
./altar settings --repo .
./altar set minutes inherit --repo .
```

Use `inherit` to remove a project setting. The value `default` for a branch selects the checked out branch. Desk settings also let you edit project instructions, restore individual global defaults and inspect the effective policy for the selected branch. Instructions guide the agent. Use a check for a requirement that must hold.

## Root conventions

The optional `~/.config/altar/policy.json` applies to every project run by this user. Altar honors `XDG_CONFIG_HOME`. A minimal example follows.

```json
{
  "checks": [
    { "name": "shared documentation", "run": "test -s README.md" }
  ],
  "guard": ["release", "scripts/publish"],
  "max_minutes": 45,
  "max_budget": 5,
  "instructions": "Explain changes to public interfaces."
}
```

Run `./altar policy --repo .` to see the selected base commit, root rules, project rules and combined checks and guards. Use `--base REF` to inspect another base. Root checks must block and cannot be skipped. Names must be unique across both sources. The base commit adds its checks and guards. A candidate must pass the existing rules before its policy can take effect.

Time and budget ceilings reject larger requests before work starts. The budget ceiling limits the requested amount. Actual spending still depends on the agent's budget support, and Codex has no dollar limit. Keep secrets out of settings and policy. Altar sends instructions to the agent and saves the root policy with the verdict.

### Policy history and exceptions

Use `version` in the operator policy to label a revision. Altar binds the complete applicable policy and repository path to each verdict. An exception applies only to a named root check, one absolute repository path and one exact base commit. Use the full commit ID and an expiry in Unix seconds. For example, the following historical exception has expired.

```json
{
  "version": "2026.1",
  "checks": [{"name":"service","run":"./test-service"}],
  "exceptions": [{
    "repo":"/srv/git/shop",
    "base":"0123456789abcdef0123456789abcdef01234567",
    "check":"service",
    "expires":1735689600,
    "reason":"Test service maintenance"
  }]
}
```

An active exception skips the named command and requests human approval. It cannot suppress a failed built-in rule. Expiry invalidates the verdict and restores the check. Use `altar policy` to inspect the effective checks. Each saved verdict adds a local decision under `decisions/` with its timestamp, commit, base, policy snapshot, failures and exceptions. `altar compliance --repo DIR` reports all recorded judgments. Desk settings show the latest 20. Counts include repeated judgments. History starts with the first saved verdict and does not track edits between judgments. Protect these records like the policy itself.

## Engineering profiles

Select one or more profiles in the base commit's `altar.json`, for example `{"profiles":["cli","server"]}`. An empty list preserves the existing project checks. A root policy can require profiles everywhere and supply additional checks for projects that opt in.

```json
{
  "profiles": ["library"],
  "bundles": [
    {
      "name": "server",
      "guard": ["schema"],
      "checks": [{"name": "service smoke test", "run": "scripts/smoke"}]
    }
  ]
}
```

Every profile requests review for changed or removed public signatures in Blood's map and changes to common native source, header and library files. The gate also compares function contract text in changed Blood files, including private functions. A change to a contract requires review. Every executable profile also requires a successful `blood build` of the default entry point and an executable output. Selecting several profiles triggers that build once. Use project checks for additional build targets and platform-specific packaging.

| Profile | Additional guarded paths |
|---|---|
| library | None. No executable required. |
| cli | `completions`, `man` |
| server | `migrations`, `deploy` |
| desktop | `assets`, `packaging` |
| compiler | `fixtures`, `golden`, `diagnostics` |
| verifier | `certify.blood`, `replay.blood`, `tools` |

A bundle adds mandatory checks and guards when its profile is selected. A project cannot remove root profiles or replace checks of the same name. Use `altar policy` to inspect the result before starting a job. As with other checks, guard scripts that affect how the result is judged.

Root policy and base projects can add the following rules. Both sets apply.

```json
{
  "deny_dependencies": ["obsolete"],
  "boundaries": [{"caller":"shop.domain","forbidden":"shop.http"}],
  "benchmarks": [{"name":"query cost","run":"./measure","tolerance_percent":5}]
}
```

Dependency names are matched against `name` entries in tracked Blood package locks. Boundary rules block new direct calls between matching functions or namespaces. Each benchmark runs once per revision in the check sandbox and must print one positive number. Higher values are worse. Guard the measurement script and use repeatable workloads or have the script report a median. The gate skips benchmarks after a blocking failure.

## Assay

Build a current copy of Assay with call support. Set `assay_path` in the root policy to the absolute path of the trusted executable, for example `{"assay_path":"/opt/assay/bin/assay"}`. A repository cannot select the executable. Add fully qualified function names to the project's `altar.json`.

```json
{
  "profiles": ["library"],
  "prove": ["shop.cart.total", "shop.cart.tax"]
}
```

The base commit supplies the list. To try a new list before merging, run `altar gate HEAD --base HEAD --json` on the commit that introduces it. The named functions must exist on both revisions. To retire a function, review and merge its removal from the proof list first.

The gate copies Assay once, fingerprints the copy with SHA-256 and runs it offline against the base and candidate in separate sandboxes. Changing the binary invalidates the verdict. Altar checks every listed function and follows the callees named by Assay's assumptions on each revision, up to 256 distinct functions per revision. Set `prove_changed` to true in root policy or the base project to add changed functions and their transitive callers on both revisions. Removed targets require review. Discovery uses compiler symbols outside `_tests.blood`. Empty proof lists with discovery disabled need no verifier.

- A confirmed failure or an impossible precondition (`REFUSED`) blocks the change.
- Unsupported code (`UNKNOWN`), open claims (`UNPROVED`), new assumptions and missing proofs need review. Altar compares claims by function and report text, so a rewritten expression can trigger review even when the replacement is proved.
- Missing tools, incomplete reports and inconsistent exit codes stop judgment. The adapter reads Assay's text format. Set root `referee_path` to an AnTT checkout containing `target/release/antt` and `lib` to require independent agreement. Altar snapshots both, records their digest, and supplies the snapshot to Assay through `ASSAY_REFEREE`. Missing summaries and one-sided proofs stop judgment.
- The gate tab shows the candidate claims. The JSON verdict includes `base_claims`, `claims` and `subject.assay_sha256`. The `regressions` array contains proposed Blood tests for concrete integer and Boolean counterexamples in report order. Review argument order, visibility and types before adopting a case. The gate never edits the candidate.

Set `min_proof_percent` in root or project rules to require a fraction of Assay claims to be proved. The higher threshold applies. Assumptions are excluded, unsupported and unproved claims count against coverage, and an empty report cannot meet a positive threshold. Configure explicit targets for projects where a change can have no affected functions.

Use `altar adopt COMMIT 0 --base REF` to create the first generated regression in the current checkout after reviewing its inputs. The commit must be an ancestor of HEAD with a current saved verdict. The command refuses to overwrite existing files. Run the test against the fix before committing it. Pass the original `--spec` if applicable.

Run `ANTT_ROOT=/absolute/path/to/antt tests/assay.sh /absolute/path/to/assay` after building Altar. It exercises a real overflow in a callee, preservation of base policy and invalidation after a verifier change. Omit ANTT_ROOT to exercise Assay alone. Use a build with call support and the ASSAY_REFEREE interface. The referee snapshot follows library file links within the AnTT checkout. The core test suite runs without it.

## Rebasing a job

The gate reads the project checks from the job’s base. **Run the gate again** keeps that base. For local PRs with a fix to the checks upstream, choose **Check upstream** on the Gate tab. Altar fetches the target’s configured upstream and shows how many commits each side has. The local target stays put until you choose **Sync and rebase**. Both actions require an owner on the web desk.

Altar fast-forwards a behind branch. If both sides have new commits, it makes a merge commit preserving both histories. If the target and upstream conflict, Altar lists the paths and stops before moving the branch. Save changes on a checked-out target first. A target open in another worktree must be updated there.

The CLI command `altar upstream JOB` prints the preview and the corresponding `altar rebase JOB --sync TOKEN` command. Add `--no-agent` to stop at job conflicts without spending anything. Altar fetches again and refuses a stale preview. The target update stays local even if replay or the gate fails. Nothing is pushed, and merging the job still requires a separate decision.

Choose **Rebase and rerun gate** on the Gate tab, send the exact follow-up `rebase and rerun gate`, or run `altar rebase JOB`. Altar applies the entire change to the fetched GitHub target or current local target using Git’s three-way merge. It creates a new job in the chat with the original criteria and a fresh verdict. An unchanged follow-up can refer back to the last candidate. The original branch, reviews and checkout stay intact. A rebase without conflicts runs no agent and costs nothing, but it refuses jobs that require an independent agent review, which need a new agent run.

If Git reports conflicts, a new agent resolves them. It gets the current target with the change merged in and the conflict markers left in place, along with the requests, the report and both sides' changes to those files. It uses the agent, model and effort of the job, and your usual budget and time limit. `--agent`, `--model`, `--effort`, `--speed`, `--budget` and `--minutes` choose otherwise. The result is one commit directly on the target and goes through the whole gate, and through the independent review if the job requires one. Altar commits nothing while conflict markers remain.

Every rebase and every further try is a turn in the same chat, so the sidebar keeps one entry. If the agent fails or you stop it, the change before the rebase still stands: rebase again, or write a message to go on from that change. Altar does not start a failed or stopped rebase again by itself.

To resolve conflicts yourself, use `altar rebase JOB --no-agent`, which stops and lists them before creating a job. Resolve the change as one commit directly on the current target in a separate branch, then use `altar rebase JOB --resolved COMMIT`. This judges the entire supplied tree. Review the diff before merging. A later target change still blocks merge.

## Refreshing a verdict

Merge checks the current verdict against the job and refuses changed findings or an expired verdict. Earlier versions' jobs need a fresh judgment. Choose *Rejudge* or run the following commands.

```sh
./altar rejudge JOB
./altar merge JOB --approve --reason "Reviewed the new filesystem access"
```

Rejudging runs no agent and keeps the original base. If the target branch moved, the change still needs a new base. A failed gate cannot be approved. The merged job records the time, operator and approval reason. With no reason supplied, it records the findings accepted. The web desk passes the authenticated Tailscale login. Local identity comes from the environment. These records rely on trusted local state.

## Troubleshooting the gate

If a check prints `pkg: package errno 30`, Blood tried to write to a read-only filesystem. The gate mounts its package cache read-only. A missing dependency can cause this even when a local build succeeds using an existing `.blood` directory. For Altar's window checks, run `(cd desk && blood pkg fetch)` on the host with the same user and package cache as the gate. The root package has a separate dependency list. If you set `BLOOD_PKG_CACHE`, use the same path for both the fetch and the gate.

If `git read-tree` reports `Disk quota exceeded` for a file under `/tmp`, check the gate user's disk and inode quotas on the filesystem backing that directory. The gate needs room there for its private Git index and both checkouts before checks can run. Once the host is ready, run `./altar rejudge JOB` to retry the same commit.

## The window

```sh
desk/build window   # makes ./altar-desk, which has to stay beside ./altar
./altar desk
```

Agents are listed on the left. Each has a chat, its changes and the gate's verdict. The changes show the old and the new version side by side, aligned by the engine of `bdiff` and with the changed words lit, and are live while the agent works. Tree-sitter colors the code in them, and the tests on the gate's page. It knows Blood, Python, JavaScript, TypeScript, Rust, C, Bash and JSON, by the end of a file's name or by the program its first line names. The gate's page fills in while the gate runs. It lists every rule with its result, what it is for, its command and what that printed, and every test with its code and output. Failed, removed, edited and new tests stand first, and an edited one shows its old and new version. “Run the gate again” judges the same commit once more. When a package is missing from the cache, choose “Repair cache and retry” in the chat or on the Gate tab to fetch locked dependencies and rerun the same commit without starting an agent. A message goes to the agent while it works, and starts a new one from the same files when it has finished. The merge button appears only when the gate allows it, and asks once more. Jobs run on their own, so closing the window doesn't end them.

Use **All projects** to filter the inbox and archive by repository. The spending total covers all attempts in that project, including archived ones. New commits show file counts and lines added and removed since the job's base. The Files view includes live totals and counts binary files separately.

Choose **Archive** on a finished chat to move it out of the inbox. Open **Archive** in the sidebar and choose **Restore** to bring it back. This keeps the conversation, branch, verdict, delivery history and metrics. A follow-up appears in the inbox with the earlier messages. The CLI takes the latest job ID in the conversation.

```sh
./altar archive JOB
./altar restore JOB
./altar set auto_archive on             # archive successful merges
./altar set clear_worktrees on --repo . # clean up abandoned agent files
./altar clear-worktree JOB              # clean up one finished job
```

Both settings start off. Change them under **Finished chats** in global or project settings. A normal run always removes its temporary checkout. After an interruption, recover the job first. With cleanup enabled, recovery, merging and archiving remove leftover temporary files, including uncommitted edits. Cleanup requires an Altar ownership marker and leaves the project's Git worktrees alone. Restoring a chat cannot recover deleted temporary files.

Paste a screenshot into the message field in the browser. In the Linux window use **Paste image** or **Ctrl+Shift+V** with `wl-paste` (Wayland) or `xclip` (X11) installed. Each draft holds one image. Paste again to replace it or choose **Remove image**. You can send an image alone, with a task, in a follow-up or while the agent works. From the CLI use `altar run "Fix this layout" --image-stdin < screen.png` or `altar tell JOB "See the overlap" --image-stdin < screen.png`. Choose a model that accepts images.

The desk previews non-interlaced 8-bit RGB and grayscale PNGs with optional alpha, up to 4 MiB, 8192 pixels per side and 12 megapixels. It shows up to 12 images in the open thread. Agents can return inline PNGs in image blocks or Markdown data URLs. To show a small screenshot from a shell tool, print a single line with `printf 'altar-image:' && base64 -w0 screen.png && echo`. Tool output limits still apply. The desk never follows image links or opens paths from the log. Screenshots can remain in job logs, message files and browser drafts, so keep secrets out of them.

Below a new task you choose its project, branch, agent, model, effort, speed and limits. *Settings*, at the bottom of the list, holds what new tasks start with, one choice of model, effort and speed for each agent, and the projects that are always offered. *Browse folders* there finds one by walking through the disk. Only a Git repository with a `package.blood` or `workspace.blood` at its top can be added.

The window reads the job folder and runs `altar` for everything that changes something. Building it needs [wgpu-native](https://github.com/gfx-rs/wgpu-native) in `~/.local/wgpu-native`, and Tree-sitter with its command line program, which on Arch are `tree-sitter` and `tree-sitter-cli`. `desk/build` makes the parsers of Blood, TypeScript and JSON from the grammars in `desk/syntax`, which takes a minute or two the first time. The other parsers are the packages `tree-sitter-python`, `-javascript`, `-rust`, `-c` and `-bash`. A language whose package is missing stays plain, but the tests need them all. `desk/build` makes a workspace in `desk/.blood` with Blood's `ui` package and adds one file to that copy, `ui_hook.blood`, because `ui` has no way to scroll a view from code. Its look comes from Bloodpath and Graft. Every picture is computed when the window opens: `src/art/mesh.blood` turns low-poly solids into dots, `src/art/scenes.blood` holds the altar, the gate and the rest, and `desk/art.blood` the logo and what moves. `desk/build` copies `src/art` into the desk, and the [Rex workspace](#blood-rex-block-sdk-and-altar-workspace-experimental) draws the same scenes in a terminal. `web/icon.svg` repeats the shapes of `mark_cuts`.

## In a browser

### Experimental Blood Web dashboard

`desk/build prototype` builds the regular web desk plus an optional [blood-web](https://github.com/anomalyco/blood-web) client at `/prototype.html` on the same authenticated server. The first build fetches a pinned Git revision and uses Blood 0.0.23 in a separate workspace. The build uses Node.js 22.2 or later to extract the classic desk artwork. The normal `desk/build page` build omits the prototype. Both serve the classic desk at `/`.

Filter active and archived chats by project or search, read earlier rounds, paste PNGs, send messages, stop or recover jobs, and archive or restore chats. **+ New** and **Follow up** open a task editor with project defaults and spending limits. **Propose criteria** asks an agent to plan the work. Add human, agent-scored or test criteria and a PNG directly in the editor. The sidebar groups follow-ups. Use the revision picker or search to open an earlier job.

Dashboard, Settings, Pull request, Changes and Gate render directly in Blood Web. **Open classic view** and **Classic editor** load the corresponding desk in a same-origin workspace. **‹ Chats** returns to the browser dashboard. See the [parity notes](prototype/PARITY.md) for remaining differences. Drafts are local to the current tab and can be lost on reload. Both interfaces use the same live jobs and CLI.

After building the CLI and prototype, `node prototype/smoke.cjs` runs a disposable server and Chromium with isolated jobs. It needs Chromium at `/usr/bin/chromium` and a resolvable `playwright-core` module. It exercises archive and restore through the CLI and intercepts message and launch requests.

### Running the server

To run the web desk as a daemon, keep `altar`, `altar-web` and `altar-page` together in a permanent directory. From source, build the CLI and run `desk/build page` first. With a running systemd user manager and a signed-in Tailscale client, preview the setup and then apply it with your own Tailscale login.

```sh
./altar setup --user you@example.com --tailscale --dry-run
./altar setup --user you@example.com --tailscale
```

Setup writes `altar-web.service` under `$XDG_CONFIG_HOME/systemd/user` (normally `~/.config/systemd/user`), enables it for future logins and restarts it now. It waits for the server to bind to loopback before running Tailscale Serve. The local port defaults to 8790 (`--port`) and the tailnet HTTPS port to 10443 (`--https`). Omit `--tailscale` and `--https` to set up just the service. The same login checks apply. Setup accepts the owner and operator flags described below.

Rerun setup with the complete list of logins to replace a generated unit. It leaves hand-written units alone. Check failures with `journalctl --user -u altar-web.service`. If Serve fails, the local service stays running. Existing Serve routes persist independently. Before changing ports or stopping the service, remove the old route with `tailscale serve --https=10443 off` using the original HTTPS port. Stop automatic starts and the current server with `systemctl --user disable --now altar-web.service`.

To run the server and proxy manually, use separate terminals for the last two commands.

```sh
desk/build page     # makes ./altar-web and ./altar-page, which stay beside ./altar
./altar web --port 8790 --user you@example.com
tailscale serve --bg --https=10443 http://127.0.0.1:8790
```

This is the same desk, compiled to WebAssembly. Below 900 points of width it shows one thing at a time, with buttons for a finger and the old lines above the new ones. `altar-web` reads the job folder for the page and runs `altar` for its orders.

Each `--user` is an owner who can merge and edit shared settings. Add `--operator worker@example.com` for someone who can inspect projects, run agents, send messages, stop work, recover and rejudge jobs. Operators can spend the configured agent budget and see shared job data. The server refuses their merge and settings orders even if a button is visible. Repeat either flag for multiple people. An owner must be configured. Local CLI and desktop users retain full control.

`altar-web` listens on 127.0.0.1 only and checks the `Tailscale-User-Login` header set by `tailscale serve`. Two rules apply.

- Put nothing in front of it but `tailscale serve` or `desk/door.py`, because any other proxy would pass on a header that a visitor made up. Programs on the same machine can make it up too.
- A device with a tag has no user, so it can't open the page.

If `tailscale serve` asks for root and you can't give it, `desk/door.py 10443 8790` does its part for this one page: it listens on the tailnet address, asks Tailscale who is there and sets the header itself. The link is plain `http` then. Tailscale still encrypts it between the devices.

`desk/build` changes a few lines in its copy of the host scripts of `ui.web`, and stops if a new version no longer has them. `desk/web` adds what those scripts lack: pictures, strokes, text of several lines, scrolling with a finger and a message field. Letters are painted, so a chat can't be selected or searched, and a screen reader finds the buttons and fields but not the text.

A page that is open reloads itself when the server has another build, and comes back with the same chat, tab, settings and unsent text. It waits until nobody types and no order is on its way. While you change the desk, `desk/build watch` makes the page again after every save; a build that fails leaves the last good one in place.

When systemd starts `altar-web` as a user service, each background job runs in its own user scope. Restarting the web service leaves agents, gates, diagnostic retests, queues and releases running. The new desk reads the same job and gate reports and checks the worker’s PID, boot ID and start time. No need to rejudge after an update. A reboot or a stopped user manager can still interrupt work.

This requires a reachable user manager and `systemd-run` 254 or newer to pass task text literally. If scope creation fails, the desk reports a launch error. Running the web server directly from a shell or using the desktop app still uses `setsid` alone.

`altar-web` reads the page only when it starts, so something has to restart it. With systemd, beside a `altar-web.service`:

```ini
# ~/.config/systemd/user/altar-web-new.path
[Path]
PathChanged=%h/Projects/altar/altar-web
[Install]
WantedBy=default.target

# ~/.config/systemd/user/altar-web-new.service
[Unit]
StartLimitIntervalSec=0
[Service]
Type=oneshot
ExecStart=/usr/bin/systemctl --user restart altar-web.service
```

## What fails the gate

- The commit does not contain the base.
- `blood check`, `blood test` or `blood lint` fails, or `blood test` gives no complete report.
- There are no tests, or a test that the base has is gone. A renamed test counts as gone.
- A `.blood` store is committed.

## What needs approval

- A change to `package.blood`, `workspace.blood`, `package.lock`, `blood-lint.json` or `.gitattributes`.
- A package whose public functions need a service that none of them needed before.
- A program whose package has no `caps`. With `caps`, Blood itself refuses anything new that the program could reach, including through private functions and dependencies. Without it, nothing does.
- A change to `altar.json` or to what it guards.

## A project's own checks

A project can add checks to the gate with a `altar.json` at its top. It can't take any of the rules above away.

```json
{
  "checks": [
    { "name": "fuzz seed 1", "run": "blood build assay.main -o assay; python3 tools/fuzz.py 1" },
    { "name": "window tests", "description": "Checks that gate details fit on wide and narrow screens.", "run": "desk/build test", "reads": ["~/.local/wgpu-native"] },
    { "name": "speed", "run": "tools/bench", "minutes": 20, "block": false },
    { "name": "live database", "services": ["postgres"], "run": "psql -v ON_ERROR_STOP=1 -f schema.sql && tools/integration" }
  ],
  "guard": ["tools"]
}
```

- `description` is optional. Explain what the check protects. The gate and policy inspector show it when you expand the check.
- `run` is a shell command that starts in the project's top folder and stops at the first error. The check passes when it ends with 0. What it printed last becomes the reason when it fails.
- `minutes` is its time limit, 10 unless you say otherwise and at most 60.
- `block` is true unless you say otherwise. With `false`, a failure needs your approval instead of stopping the merge.
- `reads` names files and folders of this machine that it may read. Paths starting with `~/` appear under the sandbox's home directory. Absolute paths keep their location.
- Coding and review agents also get read-only access to the combined `reads` of active checks from the job's base and root policy. For example, declaring `~/.local/wgpu-native` lets agents run the window build. Missing paths do not prevent agent startup. Skipped checks, `/` and `~/` grant no agent access. Only declare dependencies you trust the agent and its model provider to see.
- `services` currently accepts `["postgres"]`. The check gets a fresh PostgreSQL cluster on its private loopback interface. Startup failures count as check failures.
- `skip` takes the place of `run` for a check that the gate can't do. Every verdict then needs your approval and says why.
- `guard` names files and folders that decide how the project is checked. A change to one needs your approval.

For individual Blood tests, put consecutive `///` lines directly above the test. The gate shows them when you expand the test. Removed tests use the documentation from the base. Changing only the documentation leaves the test marked as unchanged.

```blood
/// Keeps the retry action reachable on narrow screens.
test "retry fits on a phone" {
    assert retry_visible(390)
}
```

The gate reads this file from the base, so a commit can't choose how it is judged, and a new check counts after its merge. An unknown key or another mistake in the file is an error. The checks run at the same time, three at once, and only when nothing above has failed. Each has the gate's sandbox to itself, without network. It may write to the project's files, but nothing of that is kept.

To try the file, commit it and judge that commit against itself: `altar gate HEAD --base HEAD`.

### Testing with PostgreSQL

Declare `"services": ["postgres"]` on each check that needs a database. Altar uses the PostgreSQL tools under `/usr` if available. Otherwise it builds PostgreSQL 17.12 with a bundled Thorn recipe on the host outside the checkout. [Thorn](https://github.com/anomalyco/thorn#install) caches the output without adding PostgreSQL to your profile. The first build needs network access and can compile dependencies from source. Set `THORN_OFFLINE=1` to require cached inputs. The checks themselves stay offline.

To try the same tools temporarily, export the recipe to a fresh directory. The recipe pins the upstream source checksum and packages the runtime without the PGXS regression tools. Thorn 0.3.14 rejects the registry recipe because `pg_regress` cannot resolve `libpq`.

```sh
dir=$(mktemp -d)
altar recipe postgres > "$dir/postgres.js"
thorn run "$dir/postgres.js" -- psql --version
thorn shell "$dir/postgres.js"
```

Leaving the shell restores your previous environment. Altar starts the database only for checks that request it.

Altar chooses the package and version. Setup runs once per batch with a one-hour limit for a cold build. If it fails, only checks requesting PostgreSQL report the error, following each check's `block` setting.

To use a specific installation or work without Thorn, set `ALTAR_POSTGRES` before starting Altar. This must be the absolute installation directory containing `bin/initdb`, `bin/postgres`, `bin/pg_ctl` and `bin/psql`. An explicit path takes precedence over discovery. The sandbox mounts it read-only.

The check starts after PostgreSQL accepts connections. Use `psql` with its inherited `PGHOST`, `PGPORT`, `PGUSER` and `PGDATABASE`, or connect to `$DATABASE_URL` (`postgres://postgres@127.0.0.1:5432/postgres`). Authentication trusts connections inside this check. Each check has its own port space and temporary data directory, so parallel checks can create the same databases and roles. The time limit includes startup and shutdown. The sandbox discards the cluster when the check ends.

To exercise provisioning and isolation in Altar’s own tests, run `ALTAR_TEST_POSTGRES=1 BLOOD_NO_VERDICT_CACHE=1 blood test -k postgres --timeout 3700`.

## How it works

The gate unpacks the commit and the base from Git, so uncommitted files don't matter and your checkout is not touched. Each Blood command runs in a sandbox of its own, without network. It can read only `/usr`, the toolchain, the package cache, the unpacked files and, when available, a compiler snapshot for this repository.

### Incremental builds and tests

Altar trusts the tip of the local `main` branch for compiler snapshots. To choose another trusted branch, set `git config --local altar.cacheBranch BRANCH`. Set `ALTAR_NO_CACHE=1` to use empty compiler stores. A different `--base` alone cannot select a new publisher.

The first job or gate on a trusted base exports that commit from Git, builds its declared entry point and runs its Blood tests offline. This adds work on the first run. Only successful preparation publishes a snapshot. Altar keeps one snapshot per checkout under `~/.cache/altar/stores`, checks its SHA-256 digest before reuse, and replaces it when the base commit, Blood version, package cache path or build configuration changes. Missing prerequisites or a failed warm-up leave the normal cold path available. Delete this folder while Altar is idle to reclaim space.

Agents, built-in gate commands, test reruns and project checks get private copy-on-write layers. A write never flows back to the snapshot or to a sibling sandbox. Altar sets `BLOOD_NO_VERDICT_CACHE=1` so Blood executes tests again. Acceptance checks, benchmarks and release artifact builds start cold. The snapshot builder requires Python 3.11 or newer.

A project with a release check can also list `tools/prepare-build-cache` explicitly in `guard` to opt into a build snapshot. On a miss Altar runs that executable from the trusted base inside the release check’s offline sandbox. It can write generated files to `$ALTAR_BUILD_CACHE`. Only project checks with the same `reads` as the release check receive a private overlay there. Checks must still work when the variable is absent. A failed preparation falls back to ordinary checks. The first independent check can run alongside preparation.

Altar uses this for desk’s compiler stores and Tree-sitter output. Every check still assembles its own source tree. A change to the lockfile, package manifest, build scripts, Blood, Clang, Tree-sitter or wgpu inputs selects a fresh store. A grammar change regenerates that parser. Test verdicts are never reused.

The sandboxes can't fetch packages, and Blood removes old ones from its shared cache when that grows too big. So before a gate, a rerun of one test, an agent or a release, altar runs `blood pkg fetch` outside a sandbox, in each directory with a tracked `package.lock`, including subprojects such as `desk/` even when the root has no lock. It copies only manifests and lockfiles into a temporary directory for these commands. It fetches into its own cache, `~/.cache/altar/pkgs`, which you can delete at any time. If a commit names a package source that its base does not have, altar fetches nothing for it, because an agent could put what it has read into such an address. The sandbox then reads Blood's shared cache, so run `blood pkg fetch` on that commit yourself if you trust the source.

For a job it also writes a report for people, `jobs/JOB/gate.json`. The verdict never depends on it. `altar judge JOB` runs the gate again on a finished job's commit and replaces the verdict and the report. It gives the details to jobs that are older than the report.

A verdict names the commit, the base commit, the Blood version, root policy and version of the gate's rules. `status` works these out again and ignores a verdict if any of them differs. Verdicts are kept in `~/.local/state/altar`.

## Limits

- It can't tell whether a test is any good. A test that was weakened but kept its name passes.
- Tests run in the same sandbox as the `blood test` that reports on them. A test written to attack that process might forge a result.
- A check of a project uses the scripts of the commit it judges, so read a change to a guarded file before you approve it. Code that the check runs, but that is not guarded, can change without a word.
- A sandbox has a time limit, ten minutes for each Blood command, but no limit on memory or output.
- C code, `@export` functions and other files outside Blood's `needs` are not examined.
- Anyone who can write to the state folder can write a verdict.
- The budget is the program's own estimate, checked between replies, so a job can cost a little more. Codex has none.
- The agent holds its login while it runs, and could send what it can read to the server of its model. The search for the login finds only its plain text.
- Agent limits do not bound total disk or resident memory across processes.

## Working on it

`main.blood` starts the CLI. The files under `src/` share the `altar` namespace, except `src/art/` and `src/rex/`. Unit tests live beside the code they exercise.

| Folder | Responsibilities |
| --- | --- |
| `src/cli/` | Command arguments, host API, dispatch, image input and output formatting |
| `src/agents/` | Provider discovery, login, preferences, harness protocols and execution |
| `src/jobs/` | Proposals, naming, job lifecycle and archiving |
| `src/policy/` | Project checks, acceptance criteria, conventions and governance |
| `src/gate/` | Evidence collection, judgment, proofs, reports and retests |
| `src/sandbox/` | Isolation, package caches, build stores and check services |
| `src/integration/` | Git operations, reviews, merge queue, rebases and remotes |
| `src/delivery/` | Releases, publication, deployment and delivery records |
| `src/art/` | The scenes that the desk and the Rex workspace share, in the `desk` namespace and without `ui` code |
| `src/rex/` | The Rex block SDK and the terminal picture renderer |
| `src/metrics/` | Job statistics, project health and candidate selection |

`desk/` is a package of its own: `desk/build check`, `desk/build test` and `desk/build lint`. `blood test` runs only the tests of the package at the top, and `altar.json` adds those of the window to the gate. `blood test` runs the gate on small real repositories, and runs jobs with a script in place of the agent, so it costs nothing.

After building the CLI, run `tests/merge.sh` for approval, recovery and concurrent rejudging. `tests/conventions.sh` checks all four engineering rules. `tests/referee.sh` exercises verifier isolation and disagreement with stand-ins. `tests/governance.sh` uses a fake agent and a real systemd user scope. Each script uses disposable state.

## Project metrics

Open **Dashboard** above the job list and select a project for weekly first-pass and merge counts, failing checks, mean spend by agent and model, and follow-up suggestions. The CLI reports `weeks` by job start time from Monday at 00:00 UTC, `costs` for priced attempts per agent and model, `failures` ordered by affected attempts and `actions` for repeated failures, unstable results, missing prices and delivery problems. Each failed named check or test counts once per attempt's latest observations. A later successful rejudge can remove it from this snapshot. Mean costs exclude zero and incomplete reports. Compare similar workloads and check the sample counts.

`altar metrics --repo DIR` returns local JSON for finished attempts. Select a project in desk settings for a summary. First-pass counts include original tasks with a recorded first verdict. Rejudging preserves that verdict. The `unstable` list and desk gate flag checks and tests that switched between passing and failing on consecutive judgments of one job with identical commit, base, toolchain, rules, policy, verifier and specification. Skips and approval requests are excluded. These signals warrant investigation. They do not establish a cause. Review seconds count from the first verdict to merge for timed merges. Proof counts cover the latest recorded claims per attempt. Reported dollars per merge divide all reported spend, including failed work, by merged jobs. Unpriced attempts are counted separately. Older records without timing or first verdicts stay out of those denominators.

## Coming from Foundry

Altar accepts the old `---foundry---` task marker and reads `foundry.json` when `altar.json` is absent. It keeps using the old config and state folders until their Altar counterparts exist. Stop agents, the window and web service before moving those folders. Existing `foundry/JOB` branches remain valid. Update services to launch `altar-web`.

## Delivery outcomes

Use `altar delivery JOB delivered --reason "Staging smoke passed"` after a merge. The other outcomes are `failed` and `reverted`. This records an operator report with its time and evidence. It never deploys or changes a Git ref. The desk gate retains the full history. Project metrics count the latest report per merged job, with missing reports listed as `unreported`.

## Local releases

For a merged Blood project, `altar release JOB VERSION` reruns the gate on the exact integrated commit and its original base. Altar compares the result to the evidence recorded at merge. If the project rules changed in the merge, the integrated commit must also pass the newly adopted rules. It refuses changed evidence, a moved target branch, a reported revert, a duplicate version or a legacy job without the merge snapshot. Rejudging cannot replace the merge snapshot.

The command builds offline in a fresh sandbox and prints the versioned directory under the Altar state folder. It contains the program, package manifest, lockfile if present, ELF dynamic dependency information, SHA-256 checksums and provenance linking the artifact to its job, commit, base and toolchain. The bundle omits the prompt, acceptance scripts and operator credentials. Without a release plan, Altar builds the default Linux ELF entry point as `program`. Packaging and installation require Python 3.11 or newer.

For multiple programs or assets, declare a release plan in `altar.json`. The named build must be a required project check without services. Altar reruns that check offline with its declared read access and time limit, then exports only the listed top-level names. Programs must be executable ELF files. Assets can be regular files or nonempty directory trees. Links, special files, duplicate names and collisions with bundle metadata are rejected.

```json
{
  "checks": [
    {"name": "build", "run": "blood build app.main -o app && blood build app.worker -o worker"}
  ],
  "release": {"check": "build", "programs": ["app", "worker"], "assets": ["public"]}
}
```

Altar's own plan includes its CLI, desktop and web programs, browser files and desk lockfile. The installer prints the path to the first program. Run `MULTI=1 tests/release.sh` to test the multi-program path.

On a merged job's Gate tab, owners can enter a version and select **Validate and build**. The build runs independently of the window or browser. The gate displays progress, the latest result and published versions. Enter evidence and choose **Delivered**, **Failed** or **Reverted** to record an outcome. Web operators can inspect the history. Only owners can publish and record outcomes.

Use `tools/install-release PREFIX --bundle DIRECTORY` for a trusted local bundle. The installer verifies checksums before switching the entire `PREFIX/current` directory link. Reinstalling the same bundle preserves the prior version. `tools/install-release PREFIX --rollback` restores the previous installation. Checksums detect corruption. They do not authenticate a publisher. Neither command starts the installed program or deploys to a service.

## Signed releases and promotion

Set `signing_key` in the root policy to an absolute path to a dedicated SSH signing key before judging the job. The key must work noninteractively with OpenSSH. Keep it outside repositories and sandbox read grants. Altar signs `SHA256SUMS` in the `altar-release` namespace. The manifest covers programs, assets, provenance and `inventory.json`. The inventory lists locked Blood packages with available source, revision and hash fields, plus each ELF program's direct shared library names, byte count and digest. It does not resolve transitive system libraries.

Signed releases require two isolated builds to agree on output names, executable flags and file bytes. Set root `reproducible` to true to require the same for unsigned releases. The signed manifest includes a CycloneDX 1.6 SBOM in `sbom.cdx.json`. Validation timestamps and signatures are outside the reproducibility comparison.

Maintain an operator-owned OpenSSH allowed signers file with principal `altar` and the trusted public key. Pass `--signers /absolute/path/to/allowed_signers` to both install and rollback to require signatures. A signed bundle without configured trust is refused. For planned rotation, add the next key under the same principal before switching signing keys. Keep the previous signer trusted while rollback might need it. For revocation place an OpenSSH key revocation list or revoked public keys at the signers path plus `.revoked`. Revoked releases cannot be promoted or used for rollback.

Configure deployment separately in `policy.json.deploy.json` next to the active root policy. Use an operator-owned copy of `tools/install-release` and trusted health and service commands outside the project. Replace the example paths with local paths.

```json
{
  "installer": "/opt/altar/install-release",
  "environments": {
    "stage": {
      "repo": "/srv/git/shop",
      "prefix": "/srv/shop-stage",
      "signers": "/etc/altar/allowed_signers",
      "health": ["/opt/altar/check-shop"]
    },
    "production": {
      "from": "stage",
      "repo": "/srv/git/shop",
      "prefix": "/srv/shop",
      "signers": "/etc/altar/allowed_signers",
      "adapter": ["/opt/altar/restart-shop"],
      "health": ["/opt/altar/check-shop"]
    }
  }
}
```

### Choosing deployment after a merge

A project can suggest one of the operator's environments. For example, to deploy Altar's own bundle, configure a `stage` environment for the Altar repository in the operator policy above. Add this top-level field alongside the existing `release` and `checks` in the project's `altar.json`.

```json
{"deploy": {"environment": "stage"}}
```

Altar saves the default from the reviewed commit at merge. Neither merging nor running `altar release` deploys anything. After merge, choose one of these commands.

```sh
altar deploy JOB v1 --build                 # validate, build, sign and deploy a new version
altar deploy JOB v1                         # deploy an existing signed version
altar deploy JOB v1 --environment production # promote that version explicitly
```

With `--build`, Altar runs the normal release process, including Altar's `window build` check for its own multi-program bundle. A failed build stops before installation. If deployment fails after publication, retry the existing version without `--build`. Installer paths, service commands and signing keys stay under operator control.

On the merged job's Gate tab, choose **Validate and build** or enter an existing version. The **Deploy** button shows the suggested destination. Type another environment to override it. Jobs without a default require an explicit environment in the desk or via `--environment NAME`. Web deployment requires an owner.

Promote with the same job and version in the next environment. Altar checks the signed job, commit and version. A configured source must still have the identical signed release active and marked healthy. Environment locks serialize activation and promotion.

The built-in adapter switches the local `current` symlink. An optional command then applies the change to a service. Hooks run in the environment prefix with a minimal PATH, `ALTAR_ENVIRONMENT`, `ALTAR_CURRENT` and `ALTAR_EVENT` (`activate`, `health` or `rollback`). Each command has 25 seconds to exit successfully. The required health command should check readiness and retry within that window. On failure the installer restores the previous signed version, calls the rollback adapter and checks health again. A failed first deployment removes the active link and invokes rollback with no current release. Failed recovery needs operator attention. Hooks must handle external state such as migrations themselves.

`SIGNED=1 MULTI=1 tests/release.sh` exercises disposable signing, tamper rejection, staged promotion and rollback with multiple programs and assets.


The installer writes a durable `.pending` record before switching versions. Retry the interrupted job, version and environment to reconcile it. An incomplete activation or rollback restores the prior signed version and reruns health checks. A finished activation awaiting archival is rechecked. Unrelated deployments and direct installs stop while recovery is pending. Each completed transition leaves a JSON record under the environment's `deployments/` directory. Keep hooks idempotent because recovery may repeat them.

The mandatory offline factory check runs `tests/factory.sh`, including signed multi-program promotion, interrupted rollback, governance, repair, conventions and the isolated referee fixture. In a gate without a user bus the governance test exercises disk, isolation, spending and retention. Run it on a systemd user session to test memory scopes too.

## Review a candidate

Finished jobs open on **Pull request**. The overview shows the conversation, revisions, review decision, gate status and merge queue. Choose **Approve PR** to record a decision or **Request changes** to block merging. **Draft a message to the agent** brings the feedback into Chat for you to edit and send.

Under **Files**, click a filename to jump to its diff. Use `n` and `p` for the next and previous files. On wider screens you can switch between unified and side-by-side views. Mark files **Viewed** as you go. Each commit has its own marks.

Use the **+** beside a candidate line to leave a comment. Cancel or Escape keeps the draft. To remove a posted comment, choose Delete and confirm. A manual browser refresh clears unsaved drafts.

On the overview or **Gate**, choose **Approve item** for each finding you want to record, including new access and programs without caps. The count updates as you approve items. Review history shows who approved each one. You can still approve remaining ordinary findings at merge time. The web desk reserves these decisions for owners. Comments are advisory. Each manual acceptance item and the independent review request needs its own approval before the final merge decision.

```sh
altar reviews JOB
altar comment JOB "Explain the zero case" --file lib.blood --line 8 --round 2
altar delete-comment JOB 0 --round 2
altar request-changes JOB "Handle an empty input" --round 2
altar approve-pr JOB --round 2
altar approve JOB "pkg/graft now needs Tracer" --round 2
altar approve JOB "acceptance: check docs" --round 2 --reason "Read the updated examples"
altar merge JOB --approve
```

PR approval records a review without merging. A request for changes blocks direct and queued merges until approval in the same round. Each new round starts without a PR decision. PR approval never overrides gate failures or substitutes for manual criteria.

For deletion, use the comment number from `altar pr JOB` or the zero-based review index from `altar reviews JOB`. Deletion clears the comment text and leaves the other indices intact. Only line comments on open revisions can be deleted.

Use the exact ask and round from `altar reviews`. Rejudging starts a new round, preserves the discussion and invalidates earlier approvals. Existing jobs judged before rounds were recorded can be rejudged to start round one. A failed check still blocks merging.

## Compare projects and evaluate changes

Open **Dashboard** above the job list, or use `altar dashboard` for finished jobs across repositories. On a phone, choose **‹ All** to reach the list. The desk shows a snapshot. **Refresh** reloads the current report.

The dashboard opens with one line about what needs you, what failed and what is at work. Below it, a bar for each state counts the chats in the inbox. Select a bar to list its chats. Long lists start short and offer the rest in place.

Projects stand in a table, the busiest first. A dash means that nothing was recorded, and a project without a single price has no cost per merge. Select one to see **Quality**, **Policy**, **History** and **Gate runtimes**. Quality charts first passes and deliveries for the last 12 weeks, or 8 on a phone. The height of a column is the number of judgments or delivery reports. Checks that passed and failed on the same commit are marked *Inconsistent*. Expand a policy check to see its command, services and read access. Skipped checks show the reason first. History lists the latest 20 decisions with their time, failures and exceptions, and opens the job if the desk still has it. Web reports use the same owner access as project settings.

**Gate runtimes** shows the latest gate for each implementation job and ranks the five slowest steps by mean duration. The total is wall time. Checks can overlap, so their durations can add up to more than the total. **Profile job** also shows the ten slowest root tests and any project steps reported on stdout as `altar-time MILLISECONDS NAME`. These details are already included in their parent checks and do not affect rankings or verdicts. Altar reports the CLI and desk builds, the ten slowest desk tests and each integration script. Older reports may have only second-resolution wall times.

Open **Gate runtimes → Profile job → Test timings** to rank individual root tests. The gate asks Blood for the 500 slowest durations in the existing run. Bars scale to the slowest test and percentages use the sum of recorded test durations. Tests without timings are listed last and can still be profiled.

**Profile test** runs only that exact test in a sandbox from a temporary export of the recorded commit, with verdict caching disabled. The separate run shows test execution time, the full Blood command time, peak Blood memory use and the longest compiler and runner phases. These phases measure Blood itself, not functions inside the test. The latest diagnostic for the job is stored in `profile.json` and shown only for the matching gate. It leaves the verdict and original timings unchanged.

Choose **Profile job** to chart the measured work and compare each step with its average over other timed jobs in this project. The desk computes this comparison on demand from saved timings. It runs no profiler or extra builds. **Ask agent** opens an editable follow-up with the findings in the selected job’s chat. Review the message and send it to start the investigation.

The quality report groups failure causes once per affected attempt per category. Weekly delivery totals count events by their own date. Mean time from merge to first delivery uses only jobs with both times, attributed to the delivery week. A later revert appears in the week it happened.

```sh
tools/evaluate --altar ./altar > reference.json
tools/evaluate --altar ./altar --faults --baseline reference.json > faults.json
```

The offline suite creates disposable Blood repositories for a boundary fix, a public API and a refactor. It runs reference or intentionally faulty answers through the actual gate with separate acceptance tests. It reports pass rate and the fraction of previously passing tasks lost, with null for an empty denominator. Compare reports from the same suite version. Inspect the JSON for task failures. A nonzero command exit indicates the evaluation could not complete.

For a billable run, supply `--agent NAME --workspace NEW_DIRECTORY` with optional `--budget USD --minutes N` (defaults of 1 and 10 **per task**). This mode retains repositories and uses the normal Altar policy, state and spending ledger. Check the agent's budget enforcement and the report's unpriced count. Reference results test the evaluator and do not measure agent performance. Three small tasks are a smoke test.

## Local operations and recovery

`tools/altar-ops` uses Python 3.11+, Git and the same XDG or legacy Foundry directories as Altar. `notify` prints changed job summaries as JSON lines. The first run includes all finished jobs. Later runs compare the latest status, judgment round, review count, delivery and release with the saved state. Intermediate changes between polls may be combined. Add `--desktop` for local notify-send popups. Task text and logs stay out of notifications.

```sh
tools/altar-ops backup /private/altar-snapshot
tools/altar-ops --altar ./altar drill /private/altar-snapshot
tools/altar-ops restore /private/altar-snapshot /private/new-recovery
```

Back up while idle. Running jobs, unfinished publications and unavailable repositories can block a snapshot. Snapshots include job and verdict evidence, decisions, published releases, settings, policies and full Git bundles of refs for registered and job repositories. They exclude uncommitted work, Git LFS objects outside Git, agent logs, external signing keys and installed deployments. Treat snapshots as sensitive. Store protected copies off host. Checksums detect corruption but cannot authenticate an untrusted snapshot.

Restore stages a new directory and refuses existing destinations. A drill restores there temporarily, clones the bundles, checks job commits and reads the dashboard. For real recovery, stop writers, inspect `repositories.json`, and clone each bundle to its original repository path on a clean host. Restore the original branch layout and external keys, tools and deployment configuration. Set XDG_STATE_HOME and XDG_CONFIG_HOME to the recovered `state` and `config` directories. Check the dashboard and rejudge pending work before restarting services.

Optional user units under `tools/systemd` expect `altar` and `altar-ops` in `~/.local/bin`. Install the chosen service and matching timer under `~/.config/systemd/user`, reload the user manager and enable the timer. `altar-notify` polls every minute, `altar-prune` applies log retention daily, and `altar-maintain` takes a weekly snapshot and drills it under `~/.local/share/altar-backups`. Review service failures in the user journal. Plan storage and retention separately. Each run creates a full snapshot and leaves previous copies intact.

### Project health and agent selection

In Dashboard, open a project's Quality report. The same evidence is in `altar metrics --repo DIR` and `altar dashboard`.

- `health.open_failures` lists unarchived failed attempts without a later judged follow-up or replay. A failed replacement becomes the new item. These are review leads, not confirmed defects on main. The report links available jobs and counts inconsistent reruns.
- Proof coverage divides proved claims by recorded claims across attempts. Missing proof evidence appears as “No claims”. The trend compares first-pass rates for the last two UTC weeks containing original judgments. Either week can be incomplete. Check the counts in the chart.
- `failures` and `clusters` include affected job IDs. Repeated failed tests and checks get targeted follow-up advice. An inconsistent rerun takes priority over a code change.
- `candidates` groups original judgments by agent, model setting, effort and speed. Repairs, follow-ups and replays are excluded. The desk recommends the highest first-pass rate only when at least two configurations have three judgments each and the lead is unique. Ties and small samples produce no suggestion. The comparison is descriptive, since task difficulty and the default model can change. It never rewrites project settings. Cost means use complete positive prices only.

### Scheduled recovery coverage

Manual backups require idle jobs and available absolute repository paths. Scheduled maintenance records active or interrupted job IDs and unavailable or relative repository paths in `gaps.json`. It keeps the other finished records, verifies the available bundles and labels that drill `partial` in the service journal. Inspect those gaps before relying on the snapshot. A corrupt file or missing commit in an included bundle still fails the drill.

A timer can use a dedicated retention policy by setting `XDG_CONFIG_HOME` in the prune service only. Put `{"log_retention_days":30}` in that directory's `altar/policy.json` for 30-day expiry. Keep the normal state directory. This leaves the policy used to validate existing verdicts unchanged.

## Coordinated tasks

`tools/altar-flow plan.json --repo DIR --dry-run` validates dependencies and lists runnable groups. Remove `--dry-run` to judge prepared commits. The default is two workers. Only add `--run-agents` to authorize potentially billable prompt tasks, each with its own project settings and limits. Keep plans under operator control. Checks are shell commands run by Altar in its sandbox.

```json
{"target":"main","tasks":{
  "parser":{"commit":"candidate-parser","checks":[{"name":"parser","run":"blood test -k parser"}]},
  "docs":{"commit":"candidate-docs"},
  "example":{"needs":["parser","docs"],"prompt":"Add an example of the new syntax."}
}}
```

Prepared commits must descend from their dependencies. A prompt starts on the combined dependency commits. A failed check, conflict or review request blocks dependent tasks. Independent tasks can finish. The final candidate runs the full gate and all planned acceptance checks against the original target. A pass or review request produces a new `altar/integration-*` branch only if the target still matches. Inspect the JSON for job IDs, candidate SHA, checks and review requests. The tool never updates the target or your checkout. Exit 0 means ready for human review, 3 means explicit approval required and other nonzero results mean blocked or invalid.

## Continuous verification

Run `tools/altar-verify ~/.config/altar-verify.json` with an operator-owned configuration. Only list trusted local branches whose checks and host read grants are safe to run unattended. The sweep never fetches or advances a branch. It judges each tip against itself as a project health check. A change still needs its own pre-merge verdict.

```json
{"projects":[{"repo":"/absolute/project","branch":"main","inputs":["/absolute/shared.lock"]}]}
```

Each project runs on first use, on a new committed revision (including nested package locks), after an optional external input changes or when `altar status` detects missing or stale evidence including policy, verifier and Blood version. External files are triggers only and are never mounted into checks by this tool. Use `--force` to repeat unchanged checks. A cached failure stays failed. Exit codes are 0 for pass, 3 for review, 4 for failing checks and 5 for a project error. The JSON array reports every project, including ones skipped. State lives in `$XDG_STATE_HOME/altar-verification`.

For a 30-minute schedule, install the executable alongside `altar` under `~/.local/bin`, install the matching user service and timer from `tools/systemd` and enable `altar-verify.timer`. Review sweep results in the service journal.

## Controlled autonomy pilot

The pilot has one action, running `altar retest` for an exact failed test. It cannot approve, merge, edit a candidate, rerun a paid agent or replace a gate result. Preview with `tools/altar-pilot ~/.config/altar-pilot.json` and inspect the JSON decisions before opting into `--apply`. Use the canonical project root and an exact test name.

```json
{"retests":[{"repo":"/absolute/project","test":"tiny.same"}]}
```

The initial thresholds are conservative defaults for diagnostics. Require five original judgments, at least 80% first pass, no decline across the two latest weeks with judgments and no currently failed or reverted deliveries. A missing weekly comparison alone does not block a run. Only an outstanding failed commit with no review activity and a completed gate from the last day qualifies. The sole failing test must match the allowlist and must not be new or edited.

A local lock serializes sweeps. The pilot reserves at most one attempt per hour across all projects and never repeats a job, commit, review round and test combination. An interrupted reservation stays consumed. The latest decisions and attempt receipts live in `$XDG_STATE_HOME/altar-pilot`. A passing diagnostic still leaves the failed gate in place. Diagnostic failures are reported in JSON. Execution errors exit nonzero.

The optional `altar-pilot` user units use the same installation layout as verification. Enabling this timer opts into hourly execution with `--apply`. Remove the allowlist or disable the timer to stop new attempts.

## Working across hosts with Rex

Each endpoint serves one existing Blood repository. The machine running it owns the
checkout, jobs, agent credentials, limits and package cache. Use a trusted Linux
account with Python 3 and the usual Altar prerequisites. Rex must support Unix socket
forwarding. No TCP listener, web desk or Tailscale login header is involved.

On the machine doing the work, start the foreground service from the Altar checkout.
It prints the project and current commit when ready. Use a different name per project.

```sh
tools/altar-host serve ~/Projects/thing --altar "$PWD/altar" --name thing --checks main
tools/altar-host local --name thing info
```

In the desktop desk, open **This machine** above the sidebar and choose
**Add a Rex host…**. Use **Choose ↓** beside **Rex server** to pick the current
server or one of Rex’s saved hosts. Then choose an existing session on that
server. You can also type either value. Enter the project socket name
(`thing` in this example), then choose **Save and connect**. The desktop
saves connections in the Altar config directory under `hosts.json`. Select
**This machine** to return to local work. The browser desk has no host picker.

The host view lists remote jobs, gate results and requests from this window.
Open a job to inspect it, message a running agent or follow up after it finishes.
Remote chats support text. Approvals and merges stay on the machine doing the
work. Closing the desk clears its request cards and leaves remote jobs running.
The installed desk uses the bundled `altar-host.py` with Python 3 and the
local Rex CLI. Run the service from a release with
`python3 -I ./altar-host.py serve ~/Projects/thing --altar "$PWD/altar" --name thing --checks main`.

From another machine, use the Rex host label and an existing session on that host.
For example, with host `studio` and session `work`:

```sh
tools/altar-host rex studio work --name thing info
tools/altar-host rex studio work --name thing jobs
tools/altar-host rex studio work --name thing job JOB
tools/altar-host rex studio work --name thing gate HEAD
```

- By default only `info`, `jobs` and `job` are available. Job details can contain private prompts and results.
- `--checks BASE` enables standalone gates. Choose a trusted base on the server.
  Both refs resolve there. Use a full commit ID for reproducibility. The verdict
  includes both resolved IDs and does not replace saved merge evidence.
- `--agents` enables `start MESSAGE`, `follow JOB MESSAGE`, `tell JOB MESSAGE` and
  `stop JOB`. Start and follow can spend money and run the normal job gate, even
  without standalone checks. They use the host's settings and wait for completion.
  On GitHub-connected projects the normal agent workflow can push a branch
  and open or update a PR, even for a failed verdict. No host method approves,
  merges, deploys or changes settings.

The service checks the connecting Unix user and creates a mode 0600 socket in
`~/.altar-host` (mode 0700). Use `--socket-dir` on both ends for another private
directory. Every Rex client able to forward as this account shares its permissions.
Rex session names select where to open a temporary tunnel and do not grant roles.
Use separate accounts for different trust levels. Stop the service with Ctrl+C.

Each call opens its own Rex forward and closes it afterwards. It reuses Rex's host
configuration and authentication. A lost connection or client timeout (default two
hours, configurable with `--timeout` in seconds) does not retry or cancel work.
Check `jobs` and `job` before resubmitting. There is no automatic repository sync.

### Host protocol v1

`altar host DIR [--checks BASE] [--agents]` handles one JSON request on stdin.
For example, `{"version":1,"method":"gate","commit":"HEAD"}` returns a JSON
verdict on stdout with the normal Altar exit code. Methods use the fields
`job`, `message` and `commit` as indicated by the command operands above.
The socket carries one newline-terminated request per connection (64 KiB maximum)
and one JSON line with `version`, `code`, `output` and `error` (16 MiB maximum).
The client restores stdout, stderr and the exit code. Transport failures return 2.

`tests/host.sh` exercises the built CLI with disposable repositories, a stub
agent and, when installed, an isolated Rex server.

### A live job panel in Rex

With the Altar CLI installed on the job's machine, open a Rex terminal block
for a job in that account. These examples use the Rex session `work` on
`studio`. Replace `JOB` with an ID from the host's `jobs` result.

```sh
rex -S studio window new -s work Altar -- altar panel JOB
rex -S studio split -s work --split=right -- altar panel JOB
```

The Blood panel reads the job every two seconds and redraws on changes. It
shows the branch, commit and reasons for failure or approval. Ctrl+C closes
the panel without stopping the job. The panel reads the local Altar state of
the account running the terminal, so give it the same XDG state directory
as the host service.

The panel uses Rex's built-in terminal block and reports status through
[OSC 7501](https://www.superlogical.com/rex/docs/build/program-status).
Rex can show progress and approval indicators on the tab. A custom graphical
block would additionally need Rex's plugin registration and rendering
protocol. The public [server API](https://www.superlogical.com/rex/docs/reference/api)
describes how to create blocks from registered flavors. The panel requires
no plugin installation.

### Chat in a terminal

[Altar TUI](tui/README.md) opens directly at a prompt in the current project.
Type a task and press Enter. Escape opens the job browser. Select a job
and press i to continue it. This works in a Rex shell or Little Arms without
installing a plugin. Agent runs use your Altar settings and can incur charges.

### Blood Rex Block SDK and Altar workspace (experimental)

The [SDK](src/rex/README.md) lets Blood apps handle keys, keep state and
draw rows in Rex. Altar registers two flavors. Open `com.altar.workspace`
to browse all unarchived jobs on this host. Use ↑/↓ or j/k to move, Enter
or r for the report, g for the gate verdict and findings, and d for the
diff. Scroll with j/k or Page Up/Down. Press q to return to the list.
This workspace is read-only. Use a private session because it can show
tasks, reports and source changes across **all projects** for the account.

The gate view shows an illustration of the verdict when there is room.
Press m there to change the rendering mode. The job list stays text-only.

* `blocks` prints two pixels in each cell with `▀`, one in the foreground
  and one in the background color. It needs truecolor and is the default.
* `braille` has 2 × 4 dots in each cell, and needs a font with Braille.
* `ascii` shades with ten printable characters. It works everywhere.

The last two use the terminal's own text color and add only the red.
Start a block in another mode with
`rex block new -s work com.altar.workspace '{"art":"ascii"}'`.

For a single job, choose `com.altar.job`.

Rex snapshot 3796 can register `com.altar.job` through its Lua block helper.
The block uses a terminal-style frame. Blood reads the job, determines its
state and formats the details. Lua asks for one snapshot with
`altar panel JOB --json` every two seconds and draws it in Rex. There is no
interactive shell or continuous Altar process inside this block.

On the Rex server, copy both `tools/altar_job.lua` and `tools/blood_rex.lua`
beside the account's Rex config and add this entry to `init.lua`. Point
`ALTAR_BIN` to the absolute path of a trusted Altar binary with JSON panel support.

```lua
rex.plugin {
    name = "altar",
    module = "altar_job",
    env = { ALTAR_BIN = "/absolute/path/to/altar" }
}
```

Check the configuration, reload it and create a block for a job that belongs
to that server account. The block reads that account's Altar state directly.
Anyone with access to the session can see the job details.

```sh
rex config check
rex config reload
rex block types --json
rex block new -s work com.altar.workspace
rex block new -s work com.altar.job '{"job":"JOB"}'
```

Little Arms 0.1.2 showed a blank pane for a directly placed custom block.
On the Rex host, use the terminal bridge with the same session name in both
positions. It forwards keys and size changes to a detached native block and
displays its styled output. Ctrl+C exits the bridge and closes its block.

```sh
rex window new -s work "Altar Workspace" --shell=none -- \
  python3 "$PWD/tools/blood_rex_terminal.py" work com.altar.workspace
```

For a nondefault server, pass the server address as the last argument to
the Python script, reachable from the window's host. For headless testing
with no client owning the block, send
`rex block call -b BLOCK resize '{"columns":100,"rows":30}'` before
`rex capture -b BLOCK`. The host integration test exercises both flavors
and the bridge on an isolated Rex server when its Lua helper is installed.
