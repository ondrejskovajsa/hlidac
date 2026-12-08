// Vyčtení ceny ze stránky produktu.
// Čte strukturovaná data, která e-shopy publikují pro vyhledávače:
// 1) JSON-LD (schema.org Product → offers), 2) microdata itemprop="price", 3) meta product:price:amount / og:price:amount.
// Hlídač se představuje vlastním jménem a respektuje robots.txt. Obchody, které automaty blokují, nehlídáme.

export const UA = "HlidacCen/1.0 (+https://hlidac.ondrejskovajsa.cz; osobni hlidani cen, par dotazu denne)";

const decode = (s) => String(s ?? "")
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, "&")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

/** "1 299,90 Kč" / "1299.9" / 1299.9 → 1299.9 */
export function parsePrice(v) {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  let s = String(v ?? "").replace(/[^\d.,-]/g, "");
  if (!s) return null;
  // strojový zápis "529.0000" (jedna tečka, jiný počet číslic než 3 → nejde o tisíce)
  const plain = s.match(/^\d+\.(\d+)$/);
  if (plain && plain[1].length !== 3) { const n = parseFloat(s); return n > 0 ? n : null; }
  // desetinný oddělovač je ten poslední, pokud za ním jsou 1–2 číslice
  const m = s.match(/[.,](\d{1,2})$/);
  if (m) s = s.slice(0, -m[0].length).replace(/[.,]/g, "") + "." + m[1];
  else s = s.replace(/[.,]/g, "");
  const n = parseFloat(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function* walk(node) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { for (const n of node) yield* walk(n); return; }
  yield node;
  for (const k of Object.keys(node)) if (node[k] && typeof node[k] === "object") yield* walk(node[k]);
}
const isType = (n, t) => [].concat(n["@type"] || []).some((x) => String(x).toLowerCase() === t);
const availability = (a) => {
  const s = String(a || "").toLowerCase();
  if (!s) return null;
  if (/instock|limitedavailability|onlineonly/.test(s)) return "skladem";
  if (/preorder|presale|backorder/.test(s)) return "na objednávku";
  if (/outofstock|soldout|discontinued/.test(s)) return "nedostupné";
  return null;
};

function fromJsonLd(html) {
  const found = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch { try { data = JSON.parse(decode(m[1]).trim()); } catch { continue; } }
    for (const n of walk(data)) {
      // Product, ale i Book, Vehicle apod.: rozhoduje, že má nabídku s cenou (ne objednávka nebo recenze)
      if (!n.offers || isType(n, "order") || isType(n, "aggregaterating")) continue;
      const offers = [].concat(n.offers || []).flatMap((o) => [o, ...[].concat(o?.offers || [])]);
      for (const o of offers) {
        if (!o || typeof o !== "object") continue;
        const spec = [].concat(o.priceSpecification || [])[0];
        const price = parsePrice(o.price ?? o.lowPrice ?? spec?.price);
        if (!price) continue;
        const img = [].concat(n.image || [])[0];
        found.push({
          cena: price, mena: o.priceCurrency || spec?.priceCurrency || null,
          dostupnost: availability(o.availability), nazev: n.name ? decode(n.name) : null,
          obrazek: (img && (img.url || img)) || null, zdroj: "json-ld",
        });
        break;
      }
    }
  }
  // víc různých produktů na jedné stránce = výpis kategorie, ne stránka produktu
  const names = new Set(found.map((f) => (f.nazev || "").toLowerCase()).filter(Boolean));
  if (names.size > 1) throw new Error("Tohle vypadá jako kategorie nebo výpis více produktů. Pošlete odkaz přímo na stránku jednoho produktu.");
  return found[0] || null;
}

const attr = (tag, name) => decode((tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, "i")) || [])[1]);
function meta(html, key) {
  for (const t of html.match(/<meta\b[^>]*>/gi) || []) {
    const k = attr(t, "property") || attr(t, "name") || attr(t, "itemprop");
    if (k && k.toLowerCase() === key) return attr(t, "content");
  }
  return null;
}

function fromMicrodata(html) {
  const tag = (html.match(/<[^>]+itemprop=["']price["'][^>]*>/i) || [])[0];
  if (!tag) return null;
  const after = html.slice(html.indexOf(tag) + tag.length).match(/^([^<]{1,40})</);
  const price = parsePrice(attr(tag, "content") || (after && after[1]));
  if (!price) return null;
  const curTag = (html.match(/<[^>]+itemprop=["']priceCurrency["'][^>]*>/i) || [])[0];
  return { cena: price, mena: curTag ? attr(curTag, "content") : null, zdroj: "microdata" };
}

function fromMeta(html) {
  const price = parsePrice(meta(html, "product:price:amount") || meta(html, "og:price:amount"));
  if (!price) return null;
  return { cena: price, mena: meta(html, "product:price:currency") || meta(html, "og:price:currency"), zdroj: "meta" };
}

/** Vrátí { cena, mena, dostupnost, nazev, obrazek, zdroj } nebo vyhodí chybu s českým popisem. */
export function extract(html) {
  const r = fromJsonLd(html) || fromMicrodata(html) || fromMeta(html);
  if (!r) throw new Error("Na stránce jsem nenašel cenu ve strukturovaných datech (JSON-LD, microdata ani meta).");
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  return {
    cena: r.cena, mena: (r.mena || "CZK").toUpperCase(), dostupnost: r.dostupnost || null,
    nazev: (r.nazev || meta(html, "og:title") || title || "").replace(/\s+/g, " ").trim().slice(0, 160),
    obrazek: r.obrazek || meta(html, "og:image") || null, zdroj: r.zdroj,
  };
}

/* ---------- robots.txt ---------- */
const robotsCache = new Map();

export function parseRobots(txt, bot = "hlidaccen") {
  const groups = [];
  let cur = null, lastWasAgent = false;
  for (const raw of String(txt).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === "user-agent") {
      if (!lastWasAgent) groups.push(cur = { agents: [], rules: [] });
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur || (key !== "allow" && key !== "disallow") || !val) continue;
    const anchored = val.endsWith("$");
    const body = (anchored ? val.slice(0, -1) : val).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    cur.rules.push({ allow: key === "allow", re: new RegExp("^" + body + (anchored ? "$" : "")), len: val.length });
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && bot.includes(a)));
  return (mine.length ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
}

export function robotsAllows(rules, pathAndQuery) {
  let best = null;
  for (const r of rules) {
    if (!r.re.test(pathAndQuery)) continue;
    if (!best || r.len > best.len || (r.len === best.len && r.allow)) best = r;
  }
  return !best || best.allow;
}

async function allowedByRobots(url) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    let txt = "";
    try {
      const r = await fetch(u.origin + "/robots.txt", { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10000) });
      if (r.ok) txt = await r.text();
    } catch { /* robots.txt nedostupný = bez omezení */ }
    robotsCache.set(u.origin, parseRobots(txt));
  }
  return robotsAllows(robotsCache.get(u.origin), u.pathname + u.search);
}

/* ---------- stažení ---------- */
export async function fetchPrice(url, { timeout = 25000 } = {}) {
  if (!/^https?:\/\//i.test(url)) throw new Error("Odkaz musí začínat http:// nebo https://.");
  if (!(await allowedByRobots(url))) throw new Error("Obchod v robots.txt automatické stahování této stránky zakazuje.");
  let res;
  try {
    res = await fetch(url, {
      redirect: "follow", signal: AbortSignal.timeout(timeout),
      headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml", "Accept-Language": "cs-CZ,cs;q=0.9" },
    });
  } catch (e) {
    throw new Error(e.name === "TimeoutError" ? "Obchod neodpověděl včas." : "Stránku se nepodařilo stáhnout.");
  }
  if (!res.ok) {
    throw new Error(res.status === 403 || res.status === 429
      ? `Obchod automatické dotazy blokuje (${res.status}), tenhle obchod hlídat nejde.`
      : `Obchod odpověděl chybou ${res.status}.`);
  }
  return extract(await res.text());
}
