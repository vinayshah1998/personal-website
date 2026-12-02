---
title: "Silent refusals and lost bytes"
date: "2026-09-10"
tags: ["debugging", "llm", "shell", "reliability", "kiro-cli"]
excerpt: "A refusal that looked like a crash, output lost after a command, and an agent swapped without a word: three places Kiro CLI hid what really happened."
---

Each of these bugs hid what really happened from the person running Kiro CLI.

**Refusals that looked like crashes.** Sometimes a model declines to answer and sends no text. One code path dropped the model's stop reason, so Kiro CLI couldn't tell a refusal from a glitch. It retried the same request, got the same refusal, and finally said "Kiro failed to generate a response." Now a refusal is shown as a refusal.

Once the CLI could see a refusal, it could do something useful with it. A turn that the model refuses, or that hits a model over capacity, now retries on another model instead of stopping. `/model fallback` picks which model it falls back to.

**Output lost after a command finished.** When the agent runs a shell command, the CLI waits 100 ms after the shell exits to catch any last output. Except it never actually awaited that timer. Anything written right at the end was gone. Now it waits.

**An agent swapped without saying so.** A non-interactive run that named an agent that didn't exist quietly answered with the default agent. A script that asked for one agent got another and had no way to tell. Now the run exits with code 4, which a script can check.
