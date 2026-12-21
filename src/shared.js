// Shared by the Node build (scripts/build.mjs) and the browser (admin preview,
// storefront). No dependencies. Everything rendered here must go through esc().

export const STATUSES = ['available', 'reserved', 'sold'];
export const STATUS_LABEL = { available: 'Available', reserved: 'Reserved', sold: 'Sold' };

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function slugify(setNumber, name) {
  const s = String(name || '')
    .toLowerCase()
    .replace(/['.]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${String(setNumber || '').toLowerCase().replace(/[^a-z0-9-]/g, '')}-${s}`.replace(/^-/, '');
}

export function formatPrice(price) {
  if (price === null || price === undefined || price === '' || Number.isNaN(Number(price))) return 'Ask';
  const n = Number(price);
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

/** Strip private fields (pricing research, notes, review flags, drafts). */
export function publicListings(inventory) {
  return (inventory.items || [])
    .filter((it) => it.published && !it.archived)
    .map((it) => ({
      id: it.id,
      slug: it.slug,
      setNumber: it.setNumber,
      name: it.name,
      brand: it.brand || 'LEGO',
      theme: it.theme,
      year: it.year ?? null,
      pieces: it.pieces ?? null,
      ages: it.ages ?? null,
      tags: it.tags || [],
      condition: it.condition,
      status: STATUSES.includes(it.status) ? it.status : 'available',
      featured: !!it.featured,
      price: it.price ?? null,
      quantity: it.quantityConfirmed ? it.quantity ?? null : null,
      description: it.description || '',
      highlights: it.highlights || [],
      images: (it.images || []).map((im) => ({
        path: im.path,
        kind: im.kind,
        caption: im.caption || '',
        alt: im.alt || '',
        credit: im.credit || '',
        creditUrl: /^https:\/\//.test(im.creditUrl || '') ? im.creditUrl : '',
        widths: im.widths,
        formats: im.formats,
        w: im.w,
        h: im.h,
      })),
      ogImage: it.ogImage || null,
      updatedAt: it.updatedAt || null,
    }));
}

export function publicSettings(inventory) {
  const s = inventory.settings || {};
  return {
    siteTitle: s.siteTitle || 'LEGO Sale',
    tagline: s.tagline || '',
    messengerUsername: (s.messengerUsername || '').replace(/[^A-Za-z0-9.]/g, ''),
    pickup: s.pickup || {},
    paymentNote: s.paymentNote || '',
  };
}

export function itemLabel(it) {
  return `${it.setNumber} ${it.name}`;
}

export function contactMessage(items, pickupName) {
  const where = pickupName ? ` for pickup at ${pickupName}` : '';
  if (items.length === 1) {
    const it = items[0];
    return `Hi! Is LEGO ${itemLabel(it)} (${formatPrice(it.price)}, ${it.condition || 'sealed'}) still available${where}?`;
  }
  const lines = items.map((it) => `• ${itemLabel(it)} (${formatPrice(it.price)}${isUsed(it.condition) ? ', open/used' : ''})`);
  const total = items.reduce((sum, it) => sum + (Number(it.price) || 0), 0);
  return [
    `Hi! I'm interested in a bundle of ${items.length} sets from your LEGO sale:`,
    ...lines,
    `Asking prices add up to ${formatPrice(total)}. Are these available${where}? Open to talking about a bundle price.`,
  ].join('\n');
}

export function messengerUrl(username) {
  return username ? `https://m.me/${encodeURIComponent(username)}` : '';
}

/** Default image URL resolver: site-relative path under base. */
export function makeImgUrl(base) {
  return (path, width, fmt) => `${base}${path}-${width}.${fmt}`;
}

export function picture(im, imgUrl, { sizes = '100vw', eager = false, cls = '' } = {}) {
  if (!im) return '<div class="noimg" aria-hidden="true"></div>';
  const widths = im.widths && im.widths.length ? im.widths : [960];
  const formats = im.formats && im.formats.length ? im.formats : ['jpg'];
  const set = (fmt) => widths.map((w) => `${imgUrl(im.path, w, fmt)} ${w}w`).join(', ');
  const mid = widths.includes(960) ? 960 : widths[widths.length - 1];
  const webp = formats.includes('webp') ? `<source type="image/webp" srcset="${esc(set('webp'))}" sizes="${esc(sizes)}">` : '';
  const fb = formats.includes('jpg') ? 'jpg' : formats[0];
  return `<picture class="${esc(cls)}">${webp}<img src="${esc(imgUrl(im.path, mid, fb))}" srcset="${esc(set(fb))}" sizes="${esc(sizes)}" width="${esc(im.w || '')}" height="${esc(im.h || '')}" alt="${esc(im.alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></picture>`;
}

export function statusBadge(status) {
  const s = STATUSES.includes(status) ? status : 'available';
  return `<span class="badge badge-${s}">${esc(STATUS_LABEL[s])}</span>`;
}

export const REFERENCE_CAPTION = 'Reference image — actual item is used/open.';

export const isUsed = (condition) => /used|open/i.test(condition || '');

/** Text badge for anything opened or used. Shown on cards, product pages and bundles. */
export function conditionBadge(condition) {
  return isUsed(condition) ? '<span class="badge badge-cond">Open / Used</span>' : '';
}

export function productUrl(base, it) {
  return `${base}sets/${it.slug}/`;
}

const each = (it) => (it.quantity > 1 ? ' <small class="each">each</small>' : '');

export function renderCard(it, { base, imgUrl }) {
  const cover = (it.images || [])[0];
  const qty = it.quantity && it.quantity > 1 ? `<span class="qty">${esc(it.quantity)} available</span>` : '';
  const meta = [it.theme, it.pieces ? `${Number(it.pieces).toLocaleString('en-US')} pcs` : null].filter(Boolean).join(' · ');
  return `<li class="card" data-id="${esc(it.id)}" data-name="${esc([it.name, ...(it.tags || [])].join(' ').toLowerCase())}" data-set="${esc(String(it.setNumber).toLowerCase())}" data-theme="${esc(it.theme)}" data-status="${esc(it.status)}" data-condition="${esc(it.condition)}" data-price="${esc(it.price ?? '')}" data-featured="${it.featured ? 1 : 0}">
  <a class="card-link" href="${esc(productUrl(base, it))}">
    <div class="card-img">${picture(cover, imgUrl, { sizes: '(min-width: 1100px) 260px, (min-width: 700px) 33vw, 50vw' })}${it.status !== 'available' ? statusBadge(it.status) : ''}</div>
    ${isUsed(it.condition) ? `<p class="card-cond">${conditionBadge(it.condition)}</p>` : ''}
    <div class="card-body">
      <p class="card-set">${esc(it.setNumber)}</p>
      <h3 class="card-title">${esc(it.name)}</h3>
      <p class="card-meta">${esc(meta)}</p>
    </div>
  </a>
  <div class="card-foot">
    <span class="price">${esc(formatPrice(it.price))}${each(it)}</span>${qty}
    ${it.status === 'sold' ? '' : `<button type="button" class="btn-bundle" data-bundle="${esc(it.id)}" aria-pressed="false"><span class="when-off">+ Bundle</span><span class="when-on">✓ In bundle</span></button>`}
  </div>
</li>`;
}

export function renderPickup(settings, { compact = false } = {}) {
  const p = settings.pickup || {};
  return `<div class="pickup${compact ? ' pickup-compact' : ''}">
  <h2 class="pickup-h">Local pickup</h2>
  <p><strong>${esc(p.name || '')}</strong><br>${esc(p.address || '')}<br><span class="muted">${esc(p.area || '')}</span></p>
  <p>${esc(p.note || '')} ${esc(settings.paymentNote || '')}</p>
  ${p.mapsUrl ? `<a class="btn btn-ghost" href="${esc(p.mapsUrl)}" target="_blank" rel="noopener">Get directions ↗</a>` : ''}
</div>`;
}

export function renderProductMain(it, settings, { base, imgUrl }) {
  const imgs = it.images || [];
  const main = imgs[0];
  const facts = [
    ['Set number', it.setNumber],
    ['Theme', it.theme],
    it.brand && it.brand !== 'LEGO' ? ['Brand', it.brand] : null,
    ['Condition', it.condition],
    it.pieces ? ['Pieces', Number(it.pieces).toLocaleString('en-US')] : null,
    it.ages ? ['Ages', it.ages] : null,
    it.year ? ['Released', it.year] : null,
    it.quantity ? ['Quantity', `${it.quantity} available`] : null,
  ].filter(Boolean);
  const thumbs = imgs
    .map(
      (im, i) => `<li><button type="button" class="thumb${i === 0 ? ' is-active' : ''}" data-index="${i}" aria-label="Show photo ${i + 1}: ${esc(im.caption)}" aria-current="${i === 0}">${picture(im, imgUrl, { sizes: '96px' })}</button></li>`,
    )
    .join('');
  const slides = imgs
    .map(
      (im, i) => `<figure class="slide${i === 0 ? ' is-active' : ''}" data-index="${i}" ${i === 0 ? '' : 'hidden'}>
      <a href="${esc(imgUrl(im.path, im.widths[im.widths.length - 1], im.formats.includes('jpg') ? 'jpg' : im.formats[0]))}" class="zoom" aria-label="Open full-size image">${picture(im, imgUrl, { sizes: '(min-width: 900px) 55vw, 100vw', eager: i === 0 })}</a>
      <figcaption>${im.kind === 'reference' ? '' : `<span class="kind kind-${esc(im.kind)}">${im.kind === 'official' ? 'Official image' : 'Actual item'}</span> `}${im.kind === 'reference' ? `<strong>${esc(im.caption || REFERENCE_CAPTION)}</strong>` : esc(im.caption)}${im.credit ? ` <small class="credit">${im.creditUrl ? `<a href="${esc(im.creditUrl)}" target="_blank" rel="noopener">${esc(im.credit)}</a>` : esc(im.credit)}</small>` : ''}</figcaption>
    </figure>`,
    )
    .join('');
  return `<article class="product" data-id="${esc(it.id)}">
  <div class="gallery" aria-label="Photos">
    <div class="stage">${main ? slides : '<div class="noimg"></div>'}</div>
    ${imgs.length > 1 ? `<ul class="thumbs">${thumbs}</ul>` : ''}
  </div>
  <div class="info">
    <p class="eyebrow">${esc(it.theme)} · ${esc(it.setNumber)}</p>
    <h1>${esc(it.name)}</h1>
    <div class="price-row"><span class="price price-lg">${esc(formatPrice(it.price))}${each(it)}</span>${statusBadge(it.status)}${conditionBadge(it.condition)}</div>
    <p class="cond${isUsed(it.condition) ? ' cond-used' : ''}">${esc(it.condition)}</p>
    <p class="desc">${esc(it.description)}</p>
    ${it.highlights && it.highlights.length ? `<ul class="highlights">${it.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
    <div class="actions">
      ${it.status === 'sold' ? '<p class="soldnote">This set has sold. Browse the other available sets.</p>' : `<button type="button" class="btn btn-primary" data-contact="${esc(it.id)}">Message about this set</button>
      <button type="button" class="btn btn-ghost btn-bundle" data-bundle="${esc(it.id)}" aria-pressed="false"><span class="when-off">+ Add to bundle</span><span class="when-on">✓ In bundle</span></button>`}
      <button type="button" class="btn btn-link" data-share>Share</button>
    </div>
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    ${renderPickup(settings, { compact: true })}
  </div>
</article>`;
}
