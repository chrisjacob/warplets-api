# 10X.meme local studio

## Ecosystem review

On `codex/10x-ecosystem-v2`, use the commands below from the transition worktree. For the integrated guide run `.\docs-site\preview.ps1` in another terminal. The application links to [the guide](http://127.0.0.1:4321/) on loopback. Use [the transition record](../../docs/10X_ECOSYSTEM_TRANSITION.md) for current assumptions and gates. The archived preparation steps in the earlier handover describe the base branch.

The normal visitor sees the unscheduled founding plan. [Open the release](http://127.0.0.1:4198/memes/10x) for details or use **Check address** for a public lookup. Optional sign-in still requires an available local holder ranking. Home can show local personal rank and eligibility for that session. There is no live balance reader. Do not use a personal wallet.

After `build:studio`, run `pnpm --dir platform/site review:studio active` to explore a fictional personal dashboard in disposable Chrome without connecting anything. Replace `active` with `upcoming`, `presale`, `launch`, `historical`, `empty`, `loading`, `error` or `stale`. The launcher intercepts browser requests, starts an ephemeral local server with no access file, and blocks other origins, including docs links. Close that window to finish. The fixed 90-second example starts on opening the launch review. Reopen it to start again. No URL switch, release mock data, wallet credentials or review endpoint is added to the normal site.

For regression checks run `node platform/studio/check.mjs`, `pnpm --dir platform/site test:studio` and `pnpm --dir platform/site measure:studio` after a clean Studio build. The tests exercise the actual built assets using the installed Chrome or BROWSER_EXE. The docs package has its own [verification instructions](../../docs-site/README.md). Keep platform/.local outside Git.

With both local servers running, `node --test platform/site/tests/guide-journey.mjs` checks keyboard navigation, all five tabs, the release archive and the return link to the public address checker. This smoke test blocks other origins.

## Build and start

See the [new-chat handover](../../docs/10X_HANDOVER.md) for the verified branch, public Devnet evidence and production boundaries.

Run from the **transition repository root** using Node 22.22.3 and pnpm 10.26.0. No API key, funding, public host or real wallet is required.

```powershell
pnpm --dir platform/site install --frozen-lockfile --ignore-scripts
pnpm --dir platform/site build:studio
node platform/studio/server.mjs 4198
```

Open [Home](http://127.0.0.1:4198/), [presale examples](http://127.0.0.1:4198/memes#presale), [launch fee simulator](http://127.0.0.1:4198/memes#trading), [Card Level explorer](http://127.0.0.1:4198/cards) or the [shareable eligibility path](http://127.0.0.1:4198/eligibility). Ctrl+C stops the loopback server and ends in-memory sessions. The URL works only on the local computer. No tunnel or November build is used. This server has no transaction, RPC, mail or public administration endpoint.

- Choose **Check address** to submit one public Solana address. The browser checks the 32-byte base58 format locally, then sends a POST without cookies. An address-shaped string can still be sensitive. Never enter secret keys or recovery words. The site separately checks for an existing local session to support sign-out.
- **My holder rank** appears on Eligibility only with an available ranking. Opening the explanation leaves the provider unloaded. **Show wallets** loads the optional adapter. Choosing a provider requests connection. Selecting a test address prepares one message for review. Compare the full text, address and origin in the wallet. Cancel if anything differs or a transaction appears. No fee or transaction is part of login. The preview challenge expires after five minutes. A successful session lasts up to 24 hours.
- The local message uses the existing preview format. This exercise uses synthetic providers. It does not establish compatibility with a particular installed wallet or implement wallet-native [Sign In With Solana](https://github.com/phantom/sign-in-with-solana). Use a disposable test profile. Existing app-local credentials are separate. Across tabs the preview uses Web Locks for sign-in changes and BroadcastChannel for sign-out. Focus refresh and server-side checks remain in effect where browser support is missing. Private rank requests bind the expected wallet and stale logout requests cannot revoke a different session. A typed address can check public eligibility only.
- Each loopback port uses a distinct HttpOnly session cookie scoped to `/api/`. After upgrading from the earlier shared Studio cookie, sign in again if needed. Port-specific names prevent collisions between previews. Browsers still share matching cookies across ports on a host. Use a trusted machine with a disposable browser profile. The eligibility database opens read-only without waiting on the import writer. A missing or empty list remains unknown. A locked, unrelated or malformed file returns a temporary error. Retry after the private import completes. No scheduled retry or write is performed.
- Follow the [access guide](access/README.md) for private, synthetic cohort import, reviewed digest, expansion, holder history, Card receipts and audit replay. No list is loaded by default. Exact POST lookups return yes/no/unknown. To show a separately reviewed regular snapshot with ID `regular` beside the founding checker, run `node platform/studio/server.mjs 4198 regular` with the same private launch database. The server controls both scopes. Rank cannot grant founding access. The local identity store removes up to 100 expired entries per table per minute on auth activity. Do not share a wallet in the URL. All private fixtures belong under platform/.local and must stay out of Git.
- The first presale and fee schedules are illustrations. Conventional 1% trading is the default simulation. The nominal 90-second target disagrees with Meteora integer steps. [Launch controls](launch/README.md) are offline review gates. The local sale and Card classes accept trusted observations and cannot prove public settlement, ownership, randomness, or payment.
- Session checks validate the chain, public address, revision and expiry before showing personal views. Returning to a signed-in tab hides details during the check. A conflicting private read rechecks the session once. If the same session remains, use **Check again** or **Retry ranking**. The Memes index and standard upcoming detail do not read personal balances. A valid local portfolio and any sample staking estimate have separate maximum display ages of five minutes. Rates disappear sooner at the pool end or release expiry. There is no periodic data refresh.
- The wallet dialog hides private details immediately on sign-out. A failed revocation leaves a retry prompt for the original session. Only a non-authenticating revision is kept in tab session storage. If storage is unavailable the guard lasts for this document only. Closing a tab, clearing storage or hiding a wallet does not revoke its cookie. Retry and wait for confirmation. Other tabs may still have access until the server accepts sign-out.
- Run `pnpm --dir platform/site audit` to include build tools in dependency checks. The isolated workspace shares the repository package blocklist. Keep the hook and its locked checksum in sync. Vite builds the assets offline. Use the loopback Studio server for review.
- Public JavaScript, CSS and fonts are precompressed when building. The local server uses Brotli when supported and keeps HTML and API responses uncached. Home and eligibility omit the example modules. Reloading a page can recover a missing module after a rebuild. Run `pnpm --dir platform/site measure:studio` after the build for six fresh 390-pixel Chrome contexts, including transfer size and layout checks. See the [current measurements](../../docs/10X_ECOSYSTEM_TRANSITION.md#performance-and-security-review) and [earlier results](../../docs/10X_HARDENING.md).
- The old platform/site build, qa, storage, operator, lab, edge, poc and historical apps remain independently available for reference. The studio builds only the new entry and returns 404 for their pages and financial APIs. The production billing pause remains mandatory.

## Reproduce local checks

Run `node platform/studio/check.mjs` for the SDK-free local tests. This discovers only studio *.test.mjs files, skips hidden files and node_modules, and runs up to three test files concurrently. For optional offline checks, install the pinned packages below and use the explicit probe mode. The runner does not fetch programs or submit transactions. The optional JavaScript SDKs are lab-only. Keep install scripts and native addons disabled. The [protocol register](../../docs/10X_PROTOCOL_EVIDENCE.md) distinguishes these results from verified network activity.

```powershell
pnpm --dir platform/studio/meteora install --frozen-lockfile --ignore-scripts
pnpm --dir platform/studio/cards/probes install --frozen-lockfile --ignore-scripts
pnpm --dir platform/studio/farcaster install --frozen-lockfile --ignore-scripts
pnpm --dir platform/beacon install --frozen-lockfile --ignore-scripts
node platform/studio/check.mjs probes
```

For signed in-memory program exercises in a prepared local lab, run `node platform/studio/vm-check.mjs --check` to verify the prerequisites, then `node platform/studio/vm-check.mjs --full` for all 31 cases. [Offline VM checks](VM_CHECKS.md) lists the inputs and the shorter command. The checks never install dependencies or load external wallets.

For narrower direct checks, select from the following commands.

```powershell
node --test platform/studio/*.test.mjs platform/studio/access/*.test.mjs platform/studio/cards/cards.test.mjs platform/studio/launch/*.test.mjs
pnpm --dir platform/site test:studio
pnpm --dir platform/beacon install --ignore-scripts --frozen-lockfile
node --test platform/studio/cards/verified-draw.spec.mjs
node platform/studio/cards/occupancy.mjs
```

## Walkthroughs

On [Eligibility](http://127.0.0.1:4198/eligibility), expand the rules to compare founding curation with regular Card priority and sustained-holder scores. A missing rank says nothing about founding eligibility. A failed page request clears the personal rank and leaves the previous public rows available for manual retry. A changed session clears both. The Cards page distinguishes the proposed direct founding purchase from a failed regular sale refund. Final terms require review.

- [Try staking](http://127.0.0.1:4198/stake#stake-practice) uses the shared pool and vesting math. Try an empty pool by clearing the founder checkbox on day zero. Move ahead ten days, claim, stake part or all, advance another day and exit. Rewards stay available after exit. The two-person example resets on reload and has no wallet access. `node --test platform/studio/rewards/practice/session.test.mjs` compares all movements with the offline book.
- [Stake](http://127.0.0.1:4198/stake#example) follows a claimed-token stake through a weekly award, withdrawal, claim and exit. [Cards](http://127.0.0.1:4198/cards#example) shows unpaid units transferring to a buyer. [Earn](http://127.0.0.1:4198/earn#example) switches between a single meme and two overlapping budgets. All amounts are synthetic. `node platform/studio/example.mjs` runs the connected history without a browser.
- [Eligibility with campaign label](http://127.0.0.1:4198/eligibility?source=meteora) shows the optional announcement consent flow with a reserved address. `node platform/studio/announcements/demo.mjs` rehearses confirmation and unsubscribe. The public demo has no email transport. No real addresses or marketing lists should be added.
- [Reward journal](rewards/README.md), [Earn constraints](../../docs/10X_EARN_EVIDENCE.md) and [burn evidence](../../docs/10X_BURN_EVIDENCE.md) explain the assumptions and unresolved proof requirements.

The browser check launches a private Chrome process against an ephemeral server and generated message-only fixture. Set BROWSER_EXE for an alternative local Chromium binary and STUDIO_SCREENSHOTS for an ignored output directory. It exercises 320, 390, 768, 1024 and 1440 pixels. The vault and pool probes have a separate [Meteora guide](../../docs/10X_METEORA_EVIDENCE.md). Never install probe SDKs into the site or load production config. See [the current handover](../../docs/10X_OVERNIGHT_PROGRESS.md) before using any test result as evidence.

## Multi-launch history

`node --test platform/studio/history.test.mjs platform/studio/server.test.mjs` checks the [synthetic archive](history.mjs) and its read-only route. Open the [sample collection](http://127.0.0.1:4198/cards#collection), [retired founding example](http://127.0.0.1:4198/cards?sample=10X#collection) and [token archive](http://127.0.0.1:4198/memes#history) after starting the server. The archive deliberately chooses example Levels to cover edge cases. Eleven successes, a failed month, twelve-hour regular delays, prior partial claims, transfers and one very late mint are replayed as a separate illustration. It is independent of the two-week onboarding example. Each meme's Card reserve reconciles future, paid, unpaid, idle and rounding units independently. The public read includes generated labels only. The archive and its short launch list share one simulation on the first explicit example read. The separate Earn and staking walkthrough runs only on demand. Concurrent reads share the result. If an example fails, restart the local server to retry the simulation. No live holder scans, visitor history or market quotes.

The [paired history](http://127.0.0.1:4198/cards#pair-history) continues the archive in two independent copies of the same book. One 2X primary returns to active status. A second 2X primary remains inactive because two launches have passed. Both cases show the original balance, one day of new accrual, transfer and buyer claims in the two displayed currencies. Existing accrued amounts in other tokens are unchanged by the claims. These are completed fictional cases, with no draw request, transaction preview or payment.
