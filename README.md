# Advent

Hack Club's Advent: a daily coding mission for teens, 14–25 December 2026.

Built with [Astro](https://astro.build) and run as a Node server.

| Where | What |
| --- | --- |
| `src/pages/index.astro` | the landing page (advent.hackclub.com) |
| `src/pages/app/` | the platform (advent.hackclub.com/app) |
| `src/layouts/Platform.astro` | the frame shared by every platform page |
| `src/styles/` | `style.css` (shared) and `platform.css` |
| `src/scripts/landing.ts` | the landing page's animations |
| `public/assets/` | images and fonts, served as `/assets/...` |

## Running it

Needs Node 22.23.4+ and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev      # http://localhost:4321
pnpm check    # type-check
pnpm build    # production build into dist/
pnpm start    # run the built server
```
