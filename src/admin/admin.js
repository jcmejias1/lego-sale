import { GitHub, GitHubError } from './github.js';
import { decode, ogImage, render, variants } from './images.js';
import {
  REFERENCE_CAPTION, STATUSES, esc, formatPrice, publicListings, publicSettings, renderProductMain, slugify,
} from './shared.js';

const TOKEN_KEY = 'lego-admin-token';
const CONDITIONS = ['New, factory sealed', 'New in box', 'Open / Used'];
const app = document.getElementById('app');
const modal = document.getElementById('modal');
const modalBody = document.getElementById('modal-body');
let cfg;
try {
  cfg = await fetch('site.config.json', { cache: 'no-store' }).then((r) => r.json());
} catch (e) {
  app.innerHTML = `<p class="error">The admin couldn't start: ${esc(e.message)}. Try reloading the page.</p>`;
  throw e;
}
const RAW = cfg.rawBase || `https://raw.githubusercontent.com/${cfg.owner}/${cfg.publicRepo}/${cfg.branch}/content/`;

const S = {
  gh: null, user: null, inv: null, invSha: null, savedJson: '',
  pending: new Map(), // path -> Blob (new image files)
  deletes: new Set(), // public-repo paths to delete
  urls: new Map(), // path-with-suffix -> object URL for pending blobs
  selected: new Set(), listFilter: { q: '', show: 'active' }, busy: false,
};

const uid = (n = 10) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => (b % 36).toString(36)).join('');
const today = () => new Date().toISOString().slice(0, 10);
const byId = (id) => S.inv.items.find((i) => i.id === id);
const imgUrl = (path, w, fmt) => S.urls.get(`${path}-${w}.${fmt}`) || `${RAW}${path}-${w}.${fmt}`;
const thumbSrc = (im) => (im ? imgUrl(im.path, im.widths[0], im.formats.includes('jpg') ? 'jpg' : im.formats[0]) : '');
const filesOf = (im) => im.widths.flatMap((w) => im.formats.map((f) => `content/${im.path}-${w}.${f}`));
const isDirty = () => S.pending.size > 0 || S.deletes.size > 0 || JSON.stringify(S.inv) !== S.savedJson;

function reviewFlags(it) {
  const f = [];
  if (it.review?.length) f.push(...it.review);
  if (it.pricing?.status === 'draft' || it.price == null) f.push('Price needs review (draft / missing).');
  if (['low', 'none'].includes(it.pricing?.confidence)) f.push(`Pricing confidence: ${it.pricing.confidence}.`);
  if (!it.images?.some((im) => im.kind === 'actual')) f.push('No photo of the actual item.');
  return f;
}

// ---------------------------------------------------------------- auth
async function signIn(token, remember) {
  const gh = new GitHub(token, cfg);
  const user = await gh.me();
  const [priv, pub] = await Promise.all([gh.repo(cfg.privateRepo), gh.repo(cfg.publicRepo)]);
  if (!priv.permissions?.push || !pub.permissions?.push) {
    throw new Error(`@${user.login} does not have write access to both repositories.`);
  }
  S.gh = gh;
  S.user = user;
  (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
  await loadInventory();
}

async function loadInventory() {
  const { data, sha } = await S.gh.readJson(cfg.privateRepo, cfg.inventoryPath);
  S.inv = data;
  S.invSha = sha;
  S.savedJson = JSON.stringify(data);
  S.pending.clear();
  S.deletes.clear();
  document.getElementById('nav').hidden = false;
  document.getElementById('savebar').hidden = false;
  route();
}

function loginView(err) {
  document.getElementById('nav').hidden = true;
  document.getElementById('savebar').hidden = true;
  app.innerHTML = `<div class="login card">
  <h1>Admin sign-in</h1>
  <p>Inventory is stored in your private GitHub repository <code>${esc(cfg.owner)}/${esc(cfg.privateRepo)}</code>.
  Only GitHub accounts with write access to it (and to <code>${esc(cfg.publicRepo)}</code>) can make changes; GitHub enforces this on every request.</p>
  ${err ? `<p class="error">${esc(err)}</p>` : ''}
  <form id="login" class="grid" autocomplete="off">
    <label>GitHub access token<input id="token" type="password" required spellcheck="false" autocomplete="off" placeholder="github_pat_…"></label>
    <label class="check"><input id="remember" type="checkbox"> Keep me signed in on this device</label>
    <p><button class="primary" type="submit">Sign in</button></p>
  </form>
  <details><summary><strong>First time? Create your token (2 minutes)</strong></summary><ol>
    <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com → Settings → Developer settings → Fine-grained tokens → Generate new token</a>.</li>
    <li>Name it <code>LEGO sale admin</code>, and set an expiration (90 days is a good default).</li>
    <li>Repository access: <strong>Only select repositories</strong>: <code>${esc(cfg.publicRepo)}</code> and <code>${esc(cfg.privateRepo)}</code>.</li>
    <li>Repository permissions: <strong>Contents: Read and write</strong>, plus <strong>Actions: Read-only</strong> (to show deploy status).</li>
    <li>Generate, copy the token and paste it above. Don't share it or put it anywhere else.</li>
  </ol><p class="small muted">Signing out removes the token from this browser. To revoke it everywhere, delete it on the same GitHub page.</p></details>
</div>`;
  document.getElementById('login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    btn.textContent = 'Checking…';
    try {
      await signIn(document.getElementById('token').value.trim(), document.getElementById('remember').checked);
    } catch (er) {
      loginView(er instanceof GitHubError && er.status === 401 ? 'That token was rejected by GitHub (expired or mistyped).' : er.message);
    }
  });
}

document.getElementById('signout').addEventListener('click', () => {
  if (isDirty() && !confirm('You have unsaved changes. Sign out anyway?')) return;
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  S.gh = null;
  S.inv = null;
  location.hash = '';
  loginView();
});
window.addEventListener('beforeunload', (e) => { if (S.inv && isDirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- routing
function route() {
  if (!S.inv) return;
  const [, view, id] = (location.hash || '#/list').split('/');
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#/${view}`));
  const count = S.inv.items.filter((i) => !i.archived && reviewFlags(i).length).length;
  document.getElementById('review-count').textContent = count || '';
  if (view === 'edit') editView(id);
  else if (view === 'review') reviewView();
  else if (view === 'settings') settingsView();
  else if (view === 'data') dataView();
  else listView();
  updateSaveBar();
}
window.addEventListener('hashchange', route);

function updateSaveBar(msg) {
  const dirty = S.inv && isDirty();
  const bar = document.getElementById('savebar');
  bar.classList.toggle('dirty', !!dirty);
  document.getElementById('save').disabled = !dirty || S.busy;
  if (msg !== undefined) document.getElementById('save-status').innerHTML = msg;
  else if (!S.busy) document.getElementById('save-status').textContent = dirty ? 'Unsaved changes' : 'All changes saved';
}

// ---------------------------------------------------------------- list + bulk
function listView() {
  const f = S.listFilter;
  const q = f.q.toLowerCase();
  const items = S.inv.items.filter((it) => {
    if (f.show === 'active' && it.archived) return false;
    if (f.show === 'archived' && !it.archived) return false;
    if (f.show === 'drafts' && (it.published || it.archived)) return false;
    if (STATUSES.includes(f.show) && (it.status !== f.show || it.archived)) return false;
    return !q || `${it.setNumber} ${it.name} ${it.theme}`.toLowerCase().includes(q);
  });
  app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>Inventory <span class="muted small">${S.inv.items.length} items</span></h1><button class="primary" id="new">+ New listing</button></div>
  <div class="toolbar">
    <label>Search<input id="q" type="search" value="${esc(f.q)}" placeholder="Name, set number, theme"></label>
    <label>Show<select id="show">${[['active', 'All active'], ['available', 'Available'], ['reserved', 'Reserved'], ['sold', 'Sold'], ['drafts', 'Drafts'], ['archived', 'Archived'], ['all', 'Everything']].map(([v, l]) => `<option value="${v}" ${f.show === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  </div>
  <div class="bulk row" id="bulk" ${S.selected.size ? '' : 'hidden'}>
    <strong id="selcount"></strong>
    <button data-bulk="status:available">Available</button><button data-bulk="status:reserved">Reserved</button><button data-bulk="status:sold">Sold</button>
    <button data-bulk="published:true">Publish</button><button data-bulk="published:false">Unpublish</button>
    <button data-bulk="featured:true">Feature</button><button data-bulk="featured:false">Unfeature</button>
    <button data-bulk="archived:true">Archive</button><button data-bulk="archived:false">Restore</button>
    <span class="row"><input id="pct" type="number" step="1" placeholder="±%" style="width:5rem"><button data-bulk="price">Adjust price</button></span>
    <button data-bulk="clear" class="linkish" style="color:#fff">Clear selection</button>
  </div>
  <div class="tablewrap"><table><thead><tr><th><input type="checkbox" id="all" aria-label="Select all shown"></th><th></th><th>Set</th><th>Name</th><th>Price</th><th>Qty</th><th>Status</th><th>Live</th><th>★</th><th>Flags</th></tr></thead><tbody>
  ${items.map((it) => `<tr data-id="${esc(it.id)}">
    <td><input type="checkbox" class="sel" ${S.selected.has(it.id) ? 'checked' : ''} aria-label="Select ${esc(it.name)}"></td>
    <td>${it.images?.[0] ? `<img src="${esc(thumbSrc(it.images[0]))}" alt="">` : ''}</td>
    <td>${esc(it.setNumber)}</td>
    <td><a href="#/edit/${esc(it.id)}"><strong>${esc(it.name)}</strong></a><br><span class="small muted">${esc(it.theme)}</span> ${it.archived ? '<span class="tag archived">archived</span>' : it.published ? '' : '<span class="tag draft">draft</span>'}</td>
    <td><input type="number" min="0" step="1" data-f="price" value="${esc(it.price ?? '')}" aria-label="Price"></td>
    <td><input type="number" min="0" step="1" data-f="quantity" value="${esc(it.quantity ?? '')}" aria-label="Quantity" style="width:4rem">${it.quantityConfirmed ? '' : '<span class="small muted" title="Quantity not confirmed; hidden from buyers">?</span>'}</td>
    <td><select data-f="status" aria-label="Status">${STATUSES.map((s) => `<option ${it.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
    <td><input type="checkbox" data-f="published" ${it.published ? 'checked' : ''} aria-label="Published"></td>
    <td><input type="checkbox" data-f="featured" ${it.featured ? 'checked' : ''} aria-label="Featured"></td>
    <td>${reviewFlags(it).length ? `<a class="tag flag" href="#/edit/${esc(it.id)}">${reviewFlags(it).length}</a>` : ''}</td></tr>`).join('')}
  </tbody></table></div>`;
  const syncSel = () => {
    document.getElementById('bulk').hidden = !S.selected.size;
    document.getElementById('selcount').textContent = `${S.selected.size} selected`;
  };
  syncSel();
  document.getElementById('new').onclick = newListing;
  document.getElementById('q').oninput = (e) => { f.q = e.target.value; listView(); document.getElementById('q').focus(); document.getElementById('q').setSelectionRange(f.q.length, f.q.length); };
  document.getElementById('show').onchange = (e) => { f.show = e.target.value; listView(); };
  document.getElementById('all').onchange = (e) => { items.forEach((it) => (e.target.checked ? S.selected.add(it.id) : S.selected.delete(it.id))); listView(); };
  app.querySelector('tbody').addEventListener('change', (e) => {
    const tr = e.target.closest('tr');
    const it = byId(tr.dataset.id);
    if (e.target.classList.contains('sel')) {
      if (e.target.checked) S.selected.add(it.id); else S.selected.delete(it.id);
      syncSel();
      return;
    }
    const k = e.target.dataset.f;
    if (k === 'price' || k === 'quantity') it[k] = e.target.value === '' ? null : Number(e.target.value);
    else if (k === 'published' || k === 'featured') it[k] = e.target.checked;
    else it[k] = e.target.value;
    if (k === 'price' && it.pricing) it.pricing.status = 'set';
    touch(it);
  });
  document.getElementById('bulk').addEventListener('click', (e) => {
    const b = e.target.closest('[data-bulk]');
    if (!b) return;
    const [k, v] = b.dataset.bulk.split(':');
    if (k === 'clear') { S.selected.clear(); listView(); return; }
    const pct = Number(document.getElementById('pct').value);
    if (k === 'price' && !pct) { alert('Enter a percentage, e.g. -10 or 5.'); return; }
    for (const id of S.selected) {
      const it = byId(id);
      if (!it) continue;
      if (k === 'price') { if (it.price != null) it.price = Math.max(0, Math.round(it.price * (1 + pct / 100))); }
      else if (k === 'status') it.status = v;
      else it[k] = v === 'true';
      touch(it);
    }
    listView();
  });
}

function touch(it) {
  it.updatedAt = today();
  updateSaveBar();
}

function newListing() {
  const it = {
    id: uid(12), slug: '', setNumber: '', name: '', brand: 'LEGO', theme: '', year: null, pieces: null, ages: null, tags: [],
    condition: CONDITIONS[0], status: 'available', published: false, archived: false, featured: false, price: null,
    quantity: 1, quantityConfirmed: false, description: '', highlights: [], images: [], ogImage: null, review: [], notes: '',
    pricing: { status: 'draft', suggested: null, confidence: 'none', researchedAt: null, condition: CONDITIONS[0], rationale: '', sources: [] },
    createdAt: today(), updatedAt: today(),
  };
  S.inv.items.unshift(it);
  location.hash = `#/edit/${it.id}`;
}

// ---------------------------------------------------------------- editor
function editView(id) {
  const it = byId(id);
  if (!it) { app.innerHTML = '<p>Listing not found. <a href="#/list">Back</a></p>'; return; }
  const themes = [...new Set(S.inv.items.map((i) => i.theme).filter(Boolean))].sort();
  const p = it.pricing || (it.pricing = { status: 'draft', sources: [] });
  const flags = reviewFlags(it);
  const live = it.published && !it.archived;
  app.innerHTML = `<p><a href="#/list">← Inventory</a></p>
  <div class="row" style="justify-content:space-between"><h1>${esc(it.name || 'New listing')} <span class="muted">${esc(it.setNumber)}</span></h1>
  <div class="row"><button id="preview">Preview</button>${live ? `<a class="btn" target="_blank" rel="noopener" href="../sets/${esc(it.slug)}/">Live page ↗</a>` : ''}<button id="archive" class="${it.archived ? '' : 'danger'}">${it.archived ? 'Restore' : 'Archive'}</button></div></div>
  ${flags.length ? `<div class="notice"><strong>Needs review</strong><ul>${(it.review || []).map((r, i) => `<li>${esc(r)} <button class="linkish" data-resolve="${i}">Mark resolved</button></li>`).join('')}${flags.slice((it.review || []).length).map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
  <form id="f" class="card"><div class="grid2">
    <label>Set number<input name="setNumber" value="${esc(it.setNumber)}" required></label>
    <label>Name<input name="name" value="${esc(it.name)}" required></label>
    <label>Theme<input name="theme" list="themes" value="${esc(it.theme)}"><datalist id="themes">${themes.map((t) => `<option value="${esc(t)}">`).join('')}</datalist></label>
    <label>Brand<input name="brand" value="${esc(it.brand || 'LEGO')}"></label>
    <label>Condition<input name="condition" list="conds" value="${esc(it.condition)}"><datalist id="conds">${CONDITIONS.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
    <label>Status<select name="status">${STATUSES.map((s) => `<option ${it.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label>Asking price (USD)<input name="price" type="number" min="0" step="1" value="${esc(it.price ?? '')}"></label>
    <label>Quantity<input name="quantity" type="number" min="0" step="1" value="${esc(it.quantity ?? '')}"></label>
    <label>Pieces<input name="pieces" type="number" min="0" value="${esc(it.pieces ?? '')}"></label>
    <label>Ages<input name="ages" value="${esc(it.ages ?? '')}" placeholder="e.g. 8+"></label>
    <label>Year<input name="year" type="number" value="${esc(it.year ?? '')}"></label>
    <label>Tags (comma separated)<input name="tags" value="${esc((it.tags || []).join(', '))}"></label>
  </div>
  <div class="row" style="margin-top:.8rem;gap:1.4rem">
    <label class="check"><input type="checkbox" name="quantityConfirmed" ${it.quantityConfirmed ? 'checked' : ''}> Quantity confirmed (show to buyers)</label>
    <label class="check"><input type="checkbox" name="published" ${it.published ? 'checked' : ''}> Published (visible on site)</label>
    <label class="check"><input type="checkbox" name="featured" ${it.featured ? 'checked' : ''}> Featured</label>
  </div>
  <label style="margin-top:.8rem">Description<textarea name="description" rows="4">${esc(it.description)}</textarea></label>
  <label style="margin-top:.6rem">Highlights (one per line)<textarea name="highlights" rows="3">${esc((it.highlights || []).join('\n'))}</textarea></label>
  <label style="margin-top:.6rem">URL slug <span class="muted small">(the permanent link: /sets/${esc(it.slug || '…')}/)</span>
    <div class="row"><input name="slug" value="${esc(it.slug)}" ${it.slug ? 'readonly' : ''} style="flex:1"><button type="button" id="unlock" class="linkish">Change…</button></div></label>
  <label style="margin-top:.6rem">Private notes (never published)<textarea name="notes" rows="2">${esc(it.notes || '')}</textarea></label>
  </form>

  <section class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Photos</h2>
    <label class="btn primary" style="display:inline-block">Upload photos<input id="upload" type="file" accept="image/*" multiple hidden></label></div>
    <p class="small muted">The first photo is the cover. Always include photos of the actual item. For open/used sets, upload a stock photo you have permission to use, then set it to “Reference image”: it becomes the cover and gets the “actual item is used/open” caption.</p>
    <div class="imgs">${(it.images || []).map((im, i) => `<div class="imgcard ${i === 0 ? 'cover' : ''}" data-i="${i}">
      <div class="thumb"><img src="${esc(imgUrl(im.path, im.widths[Math.min(1, im.widths.length - 1)], im.formats.includes('jpg') ? 'jpg' : im.formats[0]))}" alt=""></div>
      <div class="row"><button type="button" data-img="left" aria-label="Move earlier">◀</button><button type="button" data-img="right" aria-label="Move later">▶</button>
      ${i ? '<button type="button" data-img="cover">Make cover</button>' : '<span class="tag">Cover</span>'}<button type="button" data-img="edit">Rotate / crop</button><button type="button" data-img="remove" class="danger" aria-label="Remove photo">✕</button></div>
      <select data-imgf="kind"><option value="actual" ${im.kind === 'actual' ? 'selected' : ''}>Actual item photo</option><option value="official" ${im.kind === 'official' ? 'selected' : ''}>Official image</option><option value="reference" ${im.kind === 'reference' ? 'selected' : ''}>Reference image (used/open set)</option></select>
      <input data-imgf="caption" value="${esc(im.caption)}" placeholder="Caption (e.g. Front of box)">
      <input data-imgf="alt" value="${esc(im.alt)}" placeholder="Alt text for screen readers">
      ${im.kind === 'actual' ? '' : `<input data-imgf="credit" value="${esc(im.credit || '')}" placeholder="Credit / license shown to buyers">
      <input data-imgf="creditUrl" value="${esc(im.creditUrl || '')}" placeholder="Source link (https://…)">`}
    </div>`).join('') || '<p class="muted">No photos yet.</p>'}</div>
  </section>

  <section class="card"><h2 style="margin-top:0">Pricing research <span class="tag">private</span></h2>
    <div class="grid2">
      <label>Suggested price<input id="p-suggested" type="number" min="0" value="${esc(p.suggested ?? '')}"></label>
      <label>Price status<select id="p-status"><option value="draft" ${p.status === 'draft' ? 'selected' : ''}>Draft, needs review</option><option value="set" ${p.status !== 'draft' ? 'selected' : ''}>Reviewed</option></select></label>
      <label>Confidence<select id="p-confidence">${['high', 'medium', 'low', 'none'].map((c) => `<option ${p.confidence === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label>Research date<input id="p-date" type="date" value="${esc(p.researchedAt || '')}"></label>
      <label>Condition researched<input id="p-cond" value="${esc(p.condition || it.condition)}"></label>
    </div>
    <label style="margin-top:.6rem">Rationale<textarea id="p-rationale" rows="3">${esc(p.rationale || '')}</textarea></label>
    <div class="row" style="margin:.5rem 0"><button type="button" id="use-suggested">Use suggested as asking price</button><span class="small muted">Current asking: ${esc(formatPrice(it.price))}</span></div>
    <div class="tablewrap"><table class="sources"><thead><tr><th>Source</th><th>Type</th><th>Condition</th><th>Value</th><th>Period</th><th>Sales (n)</th><th>Accessed</th><th></th></tr></thead><tbody>
    ${(p.sources || []).map((s, i) => `<tr data-s="${i}"><td><input data-sf="source" value="${esc(s.source)}"><input data-sf="url" value="${esc(s.url || '')}" placeholder="URL"></td>
      <td><select data-sf="type">${[['sold-average', 'Sold average'], ['sold-median', 'Sold median'], ['asking', 'Asking prices'], ['model', 'Modeled value']].map(([v, l]) => `<option value="${v}" ${s.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td><input data-sf="condition" value="${esc(s.condition || '')}"></td><td><input data-sf="value" type="number" step="0.01" value="${esc(s.value ?? '')}"></td>
      <td><input data-sf="period" value="${esc(s.period || '')}"></td><td><input data-sf="sampleSize" type="number" value="${esc(s.sampleSize ?? '')}"></td>
      <td><input data-sf="accessed" type="date" value="${esc(s.accessed || '')}"></td><td><button type="button" class="danger" data-sdel="${i}" aria-label="Remove source">✕</button></td></tr>`).join('')}
    </tbody></table></div>
    <p><button type="button" id="add-source">+ Add source</button></p>
  </section>`;

  const form = document.getElementById('f');
  form.addEventListener('input', (e) => {
    const t = e.target;
    const k = t.name;
    if (!k) return;
    if (['price', 'quantity', 'pieces', 'year'].includes(k)) it[k] = t.value === '' ? null : Number(t.value);
    else if (t.type === 'checkbox') it[k] = t.checked;
    else if (k === 'tags') it.tags = t.value.split(',').map((s) => s.trim()).filter(Boolean);
    else if (k === 'highlights') it.highlights = t.value.split('\n').map((s) => s.trim()).filter(Boolean);
    else if (k === 'slug') it.slug = slugify('', t.value).replace(/^-/, '');
    else it[k] = t.value;
    touch(it);
  });
  document.getElementById('unlock').onclick = () => {
    if (it.published && !confirm('Changing the link breaks any URLs you already shared. Continue?')) return;
    form.elements.slug.readOnly = false;
    form.elements.slug.focus();
  };
  document.getElementById('archive').onclick = () => { it.archived = !it.archived; touch(it); editView(id); };
  document.getElementById('preview').onclick = () => preview(it);
  app.querySelectorAll('[data-resolve]').forEach((b) => b.addEventListener('click', () => {
    it.review.splice(Number(b.dataset.resolve), 1);
    touch(it);
    editView(id);
  }));

  // photos
  document.getElementById('upload').onchange = async (e) => {
    const files = [...e.target.files];
    if (!ensureSlug(it)) return;
    for (const file of files) {
      try {
        updateSaveBar(`Processing ${esc(file.name)}…`);
        await addImage(it, await decode(file), { kind: 'actual', caption: 'Photo of the actual item' });
      } catch (er) { alert(er.message); }
    }
    editView(id);
  };
  app.querySelector('.imgs').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-img]');
    if (!b) return;
    const i = Number(b.closest('[data-i]').dataset.i);
    const imgs = it.images;
    const a = b.dataset.img;
    if (a === 'left' && i > 0) [imgs[i - 1], imgs[i]] = [imgs[i], imgs[i - 1]];
    if (a === 'right' && i < imgs.length - 1) [imgs[i + 1], imgs[i]] = [imgs[i], imgs[i + 1]];
    if (a === 'cover') imgs.unshift(imgs.splice(i, 1)[0]);
    if (a === 'remove') { if (!confirm('Remove this photo from the listing?')) return; dropImageFiles(imgs.splice(i, 1)[0]); }
    if (a === 'edit') { await imageEditor(it, i); return; }
    touch(it);
    editView(id);
  });
  app.querySelector('.imgs').addEventListener('input', (e) => {
    const k = e.target.dataset.imgf;
    if (!k) return;
    const i = Number(e.target.closest('[data-i]').dataset.i);
    const im = it.images[i];
    im[k] = e.target.value;
    touch(it);
    if (k === 'kind' && im.kind === 'reference') {
      im.caption = REFERENCE_CAPTION;
      im.alt = `Reference image of ${it.name} (${it.setNumber}), not the actual item`;
      it.images.unshift(it.images.splice(i, 1)[0]);
      editView(id);
    }
  });

  // pricing
  const bindP = (elId, key, num) => {
    document.getElementById(elId).addEventListener('input', (e) => {
      p[key] = num ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value;
      touch(it);
    });
  };
  bindP('p-suggested', 'suggested', true);
  bindP('p-status', 'status');
  bindP('p-confidence', 'confidence');
  bindP('p-date', 'researchedAt');
  bindP('p-cond', 'condition');
  bindP('p-rationale', 'rationale');
  document.getElementById('use-suggested').onclick = () => {
    if (p.suggested == null) return;
    it.price = p.suggested;
    p.status = 'set';
    touch(it);
    editView(id);
  };
  document.getElementById('add-source').onclick = () => {
    (p.sources ||= []).push({ source: '', url: '', type: 'sold-average', condition: it.condition, value: null, period: '', sampleSize: null, accessed: today() });
    touch(it);
    editView(id);
  };
  app.querySelector('.sources').addEventListener('input', (e) => {
    const k = e.target.dataset.sf;
    if (!k) return;
    const s = p.sources[Number(e.target.closest('[data-s]').dataset.s)];
    s[k] = ['value', 'sampleSize'].includes(k) ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value;
    touch(it);
  });
  app.querySelector('.sources').addEventListener('click', (e) => {
    const d = e.target.closest('[data-sdel]');
    if (!d) return;
    p.sources.splice(Number(d.dataset.sdel), 1);
    touch(it);
    editView(id);
  });
}

function ensureSlug(it) {
  if (!it.setNumber || !it.name) { alert('Enter the set number and name first.'); return false; }
  if (!it.slug) {
    let s = slugify(it.setNumber, it.name);
    while (S.inv.items.some((o) => o !== it && o.slug === s)) s = `${s}-${uid(3)}`;
    it.slug = s;
  }
  return true;
}

async function addImage(it, source, { kind, caption, alt, credit, creditUrl }, rotation = 0, crop = null, at = null) {
  const canvas = render(source, rotation, crop);
  const { files, meta } = await variants(canvas);
  const path = `img/${it.slug}/u-${uid(8)}`;
  for (const f of files) {
    S.pending.set(`content/${path}${f.suffix}`, f.blob);
    S.urls.set(`${path}${f.suffix}`, URL.createObjectURL(f.blob));
  }
  const rec = { id: uid(10), path, kind, caption, alt: alt || `${it.name} (${it.setNumber}): ${caption.toLowerCase()}`, ...(credit ? { credit, creditUrl } : {}), ...meta };
  if (at === null) it.images.push(rec); else it.images.splice(at, 0, rec);
  touch(it);
  return rec;
}

function dropImageFiles(im) {
  for (const p of filesOf(im)) {
    if (S.pending.has(p)) S.pending.delete(p); else S.deletes.add(p);
  }
}

async function loadSource(im) {
  const w = im.widths[im.widths.length - 1];
  const fmt = im.formats.includes('jpg') ? 'jpg' : im.formats[0];
  const pend = S.pending.get(`content/${im.path}-${w}.${fmt}`);
  const blob = pend || (await fetch(`${RAW}${im.path}-${w}.${fmt}`, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('Could not load image'); return r.blob(); }));
  return decode(blob);
}

async function imageEditor(it, index) {
  const im = it.images[index];
  modalBody.innerHTML = '<p>Loading image…</p>';
  modal.showModal();
  let src;
  try { src = await loadSource(im); } catch (e) { modalBody.innerHTML = `<p class="error">${esc(e.message)}</p><button data-x>Close</button>`; modalBody.querySelector('[data-x]').onclick = () => modal.close(); return; }
  let rotation = 0;
  let crop = null;
  const draw = () => {
    const c = render(src, rotation, null);
    modalBody.innerHTML = `<h2 style="margin-top:0">Rotate &amp; crop</h2>
    <p class="small muted">Drag on the image to select a crop. Keep the whole box in view.</p>
    <div class="row" style="margin-bottom:.6rem"><button data-a="ccw">⟲ Rotate left</button><button data-a="cw">⟳ Rotate right</button><button data-a="reset">Reset crop</button></div>
    <div class="editor-canvas"></div>
    <div class="row" style="margin-top:.8rem;justify-content:flex-end"><button data-a="cancel">Cancel</button><button class="primary" data-a="apply">Apply</button></div>`;
    const holder = modalBody.querySelector('.editor-canvas');
    holder.appendChild(c);
    const box = document.createElement('div');
    box.className = 'cropbox';
    box.hidden = !crop;
    holder.appendChild(box);
    const scale = () => c.width / c.getBoundingClientRect().width;
    const showBox = () => {
      if (!crop) { box.hidden = true; return; }
      const s = scale();
      Object.assign(box.style, { left: `${crop.x / s}px`, top: `${crop.y / s}px`, width: `${crop.w / s}px`, height: `${crop.h / s}px` });
      box.hidden = false;
    };
    requestAnimationFrame(showBox);
    let start = null;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const r = c.getBoundingClientRect();
      start = { x: (e.clientX - r.left) * scale(), y: (e.clientY - r.top) * scale() };
    });
    c.addEventListener('pointermove', (e) => {
      if (!start) return;
      const r = c.getBoundingClientRect();
      const x = Math.min(Math.max((e.clientX - r.left) * scale(), 0), c.width);
      const y = Math.min(Math.max((e.clientY - r.top) * scale(), 0), c.height);
      crop = { x: Math.min(start.x, x), y: Math.min(start.y, y), w: Math.abs(x - start.x), h: Math.abs(y - start.y) };
      showBox();
    });
    c.addEventListener('pointerup', () => {
      start = null;
      if (crop && (crop.w < 20 || crop.h < 20)) { crop = null; showBox(); }
    });
    modalBody.onclick = async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      if (a === 'cw' || a === 'ccw') { rotation += a === 'cw' ? 1 : 3; crop = null; draw(); }
      if (a === 'reset') { crop = null; showBox(); }
      if (a === 'cancel') modal.close();
      if (a === 'apply') {
        e.target.disabled = true;
        e.target.textContent = 'Processing…';
        dropImageFiles(im);
        it.images.splice(index, 1);
        await addImage(it, src, im, rotation, crop, index);
        modal.close();
        editView(it.id);
      }
    };
  };
  draw();
}

function preview(it) {
  const settings = publicSettings(S.inv);
  const [pub] = publicListings({ items: [{ ...it, published: true, archived: false }] });
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${new URL('../assets/styles.css', location.href)}"></head><body><main>${it.published ? '' : '<p style="background:#e6eefb;padding:.6rem 1rem;margin:0;font-weight:700">Draft preview: not visible to buyers</p>'}${renderProductMain(pub, settings, { base: '../', imgUrl })}</main></body></html>`;
  modalBody.innerHTML = '<div class="row" style="justify-content:space-between"><h2 style="margin:0">Preview</h2><button data-x>Close</button></div><iframe class="preview-frame" sandbox="allow-same-origin" title="Listing preview"></iframe>';
  modalBody.querySelector('iframe').srcdoc = html;
  modalBody.querySelector('[data-x]').onclick = () => modal.close();
  modal.showModal();
}

// ---------------------------------------------------------------- review
function reviewView() {
  const items = S.inv.items.filter((i) => !i.archived && reviewFlags(i).length);
  app.innerHTML = `<h1>Needs review <span class="muted small">${items.length}</span></h1>
  <p class="muted">Uncertain quantities, identifications, missing photos and pricing that still needs a decision. Resolve notes from each listing.</p>
  ${items.map((it) => `<div class="card"><div class="row" style="justify-content:space-between"><strong><a href="#/edit/${esc(it.id)}">${esc(it.setNumber)} ${esc(it.name)}</a></strong>
    <span>${esc(formatPrice(it.price))} · qty ${esc(it.quantity ?? '?')}${it.quantityConfirmed ? '' : ' (unconfirmed)'} · pricing ${esc(it.pricing?.confidence || 'none')} ${it.published ? '' : '<span class="tag draft">draft</span>'}</span></div>
    <ul>${reviewFlags(it).map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>`).join('') || '<p class="ok">Nothing to review 🎉</p>'}`;
}

// ---------------------------------------------------------------- settings
function settingsView() {
  const s = S.inv.settings;
  s.pickup ||= {};
  app.innerHTML = `<h1>Settings</h1><form id="sf" class="card"><div class="grid2">
    <label>Site title<input name="siteTitle" value="${esc(s.siteTitle)}"></label>
    <label>Facebook Messenger username<input name="messengerUsername" value="${esc(s.messengerUsername)}" placeholder="e.g. jane.doe.123"><span class="small muted">From your profile link facebook.com/<strong>username</strong>. Buyers' “Message” buttons open m.me/username. Leave blank to show copy-and-reply instructions instead.</span></label>
  </div>
  <label style="margin-top:.6rem">Tagline<textarea name="tagline" rows="2">${esc(s.tagline)}</textarea></label>
  <h2>Pickup</h2><div class="grid2">
    <label>Place name<input name="pickup.name" value="${esc(s.pickup.name)}"></label>
    <label>Address<input name="pickup.address" value="${esc(s.pickup.address)}"></label>
    <label>Area<input name="pickup.area" value="${esc(s.pickup.area)}"></label>
    <label>Directions link<input name="pickup.mapsUrl" value="${esc(s.pickup.mapsUrl)}"></label>
  </div>
  <label style="margin-top:.6rem">Pickup note<input name="pickup.note" value="${esc(s.pickup.note)}"></label>
  <label style="margin-top:.6rem">Payment note<input name="paymentNote" value="${esc(s.paymentNote)}"></label>
  </form>
  <div class="card"><h2 style="margin-top:0">Admins</h2><p>You're signed in as <strong>@${esc(S.user.login)}</strong>. There's no public sign-up: admins are GitHub accounts with write access to both repositories. To add a helper, invite them as a collaborator on both repos in GitHub (Settings → Collaborators); remove them there to revoke access.</p></div>`;
  document.getElementById('sf').addEventListener('input', (e) => {
    const [a, b] = e.target.name.split('.');
    if (b) s[a][b] = e.target.value; else s[a] = e.target.value;
    updateSaveBar();
  });
}

// ---------------------------------------------------------------- import / export
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const csvCell = (v) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; // avoid spreadsheet formula injection
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
function dataView() {
  app.innerHTML = `<h1>Import / Export</h1>
  <div class="card"><h2 style="margin-top:0">Export</h2><p>The JSON export is the complete inventory, including private pricing research. Keep it private.</p>
    <div class="row"><button id="xjson">Download inventory.json</button><button id="xcsv">Download CSV (spreadsheet)</button></div></div>
  <div class="card"><h2 style="margin-top:0">Import</h2><p>Import a JSON file in the same format. Listings are matched by <code>id</code>: matching ones are updated and new ones are added. Nothing is saved until you press <strong>Save &amp; publish</strong>.</p>
    <label class="check"><input type="checkbox" id="replace"> Replace the whole inventory (listings missing from the file will be removed)</label>
    <p><input type="file" id="ifile" accept="application/json,.json"></p><p id="imsg"></p></div>`;
  document.getElementById('xjson').onclick = () => download(`lego-inventory-${today()}.json`, JSON.stringify(S.inv, null, 2), 'application/json');
  document.getElementById('xcsv').onclick = () => {
    const cols = ['setNumber', 'name', 'theme', 'brand', 'condition', 'status', 'price', 'quantity', 'quantityConfirmed', 'published', 'featured', 'archived', 'pieces', 'year', 'suggestedPrice', 'pricingConfidence', 'url'];
    const rows = S.inv.items.map((it) => [it.setNumber, it.name, it.theme, it.brand, it.condition, it.status, it.price, it.quantity, it.quantityConfirmed, it.published, it.featured, it.archived, it.pieces, it.year, it.pricing?.suggested, it.pricing?.confidence, it.slug ? `${cfg.siteUrl}/sets/${it.slug}/` : ''].map(csvCell).join(','));
    download(`lego-inventory-${today()}.csv`, [cols.join(','), ...rows].join('\n'), 'text/csv');
  };
  document.getElementById('ifile').onchange = async (e) => {
    const msg = document.getElementById('imsg');
    try {
      const data = JSON.parse(await e.target.files[0].text());
      if (!Array.isArray(data.items) || data.items.some((i) => !i.id || !i.setNumber || !i.name)) throw new Error('File must contain items[] each with id, setNumber and name.');
      for (const i of data.items) { i.images ||= []; i.review ||= []; i.status = STATUSES.includes(i.status) ? i.status : 'available'; }
      if (document.getElementById('replace').checked) {
        if (!confirm(`Replace all ${S.inv.items.length} listings with ${data.items.length} from the file?`)) return;
        S.inv.items = data.items;
        if (data.settings) S.inv.settings = data.settings;
      } else {
        let added = 0;
        let updated = 0;
        for (const i of data.items) {
          const ix = S.inv.items.findIndex((o) => o.id === i.id);
          if (ix >= 0) { S.inv.items[ix] = i; updated += 1; } else { S.inv.items.push(i); added += 1; }
        }
        msg.textContent = `${updated} updated, ${added} added.`;
      }
      msg.className = 'ok';
      msg.textContent ||= `Loaded ${data.items.length} listings.`;
      msg.textContent += ' Review, then press Save & publish.';
      updateSaveBar();
    } catch (er) {
      msg.className = 'error';
      msg.textContent = `Import failed: ${er.message}`;
    }
  };
}

// ---------------------------------------------------------------- save & publish
function validate() {
  const errs = [];
  const slugs = new Set();
  for (const it of S.inv.items) {
    if (!it.setNumber || !it.name) errs.push(`A listing is missing its set number or name (${it.id}).`);
    if (!it.slug && it.setNumber && it.name) ensureSlug(it);
    if (it.slug && slugs.has(it.slug)) errs.push(`Duplicate link slug: ${it.slug}`);
    slugs.add(it.slug);
    if (it.price != null && (Number.isNaN(Number(it.price)) || it.price < 0)) errs.push(`${it.name}: invalid price`);
  }
  return errs;
}

async function refreshOgImages() {
  const files = [];
  for (const it of S.inv.items) {
    const cover = it.images?.[0];
    if (!it.published || it.archived || !cover || it.ogFor === cover.id) continue;
    const blob = await ogImage(await loadSource(cover));
    const path = `img/${it.slug}/og-${cover.id}.jpg`;
    files.push({ path: `content/${path}`, content: blob });
    if (it.ogImage && it.ogImage !== path && it.ogImage.startsWith(`img/${it.slug}/og`)) S.deletes.add(`content/${it.ogImage}`);
    it.ogImage = path;
    it.ogFor = cover.id;
  }
  return files;
}

document.getElementById('save').addEventListener('click', async () => {
  const errs = validate();
  if (errs.length) { updateSaveBar(`<span class="error">${errs.map(esc).join('<br>')}</span>`); return; }
  S.busy = true;
  updateSaveBar('Saving…');
  try {
    const ogFiles = await refreshOgImages();
    S.inv.updatedAt = new Date().toISOString();
    updateSaveBar('Saving private inventory…');
    S.invSha = await S.gh.putJson(cfg.privateRepo, cfg.inventoryPath, S.inv, S.invSha, `Update inventory (${S.user.login})`);
    updateSaveBar('Publishing site data and photos…');
    const files = [
      { path: 'content/listings.json', content: `${JSON.stringify(publicListings(S.inv), null, 2)}\n` },
      { path: 'content/settings.json', content: `${JSON.stringify(publicSettings(S.inv), null, 2)}\n` },
      ...[...S.pending].map(([path, content]) => ({ path, content })),
      ...ogFiles,
    ];
    await S.gh.commitFiles(cfg.publicRepo, { files, deletes: [...S.deletes], message: `Update listings (${S.user.login})` });
    S.pending.clear();
    S.deletes.clear();
    S.savedJson = JSON.stringify(S.inv);
    S.busy = false;
    updateSaveBar('<span class="ok">Saved ✓</span> The site is rebuilding and should update in about a minute.');
    watchDeploy();
  } catch (e) {
    S.busy = false;
    const conflict = e.status === 409 || (e.status === 422 && /sha/i.test(e.message));
    updateSaveBar(`<span class="error">${conflict ? 'Someone else changed the inventory since you loaded it. Export your changes if needed, then reload.' : `Save failed: ${esc(e.message)}`}</span>`);
    document.getElementById('save').disabled = false;
  }
});

async function watchDeploy() {
  const started = Date.now();
  await new Promise((r) => setTimeout(r, 6000));
  while (Date.now() - started < 4 * 60 * 1000) {
    let run;
    try { run = await S.gh.latestRun(cfg.publicRepo); } catch { return; }
    if (run && new Date(run.created_at).getTime() > started - 60000) {
      if (run.status === 'completed') {
        updateSaveBar(run.conclusion === 'success' ? '<span class="ok">Live ✓ Site updated.</span>' : `<span class="error">Site build ${esc(run.conclusion)}. <a href="${esc(run.html_url)}" target="_blank" rel="noopener">Details</a></span>`);
        return;
      }
      updateSaveBar(`Saved ✓ Deploying… (${esc(run.status)})`);
    }
    await new Promise((r) => setTimeout(r, 6000));
  }
}

// ---------------------------------------------------------------- boot
const saved = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
if (saved) {
  signIn(saved, !!localStorage.getItem(TOKEN_KEY)).catch(() => {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    loginView('Your session expired. Please sign in again.');
  });
} else loginView();
