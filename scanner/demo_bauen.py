#!/usr/bin/env python3
"""
Baut die Demo-Version des Aktien-Journals mit RSI-Scanner (demo/index.html).
Idee und Entwicklung: Patrick Sterlzig

- eigenstaendige HTML-Datei: laeuft auch offline auf jedem Rechner (Doppelklick genuegt)
- eigene Datenbank im Browser (getrennt vom echten Journal), keine Verbindung zu Google oder GitHub
- Musterdepot "Max Mustermann" mit erfundenen Trades auf Basis echter Kursverlaeufe
- eingebettete Kurse (Tag, 2h, 4h) von rund 60 Aktien, Stand des letzten Kursabrufs

Aufruf: python scanner/demo_bauen.py PFAD/kurse.json.gz PFAD/kurse_h.json.gz
"""
import base64
import gzip
import json
import re
import sys
from pathlib import Path

WURZEL = Path(__file__).resolve().parent.parent
DEMO_TICKER = [
    # DAX
    "ADS.DE", "AIR.DE", "ALV.DE", "BAS.DE", "BAYN.DE", "BEI.DE", "BMW.DE", "CBK.DE", "CON.DE", "DB1.DE", "DBK.DE",
    "DHL.DE", "DTE.DE", "DTG.DE", "ENR.DE", "EOAN.DE", "FRE.DE", "HEI.DE", "HEN3.DE", "IFX.DE", "MBG.DE", "MRK.DE",
    "MTX.DE", "MUV2.DE", "P911.DE", "PAH3.DE", "RHM.DE", "RWE.DE", "SAP.DE", "SIE.DE", "SHL.DE", "SY1.DE", "VNA.DE",
    "VOW3.DE", "ZAL.DE", "HNR1.DE", "QIA.DE",
    # Europa
    "ASML.AS", "MC.PA", "OR.PA", "TTE.PA", "SAN.PA", "AI.PA",
    # USA
    "AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "TSLA", "NFLX", "KO", "MCD", "NKE", "AMD", "JPM", "V", "PLTR",
]
ISIN = {  # bekannte ISINs, damit die Watchlist-Eingabe per ISIN in der Demo funktioniert
    "DE000A1EWWW0": "ADS.DE", "DE0008404005": "ALV.DE", "DE000BASF111": "BAS.DE", "DE000BAY0017": "BAYN.DE",
    "DE0005190003": "BMW.DE", "DE0005557508": "DTE.DE", "DE0006231004": "IFX.DE", "DE0007100000": "MBG.DE",
    "DE0007164600": "SAP.DE", "DE0007236101": "SIE.DE", "DE000ZAL1111": "ZAL.DE", "DE0007664039": "VOW3.DE",
    "US0378331005": "AAPL", "US5949181045": "MSFT", "US67066G1040": "NVDA", "US88160R1014": "TSLA",
}


def rsi(c, p=14):
    r = [None] * len(c)
    g = l = 0.0
    for i in range(1, len(c)):
        d = c[i] - c[i - 1]
        up, dn = max(d, 0), max(-d, 0)
        if i <= p:
            g += up; l += dn
            if i < p:
                continue
            g /= p; l /= p
        else:
            g = (g * (p - 1) + up) / p; l = (l * (p - 1) + dn) / p
        r[i] = 100.0 if l == 0 else 100 - 100 / (1 + g / l)
    return r


def tage(a):
    x = [a["d0"]]
    for d in a["dd"]:
        x.append(x[-1] + d)
    return x


def iso(tag):
    import datetime
    return (datetime.date(1970, 1, 1) + datetime.timedelta(days=tag)).isoformat()


def musterdepot(A):
    """Erfundene Trades nach der RSI-Regel 30/70 auf echten Kursverlaeufen."""
    trades, nr = [], 0
    for t, budget in [("SAP.DE", 3000), ("ALV.DE", 3500), ("ADS.DE", 2500), ("MSFT", 4000), ("IFX.DE", 2000),
                      ("BAS.DE", 2500), ("AAPL", 3000), ("DTE.DE", 2000), ("SIE.DE", 3000), ("NVDA", 2500)]:
        a = A[t]; c = a["c"]; x = tage(a); r = rsi(c)
        start = max(15, len(c) - 3 * 252)
        offen = None
        zyk = []
        for i in range(start, len(c)):
            if r[i] is None:
                continue
            if offen is None and r[i] <= 30:
                offen = i
            elif offen is not None and r[i] >= 70:
                zyk.append((offen, i)); offen = None
        for k, v in zyk[-2:]:
            nr += 1
            qty = max(1, round(budget / c[k]))
            gewinn = (c[v] - c[k]) * qty - 2
            kest = round(max(gewinn, 0) * 0.25, 2)
            trades.append({"id": f"demo{nr}", "name": a["n"], "isin": "", "qty": qty, "inDate": iso(x[k]), "inPrice": round(c[k], 2),
                           "outDate": iso(x[v]), "outPrice": round(c[v], 2), "cur": None, "fee": 2, "kest": kest, "kist": 0,
                           "soli": round(kest * 0.055, 2), "u": 1})
        if offen is not None and len([z for z in trades if not z["outDate"]]) < 5:
            nr += 1
            qty = max(1, round(budget / c[offen]))
            trades.append({"id": f"demo{nr}", "name": a["n"], "isin": "", "qty": qty, "inDate": iso(x[offen]), "inPrice": round(c[offen], 2),
                           "outDate": "", "outPrice": None, "cur": None, "fee": 1, "kest": 0, "kist": 0, "soli": 0, "u": 1})
    # zwei laenger gehaltene Positionen, falls noch Platz ist
    for t, tage_zurueck, qty in [("MUV2.DE", 300, 6), ("RHM.DE", 420, 4), ("KO", 200, 40)]:
        if len([z for z in trades if not z["outDate"]]) >= 5:
            break
        a = A[t]; c = a["c"]; x = tage(a); i = len(c) - tage_zurueck
        nr += 1
        trades.append({"id": f"demo{nr}", "name": a["n"], "isin": "", "qty": qty, "inDate": iso(x[i]), "inPrice": round(c[i], 2),
                       "outDate": "", "outPrice": None, "cur": None, "fee": 1, "kest": 0, "kist": 0, "soli": 0, "u": 1})
    return trades


def main():
    kd, kh = Path(sys.argv[1]), Path(sys.argv[2])
    d = json.loads(gzip.open(kd).read())
    h = json.loads(gzip.open(kh).read())
    A = {a["t"]: a for a in d["aktien"] if a["t"] in DEMO_TICKER}
    fehlt = [t for t in DEMO_TICKER if t not in A]
    if fehlt:
        print("Hinweis, ohne Kurse:", fehlt)
    for t, a in A.items():
        a["g"] = "Demo-Auswahl"
        for i, tk in ISIN.items():
            if tk == t:
                a["i"] = i
    meta = dict(d["meta"]); meta["isin"] = {i: t for i, t in ISIN.items() if t in A}; meta["fehlend"] = []
    meta["hinweis"] = "Demo-Version – Idee und Entwicklung: Patrick Sterlzig"
    tag = {"meta": meta, "aktien": list(A.values())}
    std = {"meta": h["meta"], "aktien": [a for a in h["aktien"] if a["t"] in A]}

    def b64(obj):
        return base64.b64encode(gzip.compress(json.dumps(obj, separators=(",", ":")).encode(), 9)).decode()

    trades = musterdepot(A)
    def kurs_vor(t, n):
        a = A[t]; return round(a["c"][-n], 2)
    import datetime
    heute = iso(tage(A["SAP.DE"])[-1])
    vor30 = iso(tage(A["SAP.DE"])[-22])
    daten = {
        "app": "aktien-journal", "v": 2, "trades": trades, "belege": [], "tx": [], "cur": {}, "pk": "",
        "plans": [
            {"id": "plan1", "name": A["ASML.AS"]["n"], "date": heute, "qty": 4, "entry": kurs_vor("ASML.AS", 1), "target": round(kurs_vor("ASML.AS", 1) * 1.15, 2),
             "stop": round(kurs_vor("ASML.AS", 1) * 0.92, 2), "fee": 2, "status": "Beobachten", "note": "Einstieg, wenn der Tages-RSI unter 35 fällt", "u": 1},
            {"id": "plan2", "name": A["MC.PA"]["n"], "date": heute, "qty": 5, "entry": kurs_vor("MC.PA", 1), "target": round(kurs_vor("MC.PA", 1) * 1.12, 2),
             "stop": round(kurs_vor("MC.PA", 1) * 0.93, 2), "fee": 2, "status": "Geplant", "note": "Nachkauf-Idee nach Rücksetzer", "u": 1},
        ],
        "settings": {"crv": 2, "u": 1, "rsiWatch": [
            {"id": t, "n": A[t]["n"], "d": vor30, "p": kurs_vor(t, 22)} for t in ["NVDA", "TSLA", "ASML.AS", "MC.PA", "PLTR"] if t in A]},
    }

    html = (WURZEL / "index.html").read_text(encoding="utf-8")
    teile = html.split("<script>")
    app = teile[-1]

    def ersetze(alt, neu, n=1, text=None):
        nonlocal app
        t = app if text is None else text
        if t.count(alt) != n:
            raise SystemExit(f"Stelle nicht eindeutig ({t.count(alt)}x): {alt[:70]}")
        t = t.replace(alt, neu)
        if text is None:
            app = t
        return t

    app = app.replace("localStorage.", "DEMO_LS.")
    ersetze("'use strict';", """'use strict';
/* ===== DEMO-VERSION – Idee und Entwicklung: Patrick Sterlzig =====
   Eigene Datenbank im Browser, keine Verbindung zu Google Drive oder GitHub, Kurse sind eingebettet. */
const DEMO = true, DEMO_PIN = '123456';
const DEMO_LS = (() => { const m = new Map(); const k = x => 'demo:' + x;
  return { getItem: x => { try { return localStorage.getItem(k(x)); } catch { return m.get(x) ?? null; } },
    setItem: (x, v) => { try { localStorage.setItem(k(x), String(v)); } catch { m.set(x, String(v)); } },
    removeItem: x => { try { localStorage.removeItem(k(x)); } catch { m.delete(x); } } }; })();
const DEMO_KURSE = 'data:application/octet-stream;base64,""" + b64(tag) + """';
const DEMO_KURSE_H = 'data:application/octet-stream;base64,""" + b64(std) + """';
const DEMO_DATEN = """ + json.dumps(daten, ensure_ascii=False, separators=(",", ":")) + ";")
    ersetze("indexedDB.open('journal', 1)", "indexedDB.open('journal-demo-mustermann', 1)")
    ersetze("const r = await fetch(KURS_URL + '?h=' + Math.floor(Date.now() / 36e5) + (neu ? '&n=' + Date.now() : ''), { cache: neu ? 'reload' : 'default' });",
            "const r = await fetch(DEMO_KURSE);")
    ersetze("const r = await fetch(KURS_H_URL + '?h=' + Math.floor(Date.now() / 36e5));", "const r = await fetch(DEMO_KURSE_H);")
    ersetze("async function sync(interactive = false) {",
            "async function sync(interactive = false) {\n  if (DEMO) { if (interactive) alert('Demo-Version: keine Verbindung zu Google Drive. Alle Daten bleiben nur in diesem Browser.'); return; }")
    ersetze("function scheduleSync() {", "function scheduleSync() { if (DEMO) return;")
    ersetze("function rsiGitHubPlanen(sofort = false) {", "function rsiGitHubPlanen(sofort = false) { if (DEMO) return;")
    ersetze("function rsiMehrHtml() {", "function rsiMehrHtml() {\n  if (DEMO) return `<h2>RSI-Scanner</h2><div class=\"card\"><div class=\"row\"><div class=\"t\"><b>Demo-Version</b><span>Die Kurse von ${RSI.A.length || 'rund 60'} Aktien sind fest eingebaut (Stand ${esc(RSI.meta ? RSI.meta.erstellt : '')}). Die Vollversion lädt jeden Abend die Kurse von über 600 Aktien und gleicht die Watchlist automatisch mit GitHub ab.</span></div></div></div>`;")
    ersetze("  c.textContent = s.state === 'ok'", "  if (DEMO) { c.className = 'chip'; c.textContent = 'Demo · offline'; c.title = 'Demo-Version ohne Google-Verbindung'; return; }\n  c.textContent = s.state === 'ok'")
    ersetze("'PIN eingeben (6 Ziffern)'", "'Demo-Version · PIN: 123456'")
    ersetze('<button class="btn p" id="goSetup">Neu einrichten</button><button class="btn" id="goDrive">Von Google Drive laden</button>',
            '<button class="btn p" id="goSetup">Neu einrichten</button>')
    ersetze("lockMode = null; renderLock(); });\n  const fail", "lockMode = null; location.reload(); });\n  const fail")
    ersetze("<h1>📈 Aktien-Journal</h1>", "<h1>📈 Aktien-Journal <span class=\"demotag\">DEMO · Max Mustermann</span></h1>")
    # Watchlist in der Demo: nur mitgelieferte Aktien
    ersetze("  if (rsiWatch().some(w => w.id === id || (a && rsiWatchAktie(w) === a))) return 'Diese Aktie ist schon in der Watchlist.';",
            "  if (rsiWatch().some(w => w.id === id || (a && rsiWatchAktie(w) === a))) return 'Diese Aktie ist schon in der Watchlist.';\n  if (DEMO && !a) return 'In der Demo-Version sind nur die mitgelieferten Aktien enthalten – z. B. DE0007164600 (SAP), US0378331005 (Apple) oder den ☆ in „Alle Aktien“ antippen.';")
    ersetze('<button class="btn sm" id="rsiWl">Fehlende Aktien zu GitHub</button>', '<button class="btn sm" id="rsiWl" hidden>Fehlende Aktien zu GitHub</button>')
    ersetze("const b = $('#rsiWl'); if (b) { b.disabled = !fehlt; b.hidden = !!rsiToken(); }", "const b = $('#rsiWl'); if (b) { b.disabled = !fehlt; b.hidden = true; }")
    # Google-Drive-Bereich unter "Mehr" ersetzen
    app = re.sub(r"return `<h2>Google Drive</h2><div class=\"card\">.*?</div></div>\n  <h2>Sicherheit</h2>",
                 lambda _: "return `<h2>Demo-Version</h2><div class=\"card\"><div class=\"row\"><div class=\"t\"><b>Max Mustermann – Musterdepot</b><span>Alle Trades sind erfunden. Die Demo ist mit keinem Google-Konto verbunden und speichert nur in diesem Browser. „Neu einrichten“ auf dem Sperrbildschirm setzt die Demo zurück.</span></div></div></div>\n  <h2>Sicherheit</h2>",
                 app, count=1, flags=re.S)
    if "Max Mustermann – Musterdepot" not in app:
        raise SystemExit("Drive-Bereich nicht gefunden")
    # Start: Demo-Journal mit PIN 123456 anlegen, falls noch keines existiert
    if app.count("\nrender();\n") != 1:
        raise SystemExit("Startaufruf nicht gefunden")
    app = app.replace("\nrender();\n", "\n" + """(async () => {
  if (!(await idb.get('blob'))) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), key = await deriveKey(DEMO_PIN, salt);
    await idb.set('blob', { ...(await encryptObj(key, bytesB64(salt), DEMO_DATEN)), rev: Date.now() });
  }
  render();
})();
""", 1)
    kopf = teile[0]
    kopf = kopf.replace("<title>Aktientrading-Journal</title>", "<title>Aktien-Journal Demo</title>")
    kopf = kopf.replace("</style>", ".demotag{font-size:11px;font-weight:700;background:#E0A100;color:#1F2A44;border-radius:99px;padding:2px 8px;margin-left:6px;vertical-align:2px;white-space:nowrap}\n</style>", 1)
    if "<script>" in "".join(teile[1:-1]):
        pass
    neu = "<script>".join([kopf] + teile[1:-1] + [app])
    ziel = WURZEL / "demo" / "index.html"
    ziel.parent.mkdir(exist_ok=True)
    ziel.write_text(neu, encoding="utf-8")
    print(f"Demo geschrieben: {ziel} ({len(neu) / 1e6:.1f} MB, {len(A)} Aktien, {len(trades)} Trades)")


if __name__ == "__main__":
    main()
