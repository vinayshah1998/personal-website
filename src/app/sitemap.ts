import type { MetadataRoute } from 'next';
import { getAllPosts } from '@/lib/blog';

const ORIGIN = 'https://vinayshah.dev';

// Each URL matches its page's canonical link, trailing slash included (next.config.ts sets trailingSlash).
const PAGES = ['/', '/about/', '/projects/', '/stats/', '/blog/', '/foolish-enterprises/', '/foolish-enterprises/llm-time-blocker/privacy-policy/'];

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...PAGES.map((path) => ({ url: `${ORIGIN}${path}` })),
    ...getAllPosts().map((post) => ({
      url: `${ORIGIN}/blog/${post.slug}/`,
      ...(post.date ? { lastModified: post.date } : {}),
    })),
  ];
}
