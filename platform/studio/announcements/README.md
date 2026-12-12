# Launch announcement consent rehearsal

Local simulation only. The service accepts three exact demonstration aliases, `demo@example.com`, `demo@example.org` and `demo@example.net`. Use a fixed choice in the UI. No personal addresses, real subscriptions, wallet links, sending, provider calls, commercial tracking or database migration. Restarting the process discards all preview state, including suppression. Never use this file as a production mailing list.

## Run the complete example

From the repository root, these commands need only Node and the local checkout.

```powershell
node platform/studio/announcements/demo.mjs
node --test platform/studio/announcements/*.test.mjs
```

The demo creates a temporary loopback server and in-memory quota database. It submits the example consent below, consumes both opaque tokens from its own private inbox, confirms, unsubscribes and tries a second signup. It then closes the listener and database. The expected result contains no addresses or tokens.

```json
{"states":["pending","confirmed","suppressed","suppressed"],"simulation":true,"externalDelivery":false}
```

## Local API

Use same-origin POST with application/json on `/api/studio/announcements/signup`. The optional source label accepts `studio`, `meteora`, `nft-collectors`, `long-term-holders`, `fomo` or `warplets`. A label conveys no partner status. Require the visitor to actively opt into the announcement simulation.

```json
{"email":"demo@example.com","consent":true,"terms":"studio-launch-v1","source":"studio"}
```

A valid request always returns HTTP 202 and the same public receipt, including duplicates, confirmed aliases and suppressed aliases. Use the sibling `/confirm` or `/unsubscribe` route with just the corresponding opaque `token` field in the JSON body. Confirmation expires at 15 minutes. A single unsubscribe suppresses future signups even before confirmation. Expired, consumed and unknown well-formed tokens get the same public receipt. Signup and unsubscribe have independent request quotas.

Reissuing an expired confirmation rotates the confirmation token. The original unsubscribe remains effective for the same alias even after the replacement is confirmed. This capability is scoped to one in-memory rehearsal. A restart discards it along with every other local record.

The in-process harness alone uses `takePreview(email)` once and `inspectPreview(email)` for assertions. Never expose these functions, put tokens into URLs or log messages. The studio's web preview demonstrates signup only. The CLI demonstrates the remaining inbox steps. Before real delivery, separately review privacy, unsubscribe, consent, suppression durability, anti-abuse controls, storage, delivery cost and provider authorization.
