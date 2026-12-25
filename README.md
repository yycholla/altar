# foundry

foundry gives a task on a Blood project to Claude Code and decides whether the result may merge. The two parts are separate: the gate judges any commit, whoever wrote it. foundry never merges anything.

```sh
blood build foundry.main -o foundry
./foundry gate my-branch --base main --repo ~/Projects/thing
./foundry status my-branch --base main --repo ~/Projects/thing
./foundry run "Add a --quiet flag" --base main --repo ~/Projects/thing --budget 2
```

It needs Linux, Git, [bubblewrap](https://github.com/containers/bubblewrap) and Blood in `~/.blood`. Run `blood pkg fetch` in the project first, because the gate has no network.

| Exit | Meaning |
|---|---|
| 0 | pass |
| 1 | fail |
| 2 | the gate could not run |
| 3 | nothing failed, but a person must approve what is listed |
| 4 | `status` only: no verdict counts for this commit and base |
| 5 | `run` only: the agent failed or changed nothing, so there is no commit |

## Running an agent

`run` needs Claude Code in `/usr/bin/claude`, `socat`, and a login of its own. Run `claude setup-token` once and save the token in `~/.config/foundry/claude-token`, readable only by you.

1. The agent gets a copy of the base commit in a sandbox. Your checkout, index and branches stay as they are.
2. It works until it is done, its budget (`--budget`, 2 dollars) is spent or its time (`--minutes`, 30) is up.
3. What it leaves becomes one commit on a new branch `foundry/JOB`. New empty files at the top level are left out, because Claude Code's own sandbox leaves some there.
4. The gate judges that commit. Exit codes are the gate's.

The sandbox can write only the copy and temporary folders. It can read `/usr`, the toolchain, the package cache and the Blood skill. Its only connection is a tunnel to `api.anthropic.com`. foundry never reads the agent's `.git`, refuses nested Git folders, and refuses to commit files that contain the agent's login.

Each job keeps `job.json` and the agent's full log in `~/.local/state/foundry/jobs/JOB`. A job that still says `running` when foundry is gone was interrupted.

## What fails the gate

- The commit does not contain the base.
- `blood check`, `blood test` or `blood lint` fails, or `blood test` gives no complete report.
- There are no tests, or a test that the base has is gone. A renamed test counts as gone.
- A `.blood` store is committed.

## What needs approval

- A change to `package.blood`, `workspace.blood`, `package.lock`, `blood-lint.json` or `.gitattributes`.
- A package whose public functions need a service that none of them needed before.
- A program whose package has no `caps`. With `caps`, Blood itself refuses anything new that the program could reach, including through private functions and dependencies. Without it, nothing does.

## How it works

The gate unpacks the commit and the base from Git, so uncommitted files don't matter and your checkout is not touched. Each Blood command runs in a sandbox of its own, without network. It can read only `/usr`, the toolchain, the package cache and the unpacked files, and it starts with an empty store.

A verdict names the commit, the base commit, the Blood version and the version of the gate's rules. `status` works these out again and ignores a verdict if any of them differs. Verdicts are kept in `~/.local/state/foundry`.

## Limits

- It can't tell whether a test is any good. A test that was weakened but kept its name passes.
- Tests run in the same sandbox as the `blood test` that reports on them. A test written to attack that process might forge a result.
- A sandbox has a time limit of ten minutes per command, but no limit on memory or output.
- C code, `@export` functions and other files outside Blood's `needs` are not examined.
- Anyone who can write to the state folder can write a verdict.
- The budget is Claude Code's own estimate, checked between replies, so a job can cost a little more.
- The agent holds its login while it runs, and could send what it can read to Anthropic's API. The search for the login finds only its plain text.
- An agent has no limit on memory or disk.

## Working on it

`judge.blood` holds the rules and does no I/O. `gate.blood` collects the evidence. `agent.blood` holds the agent's sandbox, and `job.blood` turns its files into a commit. `blood test` runs the gate on small real repositories, and runs jobs with a script in place of Claude Code, so it costs nothing.
