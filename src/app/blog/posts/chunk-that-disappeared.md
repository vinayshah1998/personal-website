---
title: "The chunk that disappeared"
date: "2026-10-14"
tags: ["search", "rust", "debugging", "kiro-cli"]
excerpt: "Kiro CLI's knowledge base search sometimes missed things. One cause was approximate search on data small enough to scan exactly."
---

Kiro CLI can search knowledge bases you add, and sometimes it missed things.

Two problems:

- **Limits were per base.** If you asked for 10 results across three knowledge bases, you could get 30. The limit now applies across all of them together.
- **A library bug hid data.** The approximate nearest-neighbor index we used, hnsw\_rs 0.3.4, filed the reverse link to a new point under that point's own layer. A point placed in an upper layer then had no links into it on the bottom layer, so a search that didn't pass through it on the way down never returned it. In our tests that left about 1 in 16 points unreachable. In a big knowledge base you'd never notice. In a small one, a chunk of your notes silently never showed up in search.

Small knowledge bases, ones no larger than the search's beam width, now use an exact scan instead. At that size the scan is cheap, and it returns every point. The hnsw\_rs changelog lists a fix to reverse-edge handling that affected search results in 0.3.5 ([Changes.md](https://github.com/jean-pierreBoth/hnswlib-rs/blob/master/Changes.md)).
