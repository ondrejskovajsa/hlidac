// Přidání / úprava / odebrání produktu podle issue (formuláře „Sledovat produkt“ a „Přestat sledovat“).
// Spouští ho workflow jen pro issue od vlastníka repozitáře. Text issue přichází přes proměnné prostředí, nikdy přes příkazovou řádku.
import { execFile } from "node:child_process";
import { fetchPrice } from "./cena.mjs";
import { loadProducts, saveProducts, addPoint, idFor, normalizeUrl, now, fmt } from "./data.mjs";
import { rm } from "node:fs/promises";

const body = process.env.ISSUE_BODY || "";
const title = process.env.ISSUE_TITLE || "";
const labels = (process.env.ISSUE_LABELS || "").split(",").map((s) => s.trim());
const num = process.env.ISSUE_NUMBER;
const repo = process.env.GITHUB_REPOSITORY;

const gh = (args) => new Promise((resolve) => execFile("gh", args, { encoding: "utf8" }, (e, out, err) => {
  if (e) console.error(err || e.message);
  resolve(out);
}));
async function reply(text, ok) {
  console.log(text);
  if (!num || !repo) return;
  await gh(["issue", "comment", num, "--repo", repo, "--body", text]);
  await gh(["issue", "close", num, "--repo", repo, "--reason", ok ? "completed" : "not planned"]);
}

/** Pole z issue formuláře: "### Nadpis\n\nhodnota" */
function field(name) {
  const re = new RegExp(`###\\s*${name}[^\\n]*\\n+([\\s\\S]*?)(?=\\n###|$)`, "i");
  const v = (body.match(re) || [])[1]?.trim() || "";
  return v === "_No response_" ? "" : v;
}
const firstUrl = (s) => (String(s).match(/https?:\/\/[^\s)>\]]+/) || [])[0] || "";

const db = await loadProducts();

if (labels.includes("prestat")) {
  const target = field("Produkt") || title;
  const id = (target.match(/\b[0-9a-f]{10}\b/) || [])[0];
  const url = firstUrl(target);
  const p = db.produkty.find((x) => x.id === id || (url && x.url === normalizeUrl(url)));
  if (!p) { await reply("Tenhle produkt ve sledovaných nevidím. Pošlete jeho odkaz nebo ID z webu hlídače.", false); process.exit(0); }
  db.produkty = db.produkty.filter((x) => x !== p);
  await rm(new URL(`../data/historie/${p.id}.json`, import.meta.url), { force: true });
  await saveProducts(db);
  await reply(`Přestal jsem sledovat **${p.nazev}** a smazal jeho historii.`, true);
  process.exit(0);
}

// sledovat / upravit hranici
const raw = firstUrl(field("Odkaz na produkt") || body);
if (!raw) { await reply("V issue jsem nenašel odkaz na produkt (musí začínat https://).", false); process.exit(0); }
let url;
try { url = normalizeUrl(raw); } catch { await reply("Odkaz na produkt není platná adresa.", false); process.exit(0); }
const limitRaw = field("Hlídaná cena").replace(/\s|Kč|CZK|€|EUR/gi, "").replace(",", ".");
const hranice = limitRaw ? Number(limitRaw) : null;
if (limitRaw && !(hranice > 0)) { await reply(`Hlídanou cenu „${field("Hlídaná cena")}“ nerozumím. Napište jen číslo, např. 1299.`, false); process.exit(0); }

const existing = db.produkty.find((p) => p.url === url);
let r;
try { r = await fetchPrice(url); }
catch (e) {
  await reply(`Tenhle produkt hlídat nejde: ${e.message}\n\nHlídač čte jen obchody, které automatické dotazy dovolují a mají cenu ve strukturovaných datech (většina menších a středních e-shopů). Velké obchody jako Alza nebo Allegro roboty blokují.`, false);
  process.exit(0);
}

if (existing) {
  existing.hranice = hranice;
  existing.upozorneno = false;
  existing.aktivni = true;
  existing.posledni = { t: now(), cena: r.cena, dostupnost: r.dostupnost };
  await addPoint(existing.id, r.cena, r.dostupnost);
  await saveProducts(db);
  await reply(`Upraveno: **${existing.nazev}**, teď ${fmt(r.cena, r.mena)}. ${hranice ? `Hranice ${fmt(hranice, r.mena)}.` : "Bez hranice, upozorním na zlevnění o 5 % a víc."}`, true);
  process.exit(0);
}

const p = {
  id: idFor(url), url, nazev: r.nazev || new URL(url).host, obrazek: r.obrazek, mena: r.mena,
  hranice, upozorneno: false, aktivni: true, pridano: now(),
  posledni: { t: now(), cena: r.cena, dostupnost: r.dostupnost }, chyba: null,
};
db.produkty.push(p);
await addPoint(p.id, r.cena, r.dostupnost);
await saveProducts(db);
await reply([
  `Sleduji **${p.nazev}**.`,
  "",
  `Aktuální cena: **${fmt(r.cena, r.mena)}**${r.dostupnost ? ` (${r.dostupnost})` : ""}`,
  hranice ? `Upozorním, až cena klesne na ${fmt(hranice, r.mena)} nebo níž.` : "Bez hranice: upozorním na každé zlevnění o 5 % a víc.",
  "",
  `[Graf ceny](https://hlidac.ondrejskovajsa.cz/#${p.id})`,
].join("\n"), true);
