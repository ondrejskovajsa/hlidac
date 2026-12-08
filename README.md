# Hlídač cen

Sleduje ceny vybraných produktů v e-shopech, kreslí graf vývoje ceny a pošle upozornění, když cena spadne pod nastavenou hranici.

Běží na **https://hlidac.ondrejskovajsa.cz**. Bez serveru: ceny každých 6 hodin kontroluje GitHub Actions a ukládá je do `data/`.

## Jak přidat produkt
Na webu tlačítko **Sledovat produkt** (nebo zde *Issues → New issue → Sledovat produkt*). Workflow `spravovat.yml` zpracuje jen issue od vlastníka repozitáře: stáhne stránku, ověří cenu, přidá produkt a issue zavře s komentářem.

## Upozornění
- **E-mail:** při zlevnění pod hranici vznikne issue se štítkem `zlevneni` a GitHub pošle e-mail.
- **Push do mobilu (volitelné):** nainstalujte aplikaci [ntfy](https://ntfy.sh), přihlaste se k odběru vlastního tajného tématu a jeho název uložte jako secret `NTFY_TOPIC` (Settings → Secrets and variables → Actions).

## Jak čte ceny
Ze strukturovaných dat, která obchody publikují pro vyhledávače (JSON-LD `offers`, microdata `itemprop="price"`, meta `product:price:amount`). Hlídač se představuje jako `HlidacCen/1.0`, respektuje `robots.txt` a obchody, které automatické dotazy blokují, nehlídá.

- `skripty/cena.mjs` – stažení stránky a vyčtení ceny
- `skripty/kontrola.mjs` – pravidelná kontrola (`.github/workflows/kontrola.yml`)
- `skripty/spravovat.mjs` – přidání / odebrání podle issue (`.github/workflows/spravovat.yml`)
- `index.html`, `app.js`, `style.css` – web s grafy, bez závislostí
