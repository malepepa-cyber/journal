#!/usr/bin/env python3
"""
RSI-Scanner fuer Trade-Republic-Aktien
=======================================
Idee und Entwicklung: Patrick Sterlzig

Das Programm laedt Tageskurse (Yahoo Finance, kostenlos) fuer mehrere hundert Aktien
und schreibt sie in den Bericht rsi_bericht.html. Die RSI-Auswertung selbst laeuft im
Bericht: Dort stellst du RSI-Periode, Kauf- und Verkaufsgrenze, Kaufmodus und
Zeitraum ein, und alle Zahlen werden sofort neu berechnet.

Aktienlisten:
  * eingebaut: DAX, MDAX, Euro Stoxx 50, grosse US-Werte
  * aus Wikipedia (aktuell gehalten): S&P 500 und Nasdaq-100
  * eigene Werte: watchlist.txt (eine Yahoo-Kennung pro Zeile, z. B. ADS.DE Adidas)
Alle Aktien dieser Indizes werden ueber LS Exchange gehandelt, den Handelsplatz von
Trade Republic.

Start:    python rsi_scanner.py            Optionen: python rsi_scanner.py --help
Keine Anlageberatung.
"""
from __future__ import annotations

import argparse
import gzip
import io
import json
import os
import re
import sys
import time
import webbrowser
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path

import pandas as pd

# --------------------------------------------------------------------------
# Eingebaute Aktienlisten (Yahoo-Finance-Kennungen)
# Fehlende oder umbenannte Kennungen werden beim Laden uebersprungen.
# --------------------------------------------------------------------------
LISTEN: dict[str, dict[str, str]] = {
    "DAX": {
        "ADS.DE": "Adidas", "AIR.DE": "Airbus", "ALV.DE": "Allianz", "BAS.DE": "BASF",
        "BAYN.DE": "Bayer", "BEI.DE": "Beiersdorf", "BMW.DE": "BMW", "BNR.DE": "Brenntag",
        "CBK.DE": "Commerzbank", "CON.DE": "Continental", "DB1.DE": "Deutsche Börse",
        "DBK.DE": "Deutsche Bank", "DHL.DE": "DHL Group", "DTE.DE": "Deutsche Telekom",
        "DTG.DE": "Daimler Truck", "ENR.DE": "Siemens Energy", "EOAN.DE": "E.ON",
        "FME.DE": "Fresenius Medical Care", "FRE.DE": "Fresenius", "G1A.DE": "GEA Group",
        "HEI.DE": "Heidelberg Materials", "HEN3.DE": "Henkel", "HNR1.DE": "Hannover Rück",
        "IFX.DE": "Infineon", "MBG.DE": "Mercedes-Benz", "MRK.DE": "Merck KGaA",
        "MTX.DE": "MTU Aero Engines", "MUV2.DE": "Munich Re", "P911.DE": "Porsche AG",
        "PAH3.DE": "Porsche SE", "QIA.DE": "Qiagen", "RHM.DE": "Rheinmetall", "RWE.DE": "RWE",
        "SAP.DE": "SAP", "SHL.DE": "Siemens Healthineers", "SIE.DE": "Siemens",
        "SRT3.DE": "Sartorius", "SY1.DE": "Symrise", "VNA.DE": "Vonovia",
        "VOW3.DE": "Volkswagen", "ZAL.DE": "Zalando", "HAG.DE": "Hensoldt", "SCR.DE": "Scout24",
    },
    "MDAX": {
        "AIXA.DE": "Aixtron", "AT1.DE": "Aroundtown", "BC8.DE": "Bechtle", "BOSS.DE": "Hugo Boss",
        "COK.DE": "Cancom", "DWNI.DE": "Deutsche Wohnen", "EVK.DE": "Evonik", "EVT.DE": "Evotec",
        "FNTN.DE": "Freenet", "FPE3.DE": "Fuchs", "FRA.DE": "Fraport", "GXI.DE": "Gerresheimer",
        "HOT.DE": "Hochtief", "JUN3.DE": "Jungheinrich", "KGX.DE": "Kion", "KBX.DE": "Knorr-Bremse",
        "LEG.DE": "LEG Immobilien", "LHA.DE": "Lufthansa", "LXS.DE": "Lanxess", "NDA.DE": "Aurubis",
        "NEM.DE": "Nemetschek", "PUM.DE": "Puma", "RAA.DE": "Rational", "RRTL.DE": "RTL Group",
        "SDF.DE": "K+S", "TAG.DE": "TAG Immobilien",
        "TKA.DE": "Thyssenkrupp", "TLX.DE": "Talanx", "TMV.DE": "TeamViewer", "UTDI.DE": "United Internet",
        "WAF.DE": "Siltronic", "WCH.DE": "Wacker Chemie", "8TRA.DE": "Traton", "AG1.DE": "Auto1",
        "DHER.DE": "Delivery Hero", "HFG.DE": "HelloFresh", "KRN.DE": "Krones", "OHB.DE": "OHB",
        "R3NK.DE": "Renk", "SAX.DE": "Ströer", "STM.DE": "Stabilus", "TUI1.DE": "TUI",
        "NDX1.DE": "Nordex", "SMHN.DE": "Süss Microtec", "DUE.DE": "Dürr", "BFSA.DE": "Befesa",
    },
    "EURO STOXX 50 (ohne DE)": {
        "ASML.AS": "ASML", "MC.PA": "LVMH", "OR.PA": "L'Oréal", "TTE.PA": "TotalEnergies",
        "SAN.PA": "Sanofi", "AI.PA": "Air Liquide", "SU.PA": "Schneider Electric",
        "AIR.PA": "Airbus (Paris)", "BNP.PA": "BNP Paribas", "CS.PA": "AXA", "DG.PA": "Vinci",
        "EL.PA": "EssilorLuxottica", "KER.PA": "Kering", "RMS.PA": "Hermès", "SAF.PA": "Safran",
        "BN.PA": "Danone", "RI.PA": "Pernod Ricard", "STLAM.MI": "Stellantis", "ENEL.MI": "Enel",
        "ENI.MI": "Eni", "ISP.MI": "Intesa Sanpaolo", "UCG.MI": "UniCredit", "RACE.MI": "Ferrari",
        "IBE.MC": "Iberdrola", "SAN.MC": "Banco Santander", "BBVA.MC": "BBVA", "ITX.MC": "Inditex",
        "INGA.AS": "ING", "PRX.AS": "Prosus", "ADYEN.AS": "Adyen", "AD.AS": "Ahold Delhaize",
        "ABI.BR": "AB InBev", "NOKIA.HE": "Nokia", "NDA-FI.HE": "Nordea",
    },
    "USA": {
        "AAPL": "Apple", "MSFT": "Microsoft", "NVDA": "Nvidia", "AMZN": "Amazon",
        "GOOGL": "Alphabet", "META": "Meta", "TSLA": "Tesla", "AVGO": "Broadcom",
        "BRK-B": "Berkshire Hathaway", "JPM": "JPMorgan", "V": "Visa", "MA": "Mastercard",
        "UNH": "UnitedHealth", "JNJ": "Johnson & Johnson", "LLY": "Eli Lilly", "PFE": "Pfizer",
        "MRK": "Merck & Co", "ABBV": "AbbVie", "KO": "Coca-Cola", "PEP": "PepsiCo",
        "PG": "Procter & Gamble", "WMT": "Walmart", "COST": "Costco", "HD": "Home Depot",
        "MCD": "McDonald's", "NKE": "Nike", "SBUX": "Starbucks", "DIS": "Disney",
        "NFLX": "Netflix", "ADBE": "Adobe", "CRM": "Salesforce", "ORCL": "Oracle",
        "INTC": "Intel", "AMD": "AMD", "QCOM": "Qualcomm", "TXN": "Texas Instruments",
        "CSCO": "Cisco", "IBM": "IBM", "PYPL": "PayPal", "UBER": "Uber", "ABNB": "Airbnb",
        "BA": "Boeing", "CAT": "Caterpillar", "DE": "Deere", "GE": "GE Aerospace",
        "XOM": "ExxonMobil", "CVX": "Chevron", "BAC": "Bank of America", "GS": "Goldman Sachs",
        "PLTR": "Palantir", "SHOP": "Shopify", "MU": "Micron", "AMAT": "Applied Materials",
        "LULU": "Lululemon", "TGT": "Target", "CMG": "Chipotle", "BABA": "Alibaba",
        "NVO": "Novo Nordisk", "TSM": "TSMC", "SPOT": "Spotify",
    },
}


# --------------------------------------------------------------------------
# Grosse Listen aus Wikipedia (mit Zwischenspeicher, falls offline)
# --------------------------------------------------------------------------
WIKI = {
    "S&P 500": "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies",
    "Nasdaq-100": "https://en.wikipedia.org/wiki/Nasdaq-100",
}


def _tabelle_finden(html: str) -> dict[str, str]:
    for df in pd.read_html(io.StringIO(html)):
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = [str(c[-1]) for c in df.columns]
        spalten = {str(c).strip().lower(): c for c in df.columns}
        sym = next((spalten[k] for k in spalten if k in ("symbol", "ticker", "ticker symbol")), None)
        nam = next((spalten[k] for k in spalten if k in ("security", "company", "name")), None)
        if sym is not None and nam is not None and len(df) > 50:
            return {str(s).strip().replace(".", "-"): str(n).strip()
                    for s, n in zip(df[sym], df[nam]) if isinstance(s, str) and s.strip()}
    return {}


def wiki_listen_laden(ordner: Path) -> dict[str, dict[str, str]]:
    cache = ordner / "listen_cache.json"
    alt = {}
    if cache.exists():
        try:
            alt = json.loads(cache.read_text(encoding="utf-8"))
        except ValueError:
            alt = {}
    neu = {}
    try:
        import requests
        for gruppe, url in WIKI.items():
            try:
                r = requests.get(url, timeout=20, headers={"User-Agent": "Mozilla/5.0 RSI-Scanner"})
                r.raise_for_status()
                werte = _tabelle_finden(r.text)
                if werte:
                    neu[gruppe] = werte
                    print(f"  {gruppe}: {len(werte)} Aktien aus Wikipedia")
            except Exception as fehler:  # noqa: BLE001
                print(f"  {gruppe}: Wikipedia nicht erreichbar ({fehler.__class__.__name__}), nehme gespeicherte Liste")
    except ImportError:
        pass
    ergebnis = {**alt, **neu}
    if neu:
        cache.write_text(json.dumps(ergebnis, ensure_ascii=False, indent=1), encoding="utf-8")
    return ergebnis


ISIN_MUSTER = re.compile(r"^[A-Z]{2}[A-Z0-9]{9}[0-9]$")
OTC_BOERSEN = {"PNK", "OQB", "OQX", "OEM", "OGM"}


def isin_aufloesen(isin: str) -> tuple[str, str] | None:
    """Sucht zu einer ISIN die passende Yahoo-Kennung (Heimatboerse, bei DE-ISIN Xetra)."""
    import yfinance as yf
    try:
        treffer = yf.Search(isin, max_results=10, news_count=0).quotes
    except Exception as fehler:  # noqa: BLE001
        print(f"  ISIN {isin}: Suche fehlgeschlagen ({fehler.__class__.__name__})")
        return None
    kand = [q for q in treffer if q.get("symbol") and q.get("quoteType", "EQUITY") == "EQUITY"]
    if not kand:
        print(f"  ISIN {isin}: keine Aktie gefunden")
        return None

    def rang(q):
        sym, boerse = q["symbol"], q.get("exchange", "")
        if boerse in OTC_BOERSEN:
            return 5
        if isin.startswith("DE"):
            return 0 if sym.endswith(".DE") else 1 if sym.endswith(".F") else 2
        return 0 if not sym.endswith((".DE", ".F", ".SG", ".MU", ".BE", ".DU", ".HM", ".VI")) else 3

    beste = sorted(enumerate(kand), key=lambda x: (rang(x[1]), x[0]))[0][1]
    name = beste.get("longname") or beste.get("shortname") or beste["symbol"]
    print(f"  ISIN {isin} -> {beste['symbol']} ({name})")
    return beste["symbol"], name


FEHLEND: list[str] = []


def watchlist_lesen(pfad: Path, isins: dict[str, str] | None = None) -> dict[str, str]:
    """Liest scanner/watchlist.txt und zusaetzlich die Watchlist aus der App
    (GitHub-Repository-Variable WATCHLIST, kommt als Umgebungsvariable WATCHLIST_EXTRA)."""
    text = pfad.read_text(encoding="utf-8") if pfad.exists() else ""
    extra = os.environ.get("WATCHLIST_EXTRA", "")
    if extra.strip():
        print(f"  Watchlist aus der App: {len([z for z in extra.splitlines() if z.strip()])} Eintraege")
        text += "\n" + extra
    werte = {}
    gesehen = set()
    for zeile in text.splitlines():
        zeile = zeile.strip()
        if zeile and not zeile.startswith("#"):
            teile = zeile.split(maxsplit=1)
            kennung, name = teile[0].upper(), (teile[1].strip() if len(teile) > 1 else "")
            if kennung in gesehen:
                continue
            gesehen.add(kennung)
            if ISIN_MUSTER.match(kennung):
                ergebnis = isin_aufloesen(kennung)
                time.sleep(0.3)
                if not ergebnis:
                    FEHLEND.append(kennung)
                    continue
                if isins is not None:
                    isins[ergebnis[0]] = kennung
                kennung, name = ergebnis[0], name or ergebnis[1]
            werte[kennung] = name or kennung
    return werte


# --------------------------------------------------------------------------
# Kurse laden
# --------------------------------------------------------------------------
def kurse_laden(ticker: list[str], jahre: int) -> dict[str, pd.Series]:
    try:
        import yfinance as yf
    except ImportError:
        sys.exit("Das Paket 'yfinance' fehlt. Bitte einmal ausfuehren:\n"
                 "    pip install yfinance pandas numpy lxml")
    daten: dict[str, pd.Series] = {}
    paket = 60
    for start in range(0, len(ticker), paket):
        teil = ticker[start:start + paket]
        print(f"  Lade Kurse {start + 1}-{start + len(teil)} von {len(ticker)} ...", flush=True)
        for versuch in range(2):
            try:
                roh = yf.download(teil, period=f"{jahre}y", interval="1d", group_by="ticker",
                                  auto_adjust=True, progress=False, threads=True)
                break
            except Exception:  # noqa: BLE001
                time.sleep(5)
        else:
            continue
        for t in teil:
            try:
                df = roh[t] if isinstance(roh.columns, pd.MultiIndex) else roh
                c = df["Close"].dropna()
                if len(c) >= 60:
                    daten[t] = c
            except (KeyError, ValueError, TypeError):
                pass
        time.sleep(1)
    return daten


# --------------------------------------------------------------------------
# Umrechnung in Euro (Trade Republic handelt in Euro)
# --------------------------------------------------------------------------
WAEHRUNG_NACH_ENDUNG = {".L": "GBP", ".SW": "CHF", ".CO": "DKK", ".ST": "SEK", ".OL": "NOK",
                        ".HK": "HKD", ".AX": "AUD", ".T": "JPY", ".TO": "CAD", ".KS": "KRW", ".SS": "CNY", ".SZ": "CNY"}
EURO_ENDUNGEN = (".DE", ".F", ".PA", ".AS", ".MI", ".MC", ".BR", ".HE", ".VI", ".LS", ".IR")


def waehrung(ticker: str) -> str:
    if "." not in ticker:
        return "USD"
    endung = ticker[ticker.rfind("."):].upper()
    if endung in EURO_ENDUNGEN:
        return "EUR"
    return WAEHRUNG_NACH_ENDUNG.get(endung, "EUR")


FX: dict[str, pd.Series] = {}


def euro_wert(t: str, werte, tage_idx) -> object:
    """Teilt Kurse durch den Wechselkurs des jeweiligen Tages (tage_idx: normalisierte Tage)."""
    x = waehrung(t)
    if x == "EUR" or x not in FX:
        return werte
    einzeln = pd.DatetimeIndex(tage_idx).unique()
    rate = FX[x].reindex(FX[x].index.union(einzeln)).ffill().bfill().reindex(einzeln).reindex(tage_idx).to_numpy()
    return werte / (100.0 if t.upper().endswith(".L") else 1.0) / rate


def in_euro(kurse: dict[str, pd.Series]) -> dict[str, str]:
    """Rechnet alle Kurse in Euro um. Gibt die Originalwaehrung je Aktie zurueck."""
    import yfinance as yf
    w = {t: waehrung(t) for t in kurse}
    noetig = sorted({x for x in w.values() if x != "EUR"})
    if not noetig:
        return w
    paare = [f"EUR{x}=X" for x in noetig]
    roh = yf.download(paare, period="10y", interval="1d", auto_adjust=True, progress=False)
    fx = {}
    for x, paar in zip(noetig, paare):
        try:
            s = roh["Close"][paar] if isinstance(roh.columns, pd.MultiIndex) else roh["Close"]
            s = s.dropna()
            s.index = pd.to_datetime(s.index).tz_localize(None).normalize()
            fx[x] = s[~s.index.duplicated(keep="last")]
            FX[x] = fx[x]
        except (KeyError, TypeError):
            print(f"  Warnung: Wechselkurs EUR/{x} fehlt - {x}-Werte bleiben unumgerechnet")
    umgerechnet = 0
    for t, c in list(kurse.items()):
        x = w[t]
        if x == "EUR" or x not in fx:
            continue
        idx = pd.to_datetime(c.index)
        if getattr(idx, "tz", None) is not None:
            idx = idx.tz_localize(None)
        idx = idx.normalize()
        rate = fx[x].reindex(fx[x].index.union(idx)).ffill().bfill().reindex(idx).to_numpy()
        wert = c.to_numpy() / (100.0 if t.upper().endswith(".L") else 1.0)
        kurse[t] = pd.Series(wert / rate, index=idx)
        umgerechnet += 1
    print(f"  In Euro umgerechnet: {umgerechnet} Aktien ({', '.join(sorted(fx))})")
    return w


# --------------------------------------------------------------------------
# Stundenkurse -> 2- und 4-Stunden-Kerzen (je Handelstag ab Boersenoeffnung gebuendelt)
# --------------------------------------------------------------------------
ZEITZONE_NACH_ENDUNG = {".HK": "Asia/Hong_Kong", ".AX": "Australia/Sydney", ".T": "Asia/Tokyo",
                        ".L": "Europe/London", ".TO": "America/Toronto", ".KS": "Asia/Seoul",
                        ".SS": "Asia/Shanghai", ".SZ": "Asia/Shanghai"}


def zeitzone(t: str) -> str:
    if "." not in t:
        return "America/New_York"
    return ZEITZONE_NACH_ENDUNG.get(t[t.rfind("."):].upper(), "Europe/Berlin")


def kerzen(t: str, c: pd.Series, n: int) -> dict | None:
    idx = pd.DatetimeIndex(c.index)
    idx = idx.tz_localize("UTC") if idx.tz is None else idx
    lokal = idx.tz_convert(zeitzone(t))
    df = pd.DataFrame({"c": c.to_numpy(), "u": idx.tz_convert("UTC").tz_localize(None), "tag": lokal.normalize().tz_localize(None)})
    df["b"] = df.groupby("tag").cumcount() // n
    g = df.groupby(["tag", "b"], sort=True).agg(c=("c", "last"), u=("u", "first")).reset_index()
    if len(g) < 60:
        return None
    werte = euro_wert(t, g["c"].to_numpy(dtype=float), pd.DatetimeIndex(g["tag"]))
    minuten = ((g["u"] - pd.Timestamp("1970-01-01")) // pd.Timedelta(minutes=1)).astype("int64").tolist()
    return {"m0": minuten[0], "dm": [b - a for a, b in zip(minuten, minuten[1:])],
            "c": [float(f"{x:.5g}") for x in werte]}


def stunden_laden(ticker: list[str]) -> list[dict]:
    import yfinance as yf
    aus = []
    paket = 60
    for start in range(0, len(ticker), paket):
        teil = ticker[start:start + paket]
        print(f"  Lade Stundenkurse {start + 1}-{start + len(teil)} von {len(ticker)} ...", flush=True)
        try:
            roh = yf.download(teil, period="1y", interval="60m", group_by="ticker",
                              auto_adjust=True, progress=False, threads=True, prepost=False)
        except Exception:  # noqa: BLE001
            time.sleep(5)
            continue
        for t in teil:
            try:
                df = roh[t] if isinstance(roh.columns, pd.MultiIndex) else roh
                c = df["Close"].dropna()
                if len(c) < 200:
                    continue
                h2, h4 = kerzen(t, c, 2), kerzen(t, c, 4)
                if h2 and h4:
                    aus.append({"t": t, "h2": h2, "h4": h4})
            except (KeyError, ValueError, TypeError):
                pass
        time.sleep(1)
    print(f"  {len(aus)} Aktien mit Stundenkursen")
    return aus


# --------------------------------------------------------------------------
# Bericht schreiben (Kurse kompakt eingebettet, Auswertung im Browser)
# --------------------------------------------------------------------------
def daten_bauen(kurse: dict[str, pd.Series], universum: dict, jahre: int, wae: dict | None = None,
                isins: dict[str, str] | None = None) -> dict:
    epoche = pd.Timestamp("1970-01-01")
    aktien = []
    for t, c in kurse.items():
        idx = c.index
        if getattr(idx, "tz", None) is not None:
            idx = idx.tz_localize(None)
        tage = ((idx.normalize() - epoche).days).tolist()
        name, gruppe = universum[t]
        aktien.append({
            "t": t, "n": name, "g": gruppe,
            "w": (wae or {}).get(t, "EUR"),
            **({"i": isins[t]} if isins and t in isins else {}),
            "d0": tage[0], "dd": [b - a for a, b in zip(tage, tage[1:])],
            "c": [float(f"{x:.5g}") for x in c.tolist()],
        })
    meta = {"erstellt": datetime.now(ZoneInfo("Europe/Berlin")).strftime("%d.%m.%Y %H:%M"), "jahre": jahre,
            "isin": {i: t for t, i in (isins or {}).items() if t in kurse},
            "fehlend": FEHLEND + [i for t, i in (isins or {}).items() if t not in kurse]
            + [t for t, (n, g) in universum.items() if g == "Watchlist" and t not in kurse and t not in (isins or {})],
            "hinweis": "Idee und Entwicklung: Patrick Sterlzig"}
    return {"meta": meta, "aktien": aktien}


def json_schreiben(daten: dict, pfad: Path) -> None:
    """Kompakte Kursdatei fuer das Aktien-Journal (gzip, wenn die Endung .gz ist)."""
    roh = json.dumps(daten, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    pfad.parent.mkdir(parents=True, exist_ok=True)
    pfad.write_bytes(gzip.compress(roh, 9) if pfad.suffix == ".gz" else roh)


def bericht_schreiben(kurse: dict[str, pd.Series], universum: dict, jahre: int, pfad: Path, wae: dict | None = None) -> None:
    daten = json.dumps(daten_bauen(kurse, universum, jahre, wae), ensure_ascii=False, separators=(",", ":"))
    daten = daten.replace("</", "<\\/")
    vorlage = pfad.with_name("bericht_vorlage.html").read_text(encoding="utf-8")
    pfad.write_text(vorlage.replace("/*__DATEN__*/null", daten), encoding="utf-8")


def main() -> None:
    p = argparse.ArgumentParser(description="RSI-Scanner fuer Trade-Republic-Aktien")
    p.add_argument("--jahre", type=int, default=5, help="Wie viele Jahre Kurse laden (Standard 5)")
    p.add_argument("--listen", default="alle",
                   help="Kommagetrennt: DAX,MDAX,EURO,USA,S&P,NASDAQ,WATCHLIST oder 'alle'")
    p.add_argument("--ausgabe", default="rsi_bericht.html", help="Dateiname des Berichts")
    p.add_argument("--nicht-oeffnen", action="store_true", help="Bericht nicht automatisch oeffnen")
    p.add_argument("--json", help="Statt des Berichts eine Kursdatei schreiben (z. B. kurse.json.gz)")
    p.add_argument("--json-stunden", help="Zusaetzlich 2h-/4h-Kerzen in diese Datei schreiben (z. B. kurse_h.json.gz)")
    a = p.parse_args()

    ordner = Path(__file__).resolve().parent
    gewaehlt = [s.strip().upper() for s in a.listen.split(",")]
    alle = "ALLE" in gewaehlt

    print("RSI-Scanner: Aktienlisten werden zusammengestellt ...")
    listen = dict(LISTEN)
    if alle or any(g.startswith(("S&P", "SP", "NASDAQ")) for g in gewaehlt):
        listen.update(wiki_listen_laden(ordner))

    universum: dict[str, tuple[str, str]] = {}
    isins: dict[str, str] = {}
    if alle or "WATCHLIST" in gewaehlt:
        for t, n in watchlist_lesen(ordner / "watchlist.txt", isins).items():
            universum[t] = (n, "Watchlist")
    for gruppe, werte in listen.items():
        g_up = gruppe.upper()
        if alle or any(g_up.startswith(g) or (g == "SP500" and g_up.startswith("S&P")) for g in gewaehlt):
            for t, n in werte.items():
                universum.setdefault(t, (n, gruppe))

    print(f"  {len(universum)} Aktien insgesamt, {a.jahre} Jahre Kurse")
    kurse = kurse_laden(list(universum), a.jahre)
    print(f"  {len(kurse)} Aktien mit Kursdaten geladen.")
    try:
        wae = in_euro(kurse)
    except Exception as fehler:  # noqa: BLE001
        print(f"  Warnung: Umrechnung in Euro fehlgeschlagen ({fehler})")
        wae = {}

    if a.json:
        if len(kurse) < 20:
            sys.exit("Zu wenige Kurse geladen - Datei wird nicht ueberschrieben.")
        json_schreiben(daten_bauen(kurse, universum, a.jahre, wae, isins), Path(a.json))
        print(f"Kursdatei gespeichert: {a.json}")
        if a.json_stunden:
            h = stunden_laden(list(kurse))
            if h:
                json_schreiben({"meta": {"erstellt": datetime.now(ZoneInfo("Europe/Berlin")).strftime("%d.%m.%Y %H:%M")},
                                "aktien": h}, Path(a.json_stunden))
                print(f"Stundendatei gespeichert: {a.json_stunden}")
        return

    ausgabe = ordner / a.ausgabe
    bericht_schreiben(kurse, universum, a.jahre, ausgabe, wae)
    print(f"\nBericht gespeichert: {ausgabe}")
    print("Die RSI-Einstellungen veraenderst du direkt oben im Bericht.")
    if not a.nicht_oeffnen:
        webbrowser.open(ausgabe.as_uri())


if __name__ == "__main__":
    main()
