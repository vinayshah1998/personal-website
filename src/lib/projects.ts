export interface ProjectLink {
  label: string;
  href: string;
}

export interface Project {
  id: 'kiro-cli' | 'kiro-orbits' | 'website' | 'luckynumber' | 'gita-swipe';
  title: string;
  /** One line under the title. */
  summary: string;
  /** Shown when the project is open, for projects without a mock. */
  detail?: string;
  /** The project's site or App Store page, then its repo. Private repos say so in their label and still link. */
  links: ProjectLink[];
  /** Slugs of one or two hand-picked posts about it, in src/app/blog/posts/. */
  posts: string[];
}

const gh = (repo: string, priv = false): ProjectLink => ({
  label: priv ? 'github (private)' : 'github',
  href: `https://github.com/vinayshah1998/${repo}`,
});

const appStore = (path: string): ProjectLink => ({
  label: 'app store',
  href: `https://apps.apple.com/us/app/${path}`,
});

export const projects: Project[] = [
  {
    id: 'kiro-cli',
    title: 'kiro-cli',
    summary: 'The terminal agent I work on at Kiro: chat, tools, and approvals in a fast terminal UI, held to strict checks in CI.',
    links: [{ label: 'kiro.dev/cli', href: 'https://kiro.dev/cli' }],
    posts: ['ci-fast-enough-to-trust', 'counting-frames'],
  },
  {
    id: 'kiro-orbits',
    title: 'kiro orbits',
    summary:
      'Durable Kiro agent threads. Start a task in the terminal, steer and approve it from the browser; the runner owns the agent, so closing either one keeps it going.',
    links: [gh('kiro-orbits', true)],
    posts: ['terminal-feel-like-an-app'],
  },
  {
    id: 'website',
    title: 'this website',
    summary: 'An ASCII ink field you paint with the cursor, colored by your local time of day. Next.js, canvas, Departure Mono.',
    links: [gh('personal-website')],
    posts: ['homepage-you-can-paint-on'],
  },
  {
    id: 'luckynumber',
    title: 'luckynumber',
    summary: 'A free, privacy-focused iOS app with a calling wheel that helps you stay in touch with friends, family, and mentors.',
    detail:
      "Spin the wheel to pick who to call, by Phone or FaceTime Audio. It leans toward people you haven't talked to in a while and gives anyone you just called a break. Native SwiftUI, fully offline: no account, no ads, no tracking, and everything stays on your device. The system Contacts picker shares only the people you choose, never your whole Contacts library.",
    links: [appStore('lucky-number-caller/id6749830519'), gh('LuckyNumber', true)],
    posts: [],
  },
  {
    id: 'gita-swipe',
    title: 'gita swipe',
    summary:
      "Scroll the Gita instead of doom-scrolling. A free iOS app with all 700 verses across 18 chapters, one per page, in Sanskrit, transliteration, and Annie Besant's English, with a journal and a daily streak.",
    links: [appStore('gita-swipe/id6827925424'), gh('gita-swipe', true)],
    posts: ['scroll-the-gita'],
  },
];

/** Smaller public repos, on the "more" line. */
export const more: ProjectLink[] = [
  'pstack-agent-plugin',
  'opencode-provider-kiro',
  'pi-provider-kiro',
  'rust-harness-lab',
  'llm_time_blocker',
  'locus_hackathon',
].map((repo) => ({ label: repo, href: `https://github.com/vinayshah1998/${repo}` }));
