import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  contactMessage, esc, formatPrice, messengerUrl, publicListings, publicSettings, renderCard, renderProductMain, slugify, makeImgUrl,
} from '../src/shared.js';

const item = (o = {}) => ({
  id: 'a1', slug: '76396-divination', setNumber: '76396', name: 'Divination Class', theme: 'Harry Potter',
  condition: 'New, factory sealed', status: 'available', published: true, archived: false, price: 35,
  quantity: 3, quantityConfirmed: true, images: [], review: ['x'], notes: 'secret note',
  pricing: { sources: [{ value: 1 }] }, ...o,
});

test('esc escapes HTML special characters', () => {
  assert.equal(esc('<img src=x onerror="a">&\''), '&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;');
});

test('slugify makes stable URL slugs', () => {
  assert.equal(slugify('77052', "K.K.'s Concert at the Plaza"), '77052-kks-concert-at-the-plaza');
  assert.equal(slugify('77050', "Nook's Cranny & Rosie's House"), '77050-nooks-cranny-and-rosies-house');
});

test('formatPrice', () => {
  assert.equal(formatPrice(35), '$35');
  assert.equal(formatPrice(12.5), '$12.50');
  assert.equal(formatPrice(null), 'Ask');
});

test('publicListings strips private data and drafts', () => {
  const inv = { items: [item(), item({ id: 'b', published: false }), item({ id: 'c', archived: true })] };
  const pub = publicListings(inv);
  assert.equal(pub.length, 1);
  for (const k of ['pricing', 'review', 'notes', 'published', 'archived', 'quantityConfirmed']) assert.ok(!(k in pub[0]), k);
  assert.equal(pub[0].quantity, 3);
});

test('unconfirmed quantity is hidden from buyers', () => {
  assert.equal(publicListings({ items: [item({ quantityConfirmed: false })] })[0].quantity, null);
});

test('publicSettings sanitises messenger username', () => {
  assert.equal(publicSettings({ settings: { messengerUsername: 'jane.doe"><script>' } }).messengerUsername, 'jane.doescript');
  assert.equal(messengerUrl('jane.doe'), 'https://m.me/jane.doe');
  assert.equal(messengerUrl(''), '');
});

test('contact messages include set name and number; bundles list all sets without implying a discount', () => {
  const one = contactMessage([item()], 'Field Day Park');
  assert.match(one, /76396 Divination Class/);
  assert.match(one, /\$35/);
  const two = contactMessage([item(), item({ setNumber: '75280', name: '501st Legion', price: 30 })], 'Field Day Park');
  assert.match(two, /76396 Divination Class/);
  assert.match(two, /75280 501st Legion/);
  assert.match(two, /add up to \$65/);
  assert.doesNotMatch(two, /discount/i);
});

test('renderCard escapes listing text', () => {
  const html = renderCard(item({ name: '<b>x</b>' }), { base: '/', imgUrl: makeImgUrl('/') });
  assert.ok(!html.includes('<b>x</b>'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
});

test('committed public data contains no private fields', () => {
  const listings = JSON.parse(readFileSync(new URL('../content/listings.json', import.meta.url)));
  const text = JSON.stringify(listings);
  for (const k of ['"pricing"', '"review"', '"notes"', '"rationale"', '"sources"']) assert.ok(!text.includes(k), k);
  for (const l of listings) assert.ok(l.images.length > 0, `${l.setNumber} has images`);
});

test('open/used sets get a text badge on cards, product pages and messages', () => {
  const ctx = { base: '/', imgUrl: makeImgUrl('/') };
  const used = item({ condition: 'Open / Used' });
  assert.match(renderCard(used, ctx), /card-cond"><span class="badge badge-cond">Open \/ Used</);
  assert.match(renderProductMain(used, { pickup: {} }, ctx), /price-row">.*badge-cond">Open \/ Used</);
  assert.match(contactMessage([used, item({ id: 'b' })]), /\(\$35, open\/used\)/);
  for (const condition of ['New, factory sealed', 'New in box']) {
    assert.doesNotMatch(renderCard(item({ condition }), ctx), /badge-cond/);
  }
});

test('reference images carry the caption and credit, and unsafe credit links are dropped', () => {
  const ctx = { base: '/', imgUrl: makeImgUrl('/') };
  const im = { path: 'p', kind: 'reference', caption: '', alt: '', widths: [480], formats: ['jpg'], credit: 'By A, CC BY', creditUrl: 'javascript:x' };
  const [pub] = publicListings({ items: [item({ images: [im] })] });
  assert.equal(pub.images[0].creditUrl, '');
  assert.match(renderProductMain(pub, { pickup: {} }, ctx), /Reference image — actual item is used\/open\.<\/strong> <small class="credit">By A, CC BY/);
});
