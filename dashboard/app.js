// @ts-check
"use strict";

/** @typedef {"limited_war" | "escalated_war" | "mou_deal" | "comprehensive_deal"} Group */
/** @typedef {{ date: string, horizon: string, scenario: string, p: number, note: string }} OddsRow */
/** @typedef {{ horizon: string, scenario: string, label: string, group: Group | "", gas_band: string, diesel_band: string, brent_band: string, lng_band: string, driver: string }} Scenario */
/** @typedef {{ date: string, source: string, nat_regular: number | null, nat_diesel: number | null, ny_regular: number | null, ny_diesel: number | null, nyc_regular: number | null, nyc_diesel: number | null }} GasRow */
/** @typedef {{ date: string, source: string, brent_ice_front: number | null, dated_brent: number | null, dated_floor: number | null, rial_per_usd: number | null }} MarketRow */
/** @typedef {{ date: string, source: string, brent_front: number | null, brent_spot: number | null, jkm_front: number | null, brent_nov3: number | null, jkm_nov3: number | null, brent_ye: number | null, jkm_ye: number | null }} EnergyRow */
/** @typedef {{ id: string, made_on: string, question: string, p: number, resolves_on: string, resolution_rule: string, outcome: number | "void" | null, resolved_on: string, notes: string }} Forecast */
/** @typedef {{ id: string, condition: string, effect: string, status: "armed" | "fired" | "expired", set_on: string, fired_on: string, evidence: string }} Tripwire */
/** @typedef {{ term: string, p: number, rubio: string }} Term */
/** @typedef {{ date: string, end_date: string, label: string, detail: string, type: "blink" | "non_blink" | "pending" | "unscored" }} Blink */
/** @typedef {{ date: string, text: string, chart: string | null, slot: string, head: string, body: string, src: string, titled: boolean }} GBEvent */
/** @typedef {{ cond: string, effect: string }} Bet */
/** @typedef {{ date: string, series: string, mbd: number | null, kind: string, source: string, note: string }} SupplyRow */
/** @typedef {{ date: string, label: string }} SupplyEvent */
/** @typedef {{ title: string, lead: string, more: string }} SupplyNote */
/** A day odds moved because a scenario definition changed, not because of news. */
/** @typedef {{ date: string, horizon: "nov3" | "ye2026" | "q12027" | "ye2027" | "all", note: string }} Rescore */
/**
 * @typedef {object} Brief
 * @property {string} updated
 * @property {string} headline
 * @property {string} status
 * @property {Bet[]} bets
 * @property {{ blink: number, no_blink: number, unresolved: number, rubio_met: number }} blink10
 * @property {{ q12027: number, ye2027: number }} deal_p
 * @property {string} election_day
 */
/**
 * @typedef {object} Payload
 * @property {Brief} brief
 * @property {OddsRow[]} odds
 * @property {Scenario[]} scenarios
 * @property {GasRow[]} gas
 * @property {MarketRow[]} markets
 * @property {EnergyRow[]} energy
 * @property {Forecast[]} forecasts
 * @property {Tripwire[]} tripwires
 * @property {Term[]} terms
 * @property {Blink[]} blinks
 * @property {GBEvent[]} events
 * @property {SupplyRow[]} supply
 * @property {SupplyEvent[]} supply_events
 * @property {SupplyNote | null} supply_note
 * @property {Record<string, string>} [headlines] date -> the day's headline, from data/headlines.csv
 * @property {Rescore[]} [rescores] from data/rescores.csv; absent in payloads built before it existed
 */
/** @typedef {{ date: string, v: Record<string, number> }} DateRow */
/** @typedef {{ d: string, v: number | null }} Pt */
/** @typedef {{ name: string, color: string, width?: number, dash?: string, points: Pt[] }} Series */
/** @typedef {{ v: number, value: string, name: string, color: string, boxW: number }} EndLabel */
/** @typedef {{ lo: number, hi: number, w: number, color: string, title: string }} Band */
/** @typedef {{ date: string, text: string }} Annotation */
/** @typedef {{ date: string, note: string }} Marker */
/**
 * @typedef {object} ChartOpts
 * @property {string} label
 * @property {string} start
 * @property {string} end
 * @property {string[]} dates
 * @property {Series[]} series
 * @property {number} yMin
 * @property {number} yMax
 * @property {number[]} yTicks
 * @property {(v: number, tip?: boolean) => string} yFmt
 * @property {EndLabel[]} [endLabels]
 * @property {Band[]} [bands]
 * @property {Annotation[]} [annotations]
 * @property {string | null} [endMark] label for the dashed line at the right edge (default "Election Day"; null for none)
 * @property {Annotation[]} [vlines] labelled vertical markers drawn inside the plot
 * @property {Marker[]} [markers] faint unlabelled dashed lines (re-scores)
 * @property {number} [annoRows] rows the annotation captions cycle through (default 2)
 * @property {number} [maxGap] break a line where consecutive readings are more than this many days apart
 */
/** @typedef {{ id: string, label: string, title: string, sub?: string, dek: string, render: (el: HTMLElement) => void }} Tab */
/** @typedef {{ date: string, v: number }} Reading */

(() => {
  const NS = "http://www.w3.org/2000/svg";

  /** @param {string} id @returns {HTMLElement} */
  const $ = (id) => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing #${id}`);
    return el;
  };
  /** @param {ParentNode} root @param {string} sel @returns {Element} */
  const q = (root, sel) => {
    const el = root.querySelector(sel);
    if (!el) throw new Error(`Missing ${sel}`);
    return el;
  };
  /** @param {unknown} s @returns {string} */
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"]/g,
      (c) => /** @type {Record<string, string>} */ ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
    );

  /** @type {Payload} */
  const D = JSON.parse($("geobrief-data").textContent ?? "{}");

  const MONTHS = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
  const MO_SHORT = ["JAN.", "FEB.", "MAR.", "APR.", "MAY", "JUN.", "JUL.", "AUG.", "SEPT.", "OCT.", "NOV.", "DEC."];
  /** Days since epoch for an ISO date. @param {string} s @returns {number} */
  const day = (s) => {
    const [y, m, d] = s.slice(0, 10).split("-").map(Number);
    return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 864e5;
  };
  /** @param {number} n @returns {string} */
  const isoOf = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
  /** @param {string} s @returns {string} */
  const fmtDate = (s) => {
    const [, m, d] = s.slice(0, 10).split("-").map(Number);
    return `${MONTHS[(m ?? 1) - 1] ?? ""} ${d ?? ""}`;
  };
  /** @param {string} tok @returns {string} */
  const cv = (tok) => `var(${tok})`;
  /** @type {Record<Group, string>} */
  const GROUP_COLORS = {
    limited_war: "--war",
    escalated_war: "--war-dark",
    mou_deal: "--calm",
    comprehensive_deal: "--calm-dark",
  };
  /** @param {string} k @returns {string} */
  const colorOf = (k) => GROUP_COLORS[/** @type {Group} */ (k)] ?? "--muted";
  /** @type {Record<Group, string>} */
  const GROUP_NAMES = {
    limited_war: "Limited war / Limbo",
    escalated_war: "Escalated war",
    mou_deal: "MOU-style deal",
    comprehensive_deal: "Comprehensive deal",
  };
  /** @type {Group[]} */
  const GROUP_ORDER = ["limited_war", "escalated_war", "mou_deal", "comprehensive_deal"];
  const election = D.brief.election_day;
  const WAR_START = "2026-02-28";
  // The horizon the main odds, bets, tripwires and price ranges track: end of Q1 2027, since the year-end set
  // resolved on Dec. 31, 2026 (as Nov. 3 did before it).
  const LIVE = "q12027";
  const LIVE_END = "2027-03-31";
  const LIVE_BY = "March 31";
  const YE_END = "2026-12-31";

  // ---------- data shaping ----------
  /** @type {Map<string, Scenario>} */
  const meta = new Map(D.scenarios.map((s) => [`${s.horizon}:${s.scenario}`, s]));
  /** @param {string} horizon @param {string} key @returns {Scenario} */
  const scen = (horizon, key) => {
    const s = meta.get(`${horizon}:${key}`);
    if (!s) throw new Error(`Unknown scenario ${horizon}:${key}`);
    return s;
  };
  /** @param {string} horizon @returns {DateRow[]} */
  const byDate = (horizon) => {
    /** @type {Record<string, Record<string, number>>} */
    const m = {};
    for (const r of D.odds) if (r.horizon === horizon) (m[r.date] ??= {})[r.scenario] = r.p;
    return Object.keys(m)
      .sort()
      .map((date) => ({ date, v: m[date] ?? {} }));
  };
  const nov = byDate("nov3");
  const ye = byDate("ye2026");
  const q1 = byDate(LIVE);
  const ye27 = byDate("ye2027");
  const latestNov = nov[nov.length - 1];
  const latestQ1 = q1[q1.length - 1];
  if (!latestNov || !latestQ1) throw new Error("odds.csv has no nov3 or q12027 rows");
  const RESCORES = D.rescores ?? [];
  /** Re-scores that apply to one horizon. @param {string} horizon @returns {Rescore[]} */
  const rescoresFor = (horizon) => RESCORES.filter((r) => r.horizon === horizon || r.horizon === "all");
  /**
   * The update before the latest, or undefined when there is none or a re-score falls after it (up to and
   * including the latest date): across a re-score the change reflects a new definition, not news.
   * @param {DateRow[]} rows @param {string} horizon @returns {DateRow | undefined}
   */
  const comparablePrev = (rows, horizon) => {
    const cur = rows[rows.length - 1];
    const prev = rows[rows.length - 2];
    if (!cur || !prev) return undefined;
    return rescoresFor(horizon).some((r) => r.date > prev.date && r.date <= cur.date) ? undefined : prev;
  };
  /**
   * One update's odds summed into the four scenarios. Older updates used finer scenarios that each map to one
   * of the four; an update holding a row that maps to none (e.g. an unsplit war total) gives null throughout.
   * @param {Record<string, number>} v @param {string} [horizon] @returns {Record<Group, number | null>}
   */
  const groups = (v, horizon = "nov3") => {
    /** @type {Record<Group, number>} */
    const g = { limited_war: 0, escalated_war: 0, mou_deal: 0, comprehensive_deal: 0 };
    for (const [k, p] of Object.entries(v)) {
      const grp = meta.get(`${horizon}:${k}`)?.group;
      if (!grp) return { limited_war: null, escalated_war: null, mou_deal: null, comprehensive_deal: null };
      g[grp] += p;
    }
    return g;
  };
  /** @param {Record<string, number>} v @returns {string[]} */
  const keysByP = (v) => Object.keys(v).sort((a, b) => (v[b] ?? 0) - (v[a] ?? 0));
  /** @type {Map<string, Forecast>} */
  const latestF = new Map();
  for (const f of D.forecasts) {
    const cur = latestF.get(f.id);
    if (!cur || f.made_on >= cur.made_on) latestF.set(f.id, f);
  }
  const gasRows = [...D.gas].sort((a, b) => (a.date < b.date ? -1 : 1));
  const mkRows = [...D.markets].sort((a, b) => (a.date < b.date ? -1 : 1));
  const enRows = [...D.energy].sort((a, b) => (a.date < b.date ? -1 : 1));
  /**
   * Non-null readings of one numeric column, oldest first.
   * @template {{ date: string }} T
   * @param {T[]} rows
   * @param {(r: T) => number | null} get
   * @returns {Reading[]}
   */
  const readings = (rows, get) =>
    rows.flatMap((r) => {
      const v = get(r);
      return v == null ? [] : [{ date: r.date, v }];
    });
  /** @param {Reading[]} rs @param {number} [back] @returns {Reading | null} */
  const nth = (rs, back = 0) => rs[rs.length - 1 - back] ?? null;

  // ---------- generic line chart with hover ----------
  /** @param {HTMLElement} host @param {ChartOpts} o */
  function lineChart(host, o) {
    const W = 1000;
    const H = 400;
    const L = 40;
    const T = 20;
    const B = 370;
    const R = 900;
    const x0 = day(o.start);
    const x1 = day(o.end);
    /** @param {string} d */
    const X = (d) => L + ((day(d) - x0) / (x1 - x0)) * (R - L);
    /** @param {number} v */
    const Y = (v) => T + ((o.yMax - v) / (o.yMax - o.yMin)) * (B - T);
    const lastDate = o.dates[o.dates.length - 1] ?? o.start;
    const lastX = X(lastDate);
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H + 10}`);
    svg.setAttribute("role", "img");
    svg.setAttribute("tabindex", "0");
    svg.setAttribute("aria-label", `${o.label}. Use left and right arrow keys to read values by date.`);

    let h = `<rect x="${L}" y="${T}" width="${lastX - L}" height="${B - T}" style="fill:var(--panel)"/>`;
    // Tick labels go on top of the lines, with a halo in the panel colour so a line never runs through them.
    let tickText = "";
    for (const t of o.yTicks) {
      h += `<line x1="${L}" x2="${R}" y1="${Y(t)}" y2="${Y(t)}" style="stroke:var(--rule)"/>`;
      tickText += `<text x="${L + 4}" y="${Y(t) - 5}" font-size="13" paint-order="stroke" style="fill:var(--muted);stroke:var(--panel);stroke-width:4px;stroke-linejoin:round">${o.yFmt(t)}</text>`;
    }
    const d0 = new Date(x0 * 864e5);
    let y = d0.getUTCFullYear();
    let m = d0.getUTCMonth() + (d0.getUTCDate() === 1 ? 0 : 1);
    for (;;) {
      if (m > 11) {
        m = 0;
        y++;
      }
      const ms = `${y}-${String(m + 1).padStart(2, "0")}-01`;
      if (day(ms) > x1) break;
      h += `<line x1="${X(ms)}" x2="${X(ms)}" y1="${T}" y2="${B}" style="stroke:var(--bg)" stroke-width="1.5"/>`;
      h += `<text x="${X(ms)}" y="${B + 24}" font-size="13" text-anchor="middle" style="fill:var(--muted)">${m === 0 && y > d0.getUTCFullYear() ? y : (MO_SHORT[m] ?? "")}</text>`;
      m++;
    }
    const endMark = o.endMark === undefined ? "Election Day" : o.endMark;
    if (endMark) {
      h += `<line x1="${R}" x2="${R}" y1="${T}" y2="${B}" style="stroke:var(--fg)" stroke-dasharray="3 4"/>`;
      h += `<text x="${R - 4}" y="${T + 16}" font-size="13" font-weight="600" text-anchor="end" style="fill:var(--fg)">${esc(endMark)}</text>`;
    }
    for (const v of o.vlines ?? []) {
      h += `<line x1="${X(v.date)}" x2="${X(v.date)}" y1="${T}" y2="${B}" style="stroke:var(--war)" stroke-width="1.5" stroke-dasharray="4 3"/>`;
      h += `<text x="${X(v.date) + 6}" y="${T + 16}" font-size="13" font-weight="700" style="fill:var(--war)">${esc(v.text)}</text>`;
    }
    // Re-score markers: a faint dashed line under the series, no label.
    for (const mk of o.markers ?? []) {
      const mx = Math.max(L, Math.min(R, X(mk.date)));
      h += `<line class="rescore-line" x1="${mx}" x2="${mx}" y1="${T}" y2="${B}" style="stroke:var(--muted)" stroke-width="1.25" stroke-dasharray="2 4"/>`;
    }
    for (const b of o.bands ?? []) {
      h += `<rect x="${R + 8}" y="${Y(b.hi) + 0.5}" width="${b.w}" height="${Math.max(1, Y(b.lo) - Y(b.hi) - 1)}" style="fill:${cv(b.color)}" fill-opacity=".9"><title>${esc(b.title)}</title></rect>`;
    }
    for (const s of o.series) {
      const pts = s.points.flatMap((p) => (p.v == null ? [] : [{ d: p.d, v: p.v }]));
      // Split into runs so a line never implies readings across a long gap.
      /** @type {{ d: string, v: number }[][]} */
      const runs = [];
      for (const p of pts) {
        const run = runs[runs.length - 1];
        const prev = run?.[run.length - 1];
        if (run && prev && day(p.d) - day(prev.d) <= (o.maxGap ?? Infinity)) run.push(p);
        else runs.push([p]);
      }
      for (const run of runs) {
        if (run.length < 2) continue;
        const line = run.map((p) => `${X(p.d).toFixed(1)},${Y(p.v).toFixed(1)}`).join(" ");
        h += `<polyline fill="none"${s.dash ? ` stroke-dasharray="${s.dash}"` : ""} stroke-width="${s.width ?? 3.5}" stroke-linejoin="round" stroke-linecap="round" style="stroke:${cv(s.color)}" points="${line}"/>`;
      }
      if (pts.length < 25) {
        for (const p of pts) h += `<circle cx="${X(p.d)}" cy="${Y(p.v)}" r="3.5" style="fill:${cv(s.color)}"/>`;
      }
    }
    h += tickText;
    h += `<line x1="${lastX}" x2="${lastX}" y1="${T - 6}" y2="${B}" style="stroke:var(--fg)" stroke-width="1.5"/>`;
    h += `<polygon points="${lastX - 7},${T - 14} ${lastX + 7},${T - 14} ${lastX},${T - 5}" style="fill:var(--fg)"/>`;
    // End labels, nudged apart so they never overlap.
    const labs = (o.endLabels ?? []).map((l) => ({ ...l, y: Y(l.v) })).sort((a, b) => a.y - b.y);
    labs.forEach((l, i) => {
      const prev = labs[i - 1];
      if (prev && l.y - prev.y < 34) l.y = prev.y + 34;
    });
    // Then keep the lowest inside the plot, pushing the stack back up where it ran past the axis.
    for (let i = labs.length - 1; i >= 0; i--) {
      const l = labs[i];
      const below = labs[i + 1];
      if (l) l.y = Math.min(l.y, below ? below.y - 34 : B);
    }
    for (const l of labs) {
      h += `<circle cx="${lastX}" cy="${Y(l.v)}" r="6" style="fill:${cv(l.color)}"/>`;
      h += `<rect x="${lastX + 12}" y="${l.y - 14}" width="${l.boxW}" height="28" style="fill:${cv(l.color)}"/>`;
      h += `<text x="${lastX + 12 + l.boxW / 2}" y="${l.y + 6}" font-size="17" font-weight="700" text-anchor="middle" style="fill:var(--on-accent)">${esc(l.value)}</text>`;
      h += `<text x="${lastX + 20 + l.boxW}" y="${l.y + 6}" font-size="18" font-weight="600" style="fill:${cv(l.color)}">${esc(l.name)}</text>`;
    }
    h += `<g class="hover" style="display:none"><line y1="${T}" y2="${B}" style="stroke:var(--fg)" stroke-dasharray="2 3"/></g>`;
    h += `<rect class="hit" x="${L}" y="${T - 14}" width="${R - L}" height="${B - T + 14}" fill="transparent"/>`;
    svg.innerHTML = h;
    host.appendChild(svg);

    const badge = document.createElement("div");
    badge.className = "datebadge";
    badge.style.left = `${(lastX / W) * 100}%`;
    badge.textContent = fmtDate(lastDate);
    host.appendChild(badge);
    const tip = document.createElement("div");
    tip.className = "tip";
    tip.hidden = true;
    host.appendChild(tip);

    const hov = /** @type {SVGGElement} */ (q(svg, ".hover"));
    const hline = q(hov, "line");
    const dots = o.series.map((s) => {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("r", "7");
      c.setAttribute("style", `fill:${cv(s.color)};stroke:var(--bg);stroke-width:2`);
      hov.appendChild(c);
      return c;
    });
    let idx = o.dates.length - 1;
    /** @param {number} i */
    const show = (i) => {
      idx = Math.max(0, Math.min(o.dates.length - 1, i));
      const d = o.dates[idx];
      if (d === undefined) return;
      const x = X(d);
      hov.style.display = "";
      hline.setAttribute("x1", String(x));
      hline.setAttribute("x2", String(x));
      let rowsHtml = "";
      o.series.forEach((s, k) => {
        const dot = dots[k];
        const p = s.points.find((pt) => pt.d === d);
        if (!dot) return;
        if (p && p.v != null) {
          dot.style.display = "";
          dot.setAttribute("cx", String(x));
          dot.setAttribute("cy", String(Y(p.v)));
          rowsHtml += `<div><span class="k" style="--c:${cv(s.color)}">${esc(s.name)}</span><span class="v">${o.yFmt(p.v, true)}</span></div>`;
        } else dot.style.display = "none";
      });
      tip.innerHTML = `<b>${fmtDate(d)}</b>${rowsHtml || '<div class="muted">No reading</div>'}`;
      tip.hidden = false;
      const hostW = host.clientWidth;
      const px = (x / W) * hostW;
      const tw = tip.offsetWidth;
      tip.style.left = `${Math.max(0, Math.min(hostW - tw, px > hostW * 0.6 ? px - tw - 14 : px + 14))}px`;
    };
    const hide = () => {
      hov.style.display = "none";
      tip.hidden = true;
    };
    /** @param {PointerEvent} evt @returns {number} */
    const nearest = (evt) => {
      const r = svg.getBoundingClientRect();
      const vx = ((evt.clientX - r.left) / r.width) * W;
      let best = 0;
      let bd = Infinity;
      o.dates.forEach((d, i) => {
        const dd = Math.abs(X(d) - vx);
        if (dd < bd) {
          bd = dd;
          best = i;
        }
      });
      return best;
    };
    const hit = q(svg, ".hit");
    hit.addEventListener("pointermove", (e) => show(nearest(/** @type {PointerEvent} */ (e))));
    hit.addEventListener("pointerdown", (e) => show(nearest(/** @type {PointerEvent} */ (e))));
    hit.addEventListener("pointerleave", (e) => {
      if (/** @type {PointerEvent} */ (e).pointerType === "mouse") hide();
    });
    svg.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") {
        show(idx - 1);
        e.preventDefault();
      } else if (e.key === "ArrowRight") {
        show(idx + 1);
        e.preventDefault();
      } else if (e.key === "Escape") hide();
    });
    svg.addEventListener("focus", () => show(idx));
    svg.addEventListener("blur", hide);

    if (o.annotations?.length) {
      const an = document.createElement("div");
      an.className = "annos";
      // Greedy rows: each caption takes the first row where it clears its neighbour by real pixel width;
      // a caption that fits no existing row opens a new one, so captions never overlap.
      host.appendChild(an);
      const hostW = host.clientWidth || W;
      const capW = matchMedia("(width <= 560px)").matches ? 84 : 112; // matches .annos div in styles.css
      const rightEdge = Array.from({ length: o.annoRows ?? 2 }, () => -Infinity);
      /** @type {HTMLDivElement[][]} */
      const rows = rightEdge.map(() => []);
      for (const a of [...o.annotations].sort((x, y) => day(x.date) - day(y.date))) {
        const left = (X(a.date) / W) * 100;
        const px = (left / 100) * hostW;
        let row = rightEdge.findIndex((r) => px - capW / 2 >= r + 4);
        if (row < 0) {
          row = rightEdge.length;
          rightEdge.push(-Infinity);
          rows.push([]);
        }
        rightEdge[row] = px + capW / 2;
        const el = document.createElement("div");
        el.style.left = `${left}%`;
        el.textContent = a.text;
        an.appendChild(el);
        rows[row]?.push(el);
      }
      // Stack rows by their tallest caption, since captions wrap to two lines on phones.
      let top = 0;
      for (const els of rows.filter((r) => r.length)) {
        for (const el of els) el.style.top = `${top}px`;
        top += Math.max(...els.map((el) => el.offsetHeight || 30)) + 6;
      }
      an.style.height = `${Math.max(30, top + 4)}px`;
    }
  }

  // ---------- panels ----------
  const liveRow = latestQ1;

  /**
   * Scenario-odds line chart for one horizon: one line per scenario.
   * @param {HTMLElement} el
   * @param {{ horizon: string, rows: DateRow[], end: string, endMark: string, byLabel: string }} o
   */
  function scenarioChart(el, o) {
    const cur = o.rows[o.rows.length - 1];
    if (!cur) return;
    const dates = o.rows.map((r) => r.date);
    const first = dates[0] ?? cur.date;
    const start = isoOf(Math.min(day(first), day(cur.date) - 35));
    const g = groups(cur.v, o.horizon);
    /** @type {Series[]} */
    const series = GROUP_ORDER.map((k) => ({
      name: GROUP_NAMES[k],
      color: GROUP_COLORS[k],
      width: 2.5,
      points: o.rows.map((r) => ({ d: r.date, v: groups(r.v, o.horizon)[k] })),
    }));
    /** @type {EndLabel[]} */
    const endLabels = GROUP_ORDER.map((k) => ({
      v: g[k] ?? 0,
      value: `${Math.round(g[k] ?? 0)}%`,
      name: GROUP_NAMES[k],
      color: GROUP_COLORS[k],
      boxW: 58,
    }));
    const maxV = Math.max(...series.flatMap((s) => s.points.map((p) => p.v ?? 0)));
    const yMax = Math.max(70, Math.ceil((maxV + 5) / 10) * 10);
    /** @type {number[]} */
    const ticks = [];
    for (let t = 0; t <= yMax - 10; t += 20) ticks.push(t);
    el.innerHTML =
      `<div class="controls"><div style="font-size:13px" class="muted">Probability of each outcome by ${esc(o.byLabel)}</div></div>` +
      '<div class="chart" style="margin-top:30px"></div>';
    lineChart(/** @type {HTMLElement} */ (q(el, ".chart")), {
      label: `Line chart of scenario probabilities by date through ${o.byLabel}`,
      start,
      end: o.end,
      dates,
      series,
      yMin: 0,
      yMax,
      yTicks: ticks,
      yFmt: (v, tip) => `${tip ? Math.round(v) : v}%`,
      endLabels,
      endMark: o.endMark,
      markers: rescoresFor(o.horizon)
        .filter((r) => r.date >= start && r.date <= cur.date)
        .map((r) => ({ date: r.date, note: r.note })),
    });
  }

  /** @typedef {"gas" | "diesel" | "brent" | "lng"} Fuel */
  /** @typedef {{ name: string, color: string, width?: number, dash?: string, pts: Reading[] }} FuelLine */
  /**
   * @typedef {object} FuelCfg
   * @property {string} label button text
   * @property {string} unit
   * @property {string} chartLabel
   * @property {() => FuelLine[]} lines
   * @property {(s: Scenario) => string} band
   * @property {number} dp decimals for prices
   * @property {number} [step] y-axis step; omitted = 25¢ or 50¢ by range
   * @property {[string, number, [string, number][]]} buckets "<" forecast id, its price, then ">=" ids and prices
   *   (the Nov. 3 ids; their year-end twins are ye_<id>, scored on the Calibration tab)
   * @property {[string, number, [string, number][]]} q1 the end-of-Q1 ladder the chart shows (q1_ ids, own thresholds)
   * @property {string} note
   */
  /** @param {(r: GasRow) => number | null} get @param {string} name @returns {FuelLine[]} */
  const gasLine = (get, name) => [{ name, color: "--fg", pts: readings(gasRows, get) }];
  const BANDS_NOTE =
    "Bars right of March 31 are the price ranges under the chart, drawn against the price axis; each range has its own colour and bar width is proportional to its probability. The ranges don’t overlap, so they sum to 100%.";
  /** @type {Record<Fuel, FuelCfg>} */
  const FUELS = {
    gas: {
      label: "Gas",
      unit: "AAA national regular, $ per gallon",
      chartLabel: "AAA national regular gas prices with end-of-March price-range odds",
      lines: () => gasLine((r) => r.nat_regular, "Regular"),
      band: (sc) => sc.gas_band,
      dp: 2,
      buckets: [
        "gas_nat_lt400",
        4,
        [
          ["gas_nat_450", 4.5],
          ["gas_nat_475", 4.75],
          ["gas_nat_500", 5],
        ],
      ],
      q1: [
        "q1_gas_nat_lt325",
        3.25,
        [
          ["q1_gas_nat_350", 3.5],
          ["q1_gas_nat_375", 3.75],
          ["q1_gas_nat_400", 4],
        ],
      ],
      note: `${BANDS_NOTE} The status quo is centred on April RBOB gasoline futures plus the usual retail spread, which bakes in the switch to summer blend. Before Oct. 4 the series is backfilled from archived AAA pages, AAA’s weekly posts and news reports quoting AAA. Hover or tap to read any day.`,
    },
    diesel: {
      label: "Diesel",
      unit: "AAA national diesel, $ per gallon",
      chartLabel: "AAA national diesel prices with end-of-March price-range odds",
      lines: () => gasLine((r) => r.nat_diesel, "Diesel"),
      band: (sc) => sc.diesel_band,
      dp: 2,
      buckets: [
        "gas_diesel_lt600",
        6,
        [
          ["gas_diesel_650", 6.5],
          ["gas_diesel_675", 6.75],
          ["gas_diesel_700", 7],
        ],
      ],
      q1: [
        "q1_gas_diesel_lt425",
        4.25,
        [
          ["q1_gas_diesel_450", 4.5],
          ["q1_gas_diesel_475", 4.75],
          ["q1_gas_diesel_500", 5],
        ],
      ],
      note: `${BANDS_NOTE} The status quo is centred on April ULSD (heating oil) futures plus the retail spread. Before Oct. 4 the series is backfilled from archived AAA pages, AAA’s weekly posts and news reports quoting AAA. Hover or tap to read any day.`,
    },
    brent: {
      label: "Brent",
      unit: "Brent daily close, front-month futures (Trading Economics), $ per barrel",
      chartLabel: "Brent crude daily prices with end-of-March price-range odds",
      lines: () => [{ name: "Brent", color: "--fg", pts: readings(enRows, (r) => r.brent_front) }],
      band: (sc) => sc.brent_band,
      dp: 2,
      step: 10,
      buckets: [
        "brent_lt90",
        90,
        [
          ["brent_100", 100],
          ["brent_110", 110],
          ["brent_120", 120],
        ],
      ],
      q1: [
        "q1_brent_lt75",
        75,
        [
          ["q1_brent_85", 85],
          ["q1_brent_95", 95],
          ["q1_brent_105", 105],
        ],
      ],
      note: `${BANDS_NOTE} The line is the daily close of the front-month future as Trading Economics shows it, the price most headlines quote; it steps when the contract rolls at each month end. Bands and ranges are for the May contract, which becomes the front month on March 1 and settles on March 31.`,
    },
    lng: {
      label: "LNG",
      unit: "Asian LNG daily close, Platts JKM front month, $ per million Btu",
      chartLabel: "JKM Asian LNG prices with end-of-March price-range odds",
      lines: () => [{ name: "JKM", color: "--fg", pts: readings(enRows, (r) => r.jkm_front) }],
      band: (sc) => sc.lng_band,
      dp: 2,
      step: 5,
      buckets: [
        "lng_jkm_lt20",
        20,
        [
          ["lng_jkm_25", 25],
          ["lng_jkm_28", 28],
          ["lng_jkm_31", 31],
        ],
      ],
      q1: [
        "q1_lng_jkm_lt14",
        14,
        [
          ["q1_lng_jkm_17", 17],
          ["q1_lng_jkm_20", 20],
          ["q1_lng_jkm_23", 23],
        ],
      ],
      note: `${BANDS_NOTE} JKM is the Asian spot LNG benchmark and the one most exposed to Hormuz, since Qatar ships about a fifth of the world’s LNG through it. The line is the daily close of the front-month future, so it steps when the contract rolls mid-month. Bands and ranges are for the May contract, the front month on March 31 after April expires mid-March.`,
    },
  };
  /** @type {Fuel} */
  let gasFuel = "gas";

  /** @param {HTMLElement} el */
  function gasPanel(el) {
    const cfg = FUELS[gasFuel];
    const horizonEnd = LIVE_END;
    const lines = cfg.lines();
    const allDates = [...new Set(lines.flatMap((l) => l.pts.map((r) => r.date)))].sort();
    // From the start of 2026, so the war's whole price history stays in view through Q1 2027.
    const start = "2026-01-01";
    const dates = allDates.filter((d) => d >= start);
    /** @param {number} v */
    const money = (v) => `$${v.toFixed(cfg.dp)}`;
    /** @type {Series[]} */
    const series = lines.map((l) => ({
      name: l.name,
      color: l.color,
      ...(l.width ? { width: l.width } : {}),
      ...(l.dash ? { dash: l.dash } : {}),
      points: l.pts.filter((r) => r.date >= start).map((r) => ({ d: r.date, v: r.v })),
    }));
    const [ltId, low, ge] = cfg.q1;
    const cuts = [low, ...ge.map(([, t]) => t)];
    const top = cuts[cuts.length - 1] ?? low;
    const linePts = series.flatMap((x) => x.points.flatMap((pt) => (pt.v == null ? [] : [pt.v])));
    const span = Math.max(...linePts, top) - Math.min(...linePts, low);
    const step = cfg.step ?? (span > 2.5 ? 0.5 : 0.25);
    const scen = Object.keys(liveRow.v).flatMap((k) => {
      const sc = meta.get(`${LIVE}:${k}`);
      const nums = (sc ? cfg.band(sc) : "").split("|").flatMap((part) => {
        const [lo, hi] = (part.split(":")[0] ?? "").split("-").map(Number);
        return lo == null || hi == null || Number.isNaN(lo) || Number.isNaN(hi) ? [] : [{ lo, hi }];
      });
      return nums;
    });
    // The open-ended ranges run out to the scenario bands' extremes (at least one step past the thresholds).
    const outer = [Math.min(low - step, ...scen.map((x) => x.lo)), Math.max(top + step, ...scen.map((x) => x.hi))];
    const vals = [...linePts, ...outer];
    const pad = step / 5;
    const yMin = Math.floor((Math.min(...vals) - pad) / step) * step;
    const yMax = Math.ceil((Math.max(...vals) + pad) / step) * step;
    /** @param {number} v */
    const fmtCut = (v) => (cfg.step ? `$${v}` : money(v));
    const bands = rangeBars(ltId, cuts, ge, outer, fmtCut);
    /** @type {number[]} */
    const ticks = [];
    for (let t = yMin; t <= yMax - step + step / 25; t += step) ticks.push(Number(t.toFixed(2)));
    const legend = `<div class="legend" style="margin-top:10px">${lines
      .flatMap((l) => {
        const cur = nth(l.pts);
        if (!cur) return [];
        const sw = l.dash
          ? `background:repeating-linear-gradient(90deg,${cv(l.color)} 0 3px,transparent 3px 6px)`
          : `background:${cv(l.color)}`;
        return [
          `<span><span class="sw" style="${sw}"></span>${esc(l.name)} <b>${money(cur.v)}</b> <span class="muted">(${fmtDate(cur.date)})</span></span>`,
        ];
      })
      .join("")}</div>`;
    const ids = /** @type {Fuel[]} */ (Object.keys(FUELS));
    el.innerHTML =
      `<div class="controls"><div class="seg" role="group" aria-label="Price">${ids
        .map(
          (k) =>
            `<button type="button" id="seg-${k}" data-fuel="${k}" aria-pressed="${k === gasFuel}">${FUELS[k].label}</button>`,
        )
        .join("")}</div><div style="font-size:13px" class="muted">${esc(cfg.unit)}</div></div>` +
      legend +
      '<div class="chart" style="margin-top:30px"></div>' +
      priceBuckets(ltId, low, ge, fmtCut, LIVE_BY) +
      `<div class="note">${esc(cfg.note)}</div>`;
    for (const k of ids) {
      $(`seg-${k}`).onclick = () => {
        gasFuel = k;
        render();
      };
    }
    lineChart(/** @type {HTMLElement} */ (q(el, ".chart")), {
      label: cfg.chartLabel,
      start,
      end: horizonEnd,
      endMark: LIVE_BY,
      dates,
      series,
      yMin,
      yMax,
      yTicks: ticks,
      yFmt: (v, tip) => (tip || step < 1 ? `$${v.toFixed(2)}` : `$${v.toFixed(0)}`),
      bands,
      ...(day(start) < day(WAR_START) ? { vlines: [{ date: WAR_START, text: "War begins" }] } : {}),
      maxGap: 21,
    });
  }

  /**
   * A fuel's ladder with its year-end twins' ids (ye_<id>), resolved on Dec. 31 and scored on the Calibration tab.
   * @param {FuelCfg["buckets"]} b @returns {FuelCfg["buckets"]}
   */
  const yeBuckets = (b) => [`ye_${b[0]}`, b[1], b[2].map(([id, t]) => [`ye_${id}`, t])];

  /** One colour per price range, low to high, so the five bars (and their labels) are easy to tell apart. */
  const RANGE_COLORS = ["--calm-dark", "--calm-light", "--limbo", "--war-light", "--war-dark"];

  /**
   * Bars right of the horizon's end, one per price range under the chart, spanning that range on the price axis,
   * each in its own colour, with width proportional to the range's probability.
   * @param {string} ltId @param {number[]} cuts low, then each threshold, ascending
   * @param {[string, number][]} ge @param {number[]} outer axis ends of the open-ended ranges
   * @param {(v: number) => string} f
   * @returns {Band[]}
   */
  function rangeBars(ltId, cuts, ge, outer, f) {
    const lt = latestF.get(ltId);
    const ps = ge.map(([id]) => latestF.get(id)?.p);
    if (!lt || ps.some((p) => p == null)) return [];
    const probs = ladderProbs(lt.p, /** @type {number[]} */ (ps));
    const labels = bucketLabels(cuts[0] ?? 0, cuts.slice(1), f);
    const edges = [outer[0] ?? 0, ...cuts, outer[1] ?? 0];
    // Width fits the 92-unit gutter right of the horizon's end (100% -> 88).
    return probs.map((p, i) => ({
      lo: edges[i] ?? 0,
      hi: edges[i + 1] ?? 0,
      w: Math.max(2, p * 0.88),
      color: RANGE_COLORS[i] ?? "--muted",
      title: `${labels[i] ?? ""}: ${Math.round(p)}%`,
    }));
  }

  /**
   * Turns the "< low" and "≥ threshold" forecasts into non-overlapping price ranges that sum to 100%.
   * @param {string} ltId forecast id for "below low"
   * @param {number} low
   * @param {[string, number][]} ge forecast ids for "at or above" each threshold, ascending
   * @param {(v: number) => string} f price format
   * @param {string} when resolution date label
   * @returns {string}
   */
  function priceBuckets(ltId, low, ge, f, when) {
    const lt = latestF.get(ltId);
    const ps = ge.map(([id]) => latestF.get(id)?.p);
    if (!lt || ps.some((p) => p == null)) return "";
    const probs = ladderProbs(lt.p, /** @type {number[]} */ (ps));
    const labels = bucketLabels(
      low,
      ge.map(([, t]) => t),
      f,
    );
    return `<div class="figs">${labels
      .map(
        (label, i) =>
          `<div><small><span class="sw" style="background:${cv(RANGE_COLORS[i] ?? "--muted")}"></span>${label} on ${when}</small><strong>${Math.round(probs[i] ?? 0)}%</strong></div>`,
      )
      .join("")}</div>`;
  }

  /**
   * Labels for a ladder's ranges, matching ladderProbs: [under low, low to the first threshold, ..., top or more].
   * For a ladder with no "<" id, pass the first threshold as `low` and the rest as `at`.
   * @param {number} low @param {number[]} at thresholds above low, ascending @param {(v: number) => string} f
   * @returns {string[]}
   */
  function bucketLabels(low, at, f) {
    return [
      `Under ${f(low)}`,
      ...[low, ...at].map((t, i, all) => {
        const next = all[i + 1];
        return next == null ? `${f(t)} or more` : `${f(t)}–${f(next)}`;
      }),
    ];
  }

  /**
   * A price ladder's nested threshold odds as non-overlapping ranges summing to 100: [under low (if a "<" id),
   * low to the first threshold, ..., the top threshold or more]. Shared by the energy chart and calibration.
   * @param {number | null} lt p of "< low", or null for a ladder of "≥" ids only
   * @param {number[]} at p of "≥" each threshold, ascending
   * @returns {number[]}
   */
  function ladderProbs(lt, at) {
    return [
      ...(lt == null ? [] : [lt]),
      100 - (lt ?? 0) - (at[0] ?? 0),
      ...at.map((p, i) => (i + 1 < at.length ? p - (at[i + 1] ?? 0) : p)),
    ];
  }

  /** Physical-supply data sources; the button picks which one the Gulf and Hormuz lines use. */
  const SUPPLY_SOURCES = {
    kpler: {
      label: "Kpler",
      unit: "Kpler total oil: crude and products; crude-only readings are scaled up as estimates.",
    },
    iea: { label: "IEA", unit: "IEA total oil: crude, NGLs and products." },
  };
  /** @typedef {keyof typeof SUPPLY_SOURCES} SupplySource */
  /** @type {SupplySource} */
  let supplySource = "kpler";

  /**
   * Physical-supply series in draw order; the colour follows the series, never its rank.
   * "Via pipelines" is derived: total Gulf exports minus Hormuz flows, so the lower two lines add up to the top one.
   * @param {SupplySource} src
   */
  const supplySeries = (src) => [
    { key: `gulf_${src}`, name: "Total Gulf exports", color: "--fg", width: 3.5 },
    { key: `hormuz_${src}`, name: "Via Hormuz", color: "--war", width: 3 },
    { key: `pipeline_${src}`, name: "Via pipelines", color: "--calm", width: 2.5 },
  ];

  /**
   * Total minus Hormuz at each total-exports reading. Hormuz is taken on the same date, or interpolated between the
   * Hormuz readings either side, since the two are rarely published for the same week.
   * @param {SupplyRow[]} rs plotted rows for one source
   * @param {SupplySource} src
   * @returns {SupplyRow[]}
   */
  const pipelineRows = (rs, src) => {
    const hs = rs
      .filter((x) => x.series === `hormuz_${src}` && x.mbd != null)
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    return rs.flatMap((g) => {
      if (g.series !== `gulf_${src}` || g.mbd == null) return [];
      const prev = hs.filter((h) => h.date <= g.date).pop();
      const next = hs.find((h) => h.date >= g.date);
      if (!prev || !next || prev.mbd == null || next.mbd == null) return [];
      const span = day(next.date) - day(prev.date);
      const t = span ? (day(g.date) - day(prev.date)) / span : 0;
      const hormuz = prev.mbd + (next.mbd - prev.mbd) * t;
      return [{ ...g, series: `pipeline_${src}`, mbd: Math.round((g.mbd - hormuz) * 10) / 10, kind: "estimate" }];
    });
  };

  /** @param {HTMLElement} el */
  function supplyPanel(el) {
    const cols = supplySeries(supplySource);
    const keys = new Set(cols.map((c) => c.key));
    // Single-source readings stay in supply.csv for the record but aren't plotted until confirmed.
    const plotted = D.supply.filter((r) => r.mbd != null && r.kind !== "unconfirmed" && keys.has(r.series));
    const rowsS = [...plotted, ...pipelineRows(plotted, supplySource)].sort((a, b) => (a.date < b.date ? -1 : 1));
    const dates = [...new Set(rowsS.map((r) => r.date))].sort();
    // Trackers publish weekly; the note under the chart says when the newest reading is from.
    const lastReading = rowsS[rowsS.length - 1]?.date ?? D.brief.updated;
    const lastDate = dates[dates.length - 1] ?? D.brief.updated;
    /** @type {Series[]} */
    const series = cols.map((c) => ({
      name: c.name,
      color: c.color,
      width: c.width,
      points: rowsS.filter((r) => r.series === c.key).map((r) => ({ d: r.date, v: r.mbd })),
    }));
    // Same y-axis for both sources so switching doesn't rescale the chart.
    const maxV = Math.max(20, ...D.supply.map((r) => (r.kind !== "unconfirmed" ? (r.mbd ?? 0) : 0)));
    const yMax = Math.ceil((maxV + 1) / 5) * 5;
    /** @type {number[]} */
    const ticks = [];
    for (let t = 0; t < yMax; t += 5) ticks.push(t);
    const latestOf = cols.flatMap((c) => {
      const r = rowsS.filter((x) => x.series === c.key).pop();
      return r && r.mbd != null ? [{ c, r, v: r.mbd }] : [];
    });
    const legend = `<div class="legend" style="margin-top:10px">${latestOf
      .map(
        ({ c, r, v }) =>
          `<span><span class="sw" style="background:${cv(c.color)}"></span>${esc(c.name)} <b>${v.toFixed(1)}</b> <span class="muted">(${fmtDate(r.date)})</span></span>`,
      )
      .join("")}</div>`;
    const sn = D.supply_note;
    const note = sn
      ? `<div class="supply-note"><h3>${esc(sn.title)}</h3>${sn.lead}${sn.more ? `<details><summary>Full note</summary>${sn.more}</details>` : ""}</div>`
      : "";
    const ids = /** @type {SupplySource[]} */ (Object.keys(SUPPLY_SOURCES));
    el.innerHTML =
      `<div class="controls"><div class="seg" role="group" aria-label="Data source">${ids
        .map(
          (k) =>
            `<button type="button" id="src-${k}" aria-pressed="${k === supplySource}">${SUPPLY_SOURCES[k].label}</button>`,
        )
        .join(
          "",
        )}</div><div style="font-size:13px" class="muted">Million barrels a day. ${SUPPLY_SOURCES[supplySource].unit} Via pipelines is total exports minus Hormuz flows (bypass pipelines and ports outside the strait), with Hormuz interpolated between readings. Monthly averages are plotted mid-month; dots are individual readings.</div></div>` +
      legend +
      (lastReading < D.brief.updated
        ? `<div class="muted" style="font-size:13px;margin-top:6px;font-family:var(--sans)">No newer Kpler figure has been published. Newest reading ${fmtDate(lastReading)}; last checked ${fmtDate(D.brief.updated)}.</div>`
        : "") +
      '<div class="chart" style="margin-top:30px"></div>' +
      note;
    for (const k of ids) {
      $(`src-${k}`).onclick = () => {
        supplySource = k;
        render();
      };
    }
    lineChart(/** @type {HTMLElement} */ (q(el, ".chart")), {
      label: `Line chart of total Gulf oil exports, oil via Hormuz and oil via pipelines (${SUPPLY_SOURCES[supplySource].label}) since January`,
      start: "2026-01-01",
      end: isoOf(day(lastDate) + 30),
      dates,
      series,
      yMin: 0,
      yMax,
      yTicks: ticks,
      yFmt: (v, tip) => (tip ? `${v.toFixed(1)} mb/d` : v === ticks[ticks.length - 1] ? `${v} mb/d` : `${v}`),
      endMark: null,
      vlines: [{ date: WAR_START, text: "War begins" }],
    });
  }

  /** @param {Blink} b @returns {string} */
  const blinkDates = (b) => {
    if (!b.end_date || b.type === "pending") return fmtDate(b.date);
    const sameMonth = b.end_date.slice(5, 7) === b.date.slice(5, 7);
    return `${fmtDate(b.date)}–${sameMonth ? Number(b.end_date.slice(8)) : fmtDate(b.end_date)}`;
  };
  /** @type {Record<Blink["type"], [string, string]>} */
  const BLINK_TAGS = {
    blink: ["BLINK", "--limbo"],
    non_blink: ["CARRIED OUT", "--war"],
    pending: ["PENDING", "--war"],
    unscored: ["NOT SCORED", "--muted"],
  };

  /** @param {HTMLElement} el */
  function blinkPanel(el) {
    const s = day("2026-04-01");
    const e = day(D.brief.updated) + 14;
    /** @param {string} d */
    const P = (d) => 2 + ((Math.min(day(d), e) - s) / (e - s)) * 96;
    const tops = [8, 150, 38, 176];
    let h =
      '<div class="timeline" role="img" aria-label="Timeline of US threats since April: blinks and one non-blink"><div class="axis"></div>';
    D.blinks.forEach((b, i) => {
      if (b.type === "non_blink") {
        h += `<div class="band" style="left:${P(b.date)}%;width:${P(b.end_date) - P(b.date)}%"></div>`;
      } else {
        h += `<div class="mark" style="left:${P(b.date)}%;${b.type === "pending" ? "background:var(--war)" : ""}"></div>`;
      }
      const cls = b.type === "non_blink" ? "cap non-blink" : "cap";
      // Keep captions near either edge inside the chart instead of centring them on the mark.
      const pos = P(b.date);
      const shift = pos < 10 ? -15 : pos > 90 ? -85 : -50;
      h += `<div class="${cls}" style="left:${pos}%;top:${tops[i % 4] ?? 8}px;transform:translateX(${shift}%)">${esc(b.label)}</div>`;
    });
    for (let i = 3; ; i++) {
      const m = i % 12;
      const ms = `${2026 + Math.floor(i / 12)}-${String(m + 1).padStart(2, "0")}-01`;
      if (day(ms) > e) break;
      h += `<div class="mo" style="left:${P(ms)}%">${MO_SHORT[m] ?? ""}</div>`;
    }
    h += "</div>";
    const nb = D.blinks.filter((b) => b.type === "blink").length;
    h += `<ol class="blist" aria-label="Every US threat or deadline, newest first">${[...D.blinks]
      .reverse()
      .map((b) => {
        const [tag, color] = BLINK_TAGS[b.type];
        return `<li><span class="when">${esc(blinkDates(b))}</span><span class="what"><b>${esc(b.label)}</b><span>${esc(b.detail)}</span></span><span class="tag" style="color:${cv(color)}">${tag}</span></li>`;
      })
      .join("")}</ol>`;
    h += `<div class="note" style="margin-top:12px">${nb} blinks, 1 threat carried out. Rubio’s three terms met so far: ${D.brief.blink10.rubio_met}.</div>`;
    el.innerHTML = h;
  }

  /** @param {HTMLElement} el */
  // A fired tripwire stays in the main list for 7 days after it fires (counted from the data date), then joins
  // expired ones in the collapsed past section.
  const FIRED_DAYS = 7;
  /** @param {Tripwire} t */
  const isPastTrip = (t) =>
    t.status === "expired" || (t.status === "fired" && day(D.brief.updated) - day(t.fired_on) > FIRED_DAYS);

  /** @param {HTMLElement} el */
  function tripPanel(el) {
    /** @type {Record<string, number>} */
    const order = { fired: 0, armed: 1, expired: 2 };
    /** @type {Record<string, string>} */
    const col = { fired: "--war", armed: "--calm", expired: "--muted" };
    // Unknown statuses sort last instead of producing NaN; within a status, the latest fired first.
    /** @param {string} s */
    const rank = (s) => order[s] ?? Infinity;
    const items = [...D.tripwires].sort((a, b) => {
      const ra = rank(a.status);
      const rb = rank(b.status);
      if (ra !== rb) return ra < rb ? -1 : 1;
      return a.fired_on === b.fired_on ? 0 : a.fired_on > b.fired_on ? -1 : 1;
    });
    /** @param {Tripwire} t */
    const card = (t) =>
      `<div class="trip"><div class="st" style="color:${cv(col[t.status] ?? "--muted")}">${t.status.toUpperCase()}${t.fired_on ? ` · ${fmtDate(t.fired_on).toUpperCase()}` : ""}</div>` +
      `<div class="c"${t.status === "expired" ? ' style="color:var(--muted)"' : ""}>${esc(t.condition)}</div><div class="e">${esc(t.effect)}</div>` +
      (t.evidence ? `<div class="e" style="font-weight:400">${esc(t.evidence)}</div>` : "") +
      "</div>";
    const live = items.filter((t) => !isPastTrip(t));
    const past = items.filter(isPastTrip);
    el.innerHTML =
      `<div class="cols">${live.map(card).join("")}</div>` +
      (past.length
        ? `<details class="past-trips"><summary>Past tripwires (${past.length})</summary><div class="cols">${past.map(card).join("")}</div></details>`
        : "");
  }

  /** @param {HTMLElement} el */
  function dealPanel(el) {
    el.innerHTML = `<div class="bars">${D.terms
      .map(
        (t) =>
          `<div class="row"><div>${esc(t.term)}${t.rubio ? ` <b>(Rubio #${t.rubio})</b>` : ""}</div><div class="track"><div class="fill" style="width:${t.p}%;background:${t.rubio ? "var(--calm)" : "var(--limbo)"}"></div></div><div class="pv">${t.p}%</div></div>`,
      )
      .join(
        "",
      )}<div class="note" style="margin-top:8px">Probability that each term is in a deal, if there is one. P(deal) is ${D.brief.deal_p.q12027}% by March 31 and ${D.brief.deal_p.ye2027}% by end-2027. Green marks Rubio’s three terms.</div></div>`;
  }

  /** Scenario odds through March 31, 2027, the live horizon since the year-end set resolved. @param {HTMLElement} el */
  function oddsPanel(el) {
    scenarioChart(el, {
      horizon: LIVE,
      rows: q1,
      end: LIVE_END,
      endMark: LIVE_BY,
      byLabel: LIVE_BY,
    });
  }

  /** Scenario odds through the end of 2027, the same four scenarios. @param {HTMLElement} el */
  function odds2027Panel(el) {
    if (!ye27.length) {
      el.innerHTML = '<p class="note">No end-2027 odds yet.</p>';
      return;
    }
    scenarioChart(el, {
      horizon: "ye2027",
      rows: ye27,
      end: "2027-12-31",
      endMark: "Dec. 31, 2027",
      byLabel: "Dec. 31, 2027",
    });
  }

  /**
   * A set of forecasts scored together as one multi-outcome forecast.
   * @typedef {object} ForecastGroup
   * @property {string} key
   * @property {string[]} ids member forecast ids
   * @property {(ps: number[]) => number[]} probs members' p (percent) → each outcome's p (percent), summing to 100
   * @property {(os: number[]) => number | null} index members' 0/1 outcomes → the outcome that happened (null if incoherent)
   */
  /**
   * A price ladder: an optional "< low" id, then "≥ threshold" ids ascending. Outcomes are the same ranges as
   * the energy chart's buckets (ladderProbs): under low, low to the first threshold, ..., the top one or more.
   * @param {string | null} lt @param {string[]} ge @returns {ForecastGroup}
   */
  const ladder = (lt, ge) => ({
    key: (ge[0] ?? "").replace(/_[^_]+$/, ""),
    ids: lt ? [lt, ...ge] : ge,
    probs: (ps) => ladderProbs(lt ? (ps[0] ?? 0) : null, lt ? ps.slice(1) : ps),
    index: (os) => {
      const lo = lt ? os[0] : 0;
      const at = lt ? os.slice(1) : os;
      // Nested bets: the thresholds that resolved 1 must be a prefix (≥ $4.50 can't be 0 while ≥ $4.75 is 1).
      let k = 0;
      while (at[k] === 1) k++;
      if (at.slice(k).some((o) => o === 1)) return null;
      if (lo === 1) return k === 0 ? 0 : null;
      return (lt ? 1 : 0) + k;
    },
  });
  /**
   * Every forecast group: the price ladders and, per horizon, the scen_<horizon>_<scenario> set (exactly one
   * scenario resolves 1). A group whose ids aren't all in forecasts.csv is left out, so its members score alone.
   * @param {Map<string, Forecast[]>} byId @returns {ForecastGroup[]}
   */
  const forecastGroups = (byId) => {
    const ladders = [
      ...Object.values(FUELS).flatMap((f) =>
        [f.buckets, yeBuckets(f.buckets), f.q1].map((b) =>
          ladder(
            b[0],
            b[2].map(([id]) => id),
          ),
        ),
      ),
      ladder(null, ["gas_nyc_475", "gas_nyc_500"]),
    ];
    /** @type {Map<string, string[]>} */
    const scen = new Map();
    for (const [id, rows] of byId) {
      // A retired scenario (latest row void) is not one of the horizon's outcomes.
      if (rows[rows.length - 1]?.outcome === "void") continue;
      const m = /^scen_([^_]+)_.+$/.exec(id);
      if (m?.[1]) scen.set(m[1], [...(scen.get(m[1]) ?? []), id]);
    }
    /** @type {ForecastGroup[]} */
    const sets = [...scen].map(([h, ids]) => ({
      key: `scen_${h}`,
      ids,
      probs: (ps) => ps,
      index: (os) => (os.filter((o) => o === 1).length === 1 ? os.indexOf(1) : null),
    }));
    return [...ladders, ...sets].filter((g) => g.ids.every((id) => byId.has(id)));
  };

  /** Every forecast's rows by id, oldest made_on first. @returns {Map<string, Forecast[]>} */
  const forecastsById = () => {
    /** @type {Map<string, Forecast[]>} */
    const byId = new Map();
    for (const f of D.forecasts) byId.set(f.id, [...(byId.get(f.id) ?? []), f]);
    for (const [id, rows] of byId)
      byId.set(
        id,
        [...rows].sort((a, b) => (a.made_on < b.made_on ? -1 : 1)),
      );
    return byId;
  };

  /**
   * Time-averaged Brier score per resolved forecast or group. Every version is scored against the outcome and
   * weighted by the days it stood, until the next version or resolution; a group's version changes whenever any
   * member is re-forecast. Void rows are left out, and an id whose latest row is void is not scored (nor is any
   * group containing it). A group is scored once every member has resolved.
   * The score is the multi-category Brier halved, ½·Σₖ(pₖ − oₖ)², so it runs 0..1 like the binary Brier;
   * for a lone yes/no forecast (two outcomes) it equals the binary (p − o)² exactly.
   * @returns {{ id: string, family: string, brier: number, points: { p: number, o: number }[] }[]}
   *   points: each outcome's time-averaged p (percent) and whether it happened, for the reliability plot
   *   (a lone forecast contributes its "yes" outcome only, as before).
   */
  function scoredForecasts() {
    const byId = forecastsById();
    const groups = forecastGroups(byId);
    const grouped = new Set(groups.flatMap((g) => g.ids));
    /** @type {(ForecastGroup & { binary: boolean })[]} */
    const all = [
      ...groups.map((g) => ({ ...g, binary: false })),
      ...[...byId.keys()]
        .filter((id) => !grouped.has(id))
        .map((id) => ({
          key: id,
          ids: [id],
          probs: (/** @type {number[]} */ ps) => [ps[0] ?? 0, 100 - (ps[0] ?? 0)],
          index: (/** @type {number[]} */ os) => (os[0] === 1 ? 0 : 1),
          binary: true,
        })),
    ];
    return all.flatMap((g) => {
      const members = g.ids.map((id) => {
        const vs = byId.get(id) ?? [];
        const last = vs[vs.length - 1];
        if (!last || last.outcome === "void") return null;
        const res = [...vs].reverse().find((f) => f.outcome === 0 || f.outcome === 1);
        if (!res) return null;
        return {
          vs,
          last,
          outcome: Number(res.outcome),
          end: day(res.resolved_on || last.resolved_on || res.resolves_on),
        };
      });
      if (members.some((m) => m == null)) return [];
      const ms = /** @type {NonNullable<(typeof members)[number]>[]} */ (members);
      const idx = g.index(ms.map((m) => m.outcome));
      if (idx == null) return [];
      const end = Math.max(...ms.map((m) => m.end));
      const lives = ms.map((m) => {
        const live = m.vs.filter((f) => f.outcome !== "void" && day(f.made_on) <= end);
        return live.length ? live : [m.last];
      });
      // One version per date any member was (re-)forecast, once every member has a forecast.
      const times = [...new Set(lives.flatMap((l) => l.map((f) => day(f.made_on))))].sort((a, b) => a - b);
      const versions = times.flatMap((t) => {
        const ps = lives.map((l) => l.filter((f) => day(f.made_on) <= t).pop()?.p);
        return ps.every((p) => p != null) ? [{ t, probs: g.probs(/** @type {number[]} */ (ps)) }] : [];
      });
      /** @param {number[]} pv */
      const score = (pv) => pv.reduce((a, p, k) => a + (p / 100 - (k === idx ? 1 : 0)) ** 2, 0) / 2;
      let w = 0;
      let b = 0;
      /** @type {number[]} */
      const pw = [];
      versions.forEach((v, i) => {
        const next = versions[i + 1];
        const days = Math.max(0, (next ? next.t : end) - v.t);
        w += days;
        b += days * score(v.probs);
        v.probs.forEach((p, k) => (pw[k] = (pw[k] ?? 0) + days * p));
      });
      // A forecast made on its resolution day stood zero days; score its latest version alone.
      const only = versions[versions.length - 1];
      if (!only) return [];
      const brier = w > 0 ? b / w : score(only.probs);
      const pAvg = w > 0 ? pw.map((x) => x / w) : only.probs;
      const points = pAvg.map((p, k) => ({ p, o: k === idx ? 1 : 0 }));
      return [
        { id: g.key, family: g.key.split("_")[0] ?? g.key, brier, points: g.binary ? points.slice(0, 1) : points },
      ];
    });
  }

  /** @typedef {[string, string | null, string[], number[], number | undefined, number]} ScoreLadder question, "<" id, "≥" ids, thresholds, reading, decimals */
  /**
   * @typedef {object} ScorecardCfg
   * @property {string} horizon odds horizon (scen_<horizon>_<scenario> ids)
   * @property {string} end the date its questions resolved on
   * @property {string} title
   * @property {string} intro the note under the title, before the average Brier score
   * @property {(gas: (get: (r: GasRow) => number | null) => number | undefined, en: (get: (r: EnergyRow) => number | null) => number | undefined) => ScoreLadder[]} ladders
   * @property {DateRow[]} rows the horizon's odds history, for the final odds chart
   * @property {string} endMark
   * @property {string} byLabel
   * @property {string[]} [skip] forecast ids left off the list (e.g. the mirror halves of a yes/no set)
   */
  /**
   * A horizon's scorecard: every question that resolved on its end date, what happened, the last odds GeoBrief gave
   * that outcome and its time-averaged Brier score (from scoredForecasts), under the horizon's final odds chart.
   * @param {HTMLElement} el @param {ScorecardCfg} cfg
   */
  function scorecard(el, cfg) {
    const byId = forecastsById();
    /** @param {string} id @returns {Forecast | undefined} */
    const last = (id) => {
      const vs = byId.get(id);
      return vs ? vs[vs.length - 1] : undefined;
    };
    const resolved = (/** @type {string} */ id) => {
      const f = last(id);
      return f && f.resolves_on === cfg.end && (f.outcome === 0 || f.outcome === 1) ? f : undefined;
    };
    const brier = new Map(scoredForecasts().map((f) => [f.id, f.brier]));
    /** @type {{ q: string, result: string, p: number, key: string }[]} */
    const rows = [];
    const scenKey = `scen_${cfg.horizon}`;
    const scen = GROUP_ORDER.map((k) => resolved(`${scenKey}_${k}`));
    const hit = scen.findIndex((f) => f?.outcome === 1);
    const hitF = scen[hit];
    const hitK = GROUP_ORDER[hit];
    if (hitF && hitK) rows.push({ q: "Scenario in force", result: GROUP_NAMES[hitK], p: hitF.p, key: scenKey });
    /** @param {(r: GasRow) => number | null} get */
    const gasOn = (get) =>
      readings(gasRows, get)
        .filter((r) => r.date <= cfg.end)
        .pop()?.v;
    /** @param {(r: EnergyRow) => number | null} get */
    const enOn = (get) =>
      readings(enRows, get)
        .filter((r) => r.date <= cfg.end)
        .pop()?.v;
    const ladders = cfg.ladders(gasOn, enOn);
    for (const [question, lt, ge, ts, actual, dp] of ladders) {
      const fs = ge.map(resolved);
      const ltF = lt ? resolved(lt) : null;
      if (fs.some((f) => !f) || ltF === undefined) continue;
      const g = ladder(lt, ge);
      const idx = g.index([...(ltF ? [ltF] : []), ...fs].map((f) => Number(f?.outcome)));
      const probs = g.probs([...(ltF ? [ltF] : []), ...fs].map((f) => f?.p ?? 0));
      const labels = bucketLabels(ts[0] ?? 0, ts.slice(1), (v) => `$${v.toFixed(2)}`);
      if (idx == null) continue;
      const read = actual == null ? "" : ` ($${actual.toFixed(dp)})`;
      rows.push({ q: question, result: `${labels[idx] ?? "—"}${read}`, p: probs[idx] ?? 0, key: g.key });
    }
    const inGroups = new Set([scenKey, ...ladders.flatMap(([, lt, ge]) => [...(lt ? [lt] : []), ...ge])]);
    for (const id of byId.keys()) {
      const f = resolved(id);
      if (!f || inGroups.has(id) || id.startsWith("scen_") || cfg.skip?.includes(id)) continue;
      rows.push({
        q: f.question,
        result: f.outcome === 1 ? "Yes" : "No",
        p: f.outcome === 1 ? f.p : 100 - f.p,
        key: id,
      });
    }
    if (!rows.length) return;
    const scores = rows.flatMap((r) => {
      const b = brier.get(r.key);
      return b == null ? [] : [b];
    });
    const avg = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(3) : "—";
    const box = document.createElement("div");
    box.className = "nov3-card";
    box.dataset.horizon = cfg.horizon;
    box.innerHTML =
      `<h3 class="cal-h">${esc(cfg.title)}</h3><p class="note">${esc(cfg.intro)} Average Brier score <b>${avg}</b> across ${rows.length} questions.</p>` +
      '<div class="chart nov3-chart" style="margin-top:30px"></div>' +
      `<div class="score" role="table" aria-label="${esc(cfg.title)} questions"><div class="sc-row sc-head" role="row"><span role="columnheader">Question</span><span role="columnheader">Result</span><span role="columnheader" class="sc-n">Final odds</span><span role="columnheader" class="sc-n">Brier</span></div>${rows
        .map((r) => {
          const b = brier.get(r.key);
          return `<div class="sc-row" role="row"><span role="cell" class="sc-q">${esc(r.q)}</span><span role="cell">${esc(r.result)}</span><span role="cell" class="sc-n">${Math.round(r.p)}%</span><span role="cell" class="sc-n">${b == null ? "—" : b.toFixed(3)}</span></div>`;
        })
        .join("")}</div>`;
    el.append(box);
    const chartEl = document.createElement("div");
    /** @type {HTMLElement} */ (q(box, ".nov3-chart")).replaceWith(chartEl);
    scenarioChart(chartEl, {
      horizon: cfg.horizon,
      rows: cfg.rows,
      end: cfg.end,
      endMark: cfg.endMark,
      byLabel: cfg.byLabel,
    });
  }

  /** @type {ScorecardCfg[]} newest first */
  const SCORECARDS = [
    {
      horizon: "ye2026",
      end: YE_END,
      title: "Year-end scorecard",
      intro:
        "The year-end horizon resolved on the status as of the evening of Dec. 31. Prices are the last readings on or before Dec. 31: AAA national averages, and the February Brent and JKM contracts.",
      ladders: (gasOn, enOn) => [
        ["Gas, AAA national regular", "ye_gas_nat_lt400", ["ye_gas_nat_450", "ye_gas_nat_475", "ye_gas_nat_500"], [4, 4.5, 4.75, 5], gasOn((r) => r.nat_regular), 2],
        ["Diesel, AAA national", "ye_gas_diesel_lt600", ["ye_gas_diesel_650", "ye_gas_diesel_675", "ye_gas_diesel_700"], [6, 6.5, 6.75, 7], gasOn((r) => r.nat_diesel), 2],
        ["Brent, February contract", "ye_brent_lt90", ["ye_brent_100", "ye_brent_110", "ye_brent_120"], [90, 100, 110, 120], enOn((r) => r.brent_ye), 2],
        ["Asian LNG, JKM February contract", "ye_lng_jkm_lt20", ["ye_lng_jkm_25", "ye_lng_jkm_28", "ye_lng_jkm_31"], [20, 25, 28, 31], enOn((r) => r.jkm_ye), 2],
      ], // prettier-ignore
      rows: ye,
      endMark: "Dec. 31",
      byLabel: "Dec. 31",
      // Blink #10's three outcomes are one question; its "blink" line carries it.
      skip: ["blink10_noblink", "blink10_open"],
    },
    {
      horizon: "nov3",
      end: election,
      title: "Nov. 3 scorecard",
      intro:
        "The midterm horizon resolved on the status as of the evening of Nov. 2: no deal and no new escalation step, so Limited war / Limbo. Prices are the last readings before Election Day.",
      ladders: (gasOn, enOn) => [
        ["Gas, AAA national regular", "gas_nat_lt400", ["gas_nat_450", "gas_nat_475", "gas_nat_500"], [4, 4.5, 4.75, 5], gasOn((r) => r.nat_regular), 2],
        ["Gas, AAA NYC metro regular", null, ["gas_nyc_475", "gas_nyc_500"], [4.75, 5], gasOn((r) => r.nyc_regular), 2],
        ["Diesel, AAA national", "gas_diesel_lt600", ["gas_diesel_650", "gas_diesel_675", "gas_diesel_700"], [6, 6.5, 6.75, 7], gasOn((r) => r.nat_diesel), 2],
        ["Brent, January contract", "brent_lt90", ["brent_100", "brent_110", "brent_120"], [90, 100, 110, 120], enOn((r) => r.brent_nov3), 2],
        ["Asian LNG, JKM December contract", "lng_jkm_lt20", ["lng_jkm_25", "lng_jkm_28", "lng_jkm_31"], [20, 25, 28, 31], enOn((r) => r.jkm_nov3), 2],
      ], // prettier-ignore
      rows: nov,
      endMark: "Election Day",
      byLabel: "Nov. 3",
    },
  ];

  /** @param {HTMLElement} el */
  function calPanel(el) {
    const current = [...latestF.values()].filter((f) => f.outcome !== "void");
    const res = scoredForecasts();
    /** @param {{ brier: number }[]} xs */
    const mean = (xs) => (xs.reduce((a, x) => a + x.brier, 0) / xs.length).toFixed(3);
    const brier = res.length ? mean(res) : "—";
    /** @type {Map<string, typeof res>} */
    const fams = new Map();
    for (const r of res) fams.set(r.family, [...(fams.get(r.family) ?? []), r]);
    const famHtml = fams.size
      ? `<div style="display:flex;flex-wrap:wrap;gap:4px 20px;font-size:14px" class="cal-fams">${[...fams]
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(
            ([k, xs]) =>
              `<span><span class="muted">${esc(k)}</span> <b>${mean(xs)}</b> <span class="muted">(${xs.length})</span></span>`,
          )
          .join("")}</div>`
      : "";
    /** @type {Map<number, number[]>} */
    const buckets = new Map();
    for (const pt of res.flatMap((f) => f.points)) {
      const b = Math.max(0, Math.min(9, Math.floor(pt.p / 10)));
      buckets.set(b, [...(buckets.get(b) ?? []), pt.o]);
    }
    const dots = [...buckets]
      .map(([b, xs]) => {
        const obs = xs.reduce((a, v) => a + v, 0) / xs.length;
        return `<circle cx="${30 + (b + 0.5) * 18}" cy="${190 - obs * 180}" r="${3 + Math.sqrt(xs.length) * 2}" style="fill:var(--war)"/>`;
      })
      .join("");
    // A ladder or scenario set counts once, as it is scored, and stays open until every member resolves.
    /** @type {Map<string, string>} */
    const groupOf = new Map(forecastGroups(forecastsById()).flatMap((g) => g.ids.map((id) => [id, g.key])));
    const open = new Set(current.filter((f) => f.outcome == null).map((f) => groupOf.get(f.id) ?? f.id)).size;
    const next = current
      .filter((f) => f.outcome == null)
      .map((f) => f.resolves_on)
      .sort()[0];
    el.innerHTML =
      '<div style="display:flex;flex-wrap:wrap;gap:32px;align-items:center" class="sans">' +
      `<svg viewBox="0 0 220 220" width="260" role="img" aria-label="Reliability plot" style="max-width:100%"><rect x="30" y="10" width="180" height="180" style="fill:var(--panel)"/><line x1="30" y1="190" x2="210" y2="10" style="stroke:var(--muted)" stroke-dasharray="4 4"/>${dots}` +
      '<text x="120" y="212" font-size="11" text-anchor="middle" style="fill:var(--muted)">FORECAST</text><text x="14" y="100" font-size="11" text-anchor="middle" transform="rotate(-90 14 100)" style="fill:var(--muted)">OBSERVED</text></svg>' +
      `<div style="display:flex;flex-direction:column;gap:8px"><div style="display:flex;gap:32px"><div><small class="muted">Brier score</small><div style="font-size:32px;font-weight:700">${brier}</div></div><div><small class="muted">Resolved</small><div style="font-size:32px;font-weight:700">${res.length}</div></div><div><small class="muted">Open</small><div style="font-size:32px;font-weight:700">${open}</div></div></div>` +
      famHtml +
      `<div style="font-size:15px;max-width:380px">${res.length ? "Each forecast’s Brier score is averaged over every version of it, weighted by the days each version stood, then averaged by question family and overall. A price ladder or a horizon’s four scenarios is one forecast with several outcomes (Brier halved to run 0–1). Each dot is a bucket of outcomes by their time-averaged probability; the closer to the diagonal, the better calibrated." : `No forecasts have resolved yet. The next ones resolve on ${next ? fmtDate(next) : "—"}.`}</div></div></div>`;
    for (const cfg of SCORECARDS) scorecard(el, cfg);
  }

  /** @type {Tab[]} */
  const TABS = [
    {
      id: "odds",
      label: "Scenario Odds",
      title: "The Odds Through March 31",
      dek: "GeoBrief’s probability for each path to March 31, 2027, the end of the first quarter, re-derived after every material event. Four scenarios: limited and escalated war in orange, MOU-style and comprehensive deals in green. The Nov. 3 and year-end forecasts are scored under Calibration.",
      render: oddsPanel,
    },
    {
      id: "odds2027",
      label: "Through 2027",
      title: "The Odds Through 2027",
      dek: "The same four scenarios, scored on whichever is in force on Dec. 31, 2027. A Democratic Congress controls war funding from Jan. 3, and 2028 politics push toward a deal.",
      render: odds2027Panel,
    },
    {
      id: "gas",
      label: "Gas Prices",
      title: "Energy Prices Against The Scenarios",
      dek: "Gas, diesel, Brent crude and Asian LNG, each with the odds of each price range on March 31. Pump prices rise 2–4¢ a day after a shock and fall 1–1.5¢ a day after it passes.",
      render: gasPanel,
    },
    {
      id: "supply",
      label: "Physical Supply",
      title: "How Much Oil Is Getting Out",
      dek: "",
      render: supplyPanel,
    },
    {
      id: "blinks",
      label: "TACO Tracker",
      title: "The TACO Tracker",
      sub: "Trump Always Chickens Out Tracker",
      dek: "Every US threat or deadline since April, and whether it was carried out. Announced threats are weak evidence; a quiet buildup of forces is the real warning sign.",
      render: blinkPanel,
    },
    {
      id: "tripwires",
      label: "Tripwires",
      title: "What Would Move The Odds",
      dek: "Observable events that would change the forecast, and by how much. Armed tripwires are checked on every run.",
      render: tripPanel,
    },
    {
      id: "deal",
      label: "Deal Terms",
      title: "What A Deal Would Likely Contain",
      dek: "If there is a deal, the probability that each term is in it.",
      render: dealPanel,
    },
    {
      id: "calibration",
      label: "Calibration",
      title: "How Good Are These Forecasts?",
      dek: "Every forecast is dated and scored once it resolves, using the Brier score (lower is better).",
      render: calPanel,
    },
  ];
  /** @param {string | null | undefined} id @returns {id is string} */
  const isTab = (id) => TABS.some((t) => t.id === id);
  let tab = "odds";
  // The Year-End tab merged into Scenario Odds when Nov. 3 resolved, and Scenario Odds moved on to March 31 when
  // year end resolved; old links and saved tabs land there.
  /** @param {string | null} id */
  const alias = (id) => (id === "yearend" ? "odds" : id);
  const hashTab = alias(location.hash.slice(1));
  if (isTab(hashTab)) tab = hashTab;
  else {
    try {
      const saved = alias(localStorage.getItem("gb-tab"));
      if (isTab(saved)) tab = saved;
    } catch {
      // Storage can be blocked; the default tab is fine.
    }
  }

  function render() {
    const cur = TABS.find((t) => t.id === tab) ?? TABS[0];
    if (!cur) return;
    $("tabs").innerHTML = TABS.map(
      (t) =>
        `<button type="button" role="tab" id="tab-${t.id}" aria-selected="${t.id === tab}" data-tab="${t.id}">${t.label}</button>`,
    ).join("");
    $("panel-title").textContent = cur.title;
    $("panel-sub").textContent = cur.sub ?? "";
    $("panel-sub").hidden = !cur.sub;
    $("panel-dek").textContent = cur.dek;
    $("panel-dek").hidden = !cur.dek;
    const p = $("panel");
    p.innerHTML = "";
    cur.render(p);
    $("ye-scenarios").hidden = tab !== "odds";
    $("bet").hidden = tab !== "odds";
  }
  /** @param {string} id */
  const selectTab = (id) => {
    tab = id;
    try {
      localStorage.setItem("gb-tab", tab);
    } catch {
      // Storage can be blocked; the tab still switches.
    }
    // Put the tab in the URL so a reload or a shared link opens it; replaceState adds no history entry.
    try {
      if (location.hash !== `#${tab}`) history.replaceState(history.state, "", `#${tab}`);
    } catch {
      // Some sandboxed frames refuse history changes; the tab still switches.
    }
    render();
  };
  addEventListener("hashchange", () => {
    const h = location.hash.slice(1);
    if (isTab(h) && h !== tab) selectTab(h);
  });
  $("tabs").addEventListener("click", (e) => {
    const b = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest("button[data-tab]"));
    if (!b?.dataset.tab) return;
    selectTab(b.dataset.tab);
    const nb = document.getElementById(`tab-${tab}`);
    nb?.focus();
  });
  $("tabs").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = TABS.findIndex((t) => t.id === tab) + (e.key === "ArrowRight" ? 1 : -1);
    const next = TABS[(i + TABS.length) % TABS.length];
    if (!next) return;
    selectTab(next.id);
    document.getElementById(`tab-${tab}`)?.focus();
    e.preventDefault();
  });

  // ---------- menu ----------
  const drawerItems = [
    ...TABS.map((t) => ({ href: `#${t.id}`, tab: t.id, name: t.label, sub: t.sub ?? t.title })),
    { href: "#ye-scenarios", tab: "odds", name: "Scenario Table", sub: "Every path to March 31 with its definition" },
    { href: "#dispatches", tab: "", name: "Dispatches", sub: "The latest events" },
    { href: "#method", tab: "", name: "Method", sub: "How the odds are made and checked" },
  ];
  $("drawer-list").innerHTML = drawerItems
    .map(
      (d) =>
        `<li><a href="${d.href}"${d.tab ? ` data-tab="${d.tab}"` : ""}>${esc(d.name)}<small>${esc(d.sub)}</small></a></li>`,
    )
    .join("");
  const menuBtn = $("menu-btn");
  const drawer = $("drawer");
  /** @param {boolean} open */
  const setMenu = (open) => {
    drawer.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
    menuBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  };
  menuBtn.addEventListener("click", () => setMenu(drawer.hidden !== false));
  drawer.addEventListener("click", (e) => {
    const a = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest("a"));
    if (!a) return;
    if (a.dataset.tab) selectTab(a.dataset.tab);
    // Tab links point at the tab's id, which has no element of its own: scroll to the chart well instead.
    if (a.dataset.tab && isTab(a.getAttribute("href")?.slice(1))) {
      e.preventDefault();
      $("odds").scrollIntoView();
    }
    setMenu(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !drawer.hidden) {
      setMenu(false);
      menuBtn.focus();
    }
  });
  document.addEventListener("click", (e) => {
    if (!drawer.hidden && !(/** @type {Element} */ (e.target).closest("header.top"))) setMenu(false);
  });

  // ---------- static sections ----------
  $("headline").textContent = D.brief.headline;
  // Count down from the reader's today (Eastern), not from the last update, so the number never goes stale.
  const todayET = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  // The live horizon is March 31, 2027 (end of Q1), so count down to that.
  const q1Left = day(LIVE_END) - day(todayET);
  const countdown =
    q1Left > 1
      ? `${q1Left} days to March 31`
      : q1Left === 1
        ? "1 day to March 31"
        : q1Left === 0
          ? "March 31"
          : "March 31 has passed";
  $("dateline").textContent = `Updated ${fmtDate(D.brief.updated)}, ${D.brief.updated.slice(0, 4)} · ${countdown}`;
  // Staleness: runs are at 6 a.m. and 6 p.m. ET, but `updated` is a date only, so read it as 18:00 ET
  // (22:00Z) of that day, the latest a run on that date can be. More than 18 hours past that, a run was missed.
  const updatedAt = Date.parse(D.brief.updated.length > 10 ? D.brief.updated : `${D.brief.updated}T22:00:00Z`);
  const stale = Number.isFinite(updatedAt) && Date.now() - updatedAt > 18 * 3600e3;
  if (stale) {
    const note = document.createElement("div");
    note.className = "stale-note";
    note.setAttribute("role", "status");
    note.id = "stale-note";
    note.textContent = `Last updated ${fmtDate(D.brief.updated)}, ${D.brief.updated.slice(0, 4)}; the scheduled update may have been missed, so figures may be out of date.`;
    $("dateline").after(note);
    const live = document.querySelector(".ticker .live");
    if (live) {
      live.textContent = fmtDate(D.brief.updated).toUpperCase();
      live.classList.add("stale");
    }
  }
  const prevQ1 = comparablePrev(q1, LIVE);
  $("ye-body").innerHTML = keysByP(latestQ1.v)
    .map((k) => {
      const s = scen(LIVE, k);
      const p = latestQ1.v[k] ?? 0;
      const was = prevQ1?.v[k];
      const d = was == null ? "—" : p === was ? "Unch." : `${p > was ? "+" : "−"}${Math.abs(p - was)}`;
      return `<tr><td style="font-weight:600"><span style="display:inline-block;width:12px;height:3px;vertical-align:middle;margin-right:8px;background:${cv(colorOf(k))}"></span>${esc(s.label)}</td><td class="num"><span class="pill" style="background:${cv(colorOf(k))}">${p}%</span></td><td class="num" style="white-space:nowrap">${d}</td><td>${esc(s.driver)}</td></tr>`;
    })
    .join("");
  $("ye-note").textContent =
    `As of ${fmtDate(latestQ1.date)}${prevQ1 ? `; change since ${fmtDate(prevQ1.date)}` : q1.length > 1 ? "; no change shown across a re-score" : ""}.`;
  $("bets").innerHTML = D.brief.bets
    .map((b) => `<div class="bet"><div class="c">${esc(b.cond)}</div><div class="e">${esc(b.effect)}</div></div>`)
    .join("");
  // Dispatches: one card per day, newest first, led by the day's headline (data/headlines.csv; older days fall back
  // to their first sentence). Tapping a headline opens the Morning/Evening prose; the newest day starts open.
  const DISP_FIRST = 5;
  const DISP_PAGE = 8;
  /** @type {Record<string, string>} */
  const SLOT = { am: "Morning", pm: "Evening", late: "Late" };
  const HEADS = D.headlines ?? {};
  /** @type {{ date: string, items: GBEvent[] }[]} */
  const dispDays = [];
  for (const e of [...D.events].reverse()) {
    const last = dispDays[dispDays.length - 1];
    if (last && last.date === e.date) last.items.push(e);
    else dispDays.push({ date: e.date, items: [e] });
  }
  let dispShown = 0;
  const dispMore = /** @type {HTMLButtonElement} */ ($("disp-more"));
  /** @param {GBEvent} e @param {boolean} headUsed the day headline is this entry's first sentence */
  const dispItem = (e, headUsed) => {
    const prose = e.titled || headUsed ? e.body : `${e.head} ${e.body}`.trim();
    if (!prose && !e.src) return "";
    const slot = SLOT[e.slot] ? `<span class="slot">${SLOT[e.slot]}</span>` : "";
    const src = e.src ? `<p class="src">${esc(e.src)}</p>` : "";
    return `<div class="disp">${slot}${prose ? `<p>${esc(prose)}</p>` : ""}${src}</div>`;
  };
  /** @param {{ date: string, items: GBEvent[] }} day @param {boolean} open */
  const dispDay = (day, open) => {
    const own = HEADS[day.date];
    const lead = /** @type {GBEvent} */ (day.items[0]);
    const head = own ?? lead.head;
    const when = `${fmtDate(day.date)}${day.date.slice(0, 4) === D.brief.updated.slice(0, 4) ? "" : `, ${day.date.slice(0, 4)}`}`;
    const top = `<div class="d">${when}</div><h3 class="hl">${esc(head)}</h3>`;
    const items = day.items.map((e) => dispItem(e, !own && e === lead)).join("");
    if (!items) return `<div class="disp-day">${top}</div>`;
    return `<details class="disp-day"${open ? " open" : ""}><summary>${top}</summary>${items}</details>`;
  };
  /** @param {number} n */
  const showDispatches = (n) => {
    const next = dispDays.slice(dispShown, dispShown + n);
    $("disp").insertAdjacentHTML("beforeend", next.map((day, i) => dispDay(day, dispShown === 0 && i === 0)).join(""));
    dispShown += next.length;
    const left = dispDays.length - dispShown;
    dispMore.hidden = left <= 0;
    dispMore.textContent = `Load ${Math.min(DISP_PAGE, left)} older days (${left} left)`;
  };
  dispMore.addEventListener("click", () => showDispatches(DISP_PAGE));
  showDispatches(DISP_FIRST);

  // ---------- ticker ----------
  const gNow = groups(latestQ1.v, LIVE);
  const gPrev = prevQ1 ? groups(prevQ1.v, LIVE) : null;
  const escNow = gNow.escalated_war ?? 0;
  /** @param {number} a @param {number | null | undefined} b @param {number} dp @returns {[string, string]} */
  const delta = (a, b, dp) => {
    if (b == null) return ["", ""];
    const d = a - b;
    if (Math.abs(d) < 1e-9) return ["UNCH", "var(--tick-muted)"];
    return [`${d > 0 ? "▲" : "▼"}${Math.abs(d).toFixed(dp)}`, d > 0 ? "var(--tick-up)" : "var(--tick-down)"];
  };
  const natR = readings(gasRows, (r) => r.nat_regular);
  const nat = nth(natR);
  const natP = nth(natR, 1);
  const nyc = nth(readings(gasRows, (r) => r.nyc_regular));
  const dsl = nth(readings(gasRows, (r) => r.nat_diesel));
  // Brent: daily settles in energy.csv (the chart's series), not the occasional markets.csv readings.
  const brR = readings(enRows, (r) => r.brent_front);
  const br = nth(brR);
  const brPrev = nth(brR, 1);
  // energy.csv has no contract label, and an ICE Brent contract expires on the last business day of the month
  // two months before delivery, so the front month changes at each month end (Trading Economics may roll a few
  // days early). Across a month boundary the two rows are different contracts: show no move. In a month's last
  // week, hide a move over $4, which is more likely a roll than a day's trading.
  const brRoll =
    br && brPrev
      ? br.date.slice(0, 7) !== brPrev.date.slice(0, 7) ||
        (Number(br.date.slice(8, 10)) >= 24 && Math.abs(br.v - brPrev.v) > 4)
      : false;
  const brP = brRoll ? null : brPrev;
  // Physical price: the newer of a Dated Brent reading (markets.csv, possibly a floor) and EIA spot (energy.csv).
  const datedM = mkRows.filter((r) => r.dated_brent != null).pop();
  const spotE = enRows.filter((r) => r.brent_spot != null).pop();
  const phys =
    datedM && (!spotE || datedM.date >= spotE.date)
      ? { date: datedM.date, v: Number(datedM.dated_brent), floor: Boolean(datedM.dated_floor), name: "DATED BRENT" }
      : spotE
        ? { date: spotE.date, v: Number(spotE.brent_spot), floor: false, name: "BRENT SPOT" }
        : null;
  const futOn = phys
    ? readings(enRows, (r) => r.brent_front)
        .filter((r) => r.date <= phys.date)
        .pop()
    : null;
  const rial = nth(readings(mkRows, (r) => r.rial_per_usd));
  const tw = { armed: 0, fired: 0, expired: 0 };
  for (const t of D.tripwires) tw[t.status]++;
  /** @type {[string, string, [string, string]][]} */
  const items = [
    ["ESCALATED WAR BY MAR. 31", `${Math.round(escNow)}%`, delta(escNow, gPrev?.escalated_war, 0)],
    ["DEAL BY MAR. 31", `${D.brief.deal_p.q12027}%`, ["", ""]],
  ];
  if (br) items.push(["BRENT", `$${br.v.toFixed(2)}`, delta(br.v, brP?.v, 2)]);
  if (phys) {
    const gap = futOn ? phys.v - futOn.v : null;
    items.push([
      `${phys.name} (${fmtDate(phys.date).toUpperCase()})`,
      `${phys.floor ? ">" : ""}$${phys.v.toFixed(0)}`,
      gap != null && gap >= 5
        ? [`${phys.floor ? "AT LEAST " : ""}$${gap.toFixed(0)} OVER FUTURES`, "var(--tick-up)"]
        : ["", ""],
    ]);
  }
  if (nat) items.push(["AAA NATIONAL", `$${nat.v.toFixed(2)}`, delta(nat.v, natP?.v, 2)]);
  if (nyc) items.push(["NYC METRO", `$${nyc.v.toFixed(2)}`, ["", ""]]);
  if (dsl) items.push(["DIESEL", `$${dsl.v.toFixed(2)}`, ["", ""]]);
  if (rial) items.push(["RIAL", `${(rial.v / 1e6).toFixed(2)}M/$`, ["", ""]]);
  // Blink #10 resolved on Dec. 31; once its forecasts have an outcome the ticker shows the result, not odds.
  const b10 = latestF.get("blink10_blink");
  items.push([
    "BLINK #10",
    b10?.outcome === 1 || b10?.outcome === 0
      ? b10.outcome === 1
        ? "BLINK"
        : "NO BLINK"
      : `${D.brief.blink10.blink} / ${D.brief.blink10.no_blink} / ${D.brief.blink10.unresolved}`,
    ["", ""],
  ]);
  items.push(["TRIPWIRES", `${tw.armed} ARMED`, [`${tw.fired} FIRED`, "var(--tick-up)"]]);
  const one = items
    .map(
      ([k, v, [d, c]]) =>
        `<span class="item"><span class="k">${k}</span> <span class="v">${v}</span> <span class="v" style="color:${c || "inherit"}">${d}</span></span>`,
    )
    .join("");
  $("ticker").innerHTML = `${one}<span aria-hidden="true" style="display:inline-flex">${one}</span>`;
  const tickerBtn = $("ticker-toggle");
  tickerBtn.addEventListener("click", () => {
    const paused = tickerBtn.getAttribute("aria-pressed") !== "true";
    tickerBtn.setAttribute("aria-pressed", String(paused));
    tickerBtn.setAttribute("aria-label", paused ? "Resume ticker" : "Pause ticker");
    tickerBtn.closest(".ticker")?.classList.toggle("paused", paused);
  });

  // Right-click (desktop) or long-press (touch) on the ticker opens a menu to disable it;
  // a "Show ticker" button in the footer brings it back. The choice persists.
  const tickerSec = /** @type {HTMLElement} */ (tickerBtn.closest(".ticker"));
  const tickMenu = $("ticker-menu");
  const tickerOn = $("ticker-on");
  /** @param {boolean} off */
  const setTickerOff = (off) => {
    tickerSec.hidden = off;
    tickerOn.hidden = !off;
    tickMenu.hidden = true;
    try {
      if (off) localStorage.setItem("gb-ticker", "off");
      else localStorage.removeItem("gb-ticker");
    } catch {
      // Storage can be blocked; the toggle still applies for this visit.
    }
  };
  try {
    if (localStorage.getItem("gb-ticker") === "off") setTickerOff(true);
  } catch {
    // Storage can be blocked; show the ticker.
  }
  /** @param {number} x @param {number} y */
  const openTickMenu = (x, y) => {
    tickMenu.hidden = false;
    const r = tickMenu.getBoundingClientRect();
    tickMenu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    tickMenu.style.top = `${Math.max(8, Math.min(y - r.height, innerHeight - r.height - 8))}px`;
    $("ticker-off").focus();
  };
  tickerSec.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    openTickMenu(e.clientX, e.clientY);
  });
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let pressTimer;
  let longPressed = false;
  tickerSec.addEventListener(
    "touchstart",
    (e) => {
      const t = e.touches[0];
      if (!t) return;
      longPressed = false;
      clearTimeout(pressTimer);
      pressTimer = setTimeout(() => {
        longPressed = true;
        openTickMenu(t.clientX, t.clientY);
      }, 550);
    },
    { passive: true },
  );
  const cancelPress = () => clearTimeout(pressTimer);
  tickerSec.addEventListener("touchmove", cancelPress, { passive: true });
  tickerSec.addEventListener("touchcancel", cancelPress);
  tickerSec.addEventListener("touchend", (e) => {
    cancelPress();
    // Swallow the tap that ends a long-press so it doesn't also pause the ticker.
    if (longPressed) e.preventDefault();
  });
  $("ticker-off").addEventListener("click", () => setTickerOff(true));
  tickerOn.addEventListener("click", () => setTickerOff(false));
  document.addEventListener("pointerdown", (e) => {
    if (!tickMenu.hidden && !tickMenu.contains(/** @type {Node} */ (e.target))) tickMenu.hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") tickMenu.hidden = true;
  });
  addEventListener("scroll", () => (tickMenu.hidden = true), { passive: true });

  render();
})();
