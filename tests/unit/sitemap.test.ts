import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import sitemap from '../../src/app/sitemap.ts';

describe('sitemap', () => {
  const urls = sitemap().map((entry) => entry.url);

  it('lists every blog post at its trailing-slash canonical URL', () => {
    const slugs = fs.readdirSync('src/app/blog/posts').filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''));
    assert.ok(slugs.length > 0);
    for (const slug of slugs) assert.ok(urls.includes(`https://vinayshah.dev/blog/${slug}/`), slug);
  });

  it('uses absolute, unique, trailing-slash URLs', () => {
    assert.equal(new Set(urls).size, urls.length);
    for (const url of urls) assert.match(url, /^https:\/\/vinayshah\.dev\/(.*\/)?$/);
  });
});
