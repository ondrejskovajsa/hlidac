// Upozornění na zlevnění: issue na GitHubu (GitHub pošle e-mail) a volitelně push přes ntfy.sh
import { execFile } from "node:child_process";
import { fmt } from "./data.mjs";

const run = (cmd, args) => new Promise((resolve, reject) =>
  execFile(cmd, args, { encoding: "utf8" }, (err, out, errOut) => (err ? reject(new Error(errOut || err.message)) : resolve(out))));

export async function notify(p, cena, predtim) {
  const owner = process.env.GITHUB_REPOSITORY_OWNER;
  const proc = predtim ? Math.round((1 - cena / predtim) * 100) : null;
  const title = `Zlevněno: ${p.nazev.slice(0, 70)} za ${fmt(cena, p.mena)}`;
  const lines = [
    `**${p.nazev}**`,
    "",
    `Cena: **${fmt(cena, p.mena)}**` + (predtim ? ` (předtím ${fmt(predtim, p.mena)}, −${proc} %)` : ""),
    p.hranice ? `Vaše hranice: ${fmt(p.hranice, p.mena)}` : "Bez hranice: upozorňuji na zlevnění o 5 % a víc.",
    "",
    `[Otevřít v obchodě](${p.url}) · [Graf ceny](https://hlidac.ondrejskovajsa.cz/#${p.id})`,
    "",
    owner ? `@${owner}` : "",
  ];
  const done = [];
  if (process.env.GH_TOKEN && process.env.GITHUB_REPOSITORY) {
    try {
      await run("gh", ["issue", "create", "--repo", process.env.GITHUB_REPOSITORY, "--title", title,
        "--body", lines.join("\n"), "--label", "zlevneni", ...(owner ? ["--assignee", owner] : [])]);
      done.push("issue");
    } catch (e) { console.error("Issue se nepodařilo vytvořit:", e.message); }
  }
  const topic = process.env.NTFY_TOPIC;
  if (topic) {
    try {
      const r = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
        method: "POST",
        // hlavička s diakritikou musí být zakódovaná (RFC 2047), ntfy ji umí přečíst
        headers: { Title: `=?UTF-8?B?${Buffer.from(title).toString("base64")}?=`, Tags: "moneybag", Click: p.url },
        body: `${p.nazev}\n${fmt(cena, p.mena)}${predtim ? ` (předtím ${fmt(predtim, p.mena)})` : ""}`,
      });
      if (r.ok) done.push("ntfy");
    } catch (e) { console.error("ntfy selhalo:", e.message); }
  }
  return done;
}
