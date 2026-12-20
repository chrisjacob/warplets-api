// The sidebar is the publication allowlist. Never discover pages from the repo.
export const origin = 'https://docs.10x.meme';
const first = 'standard-v1';
const community = 'community-v2';
export const groups = [
  ['Getting started', ['index','start/flywheel','start/wallet','start/first-steps'], community],
  ['Social', ['social/discovery','social/publishing','social/cc0','social/responses','social/moderation','social/streaks','social/notifications','social/farcaster','social/universe'], community],
  ['AI and agents', ['agents/briefings','agents/permissions','agents/developers'], community],
  ['The 10X Standard', ['standard/fair-launch','standard/tokenomics','standard/liquidity','standard/fees','standard/risks'], community],
  ['Memes', ['memes/releases','memes/eligibility','memes/commitments','memes/protection','memes/pool-comparison','memes/vesting','memes/holders'], community],
  ['Cards', ['cards/collecting','cards/finder','cards/levels','cards/utility','cards/rewards','cards/upgrades','cards/legacy','cards/markets'], community],
  ['Stake', ['stake/staking','stake/rates','stake/claims','stake/compounding','stake/unstaking'], community],
  ['Earn', ['earn/participation','earn/eligibility','earn/submit','earn/scoring','earn/multipliers','earn/rewards','earn/claims','earn/burn'], community],
  ['Resources', ['resources/contracts','resources/history','resources/distributions','resources/faq','resources/glossary','resources/changelog'], community],
  ['Legal and safety', ['safety/terms','safety/availability','safety/privacy','safety/risks','safety/security','safety/support'], community],
  ['Archive', ['archive/standard-v1'], first],
];
export const pages = groups.flatMap(([group, slugs, version]) => slugs.map(slug => ({
  group, slug, version,
  ...(version === community ? {participation:'participation-v3',founding:'founding-terms-v1'} : {}),
  file: slug === 'index' ? 'index.mdx' : slug + '.md',
  path: slug === 'index' ? '/' : '/' + slug + '/',
  markdown: '/markdown/' + slug + '.md',
})));
