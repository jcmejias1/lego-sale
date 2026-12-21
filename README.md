# Lake Wylie LEGO Sale

A mobile-friendly storefront for a personal collection of new and used LEGO sets, with local pickup.
It's a static site on **GitHub Pages**, with an admin UI backed by GitHub itself.

- **Storefront:** `/` (search, filters, bundles, Messenger contact) and `/sets/<slug>/`, one permanent page per set with share previews.
- **Admin:** `/admin/`. Sign in with a fine-grained GitHub token. Every write goes through the GitHub API,
  so GitHub enforces authorization server-side: only accounts with write access to this repo *and* the private
  inventory repo can change listings or upload/delete photos. There is no public registration.

## How data flows

```
lego-sale-private (PRIVATE)            lego-sale (PUBLIC, this repo)
  data/inventory.json  ──admin Save──▶   content/listings.json   (public fields only)
  (drafts, pricing research,             content/settings.json
   review notes, private notes)          content/img/…           (web photos, EXIF stripped)
                                           │ push to main
                                           ▼
                                  GitHub Actions: test → build → Pages
```

Pricing research, drafts and notes never leave the private repo. `src/shared.js#publicListings`
decides what is public, and `tests/` asserts the committed public data has no private fields.

## Develop

```sh
npm test            # unit tests (Node ≥ 20)
npm run build       # content/ → dist/
npm run serve       # http://127.0.0.1:8080/lego-sale/
npm run derive      # regenerate content/*.json from ../lego-sale-private (local only)
```

No secrets are needed to build. `.env.example` lists optional local settings; never commit `.env`.

## Free-tier limits that matter (from docs.github.com, checked 2026-12-08)

- **Pages:** published site ≤ 1 GB (this one is about 80 MB); source repo recommended ≤ 1 GB; *soft* bandwidth limit of 100 GB/month;
  deployments time out after 10 minutes. The 10-builds-per-hour soft limit doesn't apply to custom Actions workflows like this one.
- **Actions:** standard GitHub-hosted runners are free for public repositories.
- **Acceptable use:** Pages isn't meant to host an online business or e-commerce site. This is a personal one-off sale
  of a private collection with no checkout or payments. If it ever grows into a business, move to a commercial-friendly host.
- Individual files must stay < 100 MB (photos here are < 1 MB each).

## Condition labels and reference images

- Conditions: `New, factory sealed`, `New in box` (seals not confirmed) and `Open / Used`. Anything matching "open" or "used" gets the text badge on cards, product pages and bundles.
- An image with kind `reference` is a licensed stand-in, never the actual item. It carries a fixed caption plus `credit` and `creditUrl`. Current ones are LDraw.org Official Model Repository renders (CC BY 2.0).
