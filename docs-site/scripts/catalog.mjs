// The sidebar is the publication allowlist. Never discover pages from the repo.
export const origin = 'https://docs.10x.meme';
export const groups = [
  ['Getting started', ['index','start/flywheel','start/wallet','start/first-steps']],
  ['The 10X Standard', ['standard/fair-launch','standard/tokenomics','standard/liquidity','standard/fees','standard/risks']],
  ['Memes', ['memes/releases','memes/eligibility','memes/commitments','memes/protection','memes/vesting','memes/holders']],
  ['Cards', ['cards/collecting','cards/levels','cards/utility','cards/rewards','cards/upgrades','cards/legacy','cards/markets']],
  ['Stake', ['stake/staking','stake/rates','stake/claims','stake/compounding','stake/unstaking']],
  ['Earn or Burn', ['earn/participation','earn/eligibility','earn/submit','earn/scoring','earn/multipliers','earn/rewards','earn/burn']],
  ['Resources', ['resources/contracts','resources/history','resources/distributions','resources/faq','resources/glossary','resources/changelog']],
  ['Legal and safety', ['safety/terms','safety/privacy','safety/risks','safety/security','safety/support']],
  ['Archive', ['archive/standard-v1']],
];
export const pages = groups.flatMap(([group, slugs]) => slugs.map(slug => ({
  group, slug,
  file: slug === 'index' ? 'index.mdx' : slug + '.md',
  path: slug === 'index' ? '/' : '/' + slug + '/',
  markdown: '/markdown/' + slug + '.md',
})));
