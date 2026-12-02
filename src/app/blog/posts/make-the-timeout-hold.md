---
title: "Make the timeout hold"
date: "2026-12-02"
tags: ["mcp", "timeouts", "reliability", "debugging", "kiro-cli"]
excerpt: "This week I fixed a Kiro CLI bug where an MCP tool call could wait forever, even though the server had a timeout set."
---

This week I fixed a Kiro CLI bug where an MCP tool call could wait forever, even though the server had a timeout set. MCP, the Model Context Protocol, is how the CLI talks to tool servers: it sends a request to run a tool and waits for the answer. If the server hangs, the agent hangs with it, and the timeout in the config did nothing to stop that.

Adding a timer was the easy part. Most of the work was deciding what the timer should mean once a call can report progress, fail, and be retried. Here is what I ended up with, as a small TypeScript sketch.

## Write the test that hangs first

Before touching the code, I wrote a fake server that accepts a tool call and never answers. The test gives the call a short timeout and its own outer budget:

```ts
const server = fakeServer({ onCall: () => new Promise(() => {}) });
const client = connect(server, { timeoutMs: 200 });

await expect(
  withBudget(2000, client.callTool("slow", {})),
).rejects.toThrow(/did not answer tool 'slow' within 200 ms/);
```

Before the fix, the outer budget fired, which proved the setting was being ignored. After the fix, the call's own error fires first. The outer budget keeps a broken build from hanging the test run.

## Restart on progress, but cap the total

Some tools are slow on purpose: a build, a search over a big repo. MCP lets a server send progress notifications while it works. Killing a call that is still reporting progress would break those tools, so the timeout became an idle bound. Each progress message restarts it.

That opens a new hole. A server that sends progress forever never times out. So there is a second, total cap. I picked 10 times the idle bound as a default.

```ts
function deadline(idleMs: number, capMs = idleMs * 10) {
  const ctl = new AbortController();
  const capTimer = setTimeout(() => ctl.abort("cap"), capMs);
  let idleTimer = setTimeout(() => ctl.abort("idle"), idleMs);

  return {
    signal: ctl.signal,
    progress() {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => ctl.abort("idle"), idleMs);
    },
    done() {
      clearTimeout(idleTimer);
      clearTimeout(capTimer);
    },
  };
}
```

An idle bound of 0 means no limit. That is an explicit choice the user makes, not a default.

## Tell the server you gave up

When the client stops waiting, the server is still running the tool. MCP has a cancellation notification for this. Send it at the deadline, with the id of the request you are dropping, so the server can stop the work and free whatever it holds. The test checks that the fake server actually received it, not only that the client threw.

## Retries share one deadline

Remote servers can reject a call because a sign-in token expired. The client refreshes the token and sends the call again. The old code gave that second attempt a fresh timeout, so one call could take twice as long as the setting allowed.

Now the retry gets only the time left on the first attempt's cap. If less than a second is left, it doesn't retry at all. A retry with no time to finish only starts work it will abandon.

## Retry only what you know never ran

My first version retried after any error that wasn't a timeout. That was wrong. Over HTTP, a request timeout can surface as a transport error. The server may have run the tool, and the retry runs it a second time. For a tool that writes a file or sends a message, that is a real bug.

The question to ask is "do I know the server did not run this?" For most endings you don't. A rejected credential is the exception, because the server refuses before it runs anything. So the retry rule is a short list of proofs:

```ts
function rejectedBeforeRunning(end: CallEnding): boolean {
  return end.kind === "http" && (end.status === 401 || end.status === 403);
}

if (rejectedBeforeRunning(first) && remainingMs() >= 1000) {
  await refreshToken();
  return callOnce(remainingMs());
}
return first;
```

Timeouts, cut streams, transport errors and server errors all return as they are. The caller can decide what to do with them.

## Make the error say what to change

The old failure, when there was one, said the request timed out. The new one names the server, the tool, the limit in milliseconds, and the config key to raise:

```
MCP server 'docs' did not answer tool 'search' within 120000 ms.
Raise `timeout` for this server, or set it to 0 to wait without a limit.
```

One detail: some servers are set up for you by another program, and you can't change their config. For those, the message drops the advice. Telling people to change a setting they can't reach is worse than saying nothing.

## The lesson

A timeout in a config file is a promise to the user about how long they will wait. Keep it: one deadline per call, restarted by real progress and capped in total, shared by every retry, and announced to the server when it fires. Retry only when you can prove the first attempt never ran. And when the deadline hits, say which setting to change.
