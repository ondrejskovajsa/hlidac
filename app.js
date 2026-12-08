'use strict';
/* Hlídač cen – zobrazení dat, která ukládá GitHub Actions do data/ */

const REPO = 'ondrejskovajsa/hlidac';
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n, cur = 'CZK') => new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: cur, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
const dateFmt = (t) => new Date(t).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });
const host = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };
function ago(t) {
  const m = Math.round((Date.now() - Date.parse(t)) / 60000);
  if (m < 1) return 'právě teď';
  if (m < 60) return `před ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `před ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'včera' : `před ${d} dny`;
}
const issueUrl = (template, fields) => {
  const q = new URLSearchParams({ template, ...fields });
  return `https://github.com/${REPO}/issues/new?${q}`;
};

let products = [];
const hist = new Map(); // id → [[t, cena, dostupnost?]]

async function load() {
  const v = Date.now();
  try {
    const r = await fetch(`data/produkty.json?v=${v}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const db = await r.json();
    products = db.produkty.filter((p) => p.aktivni !== false);
    $('#meta').textContent = db.aktualizovano ? `Poslední kontrola ${ago(db.aktualizovano)} · sleduji ${products.length} ${products.length === 1 ? 'produkt' : products.length < 5 ? 'produkty' : 'produktů'}` : '';
    await Promise.all(products.map(async (p) => {
      try { const h = await fetch(`data/historie/${p.id}.json?v=${v}`, { cache: 'no-store' }); hist.set(p.id, h.ok ? await h.json() : []); }
      catch { hist.set(p.id, []); }
    }));
  } catch {
    $('#meta').textContent = 'Data se nepodařilo načíst. Zkuste stránku obnovit.';
  }
  render();
  openFromHash();
}

/* ---------- výpočty ---------- */
function stats(p) {
  const h = hist.get(p.id) || [];
  const prices = h.map((x) => x[1]);
  const cur = p.posledni?.cena ?? prices[prices.length - 1] ?? null;
  const min = prices.length ? Math.min(...prices) : cur;
  const max = prices.length ? Math.max(...prices) : cur;
  // změna oproti ceně před 30 dny (nebo nejstarší známé)
  const cutoff = Date.now() - 30 * 864e5;
  let ref = h.find((x) => Date.parse(x[0]) >= cutoff) || h[0];
  const before = [...h].reverse().find((x) => Date.parse(x[0]) < cutoff);
  if (before) ref = before;
  const change = ref && cur ? cur - ref[1] : 0;
  return { h, cur, min, max, change, changePct: ref && cur ? change / ref[1] : 0, since: ref?.[0] };
}

/* ---------- přehled ---------- */
function sparkline(h, w = 120, hgt = 34) {
  if (h.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${hgt}" aria-hidden="true"><line x1="0" x2="${w}" y1="${hgt / 2}" y2="${hgt / 2}"/></svg>`;
  const t0 = Date.parse(h[0][0]), t1 = Math.max(Date.now(), Date.parse(h[h.length - 1][0]));
  const ps = h.map((x) => x[1]);
  const lo = Math.min(...ps), hi = Math.max(...ps), span = hi - lo || 1;
  const X = (t) => ((Date.parse(t) - t0) / (t1 - t0 || 1)) * w;
  const Y = (v) => hgt - 3 - ((v - lo) / span) * (hgt - 6);
  let d = `M0 ${Y(ps[0]).toFixed(1)}`;
  for (let i = 1; i < h.length; i++) d += `H${X(h[i][0]).toFixed(1)}V${Y(ps[i]).toFixed(1)}`;
  d += `H${w}`;
  return `<svg class="spark" viewBox="0 0 ${w} ${hgt}" aria-hidden="true"><path d="${d}"/></svg>`;
}

function render() {
  const q = $('#search').value.trim().toLowerCase();
  const sort = $('#sort').value;
  let list = products.filter((p) => !q || p.nazev.toLowerCase().includes(q) || host(p.url).includes(q));
  const S = new Map(list.map((p) => [p.id, stats(p)]));
  list.sort({
    new: (a, b) => b.pridano.localeCompare(a.pridano),
    drop: (a, b) => S.get(a.id).changePct - S.get(b.id).changePct,
    near: (a, b) => ((a.hranice ? S.get(a.id).cur / a.hranice : 9) - (b.hranice ? S.get(b.id).cur / b.hranice : 9)),
    price: (a, b) => (S.get(a.id).cur ?? 1e12) - (S.get(b.id).cur ?? 1e12),
  }[sort]);

  $('#grid').innerHTML = list.map((p) => {
    const s = S.get(p.id);
    const under = p.hranice && s.cur != null && s.cur <= p.hranice;
    const pct = Math.round(Math.abs(s.changePct) * 100);
    const trend = s.change < 0 ? `<span class="down">↓ ${pct} %</span>` : s.change > 0 ? `<span class="up">↑ ${pct} %</span>` : '<span class="flat">beze změny</span>';
    const gap = p.hranice && s.cur ? Math.max(0, Math.min(1, p.hranice / s.cur)) : null;
    return `<button type="button" class="card${under ? ' hit' : ''}" data-id="${esc(p.id)}">
      <div class="c-top">
        <div class="c-img">${p.obrazek ? `<img src="${esc(p.obrazek)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div>
        <div class="c-name"><span class="c-shop">${esc(host(p.url))}</span><strong>${esc(p.nazev)}</strong></div>
      </div>
      <div class="c-price">
        <span class="c-now">${s.cur != null ? money(s.cur, p.mena) : '–'}</span>
        <span class="c-trend">${trend}<small>za 30 dní</small></span>
      </div>
      ${sparkline(s.h)}
      <div class="c-foot">
        ${p.hranice ? `<span class="c-limit">${under ? '<b>Pod hranicí!</b> ' : ''}hranice ${money(p.hranice, p.mena)}</span>
          <span class="bar" aria-hidden="true"><i style="width:${((gap ?? 0) * 100).toFixed(0)}%"></i></span>` : '<span class="c-limit">bez hranice · hlídá zlevnění o 5 %</span>'}
        <span class="c-sub">${p.posledni?.dostupnost ? esc(p.posledni.dostupnost) + ' · ' : ''}nejníž ${s.min != null ? money(s.min, p.mena) : '–'}</span>
        ${p.chyba ? `<span class="c-err">Poslední kontrola selhala: ${esc(p.chyba.zprava)}</span>` : ''}
      </div>
    </button>`;
  }).join('');

  const empty = $('#empty');
  empty.hidden = list.length > 0;
  empty.textContent = products.length ? 'Hledání neodpovídá žádný produkt.' : 'Zatím nic nesleduji. Přidejte první produkt.';
}

$('#search').addEventListener('input', render);
$('#sort').addEventListener('change', render);
$('#grid').addEventListener('click', (e) => {
  const c = e.target.closest('.card');
  if (c) location.hash = c.dataset.id;
});

/* ---------- detail s grafem ---------- */
const dlg = $('#detail');
let curId = null, range = 365;

function openFromHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  const p = products.find((x) => x.id === id);
  if (!p) { if (dlg.open) dlg.close(); return; }
  curId = id;
  const s = stats(p);
  $('#dImg').innerHTML = p.obrazek ? `<img src="${esc(p.obrazek)}" alt="" referrerpolicy="no-referrer">` : '';
  $('#dShop').textContent = host(p.url);
  $('#dTitle').textContent = p.nazev;
  const avg = s.h.length ? s.h.reduce((a, x) => a + x[1], 0) / s.h.length : s.cur;
  $('#dStats').innerHTML = [
    ['Teď', s.cur != null ? money(s.cur, p.mena) : '–', p.posledni ? ago(p.posledni.t) : ''],
    ['Nejníž', s.min != null ? money(s.min, p.mena) : '–', ''],
    ['Nejvýš', s.max != null ? money(s.max, p.mena) : '–', ''],
    ['Hranice', p.hranice ? money(p.hranice, p.mena) : 'nenastavena', p.hranice && s.cur ? (s.cur <= p.hranice ? 'splněno' : `chybí ${money(s.cur - p.hranice, p.mena)}`) : ''],
    ['Sleduji od', dateFmt(p.pridano), `${s.h.length} záznamů`],
  ].map(([k, v, sub]) => `<div><span>${k}</span><strong>${v}</strong>${sub ? `<small>${sub}</small>` : ''}</div>`).join('');
  $('#dShopLink').href = p.url;
  $('#dEdit').href = issueUrl('sledovat.yml', { title: `Změnit hranici: ${p.nazev.slice(0, 60)}`, odkaz: p.url, hranice: p.hranice ?? '' });
  $('#dStop').href = issueUrl('prestat.yml', { title: `Přestat sledovat: ${p.nazev.slice(0, 60)}`, produkt: p.id });
  drawChart(p, s);
  if (!dlg.open) dlg.showModal();
}
window.addEventListener('hashchange', openFromHash);
$('#dClose').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
dlg.addEventListener('close', () => { if (location.hash) history.replaceState(null, '', location.pathname); curId = null; });
dlg.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => {
  range = +b.dataset.range;
  dlg.querySelectorAll('[data-range]').forEach((x) => x.classList.toggle('on', x === b));
  const p = products.find((x) => x.id === curId);
  if (p) drawChart(p, stats(p));
}));

function drawChart(p, s) {
  const box = $('#chart');
  const W = 720, H = 260, L = 64, R = 14, T = 16, B = 28;
  const end = Date.now();
  let start = range ? end - range * 864e5 : (s.h.length ? Date.parse(s.h[0][0]) : end - 864e5);
  if (s.h.length && !range) start = Math.min(start, end - 864e5);
  // body v období + poslední bod před ním (aby čára začínala na kraji)
  const inRange = s.h.filter((x) => Date.parse(x[0]) >= start);
  const prev = [...s.h].reverse().find((x) => Date.parse(x[0]) < start);
  const pts = prev ? [[new Date(start).toISOString(), prev[1]], ...inRange] : inRange;
  if (!pts.length) { box.innerHTML = '<p class="empty">V tomhle období zatím nejsou žádná data.</p>'; return; }
  if (Date.parse(pts[0][0]) > start && !prev) start = Date.parse(pts[0][0]);
  const vals = pts.map((x) => x[1]).concat(p.hranice ? [p.hranice] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.12 || hi * 0.05 || 1;
  lo = Math.max(0, lo - pad); hi += pad;
  const X = (t) => L + ((t - start) / (end - start || 1)) * (W - L - R);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

  let d = `M${X(Date.parse(pts[0][0])).toFixed(1)} ${Y(pts[0][1]).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) d += `H${X(Date.parse(pts[i][0])).toFixed(1)}V${Y(pts[i][1]).toFixed(1)}`;
  d += `H${X(end).toFixed(1)}`;
  const area = `${d}V${H - B}H${X(Date.parse(pts[0][0])).toFixed(1)}Z`;

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => lo + (hi - lo) * k);
  const yAxis = ticks.map((v) => `<g><line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${money(Math.round(v), p.mena)}</text></g>`).join('');
  const days = (end - start) / 864e5;
  const xs = [];
  for (let k = 0; k <= 4; k++) { const t = start + (end - start) * k / 4; xs.push(`<text x="${X(t)}" y="${H - 8}" text-anchor="${k === 0 ? 'start' : k === 4 ? 'end' : 'middle'}">${new Date(t).toLocaleDateString('cs-CZ', days > 400 ? { month: 'numeric', year: 'numeric' } : { day: 'numeric', month: 'numeric' })}</text>`); }
  const limit = p.hranice ? `<g class="limit"><line x1="${L}" x2="${W - R}" y1="${Y(p.hranice)}" y2="${Y(p.hranice)}"/><text x="${W - R}" y="${Y(p.hranice) - 6}" text-anchor="end">hranice ${money(p.hranice, p.mena)}</text></g>` : '';
  const dots = pts.slice(prev ? 1 : 0).map((x) => `<circle cx="${X(Date.parse(x[0]))}" cy="${Y(x[1])}" r="2.5"/>`).join('');

  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Graf vývoje ceny">
    <defs><linearGradient id="fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    <g class="grid-y">${yAxis}</g><g class="axis-x">${xs.join('')}</g>${limit}
    <path class="area" d="${area}" fill="url(#fill)"/><path class="line" d="${d}"/><g class="dots">${dots}</g>
    <g class="hover" hidden><line class="hl" y1="${T}" y2="${H - B}"/><circle class="hc" r="5"/></g>
    <rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/>
  </svg><div class="tip" hidden></div>`;

  // najetí myší: hodnota platná v daném okamžiku
  const svg = box.querySelector('svg'), hov = svg.querySelector('.hover'), tip = box.querySelector('.tip');
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const sx = (ev.clientX - r.left) / r.width * W;
    const t = start + (sx - L) / (W - L - R) * (end - start);
    let cur = pts[0];
    for (const x of pts) if (Date.parse(x[0]) <= t) cur = x;
    hov.hidden = false; tip.hidden = false;
    hov.querySelector('.hl').setAttribute('x1', sx); hov.querySelector('.hl').setAttribute('x2', sx);
    hov.querySelector('.hc').setAttribute('cx', sx); hov.querySelector('.hc').setAttribute('cy', Y(cur[1]));
    tip.innerHTML = `<strong>${money(cur[1], p.mena)}</strong><span>${new Date(t).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'long', year: 'numeric' })}</span>`;
    const px = (sx / W) * r.width;
    tip.style.left = `${Math.min(Math.max(px, 70), r.width - 70)}px`;
    tip.style.top = `${(Y(cur[1]) / H) * r.height}px`;
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerleave', () => { hov.hidden = true; tip.hidden = true; });
}

/* ---------- přidání ---------- */
$('#addOpen').addEventListener('click', () => {
  const sec = $('#add');
  sec.hidden = !sec.hidden;
  if (!sec.hidden) $('#addForm').elements.odkaz.focus();
});
$('#addForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const url = f.elements.odkaz.value.trim();
  const lim = f.elements.hranice.value.trim().replace(/\s|Kč/gi, '').replace(',', '.');
  const msg = $('#addMsg');
  if (!/^https?:\/\/\S+\.\S+/.test(url)) { msg.textContent = 'Vložte celý odkaz na stránku produktu (začíná https://).'; msg.className = 'msg err'; return; }
  if (lim && !(+lim > 0)) { msg.textContent = 'Hlídanou cenu napište jako číslo, např. 1299.'; msg.className = 'msg err'; return; }
  const known = products.find((p) => p.url.replace(/\/$/, '') === url.replace(/[#?].*$/, '').replace(/\/$/, ''));
  window.open(issueUrl('sledovat.yml', { title: `Sledovat: ${host(url)}`, odkaz: url, hranice: lim }), '_blank', 'noopener');
  msg.textContent = known ? 'Tenhle produkt už sleduji, formulář na GitHubu změní jeho hranici.' : 'Formulář je otevřený v nové kartě. Po odeslání se produkt objeví tady do pár minut.';
  msg.className = 'msg ok';
});

load();
