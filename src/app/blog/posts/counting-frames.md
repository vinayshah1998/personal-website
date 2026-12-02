---
title: "Counting frames"
date: "2026-09-24"
tags: ["performance", "tui", "terminal", "scrolling", "kiro-cli"]
excerpt: "I built a harness that runs the CLI in a pseudo-terminal and counts frames from the terminal's own byte stream."
---

Streaming responses in Kiro CLI felt a bit choppy, and I wanted to stop guessing why.

So I built a harness that runs the CLI in a pseudo-terminal and counts frames from the terminal's own byte stream. No instrumentation inside the app, just what a real terminal receives.

It found the problem fast. A trailing debounce meant a stream arriving every 15 ms only painted about every 32 ms, roughly 31 frames a second. After the fix:

- The median gap between frames went from 32.3 ms to 16.2 ms.
- The same response painted 135 frames instead of 70.
- One scroll-wheel notch paints 1 frame instead of 2.

Scrolling during a stream had a second problem: some wheel notches were dropped entirely. A merge step combined scroll deltas that arrived close together, and it kept the larger of the two values instead of adding them. Two notches in quick succession scrolled like one. Adding them fixed it.
