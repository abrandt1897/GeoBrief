"""Unit tests for dashboard/build.py: parsing helpers, consistency checks and rendering."""

from __future__ import annotations

import json
import re
from pathlib import Path

import build
import pytest

Row = dict[str, str]


def brief(**over: object) -> build.Brief:
    base: build.Brief = {
        "updated": "2026-10-04",
        "headline": "H",
        "status": "S",
        "bets": [],
        "blink10": {"blink": 70, "no_blink": 30, "unresolved": 0, "rubio_met": 0},
        "deal_p": {"q12027": 16, "ye2027": 34},
        "election_day": "2026-11-03",
    }
    base.update(over)  # type: ignore[typeddict-item]
    return base


def odds_row(date: str, horizon: str, scenario: str, p: float) -> Row:
    return {"date": date, "horizon": horizon, "scenario": scenario, "p": str(p), "note": ""}


def forecast(fid: str, p: float, made_on: str = "2026-10-04") -> Row:
    return {"id": fid, "made_on": made_on, "p": str(p), "question": "", "resolves_on": "", "outcome": ""}


GOOD_ODDS = [
    odds_row("2026-10-06", "nov3", "limited_war", 67),
    odds_row("2026-10-06", "nov3", "escalated_war", 21),
    odds_row("2026-10-06", "nov3", "mou_deal", 11),
    odds_row("2026-10-06", "nov3", "comprehensive_deal", 1),
    odds_row("2026-10-06", "ye2026", "limited_war", 56),
    odds_row("2026-10-06", "ye2026", "escalated_war", 20),
    odds_row("2026-10-06", "ye2026", "mou_deal", 18),
    odds_row("2026-10-06", "ye2026", "comprehensive_deal", 6),
    odds_row("2026-10-06", "q12027", "limited_war", 56),
    odds_row("2026-10-06", "q12027", "escalated_war", 20),
    odds_row("2026-10-06", "q12027", "mou_deal", 18),
    odds_row("2026-10-06", "q12027", "comprehensive_deal", 6),
]
TERMS: list[Row] = [{"term": "IAEA", "p": "40", "rubio": "1"}, {"term": "Other", "p": "90", "rubio": ""}]


# ---------- helpers ----------


@pytest.mark.parametrize(("raw", "want"), [("4.37", 4.37), ("", None), ("  ", None), (None, None), ("120", 120.0)])
def test_num(raw: str | None, want: float | None) -> None:
    assert build.num(raw) == want


def test_numeric_keeps_text_columns() -> None:
    out = build.numeric([{"date": "2026-10-04", "source": "AAA", "nat_regular": "4.37", "nat_diesel": ""}])
    assert out == [{"date": "2026-10-04", "source": "AAA", "nat_regular": 4.37, "nat_diesel": None}]


def test_latest_forecasts_picks_newest_made_on() -> None:
    rows = [forecast("x", 30, "2026-10-01"), forecast("x", 40, "2026-10-04"), forecast("x", 35, "2026-10-02")]
    assert build.latest_forecasts(rows)["x"]["p"] == "40"


def test_load_events_parses_chart_tags() -> None:
    events = build.load_events()
    assert events, "log/events.md should contain events"
    tagged = [e for e in events if e["chart"]]
    assert tagged
    for e in events:
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", e["date"])
        assert "[chart:" not in e["text"]


def test_check_dispatches_flags_a_second_dispatch_from_one_run() -> None:
    def ev(text: str, date: str = "2026-10-08") -> build.Event:
        return {"date": date, "text": text, "chart": None}

    ok = [ev("(am, run) a"), ev("(pm, run) b"), ev("(am, run) c", "2026-10-09"), ev("(late) d"), ev("e")]
    assert build.check_dispatches(ok) == []
    assert len(build.check_dispatches([*ok, ev("(pm, run) f")])) == 1


def test_split_dispatch_separates_slot_headline_body_and_sources() -> None:
    d = build.split_dispatch("(pm, run) **Houthis hit Dhahran** A missile hit Aramco. Rear Adm. Ali spoke. (CBS/AP)")
    assert d == {
        "slot": "pm",
        "head": "Houthis hit Dhahran",
        "body": "A missile hit Aramco. Rear Adm. Ali spoke.",
        "src": "CBS/AP",
        "titled": True,
    }
    d = build.split_dispatch("(am, run) Iran spoke to Lt. Gen. Smith. Odds held (for now). (Reuters)")
    assert (
        d["head"] == "Iran spoke to Lt. Gen. Smith." and d["body"] == "Odds held (for now)." and d["src"] == "Reuters"
    )
    d = build.split_dispatch("Larak strikes begin (Aug 30-Sep 10).")
    assert d == {"slot": "", "head": "Larak strikes begin (Aug 30-Sep 10).", "body": "", "src": "", "titled": False}


def test_check_dispatches_rejects_status_line_on_new_runs() -> None:
    def ev(date: str, text: str) -> build.Event:
        return {"date": date, "text": text, "chart": None}

    old = [ev("2026-10-14", "(am, run) Something. No tripwire fired and odds are unchanged.")]
    assert build.check_dispatches(old) == []
    assert build.check_dispatches([ev("2026-10-15", "(am, run) Body.")]) == []
    assert len(build.check_dispatches([ev("2026-10-15", "(am, run) Body. No tripwire fired.")])) == 1


def test_check_dispatch_flows_needs_a_supply_row() -> None:
    def ev(text: str, date: str = "2026-10-21") -> build.Event:
        return {"date": date, "text": text, "chart": None}

    supply = [{"date": "2026-10-18", "series": "gulf_kpler", "mbd": "24.6", "note": "total vs 23.3 prewar"}]
    ok = ev("(pm, run) Kpler put exports at 24.6 Mbd; a tanker carrying 2 million barrels was hit.")
    assert build.check_dispatch_flows([ok], supply) == []
    assert build.check_dispatch_flows([ev("(am, run) Hormuz ran 9.9 Mbd.", "2026-10-20")], supply) == []
    assert len(build.check_dispatch_flows([ev("(am, run) Hormuz ran 14 million barrels a day.")], supply)) == 1


def test_check_headlines_needs_one_per_run_day() -> None:
    def ev(date: str, text: str = "(am, run) a") -> build.Event:
        return {"date": date, "text": text, "chart": None}

    heads = [{"date": "2026-10-14", "headline": "Iran Claims a Sinking"}]
    events = [ev("2026-10-13", "history"), ev("2026-10-14"), ev("2026-10-14", "(pm, run) b")]
    assert build.check_headlines(events, heads) == []
    assert len(build.check_headlines([*events, ev("2026-10-15")], heads)) == 1
    assert len(build.check_headlines(events, [{"date": "2026-10-14", "headline": "Ends with a period."}])) == 1
    assert len(build.check_headlines(events, heads * 2)) == 1


def test_check_daily_odds_needs_rows_on_every_run_day() -> None:
    def ev(date: str, text: str = "(am, run) a") -> build.Event:
        return {"date": date, "text": text, "chart": None}

    odds = [odds_row(d, h, "limited_war", 100) for d in ("2026-10-06", "2026-10-07") for h in ("nov3", "ye2026")]
    events = [ev("2026-10-05"), ev("2026-10-06"), ev("2026-10-07", "(pm, run) b"), ev("2026-10-08", "(late) c")]
    assert build.check_daily_odds(odds, events) == []
    missing = build.check_daily_odds(odds, [*events, ev("2026-10-08")])
    assert len(missing) == 2 and all("2026-10-08" in m for m in missing)


def test_check_daily_odds_stops_at_each_horizon_end() -> None:
    def ev(date: str) -> build.Event:
        return {"date": date, "text": "(am, run) a", "chart": None}

    odds = [odds_row("2026-11-02", h, "limited_war", 100) for h in ("nov3", "ye2026")]
    odds += [odds_row(d, "ye2026", "limited_war", 100) for d in ("2026-11-03", "2026-11-04")]
    # From Election Day on, a run needs only year-end rows.
    assert build.check_daily_odds(odds, [ev("2026-11-02"), ev("2026-11-03"), ev("2026-11-04")]) == []
    late = build.check_daily_odds([*odds, odds_row("2026-11-04", "nov3", "limited_war", 100)], [])
    assert len(late) == 1 and "once the horizon resolved" in late[0]


def test_check_daily_odds_moves_from_year_end_to_q1() -> None:
    def ev(date: str) -> build.Event:
        return {"date": date, "text": "(am, run) a", "chart": None}

    # Dec. 31 needs no year-end rows (the horizon resolves that day) and no Q1 rows (it starts Jan. 1).
    assert build.check_daily_odds([], [ev("2026-12-31")]) == [
        "odds.csv has no ye2027 rows for 2026-12-31, a run day; copy the latest odds with note 'unchanged'"
    ]
    jan1 = [odds_row("2027-01-01", h, "limited_war", 100) for h in ("q12027", "ye2027")]
    assert build.check_daily_odds(jan1, [ev("2027-01-01")]) == []
    missing = build.check_daily_odds(jan1[1:], [ev("2027-01-01")])
    assert len(missing) == 1 and "q12027" in missing[0]
    late = build.check_daily_odds([*jan1, odds_row("2027-01-01", "ye2026", "limited_war", 100)], [])
    assert len(late) == 1 and "ye2026" in late[0]


# ---------- consistency checks ----------


def test_md_inline_escapes_html_and_renders_bold() -> None:
    assert build.md_inline("**a** <b>&") == "<b>a</b> &lt;b&gt;&amp;"


def test_latest_supply_note_renders_last_section(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / "log").mkdir()
    (tmp_path / "log" / "physical-supply.md").write_text(
        "# Log\n\n## Old\n\n- old\n\n## New status\n\n**Bottom:** x\n\n- one\n- <two>\n\ntail\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(build, "ROOT", tmp_path)
    note = build.latest_supply_note()
    assert note == {
        "title": "New status",
        "lead": "<p><b>Bottom:</b> x</p>",
        "more": "<ul><li>one</li><li>&lt;two&gt;</li></ul><p>tail</p>",
    }


def test_good_data_passes() -> None:
    fc = [forecast("deal_q12027", 16), forecast("nuke_deal_2026", 6)]
    assert build.check(GOOD_ODDS, fc, TERMS, brief()) == []


def test_sums_flags_scenarios_not_summing_to_100() -> None:
    bad = [*GOOD_ODDS, odds_row("2026-10-06", "nov3", "mou_deal", 5)]
    errs = build.check_sums(bad)
    assert len(errs) == 1
    assert "nov3 sums to 105" in errs[0]


def test_sums_tolerates_rounding() -> None:
    rows = [odds_row("2026-10-05", "nov3", "a", 33.3), odds_row("2026-10-05", "nov3", "b", 66.2)]
    assert build.check_sums(rows) == []


def test_blink10_must_sum_to_100() -> None:
    errs = build.check_blink10({}, brief(blink10={"blink": 40, "no_blink": 40, "unresolved": 30, "rubio_met": 0}))
    assert any("do not sum to 100" in e for e in errs)


def test_blink10_forecasts_must_match_brief() -> None:
    fc = {"blink10_blink": forecast("blink10_blink", 50)}
    errs = build.check_blink10(fc, brief())
    assert any("blink10_blink" in e for e in errs)


def test_q1_deal_forecast_must_match_brief() -> None:
    fc = build.latest_forecasts([forecast("deal_q12027", 20)])
    errs = build.check_deal(GOOD_ODDS, fc, TERMS, brief())
    assert any("forecasts.csv 20" in e and "brief.json 16" in e for e in errs)


@pytest.mark.parametrize(("deal", "ok"), [(6, True), (24, True), (5, False), (26, False)])
def test_signed_deal_between_comprehensive_and_both_deals(deal: float, ok: bool) -> None:
    # Q1 comprehensive 6, MOU-style 18
    errs = build.check_deal(GOOD_ODDS, {}, TERMS, brief(deal_p={"q12027": deal, "ye2027": 34}))
    assert (errs == []) == ok


def test_nuclear_deal_capped_by_comprehensive_and_deal_times_iaea_term() -> None:
    # 16% deal x 40% IAEA = 6.4% cap; comprehensive 6
    ok = build.latest_forecasts([forecast("nuke_deal_2026", 6)])
    bad = build.latest_forecasts([forecast("nuke_deal_2026", 8)])
    assert build.check_deal(GOOD_ODDS, ok, TERMS, brief()) == []
    errs = build.check_deal(GOOD_ODDS, bad, TERMS, brief())
    assert any("Q1 comprehensive" in e for e in errs)
    assert any("P(IAEA term)" in e for e in errs)
    resolved = build.latest_forecasts([{**forecast("nuke_deal_2026", 8), "outcome": "0"}])
    assert build.check_deal(GOOD_ODDS, resolved, TERMS, brief()) == []


@pytest.mark.parametrize(
    ("blink", "no_blink", "unresolved", "ok"),
    [(70, 30, 0, True), (93, 6, 1, True), (94, 5, 1, False), (38, 38, 24, False)],
)
def test_blink10_fits_year_end_odds(blink: int, no_blink: int, unresolved: int, ok: bool) -> None:
    b10 = {"blink": blink, "no_blink": no_blink, "unresolved": unresolved, "rubio_met": 0}
    assert (build.check_blink10_scenarios(GOOD_ODDS, brief(blink10=b10)) == []) == ok


def test_checks_use_latest_date_only() -> None:
    older = [odds_row("2026-09-30", "ye2026", "comprehensive_deal", 90)]
    assert build.check_blink10_scenarios(older + GOOD_ODDS, brief()) == []


# ---------- rendering ----------


def test_render_fills_every_placeholder() -> None:
    page = build.render(brief(), GOOD_ODDS, [forecast("deal_ye2026", 16)], TERMS)
    for marker in ("/*__STYLES__*/", "/*__APP__*/", "__GEOBRIEF_DATA__"):
        assert marker not in page
    assert page.lstrip().startswith("<title>")


def test_render_embeds_parseable_json_without_script_breakouts() -> None:
    b = brief(status="Watch </script><script>alert(1)</script>")
    page = build.render(b, GOOD_ODDS, [], TERMS)
    m = re.search(r'<script id="geobrief-data" type="application/json">(.*?)</script>', page, re.S)
    assert m, "data script tag missing or broken out of"
    data = json.loads(m.group(1))
    assert data["brief"]["status"] == b["status"]
    assert {
        "odds",
        "scenarios",
        "gas",
        "markets",
        "energy",
        "forecasts",
        "tripwires",
        "terms",
        "blinks",
        "events",
    } <= set(data)


def test_full_document_moves_head_content() -> None:
    doc = build.full_document("<title>T</title>\n<style>a{}</style>\n<!-- body -->\n<main>x</main>\n")
    head, body = doc.split("<body>")
    assert doc.startswith("<!DOCTYPE html>")
    assert "<title>T</title>" in head
    assert "<main>x</main>" in body
    assert "<title>" not in body


def test_full_document_requires_body_marker() -> None:
    with pytest.raises(SystemExit):
        build.full_document("<title>T</title><main></main>")


def test_main_writes_both_outputs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(build, "DIST", tmp_path)
    monkeypatch.setattr("sys.argv", ["build.py"])
    build.main()
    artifact = (tmp_path / "artifact.html").read_text(encoding="utf-8")
    index = (tmp_path / "index.html").read_text(encoding="utf-8")
    assert "<!DOCTYPE" not in artifact
    assert index.startswith("<!DOCTYPE html>")
    assert "Iran War Tracker" in index


def test_main_check_only_writes_nothing(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(build, "DIST", tmp_path / "dist")
    monkeypatch.setattr("sys.argv", ["build.py", "--check"])
    build.main()
    assert not (tmp_path / "dist").exists()


# ---------- price lines, scored scenarios, tripwires ----------

SCEN: list[Row] = [
    {"horizon": "nov3", "scenario": "limited_war", "gas_band": "4.40-4.60:3|4.00-4.20:1"},
    {"horizon": "nov3", "scenario": "escalated_war", "gas_band": "4.60-5.00"},
    {"horizon": "nov3", "scenario": "mou_deal", "gas_band": "3.90-4.10"},
    {"horizon": "nov3", "scenario": "comprehensive_deal", "gas_band": "3.80-4.00"},
]


def test_band_segments_normalise_weights() -> None:
    assert build.band_segments("4.40-4.60:3|4.00-4.20:1") == [(4.4, 4.6, 0.75), (4.0, 4.2, 0.25)]
    assert build.band_segments("3.90-4.10") == [(3.9, 4.1, 1.0)]
    assert build.band_segments("") == []


def test_p_at_least_is_uniform_within_segments() -> None:
    segs = build.band_segments("4.40-4.60:3|4.00-4.20:1")
    assert build.p_at_least(segs, 4.5) == pytest.approx(0.375)
    assert build.p_at_least(segs, 3.0) == pytest.approx(1.0)
    assert build.p_at_least(segs, 5.0) == pytest.approx(0.0)


def test_implied_price_line_weights_scenarios() -> None:
    # limited 67 x 0.375 + escalated 21 x 1 = 46.1
    assert build.implied_price_line(GOOD_ODDS, SCEN, "gas_nat_450") == pytest.approx(46.125)


def test_year_end_gas_lines_use_ye2026_odds_and_bands() -> None:
    ye = [{**r, "horizon": "ye2026"} for r in SCEN]
    # ye limited 56 x 0.375 + escalated 20 x 1 = 41; nov3-only bands give no year-end line
    assert build.implied_price_line(GOOD_ODDS, SCEN + ye, "ye_gas_nat_450") == pytest.approx(41.0)
    assert build.implied_price_line(GOOD_ODDS, SCEN, "ye_gas_nat_450") is None


def test_q1_gas_lines_use_q12027_odds_bands_and_own_thresholds() -> None:
    q1 = [{**r, "horizon": "q12027"} for r in SCEN]
    # >= $4.00: limited 56 x 1 (both sub-bands at or above) + escalated 20 x 1 + MOU-style 18 x 0.5 (3.90-4.10)
    assert build.price_horizon("q1_gas_nat_400") == "q12027"
    assert build.implied_price_line(GOOD_ODDS, SCEN + q1, "q1_gas_nat_400") == pytest.approx(56 + 20 + 18 * 0.5)
    assert build.implied_price_line(GOOD_ODDS, SCEN, "q1_gas_nat_400") is None


def test_price_line_check_flags_stale_forecast() -> None:
    fc = build.latest_forecasts([forecast("gas_nat_450", 41)])
    errs = build.check_price_lines(GOOD_ODDS, SCEN, fc)
    assert len(errs) == 1
    assert "gas_nat_450" in errs[0]
    assert build.check_price_lines(GOOD_ODDS, SCEN, build.latest_forecasts([forecast("gas_nat_450", 46)])) == []


def test_scenario_forecasts_must_match_odds() -> None:
    fc = build.latest_forecasts([forecast(f"scen_{r['horizon']}_{r['scenario']}", float(r["p"])) for r in GOOD_ODDS])
    assert build.check_scenario_forecasts(GOOD_ODDS, fc) == []
    fc["scen_nov3_escalated_war"] = forecast("scen_nov3_escalated_war", 25)
    assert any("scen_nov3_escalated_war" in e for e in build.check_scenario_forecasts(GOOD_ODDS, fc))


def trip(targets: str, status: str = "armed", effect: str = "") -> Row:
    return {"id": "tw_x", "status": status, "targets": targets, "effect": effect, "condition": "C"}


def test_tripwire_targets_must_move_the_odds() -> None:
    fc = build.latest_forecasts([forecast("deal_ye2026", 60)])
    assert build.check_tripwires(GOOD_ODDS, fc, [trip("deal_ye2026=75;nov3:escalated_war=25")]) == []
    assert any("within 2" in e for e in build.check_tripwires(GOOD_ODDS, fc, [trip("deal_ye2026=60")]))
    assert any("unknown target" in e for e in build.check_tripwires(GOOD_ODDS, fc, [trip("nope=50")]))
    assert any("no targets" in e for e in build.check_tripwires(GOOD_ODDS, fc, [trip("")]))
    assert build.check_tripwires(GOOD_ODDS, fc, [trip("deal_ye2026=60", status="fired")]) == []


def test_relative_targets_and_effect_placeholders() -> None:
    fc = build.latest_forecasts([forecast("deal_ye2026", 60)])
    t = trip("deal_ye2026+=9;nov3:escalated_war-=4", effect="Deal ~{deal_ye2026}%; escalated ~{nov3:escalated_war}%")
    assert build.check_tripwires(GOOD_ODDS, fc, [t]) == []
    assert build.target_values(GOOD_ODDS, fc, t["targets"]) == {"deal_ye2026": 69, "nov3:escalated_war": 17}
    (out,) = build.rendered_trips(GOOD_ODDS, [forecast("deal_ye2026", 60)], [t])
    assert out["effect"] == "Deal ~69%; escalated ~17%"
    assert any("within 2" in e for e in build.check_tripwires(GOOD_ODDS, fc, [trip("deal_ye2026+=1")]))
    no_key = trip("deal_ye2026+=9", effect="{x}")
    assert any("not a target" in e for e in build.check_tripwires(GOOD_ODDS, fc, [no_key]))
    fired = trip("deal_ye2026+=9", status="fired", effect="Deal ~{deal_ye2026}%")
    assert any("placeholders" in e for e in build.check_tripwires(GOOD_ODDS, fc, [fired]))
    assert build.tripwire_line(t) == f"- C → YE deal +9, escalated by Nov 3 {build.MINUS}4."
    assert build.target_values(GOOD_ODDS, fc, "deal_ye2026+=50") == {"deal_ye2026": 100}


def test_bets_fill_from_their_tripwire() -> None:
    tw = {**trip("deal_ye2026+=9"), "id": "tw_a"}
    b = brief(bets=[{"cond": "c", "effect": "Deal ~{deal_ye2026}%", "tripwire": "tw_a"}])
    assert build.check_bets(b, [tw]) == []
    assert build.rendered_brief(b, GOOD_ODDS, [forecast("deal_ye2026", 60)], [tw])["bets"][0]["effect"] == "Deal ~69%"
    orphan = brief(bets=[{"cond": "c", "effect": "Deal ~{deal_ye2026}%"}])
    assert any("no tripwire" in e for e in build.check_bets(orphan, [tw]))


def test_void_outcome_is_kept_as_text() -> None:
    assert build.outcome("void") == "void"
    assert build.outcome("1") == 1.0
    assert build.outcome("") is None


def test_bad_outcome_names_the_value() -> None:
    with pytest.raises(SystemExit, match="'yes'"):
        build.outcome("yes")


def test_nyc_premium_uses_latest_row_with_both_prices() -> None:
    gas = [
        {"date": "2026-10-05", "nat_regular": "4.37", "nyc_regular": "4.56"},
        {"date": "2026-10-06", "nat_regular": "4.37", "nyc_regular": "4.55"},
        {"date": "2026-10-07", "nat_regular": "4.36", "nyc_regular": ""},
    ]
    assert build.nyc_premium(gas) == pytest.approx(0.18)


def test_nyc_lines_shift_by_the_premium() -> None:
    base = build.implied_price_line(GOOD_ODDS, SCEN, "gas_nat_475")
    assert build.implied_price_line(GOOD_ODDS, SCEN, "gas_nyc_475") == pytest.approx(base)
    shifted = build.implied_price_line(GOOD_ODDS, SCEN, "gas_nyc_475", 0.2)
    assert shifted is not None and base is not None
    assert shifted > base


def test_armed_tripwire_cannot_target_a_resolved_forecast() -> None:
    fc = {k: forecast(k, v) for k, v in {"deal_ye2026": 65, "gas_nat_450": 10}.items()}
    fc["scen_nov3_escalated_war"] = {**forecast("scen_nov3_escalated_war", 21), "outcome": "0"}
    fc["gas_nat_450"] = {**fc["gas_nat_450"], "outcome": "0"}
    assert build.check_tripwires(GOOD_ODDS, fc, [trip("deal_ye2026+=5")]) == []
    for target in ("nov3:escalated_war+=5", "gas_nat_450+=5"):
        errs = build.check_tripwires(GOOD_ODDS, fc, [trip(target)])
        assert len(errs) == 1 and "has resolved" in errs[0], errs


def test_resolved_price_lines_and_scenarios_are_not_rechecked() -> None:
    fc = {"scen_nov3_escalated_war": {**forecast("scen_nov3_escalated_war", 25), "outcome": "0"}}
    assert not any("scen_nov3_escalated_war" in e for e in build.check_scenario_forecasts(GOOD_ODDS, fc))


def test_check_deal_2027_bounds_and_order() -> None:
    odds = [
        odds_row("2026-11-08", "ye2027", k, p)
        for k, p in (("limited_war", 25), ("escalated_war", 12), ("mou_deal", 43), ("comprehensive_deal", 20))
    ]
    fc = build.latest_forecasts([forecast("deal_ye2027", 35)])
    assert build.check_deal_2027(odds, fc, brief(deal_p={"q12027": 10, "ye2027": 35})) == []
    assert any("outside" in e for e in build.check_deal_2027(odds, {}, brief(deal_p={"q12027": 10, "ye2027": 15})))
    assert any("< by Mar 31" in e for e in build.check_deal_2027([], {}, brief(deal_p={"q12027": 30, "ye2027": 20})))
    assert any("mismatch" in e for e in build.check_deal_2027(odds, fc, brief(deal_p={"q12027": 10, "ye2027": 30})))


def test_check_daily_odds_skips_days_before_a_horizon_starts() -> None:
    events: list[build.Event] = [{"date": "2026-11-07", "text": "(am, run) x", "chart": None}]
    odds = [odds_row("2026-11-07", "ye2026", "limited_war", 100)]
    assert build.check_daily_odds(odds, events) == []


def test_every_run_from_jan_1_reassesses_odds_and_open_forecasts() -> None:
    events: list[build.Event] = [{"date": "2027-01-02", "text": "(am, run) x", "chart": None}]
    odds = [{**odds_row("2027-01-02", "q12027", "limited_war", 100), "note": "held: no new step"}]
    q1 = {**forecast("q1_gas_nat_400", 18, "2027-01-01"), "resolves_on": "2027-03-31"}
    done = {**forecast("ye_gas_nat_450", 20, "2026-11-18"), "resolves_on": "2026-12-31", "outcome": "0"}
    assert build.check_daily_reassessment(odds, [done, q1, {**q1, "made_on": "2027-01-02"}], events) == []
    stale = build.check_daily_reassessment(odds, [done, q1], events)
    assert len(stale) == 1 and "q1_gas_nat_400" in stale[0]
    copied = [{**odds[0], "note": "unchanged"}]
    assert any("not 'unchanged'" in e for e in build.check_daily_reassessment(copied, [], events))
    # Before Jan. 1 the old carry-forward rows still pass.
    old: list[build.Event] = [{"date": "2026-12-30", "text": "(pm, run) y", "chart": None}]
    assert build.check_daily_reassessment([{**odds[0], "date": "2026-12-30", "note": "unchanged"}], [q1], old) == []
