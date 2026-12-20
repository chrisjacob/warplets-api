# 10X public guide

This package builds a static Astro Starlight preview intended for `docs.10x.meme`. It has its own pnpm workspace like `platform/site`. No custom domain or hosting account is connected here. The community edition covers six destinations, planned participation, the founding $10X release and the regular standard. No production contract, competition, mint, reward, financial execution, legal text or support account has been certified by this work.

## Local review

From the transition worktree on Windows, run `./docs-site/preview.ps1` or add `-CheckOnly` to verify without serving. The script selects a compatible installed Node for this process and restores PATH on exit. On a machine where pnpm itself is pinned to an older runtime, check the version printed by `pnpm exec node -v` for the actual Astro runtime.

Alternatively, use Node 24.24.0 and pnpm 10.26.0 from this directory.

```sh
pnpm install --ignore-scripts --frozen-lockfile
pnpm test
pnpm build
pnpm preview
```

Open [the local guide](http://127.0.0.1:4321/), [its text index](http://127.0.0.1:4321/llms.txt), [its JSON guide index](http://127.0.0.1:4321/guides.json) or [an exported guide](http://127.0.0.1:4321/markdown/standard/tokenomics.md). External canonical URLs in Markdown are for the intended domain. The local HTML shows **Open 10X** links to the isolated [Studio server](http://127.0.0.1:4198/). There is no verified production application destination in this package. Stop the preview with Ctrl+C.

With the preview running and the existing `platform/site` dependencies installed, run `node scripts/browser.mjs` from here. It uses Chrome or `BROWSER_EXE` and blocks non-preview requests. Set `STUDIO_SCREENSHOTS` to an ignored directory for captures. It checks search, keyboard access, theme switching, menus, link availability and overflow at five viewport widths. At 320px it also checks the skip link and page layout with 200% text and reduced motion on the introduction, a Social guide, an Earn guide, the archive, the FAQ, privacy, terms and all eight feature guides. Use the built preview to test [Pagefind search](https://starlight.astro.build/guides/site-search/). The development server does not build the index.

## Reading the guides with an assistant

The [developer guide](http://127.0.0.1:4321/agents/developers/) explains the static exports. Match the `10x.guides.v1` entry by page path, fetch the Markdown from the same site, and compare the raw bytes with its SHA-256 digest. Keep its versions and archive flag with your citation. The catalogue describes pre-launch documentation. It provides no live product API or account access.

Use the sample Movement question without signing in. Personal agents, Farcaster submissions, Universe, Card alerts and quote comparisons are plans for readers of this edition. State availability at the start of each guide. Distinguish excerpt permission from CC0 and profile eligibility from trading eligibility. Do not imply a provider relationship or approved legal terms.

## Editing and versioning

Current guides also pin `platform/studio/founding-terms-v1.json`. It separates the planned founding Card limits, opening price band, fees and reveal from regular mints. It supplies no sale date or payment instruction. The generated founding version marker and numeric fields stay out of historical pages. Preserve this distinction when appending a verified launch.

1. Edit a reviewed Markdown file in `content/` with a single plain title and body. The MDX introduction supports keyboard labels. Use local root-relative links ending in a slash. Add the slug to the sidebar allowlist in `scripts/catalog.mjs`. Page paths and Markdown URLs come from this list. Keep old links.
2. Choose an explicit edition for each catalog entry. The historical edition uses `platform/studio/standard-v1.json`. Current pages use its unchanged release values plus `platform/studio/community-v2.json` for publishing, Trust, discovery and Earn. Current pages also select `platform/studio/participation-v3.json` for age, presale timing, Card eligibility, staking and discovery. The edition marker records both current versions. Old competition settings are excluded. Use numeric slots such as `{{vestingDays}}` and `{{earn.hours}}`. The separate preview schedule must match participation v3 for founding notice and opening. Regular Card mint timing remains an example. Guide rendering cannot change settlement. Rebuild after edits. The preprocessor validates prose, expands values, exports Markdown and creates the only static inputs in ignored `.generated/`. Its four brand assets include the font licence. Build output is checked against the manifest and a narrow set of Astro and Pagefind files.
3. Run tests and build. Verification checks links in top-level and nested Studio views, HTML destinations and fragments, export parity, search coverage, private markers, asset identity and archive integrity. These checks do not verify the accuracy of new prose. Review publication scope, rendered copy, stale data states and fee disclosures manually.
4. When economics change for a later release, create a distinct shared version and select it explicitly for new pages. Keep earlier guides bound to their original versions. Community v2 with participation v3 describes planned settings. It does not constitute a new archived release or a settled week. Preserve `/archive/standard-v1/` as the pre-launch baseline. Each actual release needs its own immutable guide with exact terms, overrides, UTC times, SOL thresholds, verified references, refund and claim rules, and applicable weekly settings. Register its link in history and in the app. Do the same for separately versioned Earn weeks. Store the reviewed SHA-256 digest of its generated Markdown in `scripts/archive.json`. Append entries only. Existing digests cover the published wording and expanded parameters. They are drift checks, not cryptographic proof of release authority.

## Hosting boundary

`wrangler.jsonc` prepares [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/get-started/) with just `dist/` and 404 routing. There is no Worker script, D1, background work, remote provider or deployment step. Build locally. Static asset storage and requests [currently carry no additional charge](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) under platform limits. This is not an account spending cap. Recheck account-wide costs, build limits and the owner's monthly budget before any future deployment. A public domain, app destination, verified release data, legal review and explicit publication approval remain separate gates.

The package inherits the repository dependency blocklist, blocks exotic subdependencies and uses a one-day minimum release age. The pnpm workspace documents the temporary transitive compatibility and selector-security pins. Re-test the static build, browser and audit when updating dependencies.

## Static assets and publication checks

The guide preloads the [Studio display font](../platform/site/studio/assets/README.md) and retains its licence. Only fingerprinted Astro CSS and JavaScript receive a long browser cache lifetime through [Workers Static Assets headers](https://developers.cloudflare.com/workers/static-assets/headers/). HTML, the search manifest, the unversioned font and public exports keep the default revalidation policy. The local preview shares the security headers and uses local development caching. It cannot verify edge behaviour.

Astro sets a per-page script policy. The [Pagefind worker](https://pagefind.app/docs/hosting/) needs same-origin access, blob workers and WebAssembly. The build verifies every inline script against its page policy. On a Starlight upgrade, review the actual inline scripts before updating the five extra hashes in `astro.config.mjs`. Keep browser checks passing with the policy enforced.

The build excludes unused code highlighting and duplicate Pagefind UI bundles. It checks compressed search fragments for private markers and matches their URLs against the complete public catalog. Treat changed filenames, search formats or unexpected files as a review item. To recheck an existing output directory before serving it, run `node scripts/verify.mjs`.
