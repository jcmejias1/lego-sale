import { conditionBadge, contactMessage, formatPrice, messengerUrl, esc } from './shared.js';

const data = JSON.parse(document.getElementById('site-data').textContent);
const { settings } = data;
const byId = new Map(data.items.map((i) => [i.id, i]));
const BUNDLE_KEY = 'lego-sale-bundle-v1';

// ---------- bundle ----------
function loadBundle() {
  try {
    const ids = JSON.parse(localStorage.getItem(BUNDLE_KEY) || '[]');
    return ids.filter((id) => byId.has(id) && byId.get(id).status !== 'sold');
  } catch {
    return [];
  }
}
let bundle = loadBundle();
function saveBundle() {
  try { localStorage.setItem(BUNDLE_KEY, JSON.stringify(bundle)); } catch { /* private mode */ }
  renderBundle();
}
function renderBundle() {
  document.querySelectorAll('.bundle-count').forEach((el) => { el.textContent = String(bundle.length); });
  document.querySelectorAll('[data-bundle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(bundle.includes(btn.dataset.bundle)));
  });
  const list = document.querySelector('.bundle-list');
  const items = bundle.map((id) => byId.get(id));
  list.innerHTML = items.length
    ? items.map((it) => `<li><span>${esc(it.setNumber)} ${esc(it.name)}${it.status === 'reserved' ? ' <em>(reserved)</em>' : ''} ${conditionBadge(it.condition)}</span><span>${esc(formatPrice(it.price))}</span><button type="button" class="icon-btn" data-remove="${esc(it.id)}" aria-label="Remove ${esc(it.name)}">✕</button></li>`).join('')
    : '<li class="muted">No sets yet. Tap “+ Bundle” on any set.</li>';
  const total = items.reduce((s, it) => s + (Number(it.price) || 0), 0);
  document.querySelector('.bundle-total').textContent = items.length ? `Asking prices add up to ${formatPrice(total)}` : '';
  document.querySelector('[data-contact-bundle]').disabled = !items.length;
}

// ---------- contact ----------
const contactSheet = document.getElementById('contact-sheet');
const toast = contactSheet.querySelector('.toast');
function openContact(items) {
  const msg = contactMessage(items, settings.pickup?.name);
  const ta = document.getElementById('contact-msg');
  ta.value = msg;
  const go = document.getElementById('contact-go');
  const url = messengerUrl(settings.messengerUsername);
  const help = document.getElementById('contact-help');
  toast.textContent = '';
  if (url) {
    go.href = url;
    go.hidden = false;
    help.textContent = 'Messenger opens in a new tab. Your message is copied, so just paste it into the chat.';
  } else {
    go.hidden = true;
    help.textContent = 'Copy this message and send it as a reply to the Facebook Marketplace listing or group post where you found this sale.';
  }
  openDialog(contactSheet);
  ta.focus();
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.getElementById('contact-msg');
    ta.select();
    return document.execCommand && document.execCommand('copy');
  }
}
document.getElementById('contact-copy').addEventListener('click', async () => {
  toast.textContent = (await copyText(document.getElementById('contact-msg').value)) ? 'Message copied ✓' : 'Select the text and copy it.';
});
document.getElementById('contact-go').addEventListener('click', () => {
  // Copy synchronously-started so the clipboard write keeps the user gesture.
  copyText(document.getElementById('contact-msg').value).then((ok) => {
    toast.textContent = ok ? 'Message copied. Paste it in Messenger.' : '';
  });
});

// ---------- dialogs ----------
function openDialog(d) {
  if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
}
document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('click', (e) => {
    if (e.target === d || e.target.closest('[data-close]')) d.close();
  });
});

document.addEventListener('click', (e) => {
  const t = e.target.closest('button, a');
  if (!t) return;
  if (t.dataset.bundle) {
    e.preventDefault();
    const id = t.dataset.bundle;
    bundle = bundle.includes(id) ? bundle.filter((x) => x !== id) : [...bundle, id];
    saveBundle();
  } else if (t.dataset.remove) {
    bundle = bundle.filter((x) => x !== t.dataset.remove);
    saveBundle();
  } else if (t.hasAttribute('data-bundle-open')) {
    renderBundle();
    openDialog(document.getElementById('bundle-sheet'));
  } else if (t.hasAttribute('data-clear-bundle')) {
    bundle = [];
    saveBundle();
  } else if (t.hasAttribute('data-contact-bundle')) {
    document.getElementById('bundle-sheet').close();
    openContact(bundle.map((id) => byId.get(id)));
  } else if (t.dataset.contact) {
    openContact([byId.get(t.dataset.contact)]);
  } else if (t.hasAttribute('data-share')) {
    const shareData = { title: document.title, url: location.href.split('#')[0] };
    if (navigator.share) navigator.share(shareData).catch(() => {});
    else copyText(shareData.url).then(() => { t.textContent = 'Link copied ✓'; });
  }
});

// ---------- gallery ----------
const gallery = document.querySelector('.gallery');
if (gallery) {
  const slides = [...gallery.querySelectorAll('.slide')];
  const thumbs = [...gallery.querySelectorAll('.thumb')];
  let cur = 0;
  const show = (i) => {
    cur = (i + slides.length) % slides.length;
    slides.forEach((s, j) => { s.hidden = j !== cur; s.classList.toggle('is-active', j === cur); });
    thumbs.forEach((t, j) => { t.classList.toggle('is-active', j === cur); t.setAttribute('aria-current', String(j === cur)); });
  };
  thumbs.forEach((t) => t.addEventListener('click', () => show(Number(t.dataset.index))));
  gallery.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') show(cur + 1);
    if (e.key === 'ArrowLeft') show(cur - 1);
  });
  let x0 = null;
  const stage = gallery.querySelector('.stage');
  stage.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 40) show(cur + (dx < 0 ? 1 : -1));
    x0 = null;
  });
}

// ---------- filters ----------
const form = document.querySelector('.filters');
if (form) {
  const grid = document.getElementById('grid');
  const cards = [...grid.children];
  const count = document.querySelector('.result-count');
  const empty = document.querySelector('.empty');
  const params = new URLSearchParams(location.search);
  for (const [k, v] of params) if (form.elements[k]) form.elements[k].value = v;
  const apply = () => {
    const f = Object.fromEntries(new FormData(form));
    const q = (f.q || '').trim().toLowerCase();
    let shown = 0;
    for (const c of cards) {
      const d = c.dataset;
      const price = Number(d.price);
      const statusOk = f.status === 'all' ? true : f.status === 'open' ? d.status !== 'sold' : d.status === f.status;
      const ok = statusOk
        && (!q || d.name.includes(q) || d.set.includes(q))
        && (!f.theme || d.theme === f.theme)
        && (!f.condition || d.condition === f.condition)
        && (!f.max || (!Number.isNaN(price) && price <= Number(f.max)));
      c.hidden = !ok;
      if (ok) shown += 1;
    }
    const key = {
      featured: (c) => [-Number(c.dataset.featured), -Number(c.dataset.price || 0)],
      'price-asc': (c) => [Number(c.dataset.price || 1e9)],
      'price-desc': (c) => [-Number(c.dataset.price || 0)],
      name: (c) => [c.dataset.name],
      set: (c) => [c.dataset.set],
    }[f.sort || 'featured'];
    const cmp = (a, b) => {
      const ka = key(a); const kb = key(b);
      for (let i = 0; i < ka.length; i += 1) { if (ka[i] < kb[i]) return -1; if (ka[i] > kb[i]) return 1; }
      return 0;
    };
    [...cards].sort(cmp).forEach((c) => grid.appendChild(c));
    count.textContent = `${shown} ${shown === 1 ? 'set' : 'sets'}`;
    empty.hidden = shown !== 0;
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v && !(k === 'status' && v === 'open') && !(k === 'sort' && v === 'featured')) qs.set(k, v);
    history.replaceState(null, '', `${location.pathname}${qs.toString() ? `?${qs}` : ''}${location.hash}`);
  };
  form.addEventListener('input', apply);
  form.addEventListener('submit', (e) => e.preventDefault());
  apply();
}

renderBundle();
