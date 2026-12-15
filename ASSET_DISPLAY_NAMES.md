# Asset display names

Use `AssetDisplayName.resolve(identity)` for public asset headings. Supply the exact exchange, instrument type, instrument ID and, when known, asset class. The returned label is for display only. Render names in uppercase and retain the exact trading instrument separately. Never use a display label for orders, navigation identity or reconciliation.

The shared resolver prefers a distinct name supplied by the validated V4.2 catalogue. It then uses the generated CoinGecko cache, matched to the exact Bybit USDT perpetual, base and compatible asset class. CoinGecko's Bybit derivatives association supplies the asset ID. Coin names come from its coins list. Single-word RWA IDs provide source labels for instruments such as gold and silver. Multiword IDs are not expanded into presumed names. Unknown identities, conflicting classes and unavailable names fall back to the base ticker.

The browser shares the catalogue request and name cache. It refreshes bulk provider metadata when the catalogue contains new contracts or the generated cache is old, with a daily successful cache and bounded retry after failure. Updates notify existing views. No per-card metadata requests are made.

Generate the public cache with `node tools/build-display-names.cjs`. Review the generated changes and update the cache version in `asset-display-name.js` when publishing. Test with `node --test asset-display-name.test.cjs`. Audit a catalogue export with `node tools/audit-display-names.cjs <catalogue.json>`.

## Coverage on 15 December 2026

The read-only Bybit catalogue observed at 12:43 Brisbane contained 842 instruments. The resolver returned 485 distinct names and 357 base-ticker fallbacks. This conservative count treats names equal to the base ticker as unresolved. The complete fallback list is in [the coverage report](data/asset-display-name-coverage.md).

CoinGecko reported LIT as Lighter, WAL as Walrus and CLANKER as tokenbot under asset ID `tokenbot-2`. Its description still refers to Clanker. The displayed name follows the provider's current name. XAU and XAG resolve to Gold and Silver from the RWA IDs. Additional full names require a verified source association.
