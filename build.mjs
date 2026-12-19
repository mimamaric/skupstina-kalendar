// Skupštinski kalendar → ICS (po karticama)
// Pokretanje: node build.mjs   (Node 20+, bez dodatnih paketa)
// Rezultat: folder ./public sa .ics fajlovima i index.html stranicom

import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const BASE = process.env.SKUPSTINA_BASE || "https://www.parlament.gov.rs"; // promenljiva služi samo za testiranje
const DAYS_BACK = 30;    // koliko dana unazad zadržavamo događaje
const DAYS_AHEAD = 90;   // koliko dana unapred tražimo najave
const DEFAULT_MINUTES = 60; // sajt ne navodi kraj događaja

// Kartice, isto kao na sajtu (šifre kategorija iz filtera na stranici kalendara)
export const TABS = [
  { id: "sve",        title: "Svi događaji", cats: "0" },
  { id: "zasedanja",  title: "Zasedanja",    cats: "28,2,5" },
  { id: "odbori",     title: "Odbori",       cats: "14,16,3,15,21,25,23,24,19,17" },
  { id: "predsednik", title: "Predsednik",   cats: "7,8,27,6" },
  { id: "ostalo",     title: "Ostalo",       cats: "35,34,12,10,13,38,37,9,4,26,18,20,29,15,11" },
];

const MONTHS = ["januar","februar","mart","april","maj","jun","jul","avgust","septembar","oktobar","novembar","decembar"];

// ---------- pomoćne funkcije ----------
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#039;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}
const stripTags = (s) => decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

// ---------- parsiranje odgovora sa sajta ----------
// Odgovor sadrži blokove <div id="taba1">…</div> … <div id="taba5">,
// u svakom <ul class="events"> sa <li class="date">utorak, 17. novembar</li>
// i stavkama <li> 10.00 - <a href=… title="Naziv (mesto)">…</a></li>
export function parseTabs(html, startYear, startMonth) {
  const result = {};
  const blocks = html.split(/<div[^>]+id="taba(\d+)"[^>]*>/i);
  for (let i = 1; i < blocks.length; i += 2) {
    result[+blocks[i]] = parseEvents(blocks[i + 1], startYear, startMonth);
  }
  return result;
}

export function parseEvents(block, startYear, startMonth) {
  const events = [];
  let current = null; // {y,m,d}
  const liRe = /<li([^>]*)>([\s\S]*?)<\/li>/gi;
  let m;
  while ((m = liRe.exec(block))) {
    const attrs = m[1], inner = m[2];
    if (/class="[^"]*\bnone\b/.test(attrs)) continue;
    if (/class="[^"]*\bdate\b/.test(attrs)) {
      const t = stripTags(inner).toLowerCase();
      const dm = t.match(/(\d{1,2})\.\s*([a-zčćšđž]+)/);
      if (!dm) { current = null; continue; }
      const month = MONTHS.indexOf(dm[2]) + 1;
      if (!month) { current = null; continue; }
      const year = month < startMonth ? startYear + 1 : startYear;
      current = { y: year, m: month, d: +dm[1] };
      continue;
    }
    if (!current) continue;

    const am = inner.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i);
    const a = am && [am[0], (am[1].match(/\bhref="([^"]*)"/i) || [])[1] || "", (am[1].match(/\btitle="([^"]*)"/i) || [])[1] || "", am[2]];
    let text = a ? decodeEntities(a[2]) || stripTags(a[3]) : "";
    if (!text) text = stripTags(inner);
    let link = a && a[1] && a[1] !== "#" ? new URL(decodeEntities(a[1]), BASE).href : "";

    const full = stripTags(inner);
    const tm = full.match(/^(\d{1,2})[.:](\d{2})\s*-?\s*/);
    let time = null;
    if (tm) {
      time = { h: +tm[1], min: +tm[2] };
      text = text.replace(/^(\d{1,2})[.:](\d{2})\s*-?\s*/, "");
    } else if (!a) {
      // stavka bez vremena: tekst pre/oko naziva (npr. "nakon sednice Odbora – …")
      text = full;
    } else {
      const before = stripTags(inner.slice(0, inner.search(/<a\b/i)));
      if (before && !text.startsWith(before)) text = `${before} ${text}`.trim();
    }

    // mesto je obično poslednja zagrada: "(Dom Narodne skupštine, … sala 2)"
    let location = "";
    const lm = text.match(/\s*\(([^()]*)\)\s*$/);
    if (lm) { location = lm[1].trim(); text = text.slice(0, lm.index).trim(); }

    text = text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    events.push({ date: { ...current }, time, title: text, location, link, multiday: /multi/i.test(attrs) });
  }
  return events;
}

// ---------- ICS ----------
function icsEscape(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}
function fold(line) {
  // linije duže od 75 bajtova se prelamaju (RFC 5545)
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = "", curLen = 0, limit = 75;
  for (const ch of line) {
    const l = Buffer.byteLength(ch);
    if (curLen + l > limit) { out.push(cur); cur = ""; curLen = 0; limit = 74; }
    cur += ch; curLen += l;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const VTIMEZONE = [
  "BEGIN:VTIMEZONE", "TZID:Europe/Belgrade",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST",
  "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET",
  "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE",
];

export function buildIcs(tab, events, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const L = [
    "BEGIN:VCALENDAR", "VERSION:2.0",
    "PRODID:-//skupstina-kalendar//Kalendar Narodne skupstine//SR",
    "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape("Skupština – " + tab.title)}`,
    "X-WR-TIMEZONE:Europe/Belgrade",
    `X-WR-CALDESC:${icsEscape("Kalendar Narodne skupštine Republike Srbije, kartica: " + tab.title + ". Izvor: parlament.gov.rs")}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H",
    ...VTIMEZONE,
  ];
  const seen = new Set();
  for (const e of events) {
    const { y, m, d } = e.date;
    const key = `${y}-${m}-${d}|${e.time ? e.time.h + ":" + e.time.min : "x"}|${e.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const uid = createHash("sha1").update(key).digest("hex").slice(0, 20) + "@skupstina-kalendar";
    L.push("BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${stamp}`);
    if (e.time) {
      const start = new Date(Date.UTC(y, m - 1, d, e.time.h, e.time.min));
      const end = new Date(start.getTime() + DEFAULT_MINUTES * 60000);
      const f = (t) => `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}T${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}00`;
      L.push(`DTSTART;TZID=Europe/Belgrade:${f(start)}`, `DTEND;TZID=Europe/Belgrade:${f(end)}`);
    } else {
      const s = new Date(Date.UTC(y, m - 1, d)), n = new Date(Date.UTC(y, m - 1, d + 1));
      const f = (t) => `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}`;
      L.push(`DTSTART;VALUE=DATE:${f(s)}`, `DTEND;VALUE=DATE:${f(n)}`, "TRANSP:TRANSPARENT");
    }
    L.push(`SUMMARY:${icsEscape(e.title)}`);
    if (e.location) L.push(`LOCATION:${icsEscape(e.location)}`);
    const desc = [e.time ? null : "Vreme nije precizirano u najavi.", e.link ? `Najava: ${e.link}` : null,
      `Kartica: ${tab.title}`, "Izvor: https://www.parlament.gov.rs/aktivnosti/kalendar.998.html"].filter(Boolean).join("\n");
    L.push(`DESCRIPTION:${icsEscape(desc)}`);
    if (e.link) L.push(`URL:${encodeURI(decodeURI(e.link))}`);
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}

// ---------- preuzimanje ----------
export function ajaxUrl(start, end) {
  const p = new URLSearchParams({ display: "list", startDate: ymd(start), endDate: ymd(end) });
  TABS.forEach((t, i) => { p.set(`cats${i + 1}`, t.cats); p.set(`title${i + 1}`, t.title); });
  return `${BASE}/php/calendar/calendar_ajax.php?${p.toString().replace(/%2C/g, ",")}`;
}

const UA = "Mozilla/5.0 (skupstina-kalendar; ICS za Outlook)";
const CAL_PAGE = `${BASE}/aktivnosti/kalendar.998.html`;
let cookie = "";

// Sajt vraća događaje samo uz kolačić sesije (PHPSESSID) koji se dobija
// otvaranjem stranice kalendara – bez njega je odgovor prazan.
async function openSession() {
  const res = await fetch(CAL_PAGE, { headers: { "User-Agent": UA, "Accept": "text/html" } });
  if (!res.ok) throw new Error(`Stranica kalendara je vratila ${res.status}`);
  await res.text();
  const set = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("set-cookie") || ""];
  cookie = set.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
  if (!/PHPSESSID=/.test(cookie)) console.warn("Upozorenje: sajt nije poslao PHPSESSID kolačić.");
}

async function fetchRange(start, end) {
  const res = await fetch(ajaxUrl(start, end), {
    headers: {
      "User-Agent": UA,
      "Accept": "text/html,*/*",
      "Referer": CAL_PAGE,
      "X-Requested-With": "XMLHttpRequest",
      ...(cookie ? { "Cookie": cookie } : {}),
    },
  });
  if (!res.ok) throw new Error(`Sajt je vratio ${res.status} za ${ymd(start)}–${ymd(end)}`);
  return res.text();
}

async function main() {
  const today = new Date();
  const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - DAYS_BACK));
  const to = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + DAYS_AHEAD));

  await openSession();

  // upit po mesecima, da godina u zaglavljima datuma bude jednoznačna
  const all = Object.fromEntries(TABS.map((_, i) => [i + 1, []]));
  for (let s = new Date(from); s <= to; ) {
    const monthEnd = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 0));
    const e = monthEnd < to ? monthEnd : to;
    const html = await fetchRange(s, e);
    const parsed = parseTabs(html, s.getUTCFullYear(), s.getUTCMonth() + 1);
    for (const [k, list] of Object.entries(parsed)) all[k]?.push(...list);
    s = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate() + 1));
    await new Promise((r) => setTimeout(r, 1000)); // pristojna pauza prema sajtu
  }

  const total = Object.values(all).reduce((a, l) => a + l.length, 0);
  if (total === 0) throw new Error("Nijedan događaj nije pronađen – moguće da je sajt promenio format. Stari fajlovi ostaju neizmenjeni.");

  await mkdir("public", { recursive: true });
  const summary = {};
  for (const [i, tab] of TABS.entries()) {
    await writeFile(`public/skupstina-${tab.id}.ics`, buildIcs(tab, all[i + 1]));
    summary[tab.id] = all[i + 1].length;
  }
  await copyFile("index.html", "public/index.html");
  await copyFile("og-image.png", "public/og-image.png").catch(() => console.warn("Nema og-image.png – link na mrežama biće bez slike."));
  await writeFile("public/status.json", JSON.stringify({ azurirano: new Date().toISOString(), dogadjaja: summary }, null, 2));
  console.log("Gotovo:", summary);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
