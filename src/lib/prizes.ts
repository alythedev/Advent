// The prize tiers and the prizes in each one, for the prizes page
// (src/pages/app/prizes.astro).
//
// The prizes are placeholders for now. Later they'll be added at /admin and
// kept in the database: a "prizes" table with these same fields (id, tier,
// title, description, image, position), and prizeItems() below reading it
// instead of returning the list here. The page doesn't need to change.

export type TierId = 'tier-1' | 'tier-2' | 'tier-3' | 'tier-4' | 'bonus';

export interface PrizeTier {
  id: TierId;
  /** on the tab at the top and the heading */
  name: string;
  /** days complete needed to unlock it */
  days: number;
  /** how many prizes to pick from it (0 = nothing to pick: everyone who
   *  unlocks it gets what's in it) */
  picks: number;
  /** under the heading */
  blurb: string;
}

export const PRIZE_TIERS: PrizeTier[] = [
  { id: 'tier-1', name: 'Tier I', days: 1, picks: 0, blurb: 'Complete 1 day for:' },
  { id: 'tier-2', name: 'Tier II', days: 3, picks: 1, blurb: 'Complete 3 days, also pick 1 of these:' },
  { id: 'tier-3', name: 'Tier III', days: 5, picks: 1, blurb: 'Complete 5 days, also pick 1 of these:' },
  { id: 'tier-4', name: 'Tier IV', days: 8, picks: 1, blurb: 'Complete 8 days, also pick 1 of these:' },
  { id: 'bonus', name: 'Bonus!', days: 10, picks: 0, blurb: 'Complete all 10 days for:' },
];

export interface PrizeItem {
  id: string;
  tier: TierId;
  /** under the picture, e.g. "Hardware Grant" */
  title: string;
  /** small, under the title, e.g. "$20 to get your pcbs printed!" */
  description: string;
  /** the picture (a path in public/, or a full URL once uploaded at /admin) */
  image: string;
  /** order inside its tier (lowest first) */
  position: number;
}

const grant = '/assets/prizes/hardware-grant.webp';
const mystery = (n: number) => `/assets/prizes/mystery-${n}.webp`;

const PLACEHOLDERS: PrizeItem[] = [
  { id: 'stickers', tier: 'tier-1', title: 'FREE Sticker Sheet', description: 'shipped to you from hq!', image: '/assets/prizes/mystery-stickers.webp', position: 0 },

  { id: 'grant-3d', tier: 'tier-2', title: '3D Printing Grant', description: '$20 for all things 3D printing!', image: grant, position: 0 },
  { id: 'grant-hardware', tier: 'tier-2', title: 'Hardware Grant', description: '$20 to get your pcbs printed!', image: grant, position: 1 },
  { id: 'domain', tier: 'tier-2', title: 'Free Domain', description: '$20 to register any domain!', image: grant, position: 2 },
  { id: 'steam', tier: 'tier-2', title: 'Steam Grant', description: '$15 for your favourite game(s)!', image: grant, position: 3 },
  { id: 'tier-2-mystery', tier: 'tier-2', title: '???', description: '$15 for ???', image: grant, position: 4 },
  { id: 'spotify', tier: 'tier-2', title: 'Spotify Premium', description: '$15 for 1 month of premium!', image: grant, position: 5 },

  ...[1, 2, 3, 4, 5, 6].map((n, i): PrizeItem => (
    { id: `tier-3-${n}`, tier: 'tier-3', title: '???', description: 'revealed soon!', image: mystery(n), position: i }
  )),
  ...[7, 8, 9, 10, 1, 2].map((n, i): PrizeItem => (
    { id: `tier-4-${i + 1}`, tier: 'tier-4', title: '???', description: 'revealed soon!', image: mystery(n), position: i }
  )),

  { id: 'bonus', tier: 'bonus', title: '???', description: 'a surprise for finishing everything!', image: mystery(3), position: 0 },
];

/** Every prize, in order. (Later: from the database.) */
export async function prizeItems(): Promise<PrizeItem[]> {
  return [...PLACEHOLDERS].sort((a, b) => a.position - b.position);
}
