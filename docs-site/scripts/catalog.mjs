// The sidebar is the publication allowlist. Never discover pages from the repo.
export const origin = 'https://docs.10x.meme';
const first = 'standard-v1';
export const groups = [
  ['Getting started', ['index','start/flywheel','start/wallet','start/first-steps'], first],
  ['The 10X Standard', ['standard/fair-launch','standard/tokenomics','standard/liquidity','standard/fees','standard/risks'], first],
  ['Memes', ['memes/releases','memes/eligibility','memes/commitments','memes/protection','memes/vesting','memes/holders'], first],
  ['Cards', ['cards/collecting','cards/levels','cards/utility','cards/rewards','cards/upgrades','cards/legacy','cards/markets'], first],
  ['Stake', ['stake/staking','stake/rates','stake/claims','stake/compounding','stake/unstaking'], first],
  ['Earn or Burn', ['earn/participation','earn/eligibility','earn/submit','earn/scoring','earn/multipliers','earn/rewards','earn/burn'], first],
  ['Resources', ['resources/contracts','resources/history','resources/distributions','resources/faq','resources/glossary','resources/changelog'], first],
  ['Legal and safety', ['safety/terms','safety/privacy','safety/risks','safety/security','safety/support'], first],
  ['Archive', ['archive/standard-v1'], first],
];
export const pages = groups.flatMap(([group, slugs, version]) => slugs.map(slug => ({
  group, slug, version,
  file: slug === 'index' ? 'index.mdx' : slug + '.md',
  path: slug === 'index' ? '/' : '/' + slug + '/',
  markdown: '/markdown/' + slug + '.md',
})));
