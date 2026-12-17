# Multi-asset navigation

## Routes

| Destination | URL | Scope |
| --- | --- | --- |
| Overview | `/` | Existing account-wide live dashboard |
| Crypto | `/markets/?market=crypto` | Bybit catalogue class `CRYPTO` |
| Stocks | `/markets/?market=stocks` | Bybit catalogue class `EQUITIES` |

`market-context.js` owns visibility, routes and class mappings. ETFs, Forex and
Commodities are disabled there. Disabled or unknown market URLs show an
unavailable state without requesting market data. The desktop radio shell
preserves query strings and history. Narrow screens use the same URLs directly.
Existing News, Asset Explorer, Asset Analysis, Market Conditions and Economic
Calendar routes remain accessible through footer links.

The shared market view filters the verified Bybit catalogue by class. Positions
and 24-hour closed results require matching exchange and instrument identity.
Unknown identities prevent a complete performance total. The explorer accepts
`?class=EQUITIES` and other existing catalogue class values. News is loaded for
the selected verified asset using the existing saved-theme reader.

## API and authorization limitations

- The public live endpoint suppresses private wallet balances and equity.
  Overview cannot display those values until an authorized account feed exists.
- Stocks currently means Bybit `EQUITIES` linear perpetual instruments.
  It does not establish cash-equity holdings or execution eligibility.
- The catalogue does not establish account eligibility, research coverage or
  permission to trade. Market-wide research and SOL totals remain unavailable
  without verified class-scoped evidence. Asset Analysis remains available.
- The public frontend has no verified administrator session integration.
  The footer Admin link stays hidden unless the existing authentication host
  supplies `window.RRRAdminSession.getVerifiedSession()` returning
  `{ authenticated: true, isAdministrator: true }`. Dispatch
  `rrr-admin-session-changed` when the session changes. The admin service must
  continue enforcing authorization independently. Do not use local storage
  flags or client-side role lists as authorization.
- Catalogue observations may be partial or stale. Unclassified positions,
  expired inventories and incomplete history are shown as unavailable or partial.
  No account-wide totals are relabelled as market totals.

## Manual acceptance

- Check Overview, Crypto and Stocks at desktop and mobile widths.
- Refresh each URL and use browser Back and Forward.
- Open existing News and Asset Explorer links, including the Stocks filter.
- Check stale and unavailable observations and switch the selected news asset.
- Verify the Admin link with the authenticated administrator integration once
  available, and confirm it disappears on logout.
- Check radio continuity on desktop and existing position and research panels.

Phase 2 can build on the shared route and class configuration. Private account
metrics, verified admin session integration and class-scoped research still
require the corresponding authenticated or scoped API contracts.

## F1/F2 navigation update — 17 December 2026

The homepage remains the Crypto dashboard. The four primary links open Crypto,
Equities, Commodities and FX. The shared market view supports category URLs
through `market` and `section` parameters. Legacy market aliases remain accepted.
The shared catalogue explorer and saved asset news are available in dashboards.
The footer links to the existing Admin service, which retains responsibility for
authentication and authorisation.

The catalogue identifies Bybit linear perpetuals, not cash holdings. FX tier
classification is unavailable in the current catalogue, so Majors, Minors and
Exotics show Coming Soon. Market-scoped research and economic event feeds need
verified scope before richer content can be displayed. Account-wide figures
remain labelled on the homepage. Trading enablement is unchanged.

Frontend publication uses the repository’s existing GitHub Pages workflow. Verify
the published routes after the authorised frontend release. No deployment is
performed by this change.
