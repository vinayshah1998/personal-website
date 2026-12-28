---
title: "Two keys, one render"
date: "2026-12-16"
tags: ["tui", "react", "terminal", "testing", "kiro-cli"]
excerpt: "Press Enter twice on a toggle and it flips once. Double-click and you get two single clicks. When a terminal hands over several events in one read, every handler after the first acts on the screen as it was before the first."
---

Two Enters on a toggle row in Kiro CLI's `/settings`, sent fast enough, used to flip it once instead of twice ([fixed in 3.10.1](https://kiro.dev/changelog/cli/3-10-1/)). Double-click a word in fullscreen, and before [3.10.2](https://kiro.dev/changelog/cli/3-10-2/) the CLI could register two single clicks. Both bugs need the same thing to show up: the terminal delivers two events at once, and the code handles the second one against the state from before the first.

A terminal app reads its input as chunks of bytes, and one chunk can hold several keys or mouse reports ([how to split them](/blog/a-read-is-not-a-keypress/)). The renderer then calls a handler for each event, one after another, in the same synchronous loop. In a React UI, React does not commit between those calls. Since React 18, updates queued from timers, promises and native event handlers are [batched into one render](https://react.dev/blog/2022/03/29/react-v18#new-feature-automatic-batching). A terminal renderer's stdin callback is one of those native handlers. So every handler in the loop reads the props, state and callbacks of the render before the read.

## Measuring it

I wrote a minimal custom renderer with `react-reconciler` 0.31 and React 19.3, and a toggle whose key handler closes over its state, the usual way:

```tsx
function Toggle({ keys }: { keys: EventEmitter }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const onKey = (k: string) => {
      if (k === "\r") setOn(!on);
    };
    keys.on("key", onKey);
    return () => {
      keys.off("key", onKey);
    };
  }, [on]);
  return <Row on={on} />;
}
```

The stdin side splits each chunk and emits one `key` event per key. Then I sent Enter twice in three shapes: two reads 20 ms apart, two reads back to back with no tick between them, and one read holding both keys. Two Enters should leave `on` false.

```
                                     reads apart   back to back   one read
setOn(!on)                           false         true           true
setOn(!on), commit after each read   false         false          true
setOn(!on), commit after each key    false         false          false
setOn((v) => !v)                     false         false          false
```

The plain `setOn(!on)` line is the bug. A person who presses Enter twice slowly never hits it, so a test that sends one key, waits, and sends the next never hits it either. It shows up when someone types fast, or when the machine is busy and the terminal's bytes queue up.

Committing after each read is a fix that looks right and is not. It handles two reads that land back to back, but the keys inside one read still share a render.

## Compute from the previous update

React's own answer is in [Queueing a series of state updates](https://react.dev/learn/queueing-a-series-of-state-updates): pass an updater. React runs queued updaters in order, each on the result of the one before, so the second Enter flips what the first Enter produced:

```tsx
if (k === "\r") setOn((v) => !v);
```

When one key changes two values that depend on each other, keep them in one state or a reducer, so a single updater sees both. Two separate updaters can each read the other value from the render and undo each other's work.

## When the value lives somewhere else

A setting adds a second layer. A row in a settings list usually does not own its value. It renders a value kept somewhere else and asks for the opposite to be saved, and the save finishes later:

```tsx
const saved = useSyncExternalStore(settings.subscribe, settings.get);
const onEnter = () => settings.save(!saved);
```

An updater can't help here, and committing after every key can't either. The second Enter arrives before the first save lands, so `saved` is still false and both presses ask for true. In my test the store ended on true with and without a commit after each key.

The fix is to keep the value the row last asked for, and compute the next request from that:

```tsx
const asked = useRef<boolean | null>(null);
const latest = useRef(0);

const onEnter = () => {
  const next = !(asked.current ?? saved);
  const id = ++latest.current;
  asked.current = next;
  const settle = () => {
    if (latest.current === id) asked.current = null;
  };
  settings.save(next).then(settle, settle); // report a failed save here too
};
```

With this, two Enters ask for true and then false, and the store ends on false. The counter matters: comparing values instead would let an old save of true clear the ref while a newer save of true is still waiting. The ref only fixes the arithmetic. To paint the asked value right away, keep it in state as well, and clear it when the save settles. Then a save the store refuses paints the stored value back instead of leaving the row showing something that never saved.

## Values derived during render

An updater only reaches state. Some handlers act on something the render computed. Typing filters a slash-command menu, and Enter runs the highlighted entry. The highlighted entry is derived from the typed text during render, so no updater can see it early.

In my test the menu started with `/co` typed, showing `/compact` and `/context`. I sent `nt` and Enter in one read. Without a commit between keys, Enter picked `/compact`, the entry that was highlighted before the user typed `nt`. With a commit after each key, it picked `/context`.

So the renderer should commit after every key it dispatches, not once per read. With `react-reconciler` that means wrapping each dispatch in `flushSyncFromReconciler`:

```ts
function dispatchRead(keys: string[]) {
  for (const key of keys) {
    reconciler.flushSyncFromReconciler(() => emitKey(key));
  }
}
```

This costs one render per key instead of one per read. It also runs effects queued by that commit before the next key, so a handler subscribed in `useEffect` is swapped for the new one in time. I checked that the commit-after-each-key result holds without a separate call to `flushPassiveEffects`.

Keep the updaters anyway. They stay correct under a renderer that batches a whole read, and the commit per key is what fixes the derived values.

## Time belongs to the read

The double-click had the same shape with a clock instead of state. A click tracker compares each press to the last one:

```ts
let last = -Infinity;
let count = 0;

function onPress(ev: { timeStamp: number }) {
  count = ev.timeStamp - last <= 300 ? count + 1 : 1;
  last = ev.timeStamp;
  return count;
}
```

The bug was `Date.now()` in place of `ev.timeStamp`. A terminal mouse report such as the SGR form `\x1b[<0;10;5M` carries a button and a cell but no time ([xterm control sequences](https://invisible-island.net/xterm/ctlseqs/ctlseqs.html#h2-Mouse-Tracking)), so the handler read the clock itself. When the first press opened something and rendered synchronously, the second press of the same read ran after that work. I simulated 350 ms of work in the first handler: with the handler's clock the presses counted as 1 and 1, and with a time stamped once per read they counted as 1 and 2.

The renderer knows when the bytes arrived. Stamp every event from one read with that time and give handlers the stamp, the way a browser gives every DOM event an [`event.timeStamp`](https://developer.mozilla.org/en-US/docs/Web/API/Event/timeStamp). On the web the rule is the same: measure gestures with `event.timeStamp`, not with a clock read inside the handler, which also counts whatever ran before it.

## Test the way the terminal sends it

Every one of these bugs passed a test that sent one key, waited, and sent the next. The tests that caught them write both events in a single write to the app's input: `"\r\r"`, `"nt\r"`, two mouse reports back to back. Keep a second test that sends the same events apart. When only the one-read test fails, you know the cause is a stale render and not the handler's logic.
