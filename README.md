# foundry

foundry gives a task on a Blood project to Claude Code and decides whether the result may merge. The two parts are separate: the gate judges any commit, whoever wrote it. Nothing merges until you say so.

```sh
blood build foundry.main -o foundry
./foundry gate my-branch --base main --repo ~/Projects/thing
./foundry status my-branch --base main --repo ~/Projects/thing
./foundry run "Add a --quiet flag" --repo ~/Projects/thing --budget 2
```

There is a window for all of this too, see [below](#the-window), and the same thing [in a browser](#in-a-browser).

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

```sh
./foundry tell JOB "Call it --silent instead"   # while the agent works
./foundry diff JOB                              # what it has changed so far, --whole for full files
./foundry stop JOB                              # ends it, and nothing is committed
./foundry run "Also document it" --after JOB    # a new agent goes on from the result
./foundry merge JOB                             # moves the base branch to the commit
```

1. The agent gets a copy of the base commit in a sandbox. The base is the branch that is checked out, unless `--base` names one. Your checkout, index and branches stay as they are.
2. It works until it is done, its budget (`--budget`, 2 dollars) is spent or its time (`--minutes`, 30) is up.
3. What it leaves becomes one commit on a new branch `foundry/JOB`. New empty files at the top level are left out, because Claude Code's own sandbox leaves some there.
4. The gate judges that commit. Exit codes are the gate's.

An agent reads a message at its next step. With `--after`, the new agent gets the files, the task, the report and the gate's complaints of the finished job. The gate judges the whole change since the first base, not only the last step. After a merge, the merged branch is the new base.

`merge` only fast-forwards. It refuses a commit that the gate failed, one that needs approval unless you add `--approve`, and one whose base branch has moved since the job started.

The sandbox can write only the copy and temporary folders. It can read `/usr`, the toolchain, the package cache and the Blood skill. Its only connection is a tunnel to `api.anthropic.com`. foundry never reads the agent's `.git`, refuses nested Git folders, and refuses to commit files that contain the agent's login.

Each job keeps `job.json` and the agent's full log in `~/.local/state/foundry/jobs/JOB`. A job that still says `running` when foundry is gone was interrupted.

## The window

```sh
desk/build window   # makes ./foundry-desk, which has to stay beside ./foundry
./foundry-desk
```

Agents are listed on the left. Each has a chat, its changes and the gate's verdict. The changes show the old and the new version side by side, aligned by the engine of `bdiff` and with the changed words lit, and are live while the agent works. A message goes to the agent while it works, and starts a new one from the same files when it has finished. The merge button appears only when the gate allows it, and asks once more. Jobs run on their own, so closing the window doesn't end them.

The window reads the job folder and runs `foundry` for everything that changes something. Building it needs [wgpu-native](https://github.com/gfx-rs/wgpu-native) in `~/.local/wgpu-native`. `desk/build` makes a workspace in `desk/.blood` with Blood's `ui` package and adds one file to that copy, `ui_hook.blood`, because `ui` has no way to scroll a view from code. Its look, and part of its art, come from Bloodpath.

## In a browser

```sh
desk/build page     # makes ./foundry-web and ./foundry-page, which stay beside ./foundry
./foundry-web --port 8790 --user you@example.com
tailscale serve --bg --https=10443 http://127.0.0.1:8790
```

This is the same desk, compiled to WebAssembly. Below 900 points of width it shows one thing at a time, with buttons for a finger and the old lines above the new ones. `foundry-web` reads the job folder for the page and runs `foundry` for its orders.

Whoever can use the page can start agents and merge. So `foundry-web` listens on 127.0.0.1 only and answers nobody but the `--user`s (repeat it for more than one), which it knows by the `Tailscale-User-Login` header that `tailscale serve` sets. That makes two rules:

- Put nothing in front of it but `tailscale serve` or `desk/door.py`, because any other proxy would pass on a header that a visitor made up. Programs on the same machine can make it up too.
- A device with a tag has no user, so it can't open the page.

If `tailscale serve` asks for root and you can't give it, `desk/door.py 10443 8790` does its part for this one page: it listens on the tailnet address, asks Tailscale who is there and sets the header itself. The link is plain `http` then. Tailscale still encrypts it between the devices.

`desk/build` changes a few lines in its copy of the host scripts of `ui.web`, and stops if a new version no longer has them. `desk/web` adds what those scripts lack: pictures, strokes, text of several lines, scrolling with a finger and a message field. Letters are painted, so a chat can't be selected or searched, and a screen reader finds the buttons and fields but not the text.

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

`judge.blood` holds the rules and does no I/O. `gate.blood` collects the evidence. `agent.blood` holds the agent's sandbox, and `job.blood` turns its files into a commit. `desk/` is a package of its own: `desk/build check`, `desk/build test` and `desk/build lint`. The gate runs only the tests of the package at the top, so run those of the window yourself. `blood test` runs the gate on small real repositories, and runs jobs with a script in place of Claude Code, so it costs nothing.
