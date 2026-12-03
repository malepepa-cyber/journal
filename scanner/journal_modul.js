/* ====================== RSI-Scanner ======================
   Idee und Entwicklung: Patrick Sterlzig
   Kurse: täglich per GitHub Actions in den Branch "daten" geladen (scanner/rsi_scanner.py), alle Werte in Euro.
   kurse.json.gz = Tageskurse (5 Jahre), kurse_h.json.gz = 2h-/4h-Kerzen (1 Jahr, wird erst bei Bedarf geladen).
   Auswertung, Signale, Watchlist und Überwachung der offenen Positionen laufen hier im Browser. */
const REPO = 'malepepa-cyber/journal';
const KURS_URL = `https://raw.githubusercontent.com/${REPO}/daten/kurse.json.gz`;
const KURS_H_URL = `https://raw.githubusercontent.com/${REPO}/daten/kurse_h.json.gz`;
const WATCH_URL = `https://github.com/${REPO}/edit/main/scanner/watchlist.txt`;
const ACTIONS_URL = `https://github.com/${REPO}/actions/workflows/kurse.yml`;
const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
const CREDIT = 'Idee und Entwicklung: Patrick Sterlzig';
const TF = { w: 'Woche', d: 'Tag', h4: '4 Stunden', h2: '2 Stunden' };
const RSI_STD = { tf: 'd', kauf: 30, verkauf: 70, periode: 14, modus: 'unter', zeitraum: '5', trend: '0', minz: 0, frisch: 5 };
const RSI = { status: 'leer', fehler: '', meta: null, A: [], laeuft: null, hStatus: 'leer', hFehler: '', hMeta: null, hLaeuft: null,
  E: { ...RSI_STD }, filt: '', grp: '', such: '', sortK: null, sortAuf: false, sel: null, selZ: null, ro: null, gh: '' };
try { Object.assign(RSI.E, JSON.parse(localStorage.getItem('rsiEinst') || '{}')); } catch { }
if (!TF[RSI.E.tf]) RSI.E.tf = 'd';
const SIGTXT = { KAUFEN: 'Kaufsignal', VERKAUFEN: 'Verkaufsignal', HALTEN: 'Zyklus offen', NAH: 'Nahe Kaufzone' };
const SIGCLS = { KAUFEN: 'good', VERKAUFEN: 'bad', HALTEN: 'open', NAH: 'mid' };
const pz = (x, d = 1) => x == null || isNaN(x) ? '<span class="mut">–</span>' : `<span class="${sc(x)}">${x > 0 ? '+' : ''}${nf(d).format(x)} %</span>`;
const n2 = (x, d = 2) => x == null || isNaN(x) ? '–' : nf(d).format(x);
const mittelW = v => v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
const istStd = () => RSI.E.tf === 'h2' || RSI.E.tf === 'h4';
/* Zeitachse in Minuten seit 1970 (UTC). Datum/Uhrzeit werden in der Zeitzone des Geräts angezeigt. */
const zDatum = m => { const d = new Date(m * 6e4); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };
const zZeit = m => { if (m == null) return '–'; if (!istStd()) return zDatum(m); const d = new Date(m * 6e4); return `${zDatum(m).slice(0, 6)}${String(d.getFullYear()).slice(2)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const dtT = m => m == null ? '–' : zDatum(m);
const dauer = min => min == null ? '–' : min < 2 * 1440 ? Math.max(1, Math.round(min / 60)) + ' Std.' : Math.round(min / 1440) + ' Tage';
const entpacken = (x0, dx, f = 1) => { const x = [x0 * f]; for (const d of dx) x.push(x[x.length - 1] + d * f); return x; };
const gzJson = async r => JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text());

async function rsiLaden(neu = false) {
  if (RSI.laeuft && !neu) return RSI.laeuft;
  RSI.status = 'laedt'; RSI.fehler = '';
  if (neu) { RSI.hStatus = 'leer'; RSI.hLaeuft = null; }
  RSI.laeuft = (async () => {
    try {
      const r = await fetch(KURS_URL + '?h=' + Math.floor(Date.now() / 36e5) + (neu ? '&n=' + Date.now() : ''), { cache: neu ? 'reload' : 'default' });
      if (r.status === 404) throw new Error('Es liegen noch keine Kursdaten vor. GitHub lädt sie beim ersten Mal in etwa 5–10 Minuten.');
      if (!r.ok) throw new Error('Kursdaten nicht erreichbar (HTTP ' + r.status + ').');
      if (!('DecompressionStream' in window)) throw new Error('Dieser Browser ist zu alt, um die Kursdatei zu lesen. Bitte Chrome, Edge, Firefox oder Safari aktualisieren.');
      const d = await gzJson(r);
      RSI.meta = d.meta;
      RSI.A = d.aktien.map(a => {
        const x = entpacken(a.d0, a.dd, 1440), c = a.c;
        const o = { t: String(a.t), n: String(a.n), g: String(a.g), w: String(a.w || 'EUR'), i: a.i ? String(a.i) : '', d: { x, c }, kursTag: c[c.length - 1], datumTag: x[x.length - 1] };
        const wx = [], wc = [];   // Wochenkerzen: letzter Schlusskurs je Kalenderwoche (Mo–So)
        for (let k = 0; k < x.length; k++) { const wo = Math.floor((x[k] / 1440 + 3) / 7); if (k && Math.floor((x[k - 1] / 1440 + 3) / 7) === wo) { wx[wx.length - 1] = x[k]; wc[wc.length - 1] = c[k]; } else { wx.push(x[k]); wc.push(c[k]); } }
        o.wk = { x: wx, c: wc };   // a.w = Originalwährung (Text), Wochenkerzen liegen in a.wk
        return o;
      });
      RSI.status = 'ok'; rsiAlleNeu(); rsiKurseAuto();
      if (istStd()) rsiStundenLaden();
    } catch (e) { RSI.status = 'fehler'; RSI.fehler = e.message || String(e); RSI.laeuft = null; }
    if (S.unlocked && ['rsi', 'home', 'stocks'].includes(S.tab)) render();
  })();
  return RSI.laeuft;
}
async function rsiStundenLaden() {
  if (RSI.hLaeuft) return RSI.hLaeuft;
  RSI.hStatus = 'laedt'; RSI.hFehler = '';
  RSI.hLaeuft = (async () => {
    try {
      const r = await fetch(KURS_H_URL + '?h=' + Math.floor(Date.now() / 36e5));
      if (r.status === 404) throw new Error('Die 2h-/4h-Kurse werden beim nächsten Kursabruf erstellt (ca. 10 Minuten nach der Änderung, sonst jeden Abend).');
      if (!r.ok) throw new Error('Stundenkurse nicht erreichbar (HTTP ' + r.status + ').');
      const d = await gzJson(r);
      RSI.hMeta = d.meta;
      const m = new Map(d.aktien.map(h => [h.t, h]));
      RSI.A.forEach(a => { const h = m.get(a.t); a.h2 = h ? { x: entpacken(h.h2.m0, h.h2.dm), c: h.h2.c } : null; a.h4 = h ? { x: entpacken(h.h4.m0, h.h4.dm), c: h.h4.c } : null; });
      RSI.hStatus = 'ok'; rsiAlleNeu();
    } catch (e) { RSI.hStatus = 'fehler'; RSI.hFehler = e.message || String(e); RSI.hLaeuft = null; }
    if (S.unlocked && S.tab === 'rsi') render();
  })();
  return RSI.hLaeuft;
}

/* ---- Berechnung ---- */
function rsiBerechnen(c, p) {
  const r = new Array(c.length).fill(null); let g = 0, l = 0;
  for (let i = 1; i < c.length; i++) {
    const d = c[i] - c[i - 1], up = d > 0 ? d : 0, dn = d < 0 ? -d : 0;
    if (i <= p) { g += up; l += dn; if (i < p) continue; g /= p; l /= p; }
    else { g = (g * (p - 1) + up) / p; l = (l * (p - 1) + dn) / p; }
    r[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return r;
}
function smaBerechnen(c, p) { const r = new Array(c.length).fill(null); let s = 0; for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= p) s -= c[i - p]; if (i >= p - 1) r[i] = s / p; } return r; }
function rsiZyklus(a, i, j) {
  const c = a.c; let tp = i;
  for (let k = i; k <= j; k++) if (c[k] < c[tp]) tp = k;
  let hoch = c[tp]; for (let k = tp; k <= j; k++) if (c[k] > hoch) hoch = c[k];
  return { ki: i, vi: j, kd: a.x[i], kk: c[i], vd: a.x[j], vk: c[j], gewinn: (c[j] / c[i] - 1) * 100, th: (hoch / c[tp] - 1) * 100, minus: (c[tp] / c[i] - 1) * 100, min: a.x[j] - a.x[i] };
}
const LEER = { r: [], sma: null, start: 0, zyklen: [], offen: null, signal: '', rsi: null, kurs: null, datum: null, offen_g: null, anzahl: 0, avg: null, treffer: null, avg_th: null, avg_min: null, avg_minus: null, strat: null, halten: null };
function rsiAuswerten(a) {
  const E = RSI.E, src = E.tf === 'w' ? a.wk : E.tf === 'd' ? a.d : a[E.tf];
  if (!src || src.c.length < +E.periode + 5) return Object.assign(a, LEER, { x: [], c: [], aus: true });
  a.x = src.x; a.c = src.c; a.aus = false;
  const c = a.c, n = c.length, r = rsiBerechnen(c, +E.periode);
  const sma = +E.trend ? smaBerechnen(c, +E.trend) : null;
  const grenze = a.x[n - 1] - Math.round(+E.zeitraum * 365.25 * 1440);
  let start = a.x.findIndex(t => t >= grenze); if (start < 1) start = 1;
  const Z = []; let offen = null, unten = false;
  for (let i = start; i < n; i++) {
    if (r[i] == null) continue;
    if (offen == null) {
      const ok = !sma || (sma[i] != null && c[i] > sma[i]);
      if (E.modus === 'dreht') { if (r[i] <= E.kauf) unten = true; else if (unten) { unten = false; if (ok) offen = i; } }
      else if (r[i] <= E.kauf && ok) offen = i;
    } else if (r[i] >= E.verkauf) { Z.push(rsiZyklus(a, offen, i)); offen = null; }
  }
  const op = offen != null ? { ...rsiZyklus(a, offen, n - 1), offen: true } : null;
  const g = Z.map(z => z.gewinn), letzte = n - E.frisch, rsi = r[n - 1];
  let signal = '';
  if (op && op.ki >= letzte) signal = 'KAUFEN';
  else if (Z.length && Z[Z.length - 1].vi >= letzte) signal = 'VERKAUFEN';
  else if (op) signal = 'HALTEN';
  else if (rsi != null && rsi <= E.kauf + 5) signal = 'NAH';
  return Object.assign(a, {
    r, sma, start, zyklen: Z, offen: op, signal, rsi, kurs: c[n - 1], datum: a.x[n - 1], offen_g: op ? op.gewinn : null,
    anzahl: Z.length, avg: mittelW(g), treffer: g.length ? g.filter(x => x > 0).length / g.length * 100 : null,
    avg_th: mittelW(Z.map(z => z.th)), avg_min: mittelW(Z.map(z => z.min)), avg_minus: mittelW(Z.map(z => z.minus)),
    strat: g.length ? (g.reduce((p, x) => p * (1 + x / 100), 1) - 1) * 100 : null, halten: (c[n - 1] / c[start] - 1) * 100,
  });
}
function rsiAlleNeu() { RSI.A.forEach(rsiAuswerten); }
const rsiAktiv = () => RSI.A.filter(a => !a.aus);

/* ---- Zuordnung Journal-Aktie -> Kurs-Kennung ---- */
const rsiNorm = s => normName(String(s || '').replace(/\b(ag|se|inc|corp|corporation|co|ltd|plc|nv|n\.v|sa|s\.a|spa|kgaa|holding|holdings|group|class [a-c]|namens-?aktien|inhaber-?aktien|vz|st|o\.n|adr|reg|registered shares?|shares?)\b\.?/gi, ' '));
const istIsin = s => /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(String(s || ''));
const rsiAktie = t => RSI.A.find(a => a.t === t) || null;
const rsiPerIsin = isin => (isin && (RSI.A.find(a => a.i === isin) || rsiAktie((RSI.meta?.isin || {})[isin]))) || null;
/* Liefert die Yahoo-Kennung – oder die ISIN, solange es für sie noch keine Kurse gibt */
function rsiTicker(name, isin) {
  const map = S.data.settings.rsiMap || {}, k = normName(name);
  if (map[k]) { const v = map[k]; if (istIsin(v)) { const a = rsiPerIsin(v); return a ? a.t : v; } return v; }
  if (k in map) return null;
  if (isin) { const a = rsiPerIsin(isin); if (a) return a.t; }
  const n = rsiNorm(name); if (n.length < 3) return null;
  let best = null;
  for (const a of RSI.A) {
    const m = rsiNorm(a.n); if (m.length < 3) continue;
    if (m === n) return a.t;
    if (!best && Math.min(m.length, n.length) >= 4 && (m.startsWith(n) || n.startsWith(m))) best = a.t;
  }
  return best || (isin && istIsin(isin) ? isin : null);
}
function rsiEinstellung(teil) { S.data.settings = { ...(S.data.settings || {}), ...teil, u: Date.now() }; }
function rsiZuordnen(name, ticker) { rsiEinstellung({ rsiMap: { ...(S.data.settings.rsiMap || {}), [normName(name)]: ticker || '' } }); }

function rsiDepot() {
  const alle = trades(), R = S._rp ? S._rp.R : null, g = new Map();
  for (const t of alle) {
    if (t.closed) continue;
    const k = R ? R(t) : t.name;
    if (!g.has(k)) g.set(k, { k, name: t.name, isin: '', qty: 0, inv: 0, ein: t.inDate });
    const o = g.get(k); if (t.isin) o.isin = String(t.isin).toUpperCase(); o.qty += +t.qty || 0; o.inv += t.inv || 0; if (t.inDate && t.inDate < o.ein) o.ein = t.inDate;
  }
  return [...g.values()].filter(o => o.qty > 1e-9).map(o => {
    const tk = RSI.status === 'ok' ? rsiTicker(o.name, o.isin) : null, a = tk ? rsiAktie(tk) : null;
    const avgK = o.inv / o.qty, perf = a ? (a.kursTag / avgK - 1) * 100 : null;
    const sig = !a || a.rsi == null ? '' : a.rsi >= RSI.E.verkauf ? 'VERKAUFEN' : a.rsi <= RSI.E.kauf ? 'TIEF' : 'HALTEN';
    return { ...o, tk, a, avgK, perf, sig, wert: a ? a.kursTag * o.qty : null };
  }).sort((x, y) => (x.sig === 'VERKAUFEN' ? 0 : 1) - (y.sig === 'VERKAUFEN' ? 0 : 1) || x.name.localeCompare(y.name));
}

/* ---- Kurse automatisch ins Journal (für alle Positionen mit Kurs-Kennung, immer Tagesschluss) ---- */
const rsiRund = x => +x.toFixed(x < 10 ? 3 : 2);
function rsiKurseAuto() {
  if (RSI.status !== 'ok' || !S.unlocked) return 0;
  let n = 0;
  for (const p of rsiDepot()) {
    if (!p.a) continue;
    const ziel = rsiRund(p.a.kursTag), alt = (S.data.cur || {})[p.k];
    if (!alt || Math.abs(alt.p - ziel) > 1e-9) { setCur(p.k, ziel); n++; }
  }
  if (n) commit(false);
  rsiGitHubPlanen();
  return n;
}
function rsiZuordnungGeaendert(input) {
  const v = input.value.trim().toUpperCase().replace(/\s/g, '');
  const a = !v ? null : istIsin(v) ? rsiPerIsin(v) : (rsiAktie(v) || RSI.A.find(x => x.n.toUpperCase() === v));
  rsiZuordnen(input.dataset.rname, istIsin(v) ? v : a ? a.t : v);
  if (v && !a && RSI.status === 'ok') alert(rsiToken() ? `Für „${v}“ gibt es noch keine Kurse. Die App gibt sie an GitHub weiter – in ca. 10 Minuten sind die Kurse da.` : `Für „${v}“ gibt es noch keine Kurse. Übernimm sie im Reiter „Scanner“ mit „Fehlende Aktien zu GitHub“ (oder richte unter „Mehr“ die GitHub-Verbindung ein, dann geht es automatisch).`);
  rsiKurseAuto(); commit(false); render();
}

/* ---- Watchlist (in den verschlüsselten Journal-Daten, wird mit Google Drive synchronisiert) ---- */
const rsiWatch = () => (S.data.settings.rsiWatch || []).filter(w => w && w.id);
const rsiWatchAktie = w => istIsin(w.id) ? rsiPerIsin(w.id) : rsiAktie(w.id);
const rsiWatchFuer = a => rsiWatch().find(w => w.id === a.t || (a.i && w.id === a.i)) || null;
function rsiWatchSetzen(liste) { rsiEinstellung({ rsiWatch: liste }); commit(false); rsiGitHubPlanen(true); }
function rsiStern(a) {
  const w = rsiWatchFuer(a);
  if (w) rsiWatchSetzen(rsiWatch().filter(x => x !== w));
  else rsiWatchSetzen([...rsiWatch(), { id: a.t, n: a.n, d: today(), p: rsiRund(a.kursTag) }]);
}
function rsiWatchNeu(id, name) {
  id = String(id || '').trim().toUpperCase().replace(/\s/g, ''); if (!id) return 'Bitte eine ISIN oder Kurs-Kennung eingeben.';
  if (!istIsin(id) && !/^[A-Z0-9][A-Z0-9.\-=^]{0,14}$/.test(id)) return 'Das sieht weder nach einer ISIN (z. B. DE000ZAL1111) noch nach einer Kurs-Kennung (z. B. ZAL.DE) aus.';
  const a = istIsin(id) ? rsiPerIsin(id) : rsiAktie(id);
  if (rsiWatch().some(w => w.id === id || (a && rsiWatchAktie(w) === a))) return 'Diese Aktie ist schon in der Watchlist.';
  rsiWatchSetzen([...rsiWatch(), { id, n: (name || '').trim() || (a ? a.n : id), d: today(), p: a ? rsiRund(a.kursTag) : null }]);
  return '';
}

/* ---- Abgleich mit GitHub (optional, Token mit Rechten nur für "Variables" und "Actions") ---- */
const rsiToken = () => (S.data && S.data.settings && S.data.settings.ghToken) || '';
function rsiGitHubText() {
  const z = new Map();
  for (const w of rsiWatch()) z.set(w.id, `${w.id} ${String(w.n || '').replace(/\s+/g, ' ')}`);
  for (const p of rsiDepot()) { const id = (p.a && (p.a.i || p.a.t)) || p.isin || (p.tk && !istIsin(p.tk) ? p.tk : '') || (istIsin(p.tk) ? p.tk : ''); if (id && !z.has(id)) z.set(id, `${id} ${p.name}`); }
  return [...z.values()].sort().join('\n');
}
let ghTimer;
function rsiGitHubPlanen(sofort = false) { if (!rsiToken() || RSI.status !== 'ok') return; clearTimeout(ghTimer); ghTimer = setTimeout(() => rsiGitHubAbgleich(), sofort ? 800 : 4000); }
async function rsiGitHubAbgleich(test = false) {
  const tok = rsiToken(); if (!tok) return 'Kein Token hinterlegt.';
  const text = rsiGitHubText();
  if (!test && text === S.data.settings.ghStand) return '';
  const h = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' };
  const api = `https://api.github.com/repos/${REPO}/actions`;
  try {
    let r = await fetch(`${api}/variables/WATCHLIST`, { method: 'PATCH', headers: h, body: JSON.stringify({ name: 'WATCHLIST', value: text || '#' }) });
    if (r.status === 404) r = await fetch(`${api}/variables`, { method: 'POST', headers: h, body: JSON.stringify({ name: 'WATCHLIST', value: text || '#' }) });
    if (r.status === 401) throw new Error('Token ungültig oder abgelaufen.');
    if (r.status === 403) throw new Error('Dem Token fehlt das Recht „Variables: Read and write“.');
    if (!r.ok) throw new Error('GitHub antwortet mit HTTP ' + r.status + '.');
    const w = await fetch(`${api}/workflows/kurse.yml/dispatches`, { method: 'POST', headers: h, body: JSON.stringify({ ref: 'main' }) });
    if (!w.ok) throw new Error(w.status === 403 ? 'Watchlist übertragen, aber dem Token fehlt „Actions: Read and write“ – neue Kurse kommen dann erst mit dem Abendlauf.' : 'Kursabruf konnte nicht gestartet werden (HTTP ' + w.status + ').');
    rsiEinstellung({ ghStand: text }); commit(false);
    RSI.gh = `Watchlist an GitHub übertragen (${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr) – neue Kurse in ca. 10 Minuten, dann „neu laden“.`;
  } catch (e) { RSI.gh = 'GitHub-Abgleich: ' + (e.message === 'Failed to fetch' ? 'keine Verbindung zu GitHub.' : e.message); }
  const el = $('#rsiGh'); if (el) el.textContent = RSI.gh;
  return RSI.gh;
}

/* ---- Hinweis auf der Übersicht ---- */
function rsiHinweisHome() {
  if (RSI.status === 'leer') { rsiLaden(); return ''; }
  if (RSI.status !== 'ok') return '';
  const v = rsiDepot().filter(p => p.sig === 'VERKAUFEN');
  if (!v.length) return '';
  return `<div class="warnbox" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span><b>RSI-Verkaufsignal</b> (${TF[RSI.E.tf]}, RSI ≥ ${RSI.E.verkauf}) bei: ${v.map(p => `${esc(p.name)} <span class="mut">RSI ${n2(p.a.rsi, 1)}, ${pz(p.perf)}</span>`).join(' · ')}</span><button class="btn sm" data-tab="rsi">Zum Scanner</button></div>`;
}

/* ---- Ansicht ---- */
const sternHtml = a => { const an = !!rsiWatchFuer(a); return `<button class="rsistern${an ? ' an' : ''}" data-stern="${esc(a.t)}" title="${an ? 'Aus der Watchlist entfernen' : 'In die Watchlist'}" aria-label="${an ? 'Aus der Watchlist entfernen' : 'In die Watchlist'}">${an ? '★' : '☆'}</button>`; };
function viewRsi() {
  if (RSI.status === 'leer') rsiLaden();
  const E = RSI.E;
  if (RSI.status !== 'ok') return `<h2>RSI-Scanner</h2>${RSI.status === 'fehler'
    ? `<div class="errbox">${esc(RSI.fehler)}<br><a href="${ACTIONS_URL}" target="_blank" rel="noopener">Status bei GitHub ansehen</a> · <a href="#" id="rsiNeu">erneut versuchen</a></div>`
    : '<div class="okbox">Kursdaten werden geladen …</div>'}`;
  if (istStd() && RSI.hStatus === 'leer') rsiStundenLaden();
  const stdHinweis = !istStd() ? '' : RSI.hStatus === 'ok' ? '' : RSI.hStatus === 'fehler' ? `<div class="warnbox">${esc(RSI.hFehler)}</div>` : '<div class="okbox">2h-/4h-Kurse werden geladen …</div>';
  const rg = (id, l, min, max) => `<label>${l} <b id="${id}W">${E[id]}</b><input type="range" id="rsi_${id}" min="${min}" max="${max}" step="1" value="${E[id]}"></label>`;
  const stand = istStd() && RSI.hMeta ? `2h/4h-Kurse vom ${esc(RSI.hMeta.erstellt)}` : `Kurse vom ${esc(RSI.meta.erstellt)}`;
  return `<div class="rsitf" role="tablist" aria-label="Zeitrahmen">${Object.entries(TF).map(([k, l]) => `<button class="${E.tf === k ? 'on' : ''}" data-tf="${k}" role="tab" aria-selected="${E.tf === k}">${l}</button>`).join('')}</div>
  <div class="note" style="margin:2px 2px 10px">${stand} · ${rsiAktiv().length} Aktien · alle Kurse in Euro · RSI-Ansicht: <b>${TF[E.tf]}</b> · <a href="#" id="rsiNeu">neu laden</a></div>
  ${stdHinweis}
  <h2>Meine offenen Positionen – Überwachung</h2>
  <div class="tw"><table><thead><tr><th>Aktie</th><th>Signal</th><th>RSI (${TF[E.tf]})</th><th>Perf.</th><th>Kurs</th><th>Bestand</th><th>Ø Einstand</th><th>Wert</th><th>ISIN / Kennung</th></tr></thead><tbody id="rsiPos"></tbody></table></div>
  <div class="note" id="rsiPosInfo"></div>

  <h2>Meine Watchlist</h2>
  <form class="bar" id="rsiWlForm" style="margin-bottom:8px"><input id="rsiWlId" placeholder="ISIN, z. B. DE000ZAL1111" aria-label="ISIN oder Kurs-Kennung" autocomplete="off" style="flex:1;min-width:180px;text-transform:uppercase"><input id="rsiWlName" placeholder="Name (optional)" aria-label="Name" autocomplete="off" style="flex:1;min-width:140px"><button class="btn p" type="submit">Hinzufügen</button></form>
  <div class="note" id="rsiWlMsg" style="margin-top:-4px"></div>
  <div class="tw"><table class="rsistab"><thead><tr><th></th><th>Aktie</th><th>Signal</th><th>RSI</th><th>Kurs</th><th>Seit Aufnahme</th><th>Ø Kauf→Verkauf</th><th>Treffer</th><th>ISIN / Kennung</th></tr></thead><tbody id="rsiWlRows"></tbody></table></div>
  <div class="bar" style="margin-top:8px"><button class="btn sm" id="rsiWl">Fehlende Aktien zu GitHub</button><span class="note" id="rsiGh">${esc(RSI.gh || '')}</span></div>
  <div id="rsiWlBox" class="card" hidden style="margin-bottom:8px"><div class="note" style="margin-top:0">Diese Zeilen sind in die Zwischenablage kopiert. Auf GitHub ans Ende der Datei einfügen und „Commit changes“ klicken – nach ca. 10 Minuten sind die Kurse da. Einfacher: unter „Mehr“ die GitHub-Verbindung einrichten, dann geschieht das automatisch.</div><textarea id="rsiWlText" rows="4" style="width:100%;font-family:monospace;font-size:13px;border:1px solid var(--line);border-radius:8px;padding:8px" readonly></textarea><div class="bar" style="margin:8px 0 0"><a class="btn p sm" href="${WATCH_URL}" target="_blank" rel="noopener">Watchlist-Datei auf GitHub öffnen</a></div></div>
  <datalist id="rsiListe">${RSI.A.map(a => `<option value="${esc(a.t)}">${esc(a.n)}</option>`).join('')}</datalist>

  <h2>Einstellungen</h2>
  <div class="card rsiregler">
    ${rg('kauf', 'Kaufen, wenn RSI ≤', 5, 50)}${rg('verkauf', 'Verkaufen, wenn RSI ≥', 40, 95)}${rg('periode', 'RSI-Periode (Kerzen)', 2, 30)}
    <label>Kaufzeitpunkt<select id="rsi_modus"><option value="unter" ${E.modus === 'unter' ? 'selected' : ''}>Sobald RSI unter der Grenze ist</option><option value="dreht" ${E.modus === 'dreht' ? 'selected' : ''}>Wenn RSI wieder über die Grenze steigt</option></select></label>
    <label>Zeitraum${istStd() ? ' (2h/4h: max. 1 Jahr)' : ''}<select id="rsi_zeitraum">${['1', '2', '3', '5'].map(x => `<option value="${x}" ${E.zeitraum === x ? 'selected' : ''}>${x} Jahr${x === '1' ? '' : 'e'}</option>`).join('')}</select></label>
    <label>Trendfilter<select id="rsi_trend"><option value="0" ${E.trend === '0' ? 'selected' : ''}>Aus</option><option value="200" ${E.trend === '200' ? 'selected' : ''}>Nur über 200er-Durchschnitt kaufen</option></select></label>
    <label>Mindestens Zyklen<input type="number" id="rsi_minz" min="0" max="30" value="${E.minz}"></label>
    <label>Signal neu (letzte Kerzen)<input type="number" id="rsi_frisch" min="1" max="30" value="${E.frisch}"></label>
    <div class="rsiw">Schnellwahl: <button class="btn sm" data-rp="30,70,14">30 / 70</button><button class="btn sm" data-rp="30,55,14">30 / 55</button><button class="btn sm" data-rp="35,65,14">35 / 65</button><button class="btn sm" data-rp="10,70,2">RSI(2) 10 / 70</button></div>
  </div>
  <div class="grid" id="rsiKpi" style="margin-top:10px"></div>
  <div id="rsiDetail"></div>
  <h2>Alle Aktien</h2>
  <div class="bar"><input type="search" id="rsiSuche" placeholder="Aktie suchen …" value="${esc(RSI.such)}">
    <select id="rsiFilt">${[['', 'Alle Signale'], ['KAUFEN', 'Kaufsignal'], ['VERKAUFEN', 'Verkaufsignal'], ['HALTEN', 'Zyklus offen'], ['NAH', 'Nahe Kaufzone'], ['DEPOT', 'Im Depot'], ['WATCH', '★ Watchlist']].map(([k, l]) => `<option value="${k}" ${RSI.filt === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <select id="rsiGrp"><option value="">Alle Listen</option>${[...new Set(RSI.A.map(a => a.g))].map(g => `<option ${RSI.grp === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></div>
  <div class="tw rsilang"><table id="rsiTab" class="rsistab"><thead><tr><th aria-label="Watchlist">★</th>${[['n', 'Aktie'], ['signal', 'Signal'], ['rsi', 'RSI'], ['kurs', 'Kurs €'], ['offen_g', 'Offen seit Signal'], ['anzahl', 'Zyklen'], ['avg', 'Ø Kauf→Verkauf'], ['avg_th', 'Ø Tief→Hoch'], ['treffer', 'Treffer'], ['avg_min', 'Ø Dauer'], ['avg_minus', 'Ø Rückgang'], ['strat', 'Strategie'], ['halten', 'Halten']].map(([k, l]) => `<th data-rk="${k}" style="cursor:pointer">${l}</th>`).join('')}</tr></thead><tbody id="rsiRows"></tbody></table></div>
  <div class="note">☆ antippen = Aktie in die Watchlist. „Ø Kauf→Verkauf“ = durchschnittlicher Kursgewinn vom RSI-Kaufsignal bis zur ersten Kerze mit RSI über der Verkaufsgrenze. „Ø Tief→Hoch“ = Spanne vom tiefsten zum höchsten Kurs je Zyklus (perfektes Timing). Kurse von Yahoo Finance, in Euro umgerechnet, ohne Gebühren und Steuern. Keine Anlageberatung.</div>`;
}

function rsiPositionenZeichnen() {
  const el = $('#rsiPos'); if (!el) return;
  const D = rsiDepot();
  el.innerHTML = D.map(p => `<tr${p.a ? ` class="click" data-rzeig="${esc(p.tk)}"` : ''}><td><b>${esc(p.name)}</b></td>
    <td>${p.sig === 'VERKAUFEN' ? '<span class="tag bad">Verkaufen</span>' : p.sig === 'TIEF' ? '<span class="tag mid">RSI tief</span>' : p.sig === 'HALTEN' ? '<span class="tag good">Halten</span>' : p.a ? '<span class="mut">keine ' + TF[RSI.E.tf] + '-Kurse</span>' : p.tk ? '<span class="tag mid">Kommt mit nächstem Abruf</span>' : '<span class="mut">Kennung fehlt</span>'}</td>
    <td>${p.a ? n2(p.a.rsi, 1) : '–'}</td><td>${pz(p.perf)}</td><td>${p.a ? price(p.a.kursTag) : '–'}</td>
    <td>${qf(p.qty)}</td><td>${price(p.avgK)}</td><td>${p.wert != null ? eur(p.wert) : '–'}</td>
    <td><input class="inl rsitk" list="rsiListe" data-rname="${esc(p.name)}" value="${esc(p.tk || '')}" placeholder="ISIN oder Kennung" style="width:130px;text-align:left"></td></tr>`).join('')
    || '<tr><td colspan="9" class="mut" style="text-align:center">Keine offenen Positionen im Journal</td></tr>';
  const ohne = D.filter(p => !p.a).length;
  $('#rsiPosInfo').innerHTML = (ohne ? `${ohne} Position${ohne > 1 ? 'en' : ''} ohne Kurs: ISIN aus Trade Republic eintragen. ` : '')
    + `Zeile antippen = RSI-Chart. Kurse (Tagesschluss vom ${dtT(RSI.A[0]?.datumTag)}) gehen automatisch in Übersicht und Depot. „Verkaufen“ erscheint, sobald der RSI ${RSI.E.verkauf} erreicht.`;
}
function rsiWatchZeichnen() {
  const el = $('#rsiWlRows'); if (!el) return;
  const fehlend = new Set(RSI.meta.fehlend || []);
  el.innerHTML = rsiWatch().map(w => {
    const a = rsiWatchAktie(w), seit = a && w.p ? (a.kursTag / w.p - 1) * 100 : null;
    const status = a ? (a.aus ? `<span class="mut">keine ${TF[RSI.E.tf]}-Kurse</span>` : a.signal ? `<span class="tag ${SIGCLS[a.signal]}">${SIGTXT[a.signal]}</span>` : '') : fehlend.has(w.id) ? '<span class="tag bad">ISIN nicht gefunden</span>' : '<span class="tag mid">Wartet auf Kurse</span>';
    return `<tr${a && !a.aus ? ` class="click" data-rt="${esc(a.t)}"` : ''}><td><button class="rsistern an" data-wdel="${esc(w.id)}" title="Aus der Watchlist entfernen" aria-label="Aus der Watchlist entfernen">★</button></td>
      <td><b>${esc(a && (!w.n || w.n === w.id) ? a.n : (w.n || w.id))}</b>${w.d ? `<div class="mut" style="font-size:11px">seit ${fdate(w.d)}${w.p ? ' zu ' + price(w.p) : ''}</div>` : ''}</td><td>${status}</td>
      <td>${a && !a.aus ? n2(a.rsi, 1) : '–'}</td><td>${a ? price(a.kursTag) : '–'}</td><td>${pz(seit)}</td><td>${a && !a.aus ? pz(a.avg) : '–'}</td><td>${a && a.treffer != null ? nf(0).format(a.treffer) + ' %' : '–'}</td>
      <td class="mut">${esc(w.id)}${a && a.t !== w.id ? ' · ' + esc(a.t) : ''}</td></tr>`;
  }).join('') || '<tr><td colspan="9" class="mut" style="text-align:center">Noch leer – ISIN oben eintragen oder in „Alle Aktien“ den ☆ antippen.</td></tr>';
  const fehlt = rsiWatch().filter(w => !rsiWatchAktie(w)).length + rsiDepot().filter(p => !p.a && (p.isin || p.tk)).length;
  const b = $('#rsiWl'); if (b) { b.disabled = !fehlt; b.hidden = !!rsiToken(); }
  if (rsiToken() && !RSI.gh) $('#rsiGh').textContent = fehlt ? 'Fehlende Aktien werden automatisch an GitHub übertragen.' : 'Mit GitHub verbunden – neue Aktien bekommen automatisch Kurse.';
}
function rsiKpiZeichnen() {
  const S2 = rsiAktiv().filter(a => a.anzahl >= RSI.E.minz), Z = S2.flatMap(a => a.zyklen), c = k => S2.filter(a => a.signal === k).length;
  $('#rsiKpi').innerHTML = kpi('Neue Kaufsignale', c('KAUFEN'), `letzte ${RSI.E.frisch} Kerzen (${TF[RSI.E.tf]})`, 'g')
    + kpi('Neue Verkaufsignale', c('VERKAUFEN'), `letzte ${RSI.E.frisch} Kerzen (${TF[RSI.E.tf]})`, 'r')
    + kpi('Ø Gewinn je Zyklus', pz(mittelW(Z.map(z => z.gewinn))), `${Z.length} Zyklen`)
    + kpi('Ø Tief→Hoch', pz(mittelW(Z.map(z => z.th))), 'perfektes Timing')
    + kpi('Trefferquote', Z.length ? nf(0).format(Z.filter(z => z.gewinn > 0).length / Z.length * 100) + ' %' : '–', 'Zyklen im Plus')
    + kpi('Ø Haltedauer', Z.length ? dauer(mittelW(Z.map(z => z.min))) : '–', 'Kauf bis Verkauf');
}
function rsiTabelleZeichnen() {
  const el = $('#rsiRows'); if (!el) return;
  const depot = new Set(rsiDepot().map(p => p.tk).filter(Boolean)), q = RSI.such.toLowerCase();
  let L = rsiAktiv().filter(a => a.anzahl >= RSI.E.minz && (!RSI.grp || a.g === RSI.grp) && (!q || (a.n + ' ' + a.t + ' ' + a.i).toLowerCase().includes(q))
    && (!RSI.filt || (RSI.filt === 'DEPOT' ? depot.has(a.t) : RSI.filt === 'WATCH' ? !!rsiWatchFuer(a) : a.signal === RSI.filt)));
  const reihe = { KAUFEN: 0, VERKAUFEN: 1, HALTEN: 2, NAH: 3, '': 4 }, k = RSI.sortK;
  L.sort(k ? (x, y) => { const a = x[k], b = y[k]; if (a == null) return 1; if (b == null) return -1; return (typeof a === 'string' ? a.localeCompare(b) : a - b) * (RSI.sortAuf ? 1 : -1); }
    : (x, y) => reihe[x.signal] - reihe[y.signal] || (y.avg ?? -999) - (x.avg ?? -999));
  el.innerHTML = L.slice(0, 400).map(a => `<tr class="click${a.t === RSI.sel ? ' rsisel' : ''}" data-rt="${esc(a.t)}"><td>${sternHtml(a)}</td><td><b>${esc(a.n)}</b> <span class="mut">${esc(a.t)}</span>${depot.has(a.t) ? ' <span class="tag open">Depot</span>' : ''}</td>
    <td>${a.signal ? `<span class="tag ${SIGCLS[a.signal]}">${SIGTXT[a.signal]}</span>` : ''}</td><td>${n2(a.rsi, 1)}</td><td>${n2(a.kurs)}</td>
    <td>${a.offen ? pz(a.offen.gewinn) : '–'}</td><td>${a.anzahl}</td><td><b>${pz(a.avg)}</b></td><td>${pz(a.avg_th)}</td>
    <td>${a.treffer == null ? '–' : nf(0).format(a.treffer) + ' %'}</td><td>${dauer(a.avg_min)}</td><td>${pz(a.avg_minus)}</td><td>${pz(a.strat, 0)}</td><td>${pz(a.halten, 0)}</td></tr>`).join('')
    + (L.length > 400 ? `<tr><td colspan="14" class="mut" style="text-align:center">… ${L.length - 400} weitere – Suche oder Filter nutzen</td></tr>` : '')
    || '<tr><td colspan="14" class="mut" style="text-align:center">Keine Aktie passt zum Filter</td></tr>';
}
function rsiDetailZeichnen() {
  const box = $('#rsiDetail'); if (!box) return;
  const a = RSI.sel ? rsiAktie(RSI.sel) : null;
  if (!a) { box.innerHTML = ''; return; }
  if (a.aus) { box.innerHTML = `<h2>${esc(a.n)} <span class="mut" style="font-weight:400">${esc(a.t)}</span></h2><div class="warnbox">Für diese Aktie gibt es in der Ansicht „${TF[RSI.E.tf]}“ noch keine Kurse${istStd() && RSI.hStatus !== 'ok' ? ' (werden geladen)' : ''}. Wähle oben einen anderen Zeitrahmen.</div>`; return; }
  const AZ = [...a.zyklen, ...(a.offen ? [a.offen] : [])];
  if (RSI.selZ != null && !AZ[RSI.selZ]) RSI.selZ = null;
  const dp = rsiDepot().find(p => p.tk === a.t);
  box.innerHTML = `<h2>${sternHtml(a)} ${esc(a.n)} <span class="mut" style="font-weight:400">${esc(a.t)}${a.i ? ' · ' + esc(a.i) : ''} · ${esc(a.g)}${a.w !== 'EUR' ? ' · umgerechnet aus ' + esc(a.w) : ''} · ${TF[RSI.E.tf]}</span></h2>
  <div class="card">
    <div class="grid rsifakten">${[['Kurs am ' + zZeit(a.datum), price(a.kurs)], ['RSI jetzt', n2(a.rsi, 1)], ['Ø Kauf→Verkauf', pz(a.avg)], ['Ø Tief→Hoch', pz(a.avg_th)], ['Trefferquote', a.treffer == null ? '–' : nf(0).format(a.treffer) + ' %'], ['Ø Haltedauer', dauer(a.avg_min)], ['Strategie / Halten', pz(a.strat, 0) + ' / ' + pz(a.halten, 0)], dp ? ['Mein Bestand', `${qf(dp.qty)} Stk · ${pz(dp.perf)}`] : ['Signal', a.signal ? SIGTXT[a.signal] : '–']].map(([k, v]) => `<div><span class="mut" style="font-size:12px">${k}</span><br><b>${v}</b></div>`).join('')}</div>
    <div class="bar" style="margin:12px 0 4px"><button class="btn p sm" id="rsiKauf">Kauf ins Journal eintragen</button><button class="btn sm" id="rsiPlan">Als geplanten Trade merken</button><span class="note">Tipp: Grünes oder rotes Zeichen im Chart antippen zeigt den Gewinn dieses Zyklus.</span></div>
    <div class="rsifig" id="rsiFig"><svg id="rsiSvgK"></svg><svg id="rsiSvgR"></svg><div id="rsiInfo" class="rsiinfo" hidden></div></div>
    <div class="note"><span style="color:#2F5597">━</span> Kurs (€) ${RSI.E.trend !== '0' ? '<span style="color:#C55A11">━</span> 200er-Durchschnitt ' : ''}<span style="color:#1E7B34">▲</span> Kauf <span style="color:#C00000">▼</span> Verkauf <span style="color:#7b5cd6">━</span> RSI (${TF[RSI.E.tf]})</div>
    <div class="tw" style="margin-top:8px"><table><thead><tr><th>Kauf</th><th>Kaufkurs</th><th>Verkauf</th><th>Verkaufskurs</th><th>Gewinn</th><th>Tief→Hoch</th><th>Max. Rückgang</th><th>Dauer</th></tr></thead><tbody>${AZ.map((z, j) => ({ z, j })).reverse().map(({ z, j }) => `<tr class="click" data-rz="${j}"><td>${zZeit(z.kd)}</td><td>${n2(z.kk)}</td><td>${z.offen ? '<span class="tag open">noch offen</span>' : zZeit(z.vd)}</td><td>${n2(z.vk)}</td><td><b>${pz(z.gewinn)}</b></td><td>${pz(z.th)}</td><td>${pz(z.minus)}</td><td>${dauer(z.min)}</td></tr>`).join('') || '<tr><td colspan="8" class="mut" style="text-align:center">Kein Zyklus im Zeitraum</td></tr>'}</tbody></table></div>
  </div>`;
  rsiChart();
  if (RSI.ro) RSI.ro.disconnect();
  RSI.ro = new ResizeObserver(() => rsiChart()); RSI.ro.observe($('#rsiFig'));
  $('#rsiKauf').onclick = () => tradeForm(null, { name: a.n, isin: a.i || '', inDate: today(), inPrice: +a.kursTag.toFixed(2), fee: 1, rsiTicker: a.t });
  $('#rsiPlan').onclick = () => planForm(null, { name: a.n, date: today(), entry: +a.kursTag.toFixed(2), status: 'Beobachten', note: `RSI-Scanner (${TF[RSI.E.tf]}): RSI ${n2(a.rsi, 1)} am ${zZeit(a.datum)}, Ø Kauf→Verkauf ${a.avg == null ? '–' : nf(1).format(a.avg) + ' %'}` });
  box.querySelectorAll('[data-rz]').forEach(tr => tr.onclick = () => { RSI.selZ = +tr.dataset.rz; rsiChart(); $('#rsiFig').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  $('#rsiFig').onclick = e => { const m = e.target.closest('[data-mz]'); RSI.selZ = m ? (RSI.selZ === +m.dataset.mz ? null : +m.dataset.mz) : null; rsiChart(); };
}
function rsiChart() {
  const a = RSI.sel ? rsiAktie(RSI.sel) : null, fig = $('#rsiFig'); if (!a || a.aus || !fig) return;
  const s0 = a.start, n = a.c.length - s0, C = a.c.slice(s0), Rr = a.r.slice(s0), T = a.x.slice(s0), SM = a.sma ? a.sma.slice(s0) : null;
  const AZ = [...a.zyklen, ...(a.offen ? [a.offen] : [])], sel = RSI.selZ;
  const W = fig.clientWidth, pl = 6, pr = 58;
  const X = i => pl + i / Math.max(n - 1, 1) * (W - pl - pr);
  const band = (H, pt, pb) => sel == null ? '' : (() => { const z = AZ[sel], x1 = X(z.ki - s0), x2 = X(z.vi - s0); return `<rect x="${x1}" y="${pt}" width="${Math.max(x2 - x1, 2)}" height="${H - pt - pb}" fill="${z.gewinn >= 0 ? '#1E7B34' : '#C00000'}" opacity=".1"/>`; })();
  { // Kurs
    const s = $('#rsiSvgK'), H = s.clientHeight, pt = 8, pb = 20;
    const werte = SM ? C.concat(SM.filter(v => v != null)) : C, lo = Math.min(...werte), hi = Math.max(...werte), sp = (hi - lo) || 1;
    const Y = v => pt + (hi - v) / sp * (H - pt - pb);
    let g = band(H, pt, pb);
    for (let k = 0; k <= 4; k++) { const v = lo + sp * k / 4; g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e5e8ee"/><text x="${W - pr + 5}" y="${Y(v) + 4}" fill="#777" font-size="10">${n2(v)}</text>`; }
    const tage = (T[T.length - 1] - T[0]) / 1440, schritt = tage > 900 ? 6 : tage > 400 ? 3 : tage > 120 ? 1 : 0;
    let last = '';
    T.forEach((t, i) => {
      const d = new Date(t * 6e4);
      const key = schritt ? `${d.getFullYear()}-${d.getMonth()}` : `${d.getFullYear()}-${d.getMonth()}-${Math.floor(d.getDate() / 7)}`;
      if (key === last) return; last = key;
      if (W <= 420 || (schritt && d.getMonth() % schritt !== 0)) return;
      const txt = schritt ? `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}` : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
      g += `<text x="${X(i)}" y="${H - 5}" fill="#777" font-size="10">${txt}</text>`;
    });
    if (SM) { let p = ''; SM.forEach((v, i) => { if (v != null) p += X(i).toFixed(1) + ',' + Y(v).toFixed(1) + ' '; }); g += `<polyline fill="none" stroke="#C55A11" stroke-width="1.2" opacity=".8" points="${p}"/>`; }
    g += `<polyline fill="none" stroke="#2F5597" stroke-width="1.5" points="${C.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ')}"/>`;
    AZ.forEach((z, j) => {
      const ki = z.ki - s0, vi = z.vi - s0, f = j === sel ? 1.5 : 1;
      g += `<g data-mz="${j}" style="cursor:pointer"><circle cx="${X(ki)}" cy="${Y(C[ki]) + 12}" r="13" fill="transparent"/><path d="M${X(ki)},${Y(C[ki]) + 5} l${-6 * f},${10 * f} h${12 * f} z" fill="#1E7B34"/></g>`;
      if (!z.offen) g += `<g data-mz="${j}" style="cursor:pointer"><circle cx="${X(vi)}" cy="${Y(C[vi]) - 12}" r="13" fill="transparent"/><path d="M${X(vi)},${Y(C[vi]) - 5} l${-6 * f},${-10 * f} h${12 * f} z" fill="#C00000"/></g>`;
    });
    s.innerHTML = g;
  }
  { // RSI
    const s = $('#rsiSvgR'), H = s.clientHeight, pt = 6, pb = 6, Y = v => pt + (100 - v) / 100 * (H - pt - pb), E = RSI.E;
    let g = band(H, pt, pb) + `<rect x="${pl}" y="${Y(E.verkauf)}" width="${W - pl - pr}" height="${Y(E.kauf) - Y(E.verkauf)}" fill="#7b5cd6" opacity=".07"/>`;
    [E.kauf, 50, E.verkauf].forEach(v => g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#c9cdd6" stroke-dasharray="4 4"/><text x="${W - pr + 5}" y="${Y(v) + 4}" fill="#777" font-size="10">${v}</text>`);
    let p = ''; Rr.forEach((v, i) => { if (v != null) p += X(i).toFixed(1) + ',' + Y(v).toFixed(1) + ' '; });
    g += `<polyline fill="none" stroke="#7b5cd6" stroke-width="1.2" points="${p}"/>`;
    AZ.forEach((z, j) => {
      const ki = z.ki - s0, vi = z.vi - s0, r = j === sel ? 6 : 4;
      if (Rr[ki] != null) g += `<g data-mz="${j}" style="cursor:pointer"><circle cx="${X(ki)}" cy="${Y(Rr[ki])}" r="12" fill="transparent"/><circle cx="${X(ki)}" cy="${Y(Rr[ki])}" r="${r}" fill="#1E7B34"/></g>`;
      if (!z.offen && Rr[vi] != null) g += `<g data-mz="${j}" style="cursor:pointer"><circle cx="${X(vi)}" cy="${Y(Rr[vi])}" r="12" fill="transparent"/><circle cx="${X(vi)}" cy="${Y(Rr[vi])}" r="${r}" fill="#C00000"/></g>`;
    });
    s.innerHTML = g;
  }
  const info = $('#rsiInfo');
  if (sel == null) { info.hidden = true; return; }
  const z = AZ[sel];
  info.innerHTML = `<button class="rsizu" aria-label="Schließen">×</button><span class="mut">${z.offen ? 'Offener Zyklus – bisher' : 'Gewinn bis zum nächsten Ausstieg'}</span><b class="rsigross ${sc(z.gewinn)}">${z.gewinn > 0 ? '+' : ''}${nf(1).format(z.gewinn)} %</b>
    <div class="kv"><span>▲ Kauf ${zZeit(z.kd)}</span><span>${price(z.kk)}</span><span>▼ ${z.offen ? 'Jetzt' : 'Verkauf'} ${zZeit(z.vd)}</span><span>${price(z.vk)}</span>
    <span>RSI Kauf / ${z.offen ? 'jetzt' : 'Verkauf'}</span><span>${n2(a.r[z.ki], 1)} / ${n2(a.r[z.vi], 1)}</span><span>Haltedauer</span><span>${dauer(z.min)}</span>
    <span>Max. Rückgang</span><span>${pz(z.minus)}</span><span>Tief→Hoch</span><span>${pz(z.th)}</span><span>Bei 1.000 € Einsatz</span><span>${eur(z.gewinn * 10)}</span></div>`;
  info.hidden = false;
  const mx = X(z.ki - s0), bw = info.offsetWidth; let left = mx + 14; if (left + bw > W) left = Math.max(0, mx - bw - 14);
  info.style.left = left + 'px';
}
function rsiOeffnen(name, isin) {
  if (RSI.status !== 'ok') { alert(RSI.status === 'fehler' ? RSI.fehler : 'Die Kurse werden noch geladen – bitte gleich noch einmal tippen.'); if (RSI.status === 'leer') rsiLaden(); return; }
  const tk = rsiTicker(name, isin), a = tk ? rsiAktie(tk) : null;
  if (!a) { alert(`Für „${name}“ gibt es noch keine Kurse im Scanner. Trage im Reiter „Aktien“ (Depot) die ISIN aus Trade Republic ein – die Kurse kommen dann mit dem nächsten Abruf.`); return; }
  S.tab = 'rsi'; RSI.sel = a.t; RSI.selZ = null; RSI.springen = true; render();
}
function rsiAllesZeichnen() { rsiPositionenZeichnen(); rsiWatchZeichnen(); rsiKpiZeichnen(); rsiTabelleZeichnen(); rsiDetailZeichnen(); }

/* ---- GitHub-Verbindung (Seite "Mehr") ---- */
function rsiMehrHtml() {
  const t = rsiToken();
  return `<h2>RSI-Scanner – GitHub-Verbindung</h2><div class="card">
    <div class="row"><div class="t"><b>${t ? 'Verbunden' : 'Nicht verbunden (optional)'}</b><span>Damit überträgt die App deine Watchlist und neue Positionen selbst an GitHub und startet den Kursabruf – ohne Kopieren. Gespeichert wird das Token verschlüsselt in deinen Journal-Daten.</span></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;flex:1;min-width:240px"><input id="ghTok" type="password" autocomplete="off" placeholder="${t ? '•••••••• (hinterlegt)' : 'github_pat_…'}" style="flex:1;min-width:180px;padding:8px;border:1px solid var(--line);border-radius:8px"><button class="btn p sm" id="ghSpeichern">Speichern &amp; testen</button>${t ? '<button class="btn sm d" id="ghWeg">Entfernen</button>' : ''}</div></div>
    <div class="row"><div class="t"><b>So bekommst du das Token (einmalig, ca. 2 Minuten)</b><span>1. <a href="${TOKEN_URL}" target="_blank" rel="noopener">GitHub → Fine-grained token anlegen</a> · 2. Name z. B. „Journal-Scanner“, Ablauf nach Wunsch · 3. Repository access: „Only select repositories“ → <b>journal</b> · 4. Permissions → Repository: <b>Variables: Read and write</b> und <b>Actions: Read and write</b> · 5. „Generate token“, kopieren, hier einfügen.<br>Diese Rechte erlauben nur die Watchlist und den Kursabruf – den Programmcode der App kann das Token nicht ändern.</span></div>
    <div class="row"><div class="t"><span id="ghMsg">${esc(RSI.gh || '')}</span></div></div></div>`;
}
function rsiMehrBind() {
  const sp = $('#ghSpeichern'); if (!sp) return;
  sp.onclick = async () => {
    const v = $('#ghTok').value.trim();
    if (v) { rsiEinstellung({ ghToken: v, ghStand: '' }); commit(false); }
    if (!rsiToken()) { $('#ghMsg').textContent = 'Bitte zuerst ein Token einfügen.'; return; }
    $('#ghMsg').textContent = 'Teste die Verbindung …';
    if (RSI.status !== 'ok') await rsiLaden();
    const m = await rsiGitHubAbgleich(true); $('#ghMsg').textContent = m || 'Verbunden.';
  };
  const weg = $('#ghWeg'); if (weg) weg.onclick = () => { rsiEinstellung({ ghToken: '', ghStand: '' }); RSI.gh = ''; commit(); };
}

function rsiBind() {
  const neu = $('#rsiNeu'); if (neu) neu.onclick = e => { e.preventDefault(); rsiLaden(true); render(); };
  document.querySelectorAll('[data-tf]').forEach(b => b.onclick = () => { RSI.E.tf = b.dataset.tf; try { localStorage.setItem('rsiEinst', JSON.stringify(RSI.E)); } catch { } rsiAlleNeu(); RSI.selZ = null; render(); });
  if (RSI.status !== 'ok' || !$('#rsiRows')) return;
  if (!RSI.sel) { const k = rsiAktiv().find(a => a.signal === 'KAUFEN'); RSI.sel = k ? k.t : null; }
  rsiAllesZeichnen();
  if (RSI.springen) { RSI.springen = false; setTimeout(() => $('#rsiDetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }
  let warte;
  const neuRechnen = () => { try { localStorage.setItem('rsiEinst', JSON.stringify(RSI.E)); } catch { } clearTimeout(warte); warte = setTimeout(() => { rsiAlleNeu(); rsiAllesZeichnen(); }, 120); };
  ['kauf', 'verkauf', 'periode'].forEach(k => $('#rsi_' + k).addEventListener('input', e => { RSI.E[k] = +e.target.value; $('#' + k + 'W').textContent = e.target.value; neuRechnen(); }));
  ['modus', 'zeitraum', 'trend'].forEach(k => $('#rsi_' + k).addEventListener('change', e => { RSI.E[k] = e.target.value; neuRechnen(); }));
  ['minz', 'frisch'].forEach(k => $('#rsi_' + k).addEventListener('input', e => { RSI.E[k] = Math.max(k === 'frisch' ? 1 : 0, +e.target.value || 0); neuRechnen(); }));
  document.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => {
    const [k, v, p] = b.dataset.rp.split(',').map(Number); Object.assign(RSI.E, { kauf: k, verkauf: v, periode: p });
    [['kauf', k], ['verkauf', v], ['periode', p]].forEach(([id, x]) => { $('#rsi_' + id).value = x; $('#' + id + 'W').textContent = x; }); neuRechnen();
  });
  $('#rsiSuche').addEventListener('input', e => { RSI.such = e.target.value; rsiTabelleZeichnen(); });
  $('#rsiFilt').onchange = e => { RSI.filt = e.target.value; rsiTabelleZeichnen(); };
  $('#rsiGrp').onchange = e => { RSI.grp = e.target.value; rsiTabelleZeichnen(); };
  $('#rsiTab thead').onclick = e => { const th = e.target.closest('[data-rk]'); if (!th) return; const k = th.dataset.rk; RSI.sortAuf = RSI.sortK === k ? !RSI.sortAuf : (k === 'n' || k === 'rsi'); RSI.sortK = k; rsiTabelleZeichnen(); };
  const zeige = t => { RSI.sel = t; RSI.selZ = null; rsiTabelleZeichnen(); rsiDetailZeichnen(); $('#rsiDetail').scrollIntoView({ behavior: 'smooth' }); };
  // Sterne (Alle Aktien und Detail) – vor dem Zeilenklick behandeln
  $('main').addEventListener('click', e => {
    const s = e.target.closest('[data-stern]');
    if (s) { e.stopPropagation(); const a = rsiAktie(s.dataset.stern); if (a) { rsiStern(a); rsiWatchZeichnen(); rsiTabelleZeichnen(); rsiDetailZeichnen(); } return; }
    const d = e.target.closest('[data-wdel]');
    if (d) { e.stopPropagation(); rsiWatchSetzen(rsiWatch().filter(w => w.id !== d.dataset.wdel)); rsiWatchZeichnen(); rsiTabelleZeichnen(); rsiDetailZeichnen(); }
  }, true);
  $('#rsiRows').onclick = e => { const tr = e.target.closest('[data-rt]'); if (tr) zeige(tr.dataset.rt); };
  $('#rsiWlRows').onclick = e => { const tr = e.target.closest('[data-rt]'); if (tr) zeige(tr.dataset.rt); };
  $('#rsiPos').addEventListener('click', e => { if (e.target.closest('input')) return; const b = e.target.closest('[data-rzeig]'); if (b) zeige(b.dataset.rzeig); });
  $('#rsiWlForm').onsubmit = e => {
    e.preventDefault();
    const m = rsiWatchNeu($('#rsiWlId').value, $('#rsiWlName').value);
    $('#rsiWlMsg').textContent = m || ($('#rsiWlId').value.trim() && !rsiWatchAktie(rsiWatch()[rsiWatch().length - 1]) ? (rsiToken() ? 'Hinzugefügt – die App gibt die ISIN an GitHub weiter, die Kurse kommen in ca. 10 Minuten.' : 'Hinzugefügt. Für Kurse auf „Fehlende Aktien zu GitHub“ tippen (oder unter „Mehr“ die GitHub-Verbindung einrichten).') : 'Hinzugefügt.');
    if (!m) { $('#rsiWlId').value = ''; $('#rsiWlName').value = ''; }
    rsiWatchZeichnen(); rsiTabelleZeichnen();
  };
  $('#rsiWl').onclick = async () => {
    const vorh = new Set(RSI.A.map(a => a.t).concat(RSI.A.map(a => a.i).filter(Boolean)));
    const t = rsiGitHubText().split('\n').filter(z => z && !vorh.has(z.split(' ')[0])).join('\n') || '# (alles vorhanden)';
    $('#rsiWlText').value = t; $('#rsiWlBox').hidden = false;
    try { await navigator.clipboard.writeText(t); } catch { $('#rsiWlText').select(); }
  };
}
