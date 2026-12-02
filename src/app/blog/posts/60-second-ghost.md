---
title: "The 60-second ghost"
date: "2026-08-20"
tags: ["networking", "rust", "debugging", "kiro-cli"]
excerpt: "Some people saw \"dispatch failure\" errors in Kiro CLI, but only after a long tool run."
---

Some people saw "dispatch failure" errors in Kiro CLI, but only after a long tool run. Short runs were fine.

The cause was a mismatch between two timers:

- The HTTP client keeps idle connections in a pool for 90 seconds by default, so it can reuse them.
- Many NAT gateways and firewalls quietly drop idle connections after about 60 seconds.

So after a tool ran for more than a minute, the client grabbed a pooled connection that the network had already killed, and the next request failed. The fix was to evict idle connections at 30 seconds, well before any middlebox gives up on them. In reqwest that is one line on the client builder, `.pool_idle_timeout(Duration::from_secs(30))`.

The clue was the timing. The error only followed a gap of more than a minute with no requests. If you see connection errors that only happen after a long pause, compare your client's idle pool timeout with the shortest idle timeout on the network path.
