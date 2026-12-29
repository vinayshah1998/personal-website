# Lighthouse 100

**Result: every key page now scores Performance 100 on mobile and desktop on the local production build, except `/blog/scroll-the-gita/` on mobile, which stays at 99.** That last point is lost to layout shift from the text decode animation, and removing it would change how the animation looks, so it is a decision for Vinay (see [Open blockers](#open-blockers)). Two changes did the work, neither visible: V8 compile hints for the client JS, and inlining the stylesheet. The design lock is green against the committed baseline, nothing is masked, and Accessibility, Best Practices and SEO are unchanged on every page.

## Baseline

Lighthouse 13.9.1, headless Chrome 159, median of 3 runs, all categories. "Local" is `npm run build && npm run start` at `7615de1` with Strava and GitHub served by the e2e mocks. The live site is https://vinayshah.dev on the same day, before any of these changes (they are not deployed).

### Local production build, before

| Page | Mobile P / A / BP / SEO | Desktop P / A / BP / SEO |
| --- | --- | --- |
| `/` | 99 / 100 / 96 / 100 | 100 / 100 / 96 / 100 |
| `/blog/` | 99 / 100 / 96 / 100 | 100 / 100 / 96 / 100 |
| `/blog/scroll-the-gita/` | 98 / 100 / 96 / 100 | 100 / 100 / 96 / 100 |
| `/about/` | 99 / 100 / 96 / 100 | 100 / 100 / 96 / 100 |
| `/projects/` | 98 / 95 / 96 / 100 | 100 / 95 / 96 / 100 |
| `/stats/` | 99 / 100 / 96 / 100 | 100 / 100 / 96 / 100 |
| `/foolish-enterprises/` | 99 / 100 / 96 / 100 | 100 / 100 / 96 / 100 |

Two of these are local-only or pre-existing, not regressions to chase:

- Best Practices is 96 locally only because `next start` answers 404 for `/_vercel/insights/script.js` and `/_vercel/speed-insights/script.js`, which only Vercel's edge serves. The console errors cost the 4 points. Live is 100.
- `/projects/` Accessibility is 95 on both builds and live: the project links are 17 px tall, under the 24 px target size. Fixing it changes the layout, so it is out of scope here.

`./lh.sh http://127.0.0.1:3300/` at baseline: mobile median 99 (runs 98, 99, 99), desktop 100.

```
render-blocking-insight {"FCP":150,"LCP":150} Render-blocking requests
mainthread-work-breakdown {"TBT":150} Minimize main-thread work
legacy-javascript-insight {"FCP":0,"LCP":0} Legacy JavaScript
network-dependency-tree-insight {"LCP":0} Network dependency tree
```

Home mobile metrics: FCP and LCP 973 ms, TBT 148 ms, Speed Index 973 ms, CLS 0. Only TBT cost points: FCP and LCP that fast already score 1.

### Live site, before

Measured from this orb, so the absolute numbers run a point or two below Vinay's machine (his home mobile median was 99, desktop 100).

| Page | Mobile P / A / BP / SEO | Desktop P / A / BP / SEO |
| --- | --- | --- |
| `/` | 99 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| `/blog/` | 99 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| `/blog/scroll-the-gita/` | 97 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| `/about/` | 98 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| `/projects/` | 97 / 95 / 100 / 100 | 100 / 95 / 100 / 100 |
| `/stats/` | 98 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| `/foolish-enterprises/` | 99 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |

Live home mobile: TBT 143 ms, LCP 968 ms, CLS 0. The live pages lose points to the same two things as local: TBT of 140 to 185 ms on every page, and CLS of 0.074 on `/blog/scroll-the-gita/` and 0.051 on `/projects/`.

## The stack

- Next.js 15.3.8 (App Router, webpack build), React 19.1.0, Tailwind 4, from `package-lock.json`. Hosted on Vercel behind Cloudflare.
- [Next.js 15 production checklist](https://nextjs.org/docs/15/app/guides/production-checklist): the site already follows the parts that apply. Pages are statically rendered, the one font is self-hosted and preloaded through `next/font/local`, and there are no images on the key pages beyond small PNGs on `/projects/`. Server Components are the default; the only client code on every page is the `Ink` canvas, which is the design.
- [`experimental.inlineCss`](https://nextjs.org/docs/15/app/api-reference/config/next-config-js/inlineCss) (15.x, production builds only): replaces the stylesheet `<link>` with a `<style>` tag. The docs recommend it for small, Tailwind-style bundles like this one (19 KB, 5 KB gzipped). It is marked experimental.
- [`webpack` in next.config](https://nextjs.org/docs/15/app/api-reference/config/next-config-js/webpack): the documented hook for adding a webpack plugin, used here for `BannerPlugin`.
- [V8 explicit compile hints](https://v8.dev/blog/explicit-compile-hints) (Chrome 136+): a `//# allFunctionsCalledOnLoad` comment at the top of a script makes Chrome compile all its functions eagerly, on a background thread while the script streams in. Other browsers ignore the comment.
- Vercel serves `/_next/static` with immutable caching and handles compression; nothing in its docs needed changing. Cloudflare settings were not touched.

## Where the time went

The "layout chunk bootup ~2.1 s" in the live report is the ink canvas drawing every frame: on a phone-sized screen each frame is about 3,400 `fillText` calls, at 60 fps for 1.5 s after load and 30 fps after. Lighthouse files that time under the layout chunk because the frame loop lives in `Ink.tsx`. Each frame is a short task (around 10 ms at 4× CPU slowdown), so it adds to main-thread work but not to TBT, and it is the design, so it stays.

TBT came from a single task: webpack's startup, when Next's client runtime and React DOM run their module code for the first time. A CPU profile showed most of it was V8 compiling those functions lazily on the main thread (about 48 ms observed, about 194 ms under Lighthouse's 4× slowdown, which is about 144 ms over the 50 ms threshold).

## Log

| # | Change | Result | Kept |
| --- | --- | --- | --- |
| 1 | V8 compile hints on every client JS chunk, through `BannerPlugin` in `next.config.ts` | Home mobile 99→100 (100, 100, 100), TBT 148→0 ms. Desktop 100. Lock green. | Yes, [`72b4fc6`](https://github.com/vinayshah1998/personal-website/commit/72b4fc6) |
| 2 | `experimental.inlineCss` | Home mobile 100 (100, 100, 100), FCP and LCP 940→830 ms median, render-blocking audit gone. Lock green. | Yes, [`4554346`](https://github.com/vinayshah1998/personal-website/commit/4554346) |

Before change 1 went into the build, I tested it by prepending the comment to the built chunks by hand: mobile TBT went to 0, 2 and 0 ms over three runs.

The banner is added after webpack hashes the files, so chunk names don't change when it is added. That is harmless, since the comment changes nothing a browser runs, and the next code change gives new names anyway.

## Design lock

`tests/design-lock/design-lock.spec.ts` with `playwright.lock.config.ts` captures full-page screenshots of the seven key pages at 390 and 1440 px wide, 14 in all, with `maxDiffPixelRatio: 0.001`. Run it with:

```bash
URL=http://127.0.0.1:3000 npx playwright test -c playwright.lock.config.ts
```

The ink, the decoding text and the clock all run on time, and the palette follows the visitor's hour. **Nothing is masked.** Instead the spec freezes the page clock at 2 pm UTC (Playwright's `page.clock`) and steps it forward exactly 5 s before each capture, so the canvas renders identically every run and stays in the comparison. The baseline passed three runs in a row unchanged before any fix, and after each fix.

`/stats/` reads the e2e mocks' Strava data, which is relative to the build date, so rebuild and compare on the same day as the baseline, or re-record the baseline on the unchanged commit first.

Interactions: `npm run test:e2e` passes (26 passed, 2 skipped as before). It covers the nav links, blog post links, the ink's pointer and touch painting, the paint-on explainer, the stats tabs, and focus after navigation. Both Vercel scripts (`/_vercel/insights/script.js`, `/_vercel/speed-insights/script.js`) are still requested on load. The Cloudflare beacon is injected by Cloudflare at the edge and none of these changes touch it.

## Open blockers

**`/blog/scroll-the-gita/` mobile: 99, costs 1 point. Needs a design decision.** CLS there is 0.074 (score about 0.95, CLS weighs 25%). It was 0.067 to 0.074 at baseline too. The cause is the text decode: blanked text collapses, so each paragraph starts short and grows as it decodes, pushing the paragraphs below it down. Measured in Chrome at 412 px: CLS 0.103 with the decode and 0.000 with reduced motion, where the decode is off. `/projects/` has the same shift (CLS 0.051 in Lighthouse, 0.154 in that check) but still scores 100, close to the edge.

Any fix that removes the shift also removes the visible slide of the text below, so it changes the animation. Options:

1. Blank text with no-break spaces instead of spaces in `startScramble` and `tickScramble` (`Ink.tsx`). Departure Mono is monospaced, so the blanked text keeps its final wrapping and height and nothing moves. The decode itself looks the same; only the content below no longer slides down. Likely CLS ≈ 0, mobile 99→100.
2. Keep the animation as it is and accept 99 on that post, and the borderline score on `/projects/`.

## PageSpeed Insights

Not available. Both `strategy=mobile` and `strategy=desktop` returned HTTP 429 ("Quota exceeded for quota metric 'Queries' and limit 'Queries per day'") on 2026-12-29. These changes are also not deployed yet, so PSI would only measure the baseline. Once the PR deploys, run:

```bash
for s in mobile desktop; do curl -s "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=https://vinayshah.dev/&strategy=$s" | jq '.lighthouseResult.categories.performance.score'; done
```

## Summary

Local production build, median of 3, Performance mobile / desktop. Accessibility, Best Practices and SEO were identical before and after on every page (100 / 96 / 100 locally, 95 Accessibility on `/projects/`).

| Page | Before | After |
| --- | --- | --- |
| `/` | 99 / 100 | **100 / 100** |
| `/blog/` | 99 / 100 | **100 / 100** |
| `/blog/scroll-the-gita/` | 98 / 100 | 99 / 100 |
| `/about/` | 99 / 100 | **100 / 100** |
| `/projects/` | 98 / 100 | **100 / 100** |
| `/stats/` | 99 / 100 | **100 / 100** |
| `/foolish-enterprises/` | 99 / 100 | **100 / 100** |

Kept fixes:

- V8 compile hints on client JS: mobile TBT went from 94–168 ms to 0–74 ms across the key pages, worth 1 to 2 points on each.
- `experimental.inlineCss`: FCP and LCP about 110 ms faster on mobile. It adds no points today, since those metrics already scored 1, but it removes the last render-blocking request.

Masked in the design lock: nothing. The page clock is frozen instead.

Open blocker: the decode animation's layout shift on `/blog/scroll-the-gita/`, 1 point on mobile. It needs Vinay's call (see above).
