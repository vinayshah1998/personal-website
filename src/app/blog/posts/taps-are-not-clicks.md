---
title: "Taps are not clicks"
date: "2026-11-26"
tags: ["touch", "testing", "ux", "personal-website"]
excerpt: "Two bugs on this site looked fine with a mouse and only showed up under a finger. Both now have a test that drives a real touch."
---

Most people who visit this site do it on a phone. Two bugs here looked fine with a mouse and only showed up once a finger was involved. Both now have a test that drives a real touch.

## The tap that went missing

The homepage is a canvas you paint on. To stop a paint stroke from scrolling the page, the homepage sets `touch-action: none`. That part worked: drags painted and nothing moved.

But a nav link tapped right after a fast swipe did nothing. The browser saw the finger go down and come up, and never fired a click.

Chromium has open reports of this exact symptom: a fast swipe over an element with `touch-action` set, and the next tap is lost ([368275893](https://issues.chromium.org/issues/368275893), [407890253](https://issues.chromium.org/issues/407890253)). My best explanation is that Chrome still starts a scroll gesture for the swipe, one that moves nothing, and treats the next touch as the end of that gesture instead of as a tap. I haven't confirmed that in Chrome's source.

What fixed it was consuming `touchmove` inside the homepage, so Chrome never starts a scroll gesture there. The listener has to be registered with `passive: false`, or `preventDefault()` is ignored.

```ts
const onTouchMove = (e: TouchEvent) => {
  if (e.cancelable && (e.target as Element).closest?.('.home')) e.preventDefault();
};
document.addEventListener('touchmove', onTouchMove, { passive: false });
```

A non-passive `touchmove` listener on `document` has a cost. The browser can't scroll any touch on the page until the listener has run, because the listener might cancel it. The `.closest('.home')` check limits which touches it cancels, not which ones wait. Here the ink canvas lives on every page, so the listener does too, and every touch scroll on the site waits on one cheap check.

What didn't work was `touch-action` on its own. I assumed it turned the browser's scrolling off. It stops the page from moving, but the tap after a fast swipe was still lost.

## Hover doesn't exist on a phone

The stats page has dithered charts: weekly miles, a year-to-date line, a contribution heatmap, and weekday bars. Point at a bar and a tooltip shows its number. Move away and the chart snapped back to today.

With a mouse, that felt tidy. On a phone, there is no "move away". A tap fires the pointer events and then the finger is gone, so the chart could snap back before you'd read the tooltip.

The fix was deleting code. Each chart had a `leave` handler whose only job was to reset the selection, and I removed it. A chart starts on today until you hover or tap something, then keeps that selection and its tooltip. The selections live in one map for the whole page visit, so switching from the running tab to coding and back still shows what you picked.

A mouse user loses nothing. The selection just stays where they left it, which is what a finger needed all along.

## Testing a real finger

A desktop test with `click()` passes for both bugs, so the tests had to touch the page for real.

The end-to-end suite runs twice, once as desktop Chrome and once as an emulated Pixel 7 with touch. Tests pick `tap()` or `click()` based on which one they're in.

Playwright's touchscreen can tap, but I didn't find a built-in way to drag a finger. So a small helper sends touch events through the Chrome DevTools Protocol, one move per frame:

```ts
async function touchDrag(page: Page, points: [number, number][]) {
  const cdp = await page.context().newCDPSession(page);
  const [x0, y0] = points[0];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (const [x, y] of points.slice(1)) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
```

The nav test now swipes diagonally and then taps "about". Without the fix it failed 4 of 5 runs. With it, it passes.
