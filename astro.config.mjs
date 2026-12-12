// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// Pages are prerendered to plain HTML by default (the landing page).
// Platform pages that need the logged-in user opt out with
// `export const prerender = false` and are rendered by the Node server.
export default defineConfig({
  site: 'https://advent.hackclub.com',
  adapter: node({ mode: 'standalone' }),
  trailingSlash: 'ignore',
});
