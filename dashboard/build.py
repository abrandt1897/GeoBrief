#!/usr/bin/env python3
"""Build the GeoBrief dashboard: run consistency checks, then embed repo data into the template.

Usage:
    python3 dashboard/build.py          # checks, then writes dashboard/dist/
    python3 dashboard/build.py --check  # checks only

Outputs:
    dist/artifact.html  page body for the claude.ai artifact (the host adds the document skeleton)
    dist/index.html     full HTML document for GitHub Pages

Exits non-zero if any consistency check fails.
"""

from __future__ import annotations

import csv
import json
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Final, TypedDict, cast

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DASH = ROOT / "dashboard"
DIST = DASH / "dist"

Row = dict[str, str]

# The horizon the dashboard's main odds, bets, tripwires and price ranges track: end of Q1 2027 since the
# year-end set resolved on Dec. 31, 2026.
LIVE: Final = "q12027"


class Blink10(TypedDict):
    blink: int
    no_blink: int
    unresolved: int
    rubio_met: int


class DealP(TypedDict):
    q12027: float
    ye2027: float


class Brief(TypedDict):
    updated: str
    headline: str
    status: str
    bets: list[dict[str, str]]
    blink10: Blink10
    deal_p: DealP
    election_day: str


class Event(TypedDict):
    date: str
    text: str
    chart: str | None


class Dispatch(TypedDict):
    slot: str
    head: str
    body: str
    src: str
    titled: bool


def rows(name: str) -> list[Row]:
    with (DATA / name).open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def num(v: str | None) -> float | None:
    v = (v or "").strip()
    return float(v) if v else None


def outcome(v: str) -> float | str | None:
    """Forecast outcome: 1, 0, "void" (not scored) or None (open)."""
    v = v.strip()
    if v not in ("", "0", "1", "void"):
        sys.exit(f"forecasts.csv outcome {v!r} must be blank, 0, 1 or void")
    return v if v == "void" else num(v)


def numeric(rs: list[Row], text_cols: tuple[str, ...] = ("date", "source")) -> list[dict[str, str | float | None]]:
    return [{k: (v if k in text_cols else num(v)) for k, v in r.items()} for r in rs]


def load_events() -> list[Event]:
    out: list[Event] = []
    pat = re.compile(r"^- (\d{4}-\d{2}-\d{2}) \| (.+?)(?:\s*\[chart: ([^\]]+)\])?\s*$")
    for line in (ROOT / "log" / "events.md").read_text(encoding="utf-8").splitlines():
        m = pat.match(line)
        if m:
            out.append({"date": m.group(1), "text": m.group(2).strip(), "chart": m.group(3)})
    return out


# Run dispatches after this (date, slot) skip the routine status sentence.
STATUS_LINE_AFTER = ("2026-10-14", "am")
HEADLINE_MAX = 80
ABBREV = re.compile(
    r"(?:\b(?:Adm|Gen|Lt|Col|Capt|Maj|Sgt|Cpl|Pvt|Sen|Rep|Gov|Mr|Mrs|Ms|Dr|St|No|Jan|Feb|Mar|Apr|Aug|Sep|Sept|Oct|Nov|Dec)|\b[A-Z])\.$"
)
# A flow rate quoted in a dispatch ("24.6 Mbd"); cargo sizes like "2 million barrels" don't match.
FLOW_RATE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:Mbd|mb/d|million (?:barrels (?:a|per) day|bpd|b/d))", re.I)
FLOWS_CHECKED_FROM = "2026-10-21"
BOILERPLATE = re.compile(r"no tripwire fired|odds (?:are|were) unchanged", re.I)


def split_dispatch(text: str) -> Dispatch:
    """Split an event line into its run slot, headline, body and trailing source list.

    The headline is a leading **bold** span, or else the first sentence.
    """
    slot = ""
    m = re.match(r"\((am|pm|late)(?:, run)?\)\s*", text)
    if m:
        slot, text = m.group(1), text[m.end() :]
    src = ""
    m = re.search(r"\s*\(([^()]+)\)$", text)
    if m and re.search(r"[.!?\"”]$", text[: m.start()]):
        src, text = m.group(1), text[: m.start()]
    m = re.match(r"\*\*(.+?)\*\*\s*", text)
    if m:
        return {"slot": slot, "head": m.group(1).strip(), "body": text[m.end() :].strip(), "src": src, "titled": True}
    for b in re.finditer(r"(?<=[.!?])[\"”]?\s+(?=[A-Z\"“])", text):
        if not ABBREV.search(text[: b.start()]):
            return {
                "slot": slot,
                "head": text[: b.start()].strip(),
                "body": text[b.end() :].strip(),
                "src": src,
                "titled": False,
            }
    return {"slot": slot, "head": text.strip(), "body": "", "src": src, "titled": False}


def md_inline(s: str) -> str:
    """Escape text, then render **bold** spans."""
    s = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)


def latest_supply_note() -> dict[str, str] | None:
    """Last `## ` section of log/physical-supply.md as {title, lead, more}: paragraphs and one level of bullets."""
    text = (ROOT / "log" / "physical-supply.md").read_text(encoding="utf-8")
    sections = re.split(r"^## ", text, flags=re.M)[1:]
    if not sections:
        return None
    title, _, body = sections[-1].partition("\n")
    html: list[str] = []
    in_list = False
    for raw in body.splitlines():
        line = raw.strip()
        if line.startswith("- "):
            if not in_list:
                html.append("<ul>")
                in_list = True
            html.append(f"<li>{md_inline(line[2:])}</li>")
            continue
        if in_list:
            html.append("</ul>")
            in_list = False
        if line:
            html.append(f"<p>{md_inline(line)}</p>")
    if in_list:
        html.append("</ul>")
    # The first paragraph is the bottom line; the dashboard folds the rest behind "Full note".
    lead = html[0] if html and html[0].startswith("<p>") else ""
    return {"title": title.strip(), "lead": lead, "more": "".join(html[1:] if lead else html)}


def latest_forecasts(forecasts: list[Row]) -> dict[str, Row]:
    latest: dict[str, Row] = {}
    for r in forecasts:
        if r["id"] not in latest or r["made_on"] >= latest[r["id"]]["made_on"]:
            latest[r["id"]] = r
    return latest


def check_sums(odds: list[Row]) -> list[str]:
    sums: defaultdict[tuple[str, str], float] = defaultdict(float)
    for r in odds:
        sums[(r["date"], r["horizon"])] += float(r["p"])
    return [
        f"odds.csv {date} {horizon} sums to {s:g}, expected 100±1"
        for (date, horizon), s in sorted(sums.items())
        if abs(s - 100) > 1
    ]


def check_blink10(latest_f: dict[str, Row], brief: Brief) -> list[str]:
    errors: list[str] = []
    b = brief["blink10"]
    if b["blink"] + b["no_blink"] + b["unresolved"] != 100:
        errors.append("brief.json blink10 odds do not sum to 100")
    want: dict[str, int] = {
        "blink10_blink": b["blink"],
        "blink10_noblink": b["no_blink"],
        "blink10_open": b["unresolved"],
    }
    total = sum(float(latest_f[k]["p"]) for k in want if k in latest_f)
    if total and abs(total - 100) > 0.5:
        errors.append(f"forecasts.csv Blink #10 rows sum to {total:g}")
    errors += [
        f"forecasts.csv {k} ({latest_f[k]['p']}) != brief.json blink10 ({w})"
        for k, w in want.items()
        if k in latest_f and float(latest_f[k]["p"]) != w
    ]
    return errors


def latest_odds(odds: list[Row], horizon: str) -> dict[str, float]:
    rs = [r for r in odds if r["horizon"] == horizon]
    if not rs:
        return {}
    last = max(r["date"] for r in rs)
    return {r["scenario"]: float(r["p"]) for r in rs if r["date"] == last}


def check_deal(odds: list[Row], latest_f: dict[str, Row], terms: list[Row], brief: Brief) -> list[str]:
    """Per horizon: comprehensive <= P(signed deal) <= MOU-style + comprehensive; nuclear deal fits inside both.

    The live horizon is end of Q1 2027 (q12027) since the year-end set resolved on Dec. 31, 2026.
    """
    errors = check_deal_2027(odds, latest_f, brief)
    q1 = latest_odds(odds, LIVE)
    if "comprehensive_deal" not in q1 or "mou_deal" not in q1:
        return errors
    comp, mou = q1["comprehensive_deal"], q1["mou_deal"]
    deal = float(brief["deal_p"][LIVE])
    fid = f"deal_{LIVE}"
    if fid in latest_f and float(latest_f[fid]["p"]) != deal:
        errors.append(f"Q1 deal mismatch: forecasts.csv {latest_f[fid]['p']} vs brief.json {deal:g}")
    if not comp - 0.5 <= deal <= comp + mou + 0.5:
        errors.append(f"P(signed deal by Mar 31) {deal:g} outside comprehensive {comp:g} .. MOU + comp. {comp + mou:g}")
    nuke_f = latest_f.get("nuke_deal_2026")
    if nuke_f and not nuke_f["outcome"]:
        nuke = float(nuke_f["p"])
        if nuke > comp + 0.5:
            errors.append(f"P(nuclear deal) {nuke:g} > Q1 comprehensive deal {comp:g}")
        iaea = next((float(t["p"]) for t in terms if t["rubio"] == "1"), None)
        if iaea is not None and nuke > deal * iaea / 100 + 0.5:
            errors.append(f"P(nuclear deal) {nuke:g} > P(deal) x P(IAEA term) = {deal * iaea / 100:.1f}")
    return errors


def check_deal_2027(odds: list[Row], latest_f: dict[str, Row], brief: Brief) -> list[str]:
    """End-2027: the same bounds on P(signed deal by end-2027), and a deal by 2027 is at least as likely as by Q1."""
    ye = latest_odds(odds, "ye2027")
    deal = float(brief["deal_p"]["ye2027"])
    errors: list[str] = []
    if "deal_ye2027" in latest_f and float(latest_f["deal_ye2027"]["p"]) != deal:
        errors.append(f"2027 deal mismatch: forecasts.csv {latest_f['deal_ye2027']['p']} vs brief.json {deal:g}")
    if deal < float(brief["deal_p"][LIVE]):
        errors.append(f"P(signed deal by end-2027) {deal:g} < by Mar 31 {brief['deal_p'][LIVE]:g}")
    if "comprehensive_deal" in ye and "mou_deal" in ye:
        comp, mou = ye["comprehensive_deal"], ye["mou_deal"]
        if not comp - 0.5 <= deal <= comp + mou + 0.5:
            errors.append(f"P(deal by 2027) {deal:g} outside comprehensive {comp:g} .. MOU + comp. {comp + mou:g}")
    return errors


def check_blink10_scenarios(odds: list[Row], brief: Brief) -> list[str]:
    """Blink #10 against the year-end odds.

    Dec 31 always resolves it (neither a deal nor a Jul-scale campaign is a blink), so "unresolved" stays near 0.
    No blink needs a Rubio-term deal or a Jul-scale campaign, so it is at least the comprehensive deal odds.
    """
    ye = latest_odds(odds, "ye2026")
    b = brief["blink10"]
    errors: list[str] = []
    if b["unresolved"] > 2:
        errors.append(f"Blink #10 unresolved {b['unresolved']} > 2, but Dec 31 always resolves it")
    if "comprehensive_deal" in ye and b["no_blink"] < ye["comprehensive_deal"] - 0.5:
        errors.append(f"Blink #10 no blink {b['no_blink']} < YE comprehensive deal {ye['comprehensive_deal']:g}")
    return errors


def band_segments(band: str) -> list[tuple[float, float, float]]:
    """Parse a price band into (lo, hi, weight) segments with weights summing to 1.

    A band is either "lo-hi" or weighted sub-ranges "lo-hi:w|lo-hi:w" (w = relative weight, e.g. the
    pre-merge scenario odds), so a merged scenario keeps the price mix of the paths inside it.
    """
    band = band.strip()
    if not band:
        return []
    segs: list[tuple[float, float, float]] = []
    for part in band.split("|"):
        rng, _, w = part.partition(":")
        lo, _, hi = rng.partition("-")
        segs.append((float(lo), float(hi), float(w) if w else 1.0))
    total = sum(w for _, _, w in segs)
    return [(lo, hi, w / total) for lo, hi, w in segs]


def p_at_least(segs: list[tuple[float, float, float]], x: float) -> float:
    """P(price >= x) for one scenario, uniform within each segment."""
    p = 0.0
    for lo, hi, w in segs:
        if x <= lo:
            p += w
        elif x < hi:
            p += w * (hi - x) / (hi - lo)
    return p


# Forecast id -> (scenarios.csv band column, ">=" or "<", threshold).
# NYC metro lines use the national gas band plus the NYC premium (see nyc_premium).
# Each non-NYC line has a year-end twin, ye_<id>, with the same threshold, resolving on Dec. 31 against the ye2026
# odds and bands (see price_horizon). The end-of-Q1 lines, q1_<id>, have their own thresholds (prices had moved far
# from the Nov. 3 ladder by Dec. 31) and resolve on March 31, 2027 against the q12027 odds and bands.
PRICE_LINES: dict[str, tuple[str, str, float]] = {
    "gas_nat_lt400": ("gas_band", "<", 4.00),
    "gas_nat_450": ("gas_band", ">=", 4.50),
    "gas_nat_475": ("gas_band", ">=", 4.75),
    "gas_nat_500": ("gas_band", ">=", 5.00),
    "gas_nyc_475": ("gas_band", ">=", 4.75),
    "gas_nyc_500": ("gas_band", ">=", 5.00),
    "gas_diesel_lt600": ("diesel_band", "<", 6.00),
    "gas_diesel_650": ("diesel_band", ">=", 6.50),
    "gas_diesel_675": ("diesel_band", ">=", 6.75),
    "gas_diesel_700": ("diesel_band", ">=", 7.00),
    "brent_lt90": ("brent_band", "<", 90),
    "brent_100": ("brent_band", ">=", 100),
    "brent_110": ("brent_band", ">=", 110),
    "brent_120": ("brent_band", ">=", 120),
    "lng_jkm_lt20": ("lng_band", "<", 20),
    "lng_jkm_25": ("lng_band", ">=", 25),
    "lng_jkm_28": ("lng_band", ">=", 28),
    "lng_jkm_31": ("lng_band", ">=", 31),
}
PRICE_LINES |= {f"ye_{fid}": line for fid, line in PRICE_LINES.items() if not fid.startswith("gas_nyc_")}
PRICE_LINES |= {
    "q1_gas_nat_lt325": ("gas_band", "<", 3.25),
    "q1_gas_nat_350": ("gas_band", ">=", 3.50),
    "q1_gas_nat_375": ("gas_band", ">=", 3.75),
    "q1_gas_nat_400": ("gas_band", ">=", 4.00),
    "q1_gas_diesel_lt425": ("diesel_band", "<", 4.25),
    "q1_gas_diesel_450": ("diesel_band", ">=", 4.50),
    "q1_gas_diesel_475": ("diesel_band", ">=", 4.75),
    "q1_gas_diesel_500": ("diesel_band", ">=", 5.00),
    "q1_brent_lt75": ("brent_band", "<", 75),
    "q1_brent_85": ("brent_band", ">=", 85),
    "q1_brent_95": ("brent_band", ">=", 95),
    "q1_brent_105": ("brent_band", ">=", 105),
    "q1_lng_jkm_lt14": ("lng_band", "<", 14),
    "q1_lng_jkm_17": ("lng_band", ">=", 17),
    "q1_lng_jkm_20": ("lng_band", ">=", 20),
    "q1_lng_jkm_23": ("lng_band", ">=", 23),
}


def price_horizon(fid: str) -> str:
    """The odds horizon a price line resolves on: q12027 for q1_*, ye2026 for ye_*, else nov3."""
    return "q12027" if fid.startswith("q1_") else "ye2026" if fid.startswith("ye_") else "nov3"


def nyc_premium(gas: list[Row]) -> float:
    """NYC metro regular minus national regular on the latest gas.csv row that has both, to the cent."""
    both = [r for r in gas if r["nat_regular"] and r["nyc_regular"]]
    last = max(both, key=lambda r: r["date"])
    return round(float(last["nyc_regular"]) - float(last["nat_regular"]), 2)


def implied_price_line(odds: list[Row], scenarios: list[Row], fid: str, premium: float = 0.0) -> float | None:
    """A price line implied by the latest scenario odds and their bands for its horizon, in percent.

    `premium` is the NYC-over-national gap; NYC lines test the national band at the threshold minus it.
    """
    col, op, x = PRICE_LINES[fid]
    if fid.startswith("gas_nyc_"):
        x -= premium
    horizon = price_horizon(fid)
    bands = {s["scenario"]: s[col] for s in scenarios if s["horizon"] == horizon}
    total = 0.0
    for k, p in latest_odds(odds, horizon).items():
        segs = band_segments(bands.get(k, ""))
        if not segs:
            return None
        ge = p_at_least(segs, x)
        total += p * (ge if op == ">=" else 1 - ge)
    return total


def check_price_lines(
    odds: list[Row], scenarios: list[Row], latest_f: dict[str, Row], premium: float = 0.0
) -> list[str]:
    """Every price forecast equals its horizon's scenario odds x bands (rounded), so the bars and ranges agree."""
    errors: list[str] = []
    for fid in PRICE_LINES:
        if fid not in latest_f or latest_f[fid]["outcome"]:
            continue  # absent, or resolved: a scored record no longer tracks the odds
        want = implied_price_line(odds, scenarios, fid, premium)
        if want is None:
            errors.append(f"{fid}: a current {price_horizon(fid)} scenario has no band for it")
            continue
        got = float(latest_f[fid]["p"])
        if abs(got - want) > 1:
            errors.append(f"forecasts.csv {fid} = {got:g}, but scenario odds x bands give {want:.1f}")
    return errors


def check_scenario_forecasts(odds: list[Row], latest_f: dict[str, Row]) -> list[str]:
    """The scored scenario forecasts (scen_<horizon>_<scenario>) match the latest odds."""
    errors: list[str] = []
    for horizon in HORIZON_ENDS:
        for k, p in latest_odds(odds, horizon).items():
            fid = f"scen_{horizon}_{k}"
            if fid in latest_f and latest_f[fid]["outcome"]:
                continue  # the horizon has resolved
            if fid not in latest_f:
                errors.append(f"forecasts.csv has no {fid} row for the latest {horizon} odds")
            elif float(latest_f[fid]["p"]) != p:
                errors.append(f"forecasts.csv {fid} = {latest_f[fid]['p']} but odds.csv says {p:g}")
    return errors


def resolved_target(latest_f: dict[str, Row], key: str) -> bool:
    """A target whose forecast has resolved (or been voided): an armed tripwire can no longer move it."""
    fid = "scen_{}_{}".format(*key.split(":", 1)) if ":" in key else key
    return bool(fid in latest_f and latest_f[fid]["outcome"])


def current_value(odds: list[Row], latest_f: dict[str, Row], key: str) -> float | None:
    """A tripwire target's current value: a forecast id, or horizon:scenario from odds.csv."""
    if ":" in key:
        horizon, scen = key.split(":", 1)
        return latest_odds(odds, horizon).get(scen)
    return float(latest_f[key]["p"]) if key in latest_f else None


def parse_target(part: str) -> tuple[str, str, float]:
    """One tripwire target: `key=v` (absolute level), or `key+=n` / `key-=n` (a move from the current value)."""
    m = re.fullmatch(r"\s*([^=+\-\s]+)\s*([+-]?=)\s*(\d+(?:\.\d+)?)\s*", part)
    if not m:
        raise ValueError(f"bad tripwire target {part!r}")
    return m.group(1), m.group(2), float(m.group(3))


def target_values(odds: list[Row], latest_f: dict[str, Row], targets: str) -> dict[str, float | None]:
    """Each target key -> the level it would move to (relative moves applied to today's value, kept in 0..100)."""
    out: dict[str, float | None] = {}
    for part in filter(str.strip, targets.split(";")):
        key, op, val = parse_target(part)
        cur = current_value(odds, latest_f, key)
        if op == "=":
            out[key] = val
        else:
            out[key] = None if cur is None else min(100.0, max(0.0, cur + (val if op == "+=" else -val)))
    return out


PLACEHOLDER = re.compile(r"\{([^{}]+)\}")


def render_effect(text: str, values: dict[str, float | None]) -> str:
    """Fill `{key}` placeholders in a tripwire or bet effect with the target levels, rounded."""

    def fill(m: re.Match[str]) -> str:
        v = values.get(m.group(1))
        return m.group(0) if v is None else f"{v:.0f}"

    return PLACEHOLDER.sub(fill, text)


def check_tripwires(odds: list[Row], latest_f: dict[str, Row], trips: list[Row]) -> list[str]:
    """Armed tripwires must name targets that exist and would move them at least 2 points.

    Effects may quote targets as `{key}` placeholders, filled at build time, so relative targets never need
    rebasing by hand. Fired and expired tripwires are a record: their effect text must be plain.
    """
    errors: list[str] = []
    for t in trips:
        holes = PLACEHOLDER.findall(t.get("effect", ""))
        if t["status"] != "armed":
            if holes:
                errors.append(f"tripwires.csv {t['id']}: {t['status']} tripwire still has placeholders {holes}")
            continue
        if not t["targets"]:
            errors.append(f"tripwires.csv {t['id']}: armed tripwire has no targets")
            continue
        try:
            values = target_values(odds, latest_f, t["targets"])
        except ValueError as e:
            errors.append(f"tripwires.csv {t['id']}: {e}")
            continue
        for key, val in values.items():
            cur = current_value(odds, latest_f, key)
            if resolved_target(latest_f, key):
                errors.append(
                    f"tripwires.csv {t['id']}: target {key} has resolved; "
                    "move it to the end-of-Q1 horizon (q12027) or expire the tripwire"
                )
            elif cur is None or val is None:
                errors.append(f"tripwires.csv {t['id']}: unknown target {key}")
            elif abs(val - cur) < 2:
                errors.append(f"tripwires.csv {t['id']}: target {key}={val:g} is within 2 of the current {cur:g}")
        bad = [h for h in holes if h not in values]
        errors += [f"tripwires.csv {t['id']}: effect placeholder {{{h}}} is not a target" for h in bad]
    return errors


TARGET_LABELS = {
    "deal_ye2026": "YE deal",
    "blink10_noblink": "Blink #10 no-blink",
    "nov3:escalated_war": "escalated by Nov 3",
    "nov3:mou_deal": "MOU-style by Nov 3",
    "ye2026:escalated_war": "YE escalated",
    "ye2026:comprehensive_deal": "YE comprehensive",
    "gas_nat_450": "gas ≥$4.50",
    "gas_nat_475": "gas ≥$4.75",
    "gas_nat_lt400": "gas <$4.00",
    "brent_100": "Brent (Jan.) ≥$100",
    "ye2026:mou_deal": "YE MOU-style",
    "ye_gas_nat_450": "YE gas ≥$4.50",
    "ye_gas_nat_475": "YE gas ≥$4.75",
    "ye_brent_100": "YE Brent (Feb.) ≥$100",
    "deal_q12027": "Q1 deal",
    "q12027:escalated_war": "Q1 escalated",
    "q12027:comprehensive_deal": "Q1 comprehensive",
    "q12027:mou_deal": "Q1 MOU-style",
    "q1_gas_nat_375": "Q1 gas ≥$3.75",
    "q1_gas_nat_400": "Q1 gas ≥$4.00",
    "q1_brent_95": "Q1 Brent (May) ≥$95",
    "q1_brent_105": "Q1 Brent (May) ≥$105",
}


MINUS = "\u2212"  # typographic minus for the prose


def tripwire_line(t: Row) -> str:
    """The Markdown bullet for an armed tripwire in state/current.md: its condition and the moves it implies.

    Moves (not levels) are quoted so the prose stays true when the odds move; `--tripwire-lines` prints them all.
    """
    moves = []
    for part in filter(str.strip, t["targets"].split(";")):
        key, op, val = parse_target(part)
        label = TARGET_LABELS.get(key, key)
        if op == "=":
            moves.append(f"{label} resolves yes" if val == 100 else f"{label} to {val:g}")
        else:
            moves.append(f"{label} {'+' if op == '+=' else MINUS}{val:g}")
    return f"- {t['condition']} → {', '.join(moves)}."


def check_bets(brief: Brief, trips: list[Row]) -> list[str]:
    """A bet with placeholders names the armed tripwire whose targets fill them."""
    by_id = {t["id"]: t for t in trips}
    errors: list[str] = []
    for bet in brief["bets"]:
        holes = PLACEHOLDER.findall(bet["effect"])
        tw = by_id.get(bet.get("tripwire", ""))
        if bet.get("tripwire") and not tw:
            errors.append(f"brief.json bet names unknown tripwire {bet['tripwire']}")
        elif holes and not tw:
            errors.append(f"brief.json bet {bet['cond'][:40]!r} has placeholders but no tripwire")
        elif tw:
            keys = {parse_target(p)[0] for p in filter(str.strip, tw["targets"].split(";"))}
            bad = [h for h in holes if h not in keys]
            errors += [f"brief.json bet placeholder {{{h}}} is not a target of {tw['id']}" for h in bad]
    return errors


def rendered_trips(odds: list[Row], forecasts: list[Row], trips: list[Row]) -> list[Row]:
    latest_f = latest_forecasts(forecasts)
    out: list[Row] = []
    for t in trips:
        armed = t["status"] == "armed" and t["targets"]
        effect = render_effect(t["effect"], target_values(odds, latest_f, t["targets"])) if armed else t["effect"]
        out.append({**t, "effect": effect})
    return out


def rendered_brief(brief: Brief, odds: list[Row], forecasts: list[Row], trips: list[Row]) -> Brief:
    """brief.json with bet placeholders filled from the targets of the tripwire each bet names."""
    latest_f = latest_forecasts(forecasts)
    by_id = {t["id"]: t for t in trips}
    bets = []
    for bet in brief["bets"]:
        tw = by_id.get(bet.get("tripwire", ""))
        values = target_values(odds, latest_f, tw["targets"]) if tw and tw["targets"] else {}
        bets.append({**bet, "effect": render_effect(bet["effect"], values)})
    return cast(Brief, {**brief, "bets": bets})


def check_dispatches(events: list[Event]) -> list[str]:
    """A scheduled run writes one dispatch, so each date has at most one `(am, run)` and one `(pm, run)` line."""
    seen: set[tuple[str, str]] = set()
    errors = []
    for e in events:
        m = re.match(r"\((am|pm), run\)", e["text"])
        if m:
            key = (e["date"], m.group(1))
            if key in seen:
                errors.append(f"log/events.md has two {m.group(1)} run dispatches on {e['date']}; merge them into one")
            seen.add(key)
            if key > STATUS_LINE_AFTER and BOILERPLATE.search(e["text"]):
                errors.append(
                    f"{e['date']} {m.group(1)} dispatch repeats the status line; "
                    "mention odds or tripwires only when one moved"
                )
    return errors


def check_dispatch_flows(events: list[Event], supply: list[Row]) -> list[str]:
    """Every flow rate a run dispatch quotes is in data/supply.csv (value or note), so the chart matches."""
    known = {float(n) for r in supply for n in re.findall(r"\d+(?:\.\d+)?", f"{r['mbd']} {r['note']}")}
    errors = []
    for e in events:
        m = re.match(r"\((am|pm), run\)", e["text"])
        if not m or e["date"] < FLOWS_CHECKED_FROM:
            continue
        for v in FLOW_RATE.findall(e["text"]):
            if float(v) not in known:
                errors.append(
                    f"{e['date']} {m.group(1)} dispatch quotes {v} Mbd but data/supply.csv has no such reading; "
                    "add the row (build.md step 4) so the physical supply chart matches"
                )
    return errors


def check_headlines(events: list[Event], headlines: list[Row]) -> list[str]:
    """Each day with a run dispatch has one headline row in data/headlines.csv (the evening run may rewrite it)."""
    errors = []
    dates = [h["date"] for h in headlines]
    if dates != sorted(set(dates)):
        errors.append("data/headlines.csv must have one row per date, in date order")
    for h in headlines:
        text = h["headline"].strip()
        if not text or len(text) > HEADLINE_MAX or text.endswith("."):
            errors.append(
                f"data/headlines.csv {h['date']}: a headline is 1-{HEADLINE_MAX} characters with no final period"
            )
    first = min(dates, default="9999")
    for d in sorted({e["date"] for e in events if re.match(r"\((am|pm), run\)", e["text"]) and e["date"] >= first}):
        if d not in dates:
            errors.append(f"data/headlines.csv has no headline for {d}; add the day's headline")
    return errors


# The day each odds horizon resolves. Runs before it add a row set every day; none are added after it.
HORIZON_ENDS = {"nov3": "2026-11-03", "ye2026": "2026-12-31", "q12027": "2027-03-31", "ye2027": "2027-12-31"}
# A horizon added later starts on the day its first row set was written; run days before that need no rows.
HORIZON_STARTS = {"ye2027": "2026-11-08", "q12027": "2027-01-01"}


def check_daily_odds(odds: list[Row], events: list[Event]) -> list[str]:
    """Every run day before a horizon resolves has odds rows for it, unchanged or not, so the charts plot each day.

    A resolved horizon is a record: no rows from its end date on.
    """
    have = {(r["date"], r["horizon"]) for r in odds}
    first = min((r["date"] for r in odds), default="")
    run_days = sorted({e["date"] for e in events if re.match(r"\((am|pm), run\)", e["text"]) and e["date"] >= first})
    missing = [
        f"odds.csv has no {h} rows for {d}, a run day; copy the latest odds with note 'unchanged'"
        for d in run_days
        for h, end in HORIZON_ENDS.items()
        if HORIZON_STARTS.get(h, "") <= d < end and (d, h) not in have
    ]
    late = sorted({(r["date"], r["horizon"]) for r in odds if r["date"] >= HORIZON_ENDS.get(r["horizon"], "9999")})
    return missing + [f"odds.csv has {h} rows for {d}, once the horizon resolved; drop them" for d, h in late]


# From this date every run reassesses every open forecast (Adam, Dec 31: "updated every single run").
REASSESS_FROM = "2027-01-01"


def check_daily_reassessment(odds: list[Row], forecasts: list[Row], events: list[Event]) -> list[str]:
    """From REASSESS_FROM, every run day re-forecasts each open forecast and writes reasoned odds rows.

    A value may come out the same after a real reassessment, but it is recorded as that day's row with a note,
    never carried forward as a copy: odds notes can't be blank or "unchanged", and every forecast still open
    that day (resolves after it, not resolved, not void) needs a row made that day.
    """
    run_days = sorted(
        {e["date"] for e in events if re.match(r"\((am|pm), run\)", e["text"]) and e["date"] >= REASSESS_FROM}
    )
    errors: list[str] = []
    for d in run_days:
        copies = sorted(
            {r["horizon"] for r in odds if r["date"] == d and r["note"].strip().lower() in ("", "unchanged")}
        )
        errors += [
            f"odds.csv {d} {h}: each run reassesses the odds; say why in the note, not 'unchanged'" for h in copies
        ]
        made: dict[str, Row] = {}
        for r in forecasts:
            if r["made_on"] <= d and (r["id"] not in made or r["made_on"] >= made[r["id"]]["made_on"]):
                made[r["id"]] = r
        stale = sorted(fid for fid, r in made.items() if r["made_on"] < d and r["resolves_on"] > d and not r["outcome"])
        if stale:
            errors.append(
                f"forecasts.csv: {d} is a run day but these open forecasts have no row made that day: {stale}"
            )
    return errors


def check(odds: list[Row], forecasts: list[Row], terms: list[Row], brief: Brief) -> list[str]:
    latest_f = latest_forecasts(forecasts)
    return (
        check_sums(odds)
        + check_dispatches(load_events())
        + check_headlines(load_events(), rows("headlines.csv"))
        + check_dispatch_flows(load_events(), rows("supply.csv"))
        + check_blink10(latest_f, brief)
        + check_deal(odds, latest_f, terms, brief)
        + check_blink10_scenarios(odds, brief)
    )


def check_derived(odds: list[Row], forecasts: list[Row], scenarios: list[Row], trips: list[Row]) -> list[str]:
    """Checks on numbers derived from the odds: price lines, scored scenarios and tripwire targets."""
    latest_f = latest_forecasts(forecasts)
    return (
        check_price_lines(odds, scenarios, latest_f, nyc_premium(rows("gas.csv")))
        + check_scenario_forecasts(odds, latest_f)
        + check_tripwires(odds, latest_f, trips)
    )


def render(brief: Brief, odds: list[Row], forecasts: list[Row], terms: list[Row]) -> str:
    trips = rows("tripwires.csv")
    payload = {
        "brief": rendered_brief(brief, odds, forecasts, trips),
        "odds": [{**r, "p": float(r["p"])} for r in odds],
        "scenarios": rows("scenarios.csv"),
        "gas": numeric(rows("gas.csv")),
        "markets": numeric(rows("markets.csv")),
        "energy": numeric(rows("energy.csv")),
        "forecasts": [{**r, "p": float(r["p"]), "outcome": outcome(r["outcome"])} for r in forecasts],
        "tripwires": rendered_trips(odds, forecasts, trips),
        "rescores": rows("rescores.csv"),
        "terms": [{**t, "p": float(t["p"])} for t in terms],
        "blinks": rows("blinks.csv"),
        "headlines": {h["date"]: h["headline"].strip() for h in rows("headlines.csv")},
        "events": [{**e, **split_dispatch(e["text"])} for e in load_events()],
        "supply": numeric(rows("supply.csv"), ("date", "series", "kind", "source", "note")),
        "supply_events": rows("supply_events.csv"),
        "supply_note": latest_supply_note(),
    }
    blob = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    html = (DASH / "template.html").read_text(encoding="utf-8")
    parts = {
        "/*__STYLES__*/": (DASH / "styles.css").read_text(encoding="utf-8"),
        "/*__APP__*/": (DASH / "app.js").read_text(encoding="utf-8").replace("</", "<\\/"),
        "__GEOBRIEF_DATA__": blob,
    }
    for marker, content in parts.items():
        if marker not in html:
            sys.exit(f"template.html is missing the {marker} placeholder")
        html = html.replace(marker, content)
    return html


def full_document(page: str) -> str:
    """Wrap the artifact page in a standalone document; everything above `<!-- body -->` goes in <head>."""
    head, sep, body = page.partition("<!-- body -->")
    if not sep:
        sys.exit("template.html is missing the <!-- body --> marker")
    return (
        '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
        f"{head.strip()}\n<style>body{{margin:0}}[hidden]{{display:none!important}}</style>\n"
        f"</head>\n<body>\n{body.strip()}\n</body>\n</html>\n"
    )


def main() -> None:
    odds = rows("odds.csv")
    forecasts = rows("forecasts.csv")
    terms = rows("deal_terms.csv")
    brief = cast(Brief, json.loads((ROOT / "state" / "brief.json").read_text(encoding="utf-8")))

    trips = rows("tripwires.csv")
    errors = (
        check(odds, forecasts, terms, brief)
        + check_derived(odds, forecasts, rows("scenarios.csv"), trips)
        + check_bets(brief, trips)
        + check_daily_odds(odds, load_events())
        + check_daily_reassessment(odds, forecasts, load_events())
    )
    for e in errors:
        print("CHECK FAILED:", e, file=sys.stderr)
    if errors:
        sys.exit(1)
    print("Consistency checks passed.")
    if "--tripwire-lines" in sys.argv:
        print("\n".join(tripwire_line(t) for t in trips if t["status"] == "armed"))
        return
    if "--check" in sys.argv:
        return

    body = render(brief, odds, forecasts, terms)
    DIST.mkdir(parents=True, exist_ok=True)
    (DIST / "artifact.html").write_text(body, encoding="utf-8")
    (DIST / "index.html").write_text(full_document(body), encoding="utf-8")
    print(f"Wrote dashboard/dist/artifact.html and index.html ({len(body) // 1024} KB)")


if __name__ == "__main__":
    main()
