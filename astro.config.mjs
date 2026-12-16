// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import mdx from '@astrojs/mdx';
import preact from '@astrojs/preact';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { resolveGiscusSetup } from './src/lib/giscus';
import { rehypeDemoteH1, rehypeExternalImageNoReferrer } from './src/lib/markdown';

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
  }),
  integrations: [mdx(), preact(), sitemap()],
  vite: {
    plugins: [
      tailwindcss(),
      {
        name: 'require-giscus-build-config',
        apply: 'build',
        configResolved({ env }) {
          const setup = resolveGiscusSetup(env);
          if (!setup.enabled) {
            throw new Error(`Missing or invalid Giscus build variables: ${setup.missing.join(', ')}. Set them before building, including for Cloudflare Pages direct uploads.`);
          }
        },
      },
    ],
  },
  markdown: {
    rehypePlugins: [rehypeExternalImageNoReferrer, rehypeDemoteH1],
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
