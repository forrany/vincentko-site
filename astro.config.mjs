// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import mdx from '@astrojs/mdx';
import preact from '@astrojs/preact';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { isTaxonomyPath } from './src/lib/indexing';
import { rehypeDemoteH1, rehypeExternalImageNoReferrer, rehypeSafeMarkdown } from './src/lib/markdown';

// https://astro.build/config
export default defineConfig({
  site: 'https://vincentko.top',
  output: 'static',
  trailingSlash: 'never',
  build: {
    format: 'file',
  },
  adapter: cloudflare({
    imageService: 'compile',
    routes: { extend: { include: [{ pattern: '/admin' }] } },
  }),
  integrations: [
    mdx(),
    preact(),
    sitemap({
      filter: (url) => {
        const { pathname } = new URL(url);
        return !pathname.startsWith('/admin') && !isTaxonomyPath(pathname);
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
  markdown: {
    rehypePlugins: [rehypeExternalImageNoReferrer, rehypeSafeMarkdown, rehypeDemoteH1],
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
      langAlias: {
        node: 'javascript',
        config: 'ssh-config',
        终端: 'bash',
        JavaScript: 'javascript',
      },
    },
  },
});
