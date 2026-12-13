# Public documentation release rules

Read the root instructions and current canonical decisions. Maintain parity across specifications, configuration, app behaviour, tests, copy and guides for each material change. Record launch-specific rules in a new archive entry when applicable. Preserve original historical records. Do not infer launch approval from a preview, fixture, documentation page or passing build.

- Only reviewed public prose belongs in `content/`. Register every page in `scripts/catalog.mjs`. Keep existing URLs stable. Label preview, planned and live behaviour accurately. Never publish planning files, unreleased proposals, security internals, keys, personal information or unverifiable deployments, contracts, partners, rankings, returns, support contacts, legal terms or privacy policies.
- Use explicit shared rule versions. A future release or Earn week must identify its frozen parameters, scope and exceptions, including the actual schedule and eligibility cutoffs. Never repoint an old release to new defaults or replace an existing digest to accommodate changed rules. Add corrections separately.
- Use `pnpm test` and `pnpm build`. Review generated Markdown, search, app links, mobile layout and both themes. Keep the publication allowlist narrow. Investigate any flagged content. The automated checks assist editorial and security review.
- No automatic publishing. Do not deploy, alter DNS, add bindings or enable ingestion. Recheck account-wide billing limits, security, legal and owner approvals before any public release.
