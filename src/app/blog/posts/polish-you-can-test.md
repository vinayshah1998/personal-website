---
title: "Polish you can test"
date: "2026-11-12"
tags: ["design", "rendering", "accessibility", "kiro-orbits", "kiro-cli"]
excerpt: "Design rules written as tests: contrast floors, a hue gap between the accent and the error color, and no CSS variable that points at nothing."
---

I worked on polish in two places, and both times the question was how to keep it from sliding back.

**In the Orbits web app**, I moved to graphite paper and ink with a copper accent. Visual systems rot one "just this once" color at a time, so I wrote the rules down as tests. Every control boundary has to keep at least 3:1 contrast in light and dark. The accent and the error color have to stay far enough apart in hue that an error never reads as a highlight. And no `var()` may point to a token that doesn't exist.

Here is the contrast check, trimmed. Each row names a foreground token, a background token, and the ratio it must keep in every theme. The failure message says which pair broke and by how much.

```ts
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// [foreground, background, floor]: 4.5 for text, 3 for focus rings and control boundaries.
const FLOORS: Array<[string, string, number]> = [
  ['--ink', '--paper', 4.5],
  ['--ink-3', '--paper', 4.5],
  // ...
];

for (const [name, tokens] of Object.entries(themes)) {
  it(`meets contrast floors in ${name}`, () => {
    for (const [fg, bg, floor] of FLOORS) {
      const ratio = contrast(tokens[fg]!, tokens[bg]!);
      assert.ok(ratio >= floor, `${name} ${fg} on ${bg} is ${ratio.toFixed(2)}:1, needs ${floor}:1`);
    }
  });
}
```

`luminance` is the WCAG relative luminance of a hex color. The hue check works the same way: convert the accent and the error color to OKLCH and fail if their hues are less than 25° apart.

**In Kiro CLI**, resizing the terminal flashed a blank pane every time. The clear was being written outside a synchronized update, so the terminal showed it before the new frame arrived. Repaints now anchor to absolute rows, and the flash is gone.
