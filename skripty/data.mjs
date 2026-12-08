// Společná práce s daty: data/produkty.json a data/historie/<id>.json
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";

const ROOT = new URL("../data/", import.meta.url);
const PRODUKTY = new URL("produkty.json", ROOT);
const hist = (id) => new URL(`historie/${id}.json`, ROOT);

export const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
export const idFor = (url) => createHash("sha1").update(normalizeUrl(url)).digest("hex").slice(0, 10);

/** Odstraní sledovací parametry (utm_…, gclid…) a #kotvu, aby stejný produkt nebyl dvakrát. */
export function normalizeUrl(url) {
  const u = new URL(String(url).trim());
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|gclid|fbclid|srsltid|mc_|ref$)/i.test(k)) u.searchParams.delete(k);
  return u.href;
}

export async function loadProducts() {
  try { return JSON.parse(await readFile(PRODUKTY, "utf8")); }
  catch { return { aktualizovano: null, produkty: [] }; }
}
export async function saveProducts(db) {
  db.produkty.sort((a, b) => a.pridano.localeCompare(b.pridano));
  await writeFile(PRODUKTY, JSON.stringify(db, null, 2) + "\n");
}

export async function loadHistory(id) {
  try { return JSON.parse(await readFile(hist(id), "utf8")); } catch { return []; }
}
/** Bod se uloží při změně ceny nebo dostupnosti, jinak nejvýš jednou za 20 hodin (aby graf měl souvislou čáru). */
export async function addPoint(id, cena, dostupnost) {
  const h = await loadHistory(id);
  const last = h[h.length - 1];
  const t = now();
  const changed = !last || last[1] !== cena || (last[2] || null) !== (dostupnost || null);
  const stale = !last || Date.parse(t) - Date.parse(last[0]) > 20 * 3600e3;
  if (!changed && !stale) return false;
  h.push(dostupnost ? [t, cena, dostupnost] : [t, cena]);
  // nejvýš 3 roky historie
  const cutoff = Date.now() - 3 * 365 * 864e5;
  while (h.length > 2 && Date.parse(h[0][0]) < cutoff) h.shift();
  await mkdir(new URL("historie/", ROOT), { recursive: true });
  await writeFile(hist(id), JSON.stringify(h) + "\n");
  return true;
}

export const fmt = (n, mena = "CZK") => new Intl.NumberFormat("cs-CZ", { style: "currency", currency: mena, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
