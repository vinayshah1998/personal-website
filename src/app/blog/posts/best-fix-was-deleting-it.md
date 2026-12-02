---
title: "The best fix was deleting it"
date: "2026-07-15"
tags: ["rust", "concurrency", "kiro-cli"]
excerpt: "Two actors each waited on the other, and the feature wasn't worth a class of bug where the fix is \"be careful about ordering, forever.\""
---

I shipped a feature and then deleted it.

Kiro CLI briefly remembered your model and effort settings per agent. Switch into an agent that carried its own model, and the CLI would apply it for you. It sounded small. It came to 2,538 lines.

Then it deadlocked. The CLI runs a session manager actor, and an actor for each session. Changing mode could swap you into an agent that carried its own model. The session manager handled the mode change by waiting for the session to finish the swap. The session, before applying the agent's model, asked the session manager for a fresh snapshot of your settings. The session manager couldn't answer, because it was still waiting on the session. Neither ever finished, and the session froze.

I could have untangled it. Instead I reverted the whole thing in one commit. The feature wasn't worth a class of bug where the fix is "be careful about ordering, forever."
