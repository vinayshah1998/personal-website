---
title: "Kill the whole tree"
date: "2026-11-30"
tags: ["node", "processes", "debugging", "testing", "kiro-cli"]
excerpt: "This week I fixed a Kiro CLI bug where a helper process could keep running after the run that started it had finished."
---

This week I fixed a Kiro CLI bug where a helper process could keep running after the run that started it had finished. The CLI starts a child process, reads its output, and stops it on a timeout or when you cancel. That part worked. What it missed was everything the child started.

A child process is rarely alone. A shell starts a command, the command starts a server, the server starts a worker. If you only signal the process you spawned, its children are left behind. They hold files open, keep ports bound, and burn CPU until someone notices.

Here is what I changed, as a small Node sketch.

## Signal the group, not the child

On Linux and macOS, `detached: true` makes the child the leader of a new process group. Everything it starts joins that group unless it moves itself out. A negative pid sends a signal to the whole group.

```ts
import { spawn } from "node:child_process";

const child = spawn(cmd, args, {
  detached: true,
  stdio: ["ignore", "pipe", "pipe"],
});

function signalGroup(sig: NodeJS.Signals) {
  try {
    process.kill(-child.pid!, sig);
  } catch {
    // ESRCH: the group is already empty
  }
}
```

Windows has no process groups in this sense. There, `taskkill /pid <pid> /T /F` ends a process and its descendants.

## Don't ask the leader whether the group is done

The usual way to stop a process is SIGTERM, a grace period, then SIGKILL. The old code only sent SIGKILL if the child was still alive:

```ts
signalGroup("SIGTERM");
setTimeout(() => {
  if (child.exitCode === null) signalGroup("SIGKILL"); // the bug
}, 2000);
```

That check looks at the leader. The leader can exit on SIGTERM right away while a grandchild that ignores SIGTERM keeps running. The leader is gone, so the check says "done", and SIGKILL never goes out.

You can't wait for the pipes either. Node's `close` event fires once the child's stdout and stderr are closed. A grandchild that sends its output to a file or `/dev/null` holds no pipe, so `close` fires on time and the grandchild lives on.

The fix was to drop the check. After the grace period, kill the group. If it is empty, the call fails with ESRCH and nothing happens.

## Kill the group when the run ends, even on success

A run that exits 0 can still leave something behind. A script that starts a background job and returns does exactly that. So the code that finishes a run now kills the group every time, whatever the outcome:

```ts
let settled = false;

function settle() {
  if (settled) return;
  flushLastLine(); // may call stop(), so it runs before the timers are cleared
  settled = true;
  clearTimeout(timeoutTimer);
  clearTimeout(killTimer);
  signalGroup("SIGKILL");
  resolve(result);
}
```

The rule is simple: the group belongs to the run, so nothing in it may outlive the run.

## Send nothing after the run ends

That fix exposed the next bug. After a run settled, a late line of output could still call `stop()`, and `stop()` armed a new SIGKILL timer. Two seconds later the code signalled a group that no longer existed.

That is worse than it sounds. A group's id is its leader's pid. Once the group is empty, the operating system can hand that number to a new, unrelated process. A late `kill(-pid)` is a signal aimed at whoever got the number next. It is unlikely, and you don't want to find out.

So `stop()` now returns at once if the run has settled:

```ts
function stop(why: "timeout" | "canceled") {
  if (stopped || settled) return;
  stopped = why;
  signalGroup("SIGTERM");
  killTimer = setTimeout(() => signalGroup("SIGKILL"), KILL_GRACE_MS);
}
```

And `settle()` handles the last unfinished line of output first, before it clears the timers. A line without a trailing newline sits in a buffer until the stream ends. If reading it can trigger `stop()`, that has to happen while `settle()` can still cancel the timer it arms. The order inside `settle()` is: do the work that can schedule more work, cancel scheduled work, then mark the run done.

## Test it with a stubborn grandchild

None of these bugs show up with a well-behaved child. The test needs one that does the wrong things on purpose: exits 0 at once, and leaves a grandchild that ignores SIGTERM and holds no pipe.

```ts
const script = `
  sh -c 'trap "" TERM; exec sleep 60' </dev/null >/dev/null 2>&1 &
  echo $!
  exit 0
`;
const run = runChild("sh", ["-c", script]);
const grandchild = Number((await run).stdout.trim());

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
await waitUntil("grandchild to exit", () => !alive(grandchild), 1000);
```

`trap "" TERM` makes the shell ignore SIGTERM, and `exec` keeps that setting in `sleep`. The redirects mean it holds none of the parent's pipes. `process.kill(pid, 0)` sends no signal and only checks whether the process exists.

The short wait is on purpose. A killed process stays in the process table until its parent collects it, and this grandchild's parent is now init, so for a moment the check can still find it. Before the fix, the wait timed out because the grandchild was still running a minute later. After it, the process is gone almost at once.

A second test checks that nothing is signalled after a run settles. It writes a last line with no newline, the kind that used to arm the late timer, then waits a bit longer than the grace period and asserts that no signal went out.

## The lesson

When you start a process, you own everything it starts. Put it in its own group, signal the group, and kill the group every time a run ends, not only when it fails. Then stop: once the run is over, its process ids are no longer yours to signal.
