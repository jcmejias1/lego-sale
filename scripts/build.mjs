// Static site generator: content/*.json -> dist/ (GitHub Pages).
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  esc,
  formatPrice,
  isUsed,
  makeImgUrl,
  picture,
  productUrl,
  renderCard,
  renderPickup,
  renderProductMain,
} from '../src/shared.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, process.env.OUT_DIR || 'dist');
const config = JSON.parse(await readFile(join(root, 'site.config.json'), 'utf8'));
const siteUrl = (process.env.SITE_URL || config.siteUrl).replace(/\/$/, '');
const base = process.env.BASE_PATH || config.basePath;
const listings = JSON.parse(await readFile(join(root, 'content/listings.json'), 'utf8'));
const settings = JSON.parse(await readFile(join(root, 'content/settings.json'), 'utf8'));
const imgUrl = makeImgUrl(base);
const abs = (p) => `${siteUrl}/${p.replace(/^\//, '')}`;
const version = Date.now().toString(36);

const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

function shell({ title, description, path, ogImage, body, jsonLd, bodyClass = '' }) {
  const url = `${new URL(siteUrl).origin}${path}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="${jsonLd ? 'product' : 'website'}">
<meta property="og:site_name" content="${esc(settings.siteTitle)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
${ogImage ? `<meta property="og:image" content="${esc(abs(ogImage))}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(title)}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#c8102e">
<link rel="icon" href="${base}assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${base}assets/styles.css?v=${version}">
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
<script type="module" src="${base}assets/app.js?v=${version}"></script>
</head>
<body class="${bodyClass}" data-base="${esc(base)}">
<a class="skip" href="#main">Skip to content</a>
<header class="topbar">
  <a class="brand" href="${base}"><span class="brand-mark" aria-hidden="true"></span>${esc(settings.siteTitle)}</a>
  <nav aria-label="Main"><a href="${base}#sets">Sets</a><a href="${base}#pickup">Pickup</a>
  <button type="button" class="bundle-open" data-bundle-open aria-haspopup="dialog">Bundle <span class="bundle-count" aria-live="polite">0</span></button></nav>
</header>
<main id="main">${body}</main>
<footer class="footer">
  <p>${esc(settings.siteTitle)} · Personal collection · Local pickup only, no shipping or online payments.</p>
  <p class="muted small">LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize or endorse this site. Prices are the seller's asking prices.</p>
</footer>
<dialog class="sheet" id="bundle-sheet" aria-labelledby="bundle-title">
  <div class="sheet-inner">
    <header class="sheet-head"><h2 id="bundle-title">Your bundle request</h2><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></header>
    <ul class="bundle-list"></ul>
    <p class="bundle-total"></p>
    <p class="muted small">Bundles aren't automatically discounted. Send the list and we can work out a price together.</p>
    <div class="sheet-actions"><button type="button" class="btn btn-primary" data-contact-bundle>Message about these sets</button><button type="button" class="btn btn-link" data-clear-bundle>Clear bundle</button></div>
  </div>
</dialog>
<dialog class="sheet" id="contact-sheet" aria-labelledby="contact-title">
  <div class="sheet-inner">
    <header class="sheet-head"><h2 id="contact-title">Message the seller</h2><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></header>
    <label class="lbl" for="contact-msg">Your message (edit it if you like)</label>
    <textarea id="contact-msg" rows="7"></textarea>
    <div class="sheet-actions">
      <a class="btn btn-primary" id="contact-go" target="_blank" rel="noopener" hidden>Copy &amp; open Messenger</a>
      <button type="button" class="btn btn-ghost" id="contact-copy">Copy message</button>
    </div>
    <p class="muted small" id="contact-help"></p>
    <p class="toast" role="status" aria-live="polite"></p>
  </div>
</dialog>
<script type="application/json" id="site-data">${JSON.stringify({
    settings,
    items: listings.map((l) => ({ id: l.id, setNumber: l.setNumber, name: l.name, price: l.price, condition: l.condition, status: l.status, slug: l.slug })),
  }).replace(/</g, '\\u003c')}</script>
</body>
</html>
`;
}

function themeOptions(items) {
  return [...new Set(items.map((i) => i.theme))].sort((a, b) => a.localeCompare(b));
}

function homePage() {
  const visible = listings;
  const available = visible.filter((i) => i.status === 'available');
  const featured = available.filter((i) => i.featured).slice(0, 3);
  const themes = themeOptions(visible);
  const conditions = [...new Set(visible.map((i) => i.condition))].sort();
  const prices = visible.map((i) => Number(i.price)).filter((n) => !Number.isNaN(n) && n > 0);
  const maxPrice = prices.length ? Math.max(...prices) : 0;
  const sorted = [...visible].sort((a, b) => (b.featured - a.featured) || (Number(b.price) || 0) - (Number(a.price) || 0));
  const heroImgs = featured
    .map((it, i) => `<a class="hero-tile hero-tile-${i}" href="${esc(productUrl(base, it))}" aria-label="${esc(it.name)}, ${esc(formatPrice(it.price))}">${picture(it.images[0], imgUrl, { sizes: '(min-width: 900px) 22vw, 40vw', eager: i === 0 })}<span class="hero-price">${esc(formatPrice(it.price))}</span></a>`)
    .join('');
  const body = `
<section class="hero">
  <div class="hero-copy">
    <p class="eyebrow">Lake Wylie, SC · Local pickup</p>
    <h1>LEGO sets, ready for a new shelf.</h1>
    <p class="lead">${esc(settings.tagline)}</p>
    <div class="hero-stats"><span><strong>${available.length}</strong> sets available</span><span><strong>${themes.length}</strong> themes</span><span>Pickup at <strong>${esc(settings.pickup?.name || '')}</strong></span></div>
    <div class="hero-cta"><a class="btn btn-primary" href="#sets">Browse the sets</a><a class="btn btn-ghost" href="#pickup">How pickup works</a></div>
  </div>
  <div class="hero-art" aria-label="Featured sets">${heroImgs}</div>
</section>
<section id="sets" class="sets" aria-labelledby="sets-h">
  <div class="sets-head"><h2 id="sets-h">All sets</h2><p class="result-count" aria-live="polite"></p></div>
  <form class="filters" role="search" aria-label="Filter sets">
    <div class="f-search"><label for="q" class="sr-only">Search by name or set number</label><input id="q" name="q" type="search" placeholder="Search name or set number…" autocomplete="off"></div>
    <div class="f-row">
      <label>Theme<select name="theme"><option value="">All themes</option>${themes.map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>
      <label>Condition<select name="condition"><option value="">Any</option>${conditions.map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label>Availability<select name="status"><option value="open">Available &amp; reserved</option><option value="available">Available only</option><option value="reserved">Reserved</option><option value="sold">Sold</option><option value="all">Everything</option></select></label>
      <label>Max price<select name="max"><option value="">Any price</option>${[15, 25, 50, 100, 150].filter((p) => p < maxPrice).map((p) => `<option value="${p}">Up to $${p}</option>`).join('')}</select></label>
      <label>Sort<select name="sort"><option value="featured">Featured</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option><option value="name">Name</option><option value="set">Set number</option></select></label>
    </div>
  </form>
  <ul class="grid" id="grid">${sorted.map((it) => renderCard(it, { base, imgUrl })).join('\n')}</ul>
  <p class="empty" hidden>No sets match. Try clearing a filter.</p>
</section>
<section id="pickup" class="pickup-section">${renderPickup(settings)}
  <div class="howto"><h2>How it works</h2><ol>
    <li><strong>Pick your sets.</strong> Tap “Message” on a set, or add several to a bundle.</li>
    <li><strong>Send the message.</strong> It already lists the set names and numbers.</li>
    <li><strong>Meet at the park.</strong> We'll agree on a time for pickup at ${esc(settings.pickup?.name || 'the park')}.</li>
  </ol></div>
</section>`;
  return shell({
    title: `${settings.siteTitle}: new and used sets, local pickup`,
    description: `${available.length} new and used LEGO sets (Star Wars, Harry Potter, NINJAGO, Animal Crossing and more) with clear asking prices. Pickup in the Lake Wylie / Clover, SC area.`,
    path: base,
    ogImage: 'img/og-home.jpg',
    body,
    bodyClass: 'home',
  });
}

function productPage(it) {
  const desc = `${formatPrice(it.price)} · ${it.condition} · ${it.theme} ${it.setNumber}. ${it.description}`.slice(0, 280);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: `${it.brand || 'LEGO'} ${it.setNumber} ${it.name}`,
    sku: it.setNumber,
    brand: { '@type': 'Brand', name: it.brand || 'LEGO' },
    description: it.description,
    image: it.images.map((im) => abs(`${im.path}-${im.widths[im.widths.length - 1]}.jpg`)),
    offers: it.price == null ? undefined : {
      '@type': 'Offer',
      price: String(it.price),
      priceCurrency: 'USD',
      itemCondition: `https://schema.org/${isUsed(it.condition) ? 'Used' : 'New'}Condition`,
      availability: it.status === 'sold' ? 'https://schema.org/SoldOut' : it.status === 'reserved' ? 'https://schema.org/LimitedAvailability' : 'https://schema.org/InStock',
      url: `${new URL(siteUrl).origin}${productUrl(base, it)}`,
    },
  };
  const related = listings.filter((o) => o.id !== it.id && o.theme === it.theme && o.status !== 'sold').slice(0, 4);
  const body = `<nav class="crumbs" aria-label="Breadcrumb"><a href="${base}#sets">← All sets</a></nav>
${renderProductMain(it, settings, { base, imgUrl })}
${related.length ? `<section class="related" aria-labelledby="rel-h"><h2 id="rel-h">More ${esc(it.theme)}</h2><ul class="grid grid-small">${related.map((r) => renderCard(r, { base, imgUrl })).join('')}</ul></section>` : ''}`;
  return shell({
    title: `${it.name} (${it.setNumber})${isUsed(it.condition) ? ', open/used' : ''} – ${formatPrice(it.price)} | ${settings.siteTitle}`,
    description: desc,
    path: productUrl(base, it),
    ogImage: it.ogImage,
    body,
    jsonLd,
    bodyClass: 'product-page',
  });
}

await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'assets'), { recursive: true });
await writeFile(join(out, 'index.html'), homePage());
for (const it of listings) {
  const dir = join(out, 'sets', it.slug);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.html'), productPage(it));
}
await writeFile(
  join(out, '404.html'),
  shell({ title: `Not found | ${settings.siteTitle}`, description: 'Page not found', path: `${base}404.html`, ogImage: 'img/og-home.jpg', body: `<section class="notfound"><h1>That page isn't here</h1><p>The set may have been removed.</p><p><a class="btn btn-primary" href="${base}">See all sets</a></p></section>` }),
);
await writeFile(join(out, 'robots.txt'), `User-agent: *\nDisallow: ${base}admin/\nSitemap: ${siteUrl}/sitemap.xml\n`);
await writeFile(
  join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>${siteUrl}/</loc></url>\n${listings.map((it) => `<url><loc>${new URL(siteUrl).origin}${productUrl(base, it)}</loc></url>`).join('\n')}\n</urlset>\n`,
);
await writeFile(join(out, '.nojekyll'), '');
for (const f of ['styles.css', 'app.js', 'shared.js', 'favicon.svg']) await cp(join(root, 'src', f), join(out, 'assets', f));
await cp(join(root, 'src/admin'), join(out, 'admin'), { recursive: true });
await cp(join(root, 'src/shared.js'), join(out, 'admin/shared.js'));
await cp(join(root, 'site.config.json'), join(out, 'admin/site.config.json'));
await cp(join(root, 'content/img'), join(out, 'img'), { recursive: true });
await mkdir(join(out, 'data'), { recursive: true });
await writeFile(join(out, 'data/listings.json'), JSON.stringify(listings));
console.log(`Built ${listings.length} listings into ${out}`);
