# foundry

foundry decides whether a commit to a Blood project may merge. It is the first part of a software factory: agents can write the code, and this says whether it counts.

```sh
blood build foundry.main -o foundry
./foundry gate my-branch --base main --repo ~/Projects/thing
./foundry status my-branch --base main --repo ~/Projects/thing
```

It needs Linux, Git, [bubblewrap](https://github.com/containers/bubblewrap) and Blood in `~/.blood`. Run `blood pkg fetch` in the project first, because the gate has no network.

| Exit | Meaning |
|---|---|
| 0 | pass |
| 1 | fail |
| 2 | the gate could not run |
| 3 | nothing failed, but a person must approve what is listed |
| 4 | `status` only: no verdict counts for this commit and base |

## What fails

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

## Working on it

`judge.blood` holds the rules and does no I/O. `gate.blood` collects the evidence. `blood test` also runs the gate on small real repositories.
