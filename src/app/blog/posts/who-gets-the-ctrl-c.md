---
title: "Who gets the Ctrl+C"
date: "2026-12-09"
tags: ["terminal", "processes", "node", "shell", "kiro-cli"]
excerpt: "Pressing Ctrl+C inside !less quit Kiro CLI. The terminal sends that keypress as a signal to a process group, and giving a child its own foreground group from Node takes a shell."
---

Press Ctrl+C inside `!less` in Kiro CLI and you expect `less` to cancel its search. Until [version 3.9](https://kiro.dev/changelog/cli/3-9/), Kiro CLI quit as well. The same happened in `!top` and in the `/transcript` pager. No code in the CLI read that keypress. The terminal turned it into a signal, and the CLI was in the group that received it.

## Ctrl+C goes to a group

While a full-screen app draws its own screen, the terminal is in raw mode. Ctrl+C is then the byte 0x03, and the app reads it like any other key ([more on raw input](/blog/a-read-is-not-a-keypress/)). To hand the screen to `less`, the app turns raw mode off so `less` starts from a normal terminal. From then on the terminal driver handles Ctrl+C itself. POSIX says it sends SIGINT "to all processes in the foreground process group" of the terminal ([General Terminal Interface, 11.1.9](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap11.html#tag_11_01_09)).

A child started with Node's `spawnSync` and `stdio: "inherit"` stays in its parent's process group. That group is the foreground group, so the parent gets the SIGINT along with the child.

I measured it with a small Node parent that installs a SIGINT handler and runs `sleep 5` with inherited stdio. A Python script runs the parent in a pseudo-terminal and types 0x03 after 1.5 seconds:

```
child status=null signal=SIGINT
PARENT: got SIGINT
```

My first run of this test lied. The parent exited right after `spawnSync` returned, and the handler line never printed. A signal that arrives while `spawnSync` blocks is queued, and Node runs the handler on a later turn of the event loop. A test that checks for the signal right after the call sees none and passes for the wrong reason. Wait a tick before you count.

## `detached` moves the child out of reach

[Kill the whole tree](/blog/kill-the-whole-tree/) used `detached: true` to give a child its own process group, so it is the obvious thing to try. It fails the other way. On Linux and macOS, `detached` makes the child the leader of a new process group and a new session ([Node docs](https://nodejs.org/api/child_process.html#optionsdetached)). A process that starts a new session gives up its controlling terminal ([11.1.3](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap11.html#tag_11_01_03)). The child still holds the terminal's file descriptors, so it can draw and read, but the terminal no longer signals it. In the same test, Ctrl+C reached only the parent. The child never saw it and ran to the end.

The child needs a process group of its own that is also the terminal's foreground group. A process sets the foreground group with `tcsetpgrp()`, and Node's standard library has no call for it.

## Borrow a shell's job control

A shell does exactly this for every command typed at its prompt. It puts the command in its own process group, makes that group the foreground, and takes the terminal back when the command ends. POSIX calls this job control, and `set -m` turns it on in a script ([`set -m`](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#tag_19_26)). So when your runtime can't call `tcsetpgrp()`, run the child through `/bin/sh` and let the shell make the call:

```ts
import { spawnSync } from "node:child_process";

const JOB = `
trap : INT
set -m
"$@"
exit $?
`;

function runOnTerminal(cmd: string, args: string[]) {
  return spawnSync("/bin/sh", ["-c", JOB, "sh", cmd, ...args], {
    stdio: "inherit",
  });
}
```

With `sh -c`, the word after the script becomes `$0` and the rest become `"$@"`, so the command and its arguments reach the job without any quoting. The wrapper shell is not in the job's group, so it gets no SIGINT either.

The `trap : INT` line is for dash, which is `/bin/sh` on Debian and Ubuntu. When SIGINT kills a job, dash sends itself the same signal. Without the trap, dash dies before it gives the terminal back, and the parent's next attempt to set raw mode fails with EIO. The trap does not reach the child, because a trapped signal goes back to its default when the shell starts a command.

I ran the same test on Linux with bash 5.2 and with dash 0.5.12. In both, the child got SIGINT, the parent got none, and the parent was back in the foreground and could turn raw mode on again. The exit status comes from the wrapper, and the two shells disagree: dash reported 130 for a child killed by SIGINT, and bash reported 1. Treat any nonzero status as a failed command rather than matching on 130.

## Ctrl+Z needs a loop

Ctrl+Z sends SIGTSTP to the foreground group in the same way. Before the wrapper, the CLI got that signal too. Now only the job stops. The wrapper's `"$@"` returns 148, which is 128 plus SIGTSTP's number on Linux, and the script carries on to `exit`.

What happens next depends on the shell, and neither result is good. Under bash, the wrapper exited and left a stopped process group with no shell to resume it. POSIX has the kernel send such an orphaned group SIGHUP and then SIGCONT ([`_exit`](https://pubs.opengroup.org/onlinepubs/9799919799/functions/_exit.html)), which ends most programs, and my test child never printed its last line. Under dash, the first `exit` printed "You have stopped jobs." and did not exit. The script then ended with status 0, so the CLI was told that a command the kernel had just killed had succeeded.

The user has no prompt to type `fg` at, so the wrapper resumes the job itself:

```sh
trap : INT
set -m
"$@"
s=$?
while [ "$s" -gt 128 ]; do
  case $(kill -l "$s") in
    TSTP|STOP) fg >/dev/null; s=$? ;;
    *) break ;;
  esac
done
exit "$s"
```

`kill -l 148` prints `TSTP` in both shells, so the script never spells out signal numbers, which differ between Linux and macOS. The `-gt 128` test matters: `kill -l 20` also prints `TSTP`, and without the test a program that exits with status 20 on purpose would be read as stopped. With the loop, Ctrl+Z pauses only the command and resumes it in place. In both shells the test child finished and the wrapper reported 0.

## bash takes the terminal from stderr

Sending stderr to a log file is a common way to run a CLI. Under bash, the wrapper's child then stopped on its first read, and the wrapper reported 149: 128 plus SIGTTIN. bash's job control finds its terminal through file descriptor 2 (see `initialize_job_control` in [jobs.c](https://cgit.git.savannah.gnu.org/cgit/bash.git/tree/jobs.c)). With stderr in a file, the job got its own group, but that group never became the foreground. A background process that reads its terminal is sent SIGTTIN, which stops it ([11.1.4](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap11.html#tag_11_01_04)). dash ran the same case without trouble.

So the wrapper checks first and skips job control when stderr is not a terminal:

```sh
[ -t 2 ] || exec "$@"
trap : INT
set -m
# ...the rest as above
```

In that case the child runs the old way, in the CLI's group, and Ctrl+C reaches the CLI again. That gap costs less than a child that freezes on its first keypress. The shipped code also skips the wrapper on Windows, which has no process groups in this sense, and when stdin is not a terminal, because then there is no foreground group to hand over.
