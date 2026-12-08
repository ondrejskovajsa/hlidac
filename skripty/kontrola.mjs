// Pravidelná kontrola cen (spouští GitHub Actions každých 6 hodin).
import { fetchPrice } from "./cena.mjs";
import { loadProducts, saveProducts, addPoint, now, fmt } from "./data.mjs";
import { notify } from "./upozorneni.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const db = await loadProducts();
const lastHit = new Map(); // ohleduplnost: mezi dotazy na stejný obchod aspoň 4 s
let ok = 0, fail = 0;

for (const p of db.produkty) {
  if (p.aktivni === false) continue;
  const host = new URL(p.url).host;
  const wait = 4000 - (Date.now() - (lastHit.get(host) || 0));
  if (wait > 0) await sleep(wait);
  lastHit.set(host, Date.now());

  let r;
  try {
    r = await fetchPrice(p.url);
  } catch (e) {
    fail++;
    p.chyba = { t: now(), zprava: e.message, pocet: (p.chyba?.pocet || 0) + 1 };
    console.log(`✗ ${p.nazev.slice(0, 50)}: ${e.message}`);
    continue;
  }
  ok++;
  const predtim = p.posledni?.cena ?? null;
  p.chyba = null;
  p.mena = r.mena;
  if (r.obrazek && !p.obrazek) p.obrazek = r.obrazek;
  p.posledni = { t: now(), cena: r.cena, dostupnost: r.dostupnost };
  await addPoint(p.id, r.cena, r.dostupnost);
  console.log(`✓ ${p.nazev.slice(0, 50)}: ${fmt(r.cena, r.mena)}${predtim && predtim !== r.cena ? ` (předtím ${fmt(predtim, r.mena)})` : ""}`);

  // upozornění: s hranicí jednou při spadnutí pod ni (znovu až po návratu nad hranici),
  // bez hranice při zlevnění aspoň o 5 % oproti minulé kontrole
  if (p.hranice) {
    if (r.cena <= p.hranice && !p.upozorneno) {
      const kam = await notify(p, r.cena, predtim);
      p.upozorneno = true;
      console.log(`  → pod hranicí ${fmt(p.hranice, r.mena)}, upozornění: ${kam.join(", ") || "nic (chybí token)"}`);
    } else if (r.cena > p.hranice) p.upozorneno = false;
  } else if (predtim && r.cena <= predtim * 0.95) {
    const kam = await notify(p, r.cena, predtim);
    console.log(`  → zlevnění o ${Math.round((1 - r.cena / predtim) * 100)} %, upozornění: ${kam.join(", ") || "nic"}`);
  }
}

db.aktualizovano = now();
await saveProducts(db);
console.log(`Hotovo: ${ok} v pořádku, ${fail} chyb.`);
