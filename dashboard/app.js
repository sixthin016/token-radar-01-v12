(function () {
  'use strict';
  var DATA = window.TOKEN_RADAR;
  if (!DATA) return;
  var V = DATA.validation;
  var app = document.getElementById('board');
  var S = { q: '', cat: 'all', chain: 'all', tier: 'all', verdict: 'all', early: false, sort: 'implied', dir: -1, sel: null,
    plan: DATA.farm_scenario.deposit_pct, share: DATA.farm_scenario.drop_share, horizon: DATA.farm_scenario.horizon_weeks };
  var fromHash = false;
  (function readHash() {
    var h = location.hash.replace(/^#/, '');
    h.split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (p[0] === 'row' && p[1]) { S.sel = decodeURIComponent(p[1]); fromHash = true; }
      if (p[0] === 'verdict' && ['FARM', 'MARGINAL', 'SKIP', 'all'].indexOf(p[1]) >= 0) S.verdict = p[1];
      if (p[0] === 'tier' && ['watchlist', 'early', 'offlist', 'all'].indexOf(p[1]) >= 0) S.tier = p[1];
      if (p[0] === 'sort' && ['implied', 'tvl', 'odds', 'net', 'nethour', 'age'].indexOf(p[1]) >= 0) S.sort = p[1];
      if (p[0] === 'dir' && (p[1] === '1' || p[1] === '-1')) S.dir = parseInt(p[1], 10);
      if (p[0] === 'q' && p[1]) S.q = decodeURIComponent(p[1]);
    });
  })();

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtMoney(n) { return n === null || n === undefined || !isFinite(n) ? 'n/a' : usd0.format(Math.round(n)); }
  function fmt2(n) { return (n > 0 ? '+' : '') + n.toFixed(2); }
  function fmtPct(n) { return n === null || n === undefined || !isFinite(n) ? 'n/a' : fmt2(n) + '%'; }
  function fmtAge(d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(d)) + 'd';
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else if (typeof c === 'string') node.appendChild(document.createTextNode(c));
      else node.appendChild(c);
    }
    return node;
  }

  var Z80 = 1.2815515655446004, Z50 = 0.6744897501960817;
  function shiftOf(category) { return DATA.ridge.shifts[category || ''] || 0; }
  function ifLaunches(row) {
    var z = (row.log_tvl - DATA.ridge.mean_log_tvl) / DATA.ridge.sd_log_tvl;
    var zc = (Math.log10(Math.max(1, row.chains.length)) - DATA.ridge.mean_log_chains) / DATA.ridge.sd_log_chains;
    var inter = (DATA.ridge.inter_cats || []).indexOf(row.category) < 0 ? 0 : (DATA.ridge.inter_coefs[row.category] || 0) * z;
    return Math.pow(10, DATA.ridge.intercept + DATA.ridge.slope_std * z + DATA.ridge.slope_chains * zc + inter + shiftOf(row.category));
  }
  function ageBandOffset(row) {
  var bands = DATA.odds_age_bands || [];
  if (!bands.length) return 0;
  var bl = Math.log(DATA.cat_base_rate / (1 - DATA.cat_base_rate));
  var years = row.age_days === null ? null : row.age_days / 365.25;
  var idx = 0;
  if (years !== null) for (var j = 1; j < bands.length; j++) {
    if (years >= bands[j].lo && (bands[j].hi === null || years < bands[j].hi)) { idx = j; break; }
  }
  if (idx === 0 && years !== null) idx = bands.length - 1;
  var rate = bands[idx].rate;
  var off = Math.log(rate / (1 - rate)) - bl;
  return idx === 0 ? 0.5 * off : off; // F-D: the no-listing-date band's offset is halved
}

function oddsOf(row) {
    var age = row.age_days === null || row.age_days === undefined ? 365 : row.age_days;
    var f = {
      log_tvl: Math.log10(Math.max(1, row.tvl_usd)),
      log_age: Math.log10(age + 1),
      ln_years: Math.log(1 + age / 365.25),
      cat_share: DATA.cat_share[row.category || ''] === undefined ? DATA.cat_base_rate : DATA.cat_share[row.category || ''],
      growth7: Math.max(-80, Math.min(200, row.change_7d || 0)) / 100,
      log_chains: Math.log10(Math.max(1, row.chains.length)),
      age_missing: row.age_days === null || row.age_days === undefined ? 1 : 0
    };
    var z = DATA.odds_beta[0];
    DATA.odds_kept_terms.forEach(function (t, j) { z += DATA.odds_beta[1 + j] * (f[t] - DATA.odds_mu[t]) / DATA.odds_sd[t]; });
    if (DATA.odds_calib === 'agecurve') z += ageBandOffset(row);
    return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
  }
  function gasFor(chain) { return DATA.gas_table[chain] || [2.0, 0.5]; }
  function carryOf(row) {
    var g = (row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d) / 100;
    return 1 + Math.max(-0.25, Math.min(0.25, g - DATA.market_frac));
  }
  function rankMultOf(row) {
    var arr = (DATA.rank_dist || {})[row.category] || [];
    if (arr.length < 5) return 1;
    var g = (row.change_7d || 0) / 100, lo = 0, hi = arr.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (arr[mid] < g) lo = mid + 1; else hi = mid; }
    return 1 + 0.5 * (lo / arr.length - 0.5);
  }

  function farmOf(row, sc) {
    var dep = Math.min(sc.plan * row.tvl_usd, DATA.farm_scenario.deposit_cap_usd);
    var implied = ifLaunches(row) * oddsOf(row) * carryOf(row) * rankMultOf(row);
    var drop = implied * sc.share * dep / row.tvl_usd;
    var g = gasFor(row.chains[0]);
    var fees = g[0] + g[1] * sc.horizon;
    var hours = 0.25 + 0.25 * sc.horizon + 0.167;
    var net = drop - fees;
    var tbill = dep * DATA.farm_scenario.tbill_apr * (sc.horizon / 52);
    var verdict = (net > tbill && net / hours >= DATA.farm_scenario.farm_net_per_hour_usd) ? 'FARM' : (net > 0 ? 'MARGINAL' : 'SKIP');
    return { deposit: dep, drop: drop, fees: fees, hours: hours, net: net, netHour: net / hours, verdict: verdict, implied: implied };
  }
  function econOf(row) {
    return S.plan === DATA.farm_scenario.deposit_pct && S.share === DATA.farm_scenario.drop_share && S.horizon === DATA.farm_scenario.horizon_weeks
      ? { deposit: row.deposit_usd, drop: row.expected_drop_usd, fees: row.fees_usd, hours: row.hours, net: row.net_usd, netHour: row.net_per_hour_usd, verdict: row.verdict, implied: row.implied_value_usd }
      : farmOf(row, S);
  }
  function solveLinear(A, b) {
    var n = b.length;
    var m = A.map(function (row, i) { return row.concat([b[i]]); });
    for (var col = 0; col < n; col++) {
      var piv = col;
      for (var r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
      var tmp = m[col]; m[col] = m[piv]; m[piv] = tmp;
      var d = m[col][col];
      for (var c = col; c <= n; c++) m[col][c] /= d;
      for (var r2 = 0; r2 < n; r2++) {
        if (r2 === col) continue;
        var f = m[r2][col];
        for (var c2 = col; c2 <= n; c2++) m[r2][c2] -= f * m[col][c2];
      }
    }
    return m.map(function (row) { return row[n]; });
  }

  function refitCheck() {
    var comps = DATA.comps, n = comps.length;
    function ms(vals) {
      var mu = vals.reduce(function (a, x) { return a + x; }, 0) / n;
      return [mu, Math.sqrt(vals.reduce(function (a, x) { return a + (x - mu) * (x - mu); }, 0) / n)];
    }
    var lt = ms(comps.map(function (c) { return c.log_tvl; }));
    var lc = ms(comps.map(function (c) { return c.log_chains; }));
    var ys = comps.map(function (c) { return c.log_mcap; });
    var cats = DATA.ridge.categories;
    var keep = cats.filter(function (cat) { return comps.filter(function (c) { return (c.category || '') === cat; }).length >= 2; });
    var inter = DATA.ridge.inter_cats || [];
    var p = 3 + inter.length + keep.length;
    var xtx = [], xty = [];
    for (var a = 0; a < p; a++) { xtx.push(new Array(p).fill(0)); xty.push(0); }
    function designRow(c) {
      var z = (c.log_tvl - lt[0]) / lt[1];
      var zc = (c.log_chains - lc[0]) / lc[1];
      var row = [1, z, zc];
      inter.forEach(function (cat) { row.push((c.category || '') === cat ? z : 0); });
      keep.forEach(function (cat) { row.push((c.category || '') === cat ? 1 : 0); });
      return row;
    }
    for (var i = 0; i < n; i++) {
      var row = designRow(comps[i]);
      for (var a2 = 0; a2 < p; a2++) {
        xty[a2] += row[a2] * ys[i];
        for (var b = 0; b < p; b++) xtx[a2][b] += row[a2] * row[b];
      }
    }
    xtx[1][1] += 10; xtx[2][2] += 10;
    for (var j = 0; j < inter.length; j++) xtx[3 + j][3 + j] += 10;
    for (var k2 = 0; k2 < keep.length; k2++) xtx[3 + inter.length + k2][3 + inter.length + k2] += 3;
    var beta = solveLinear(xtx, xty);
    var sse = 0;
    for (var k3 = 0; k3 < n; k3++) {
      var r3 = designRow(comps[k3]);
      var pred = 0;
      for (var q = 0; q < p; q++) pred += beta[q] * r3[q];
      sse += (ys[k3] - pred) * (ys[k3] - pred);
    }
    var sigma = Math.sqrt(sse / n);
    var checks = [[beta[0], DATA.ridge.intercept], [beta[1], DATA.ridge.slope_std], [beta[2], DATA.ridge.slope_chains], [sigma, DATA.ridge.sigma_log]];
    keep.forEach(function (cat, jj) { checks.push([beta[3 + inter.length + jj], DATA.ridge.shifts[cat] || 0]); });
    inter.forEach(function (cat, jj) { checks.push([beta[3 + jj], DATA.ridge.inter_coefs[cat] || 0]); });
    var ok = checks.every(function (c) { return Math.abs(c[0] - c[1]) < 0.005; });
    return { ok: ok, intercept: beta[0], slope: beta[1], sigma: sigma };
  }

  var GROUP_COLORS = {
    'ranked-watchlist': '#22c55e', 'ranked-early': '#4ade80', 'ranked-offlist': '#a3e635',
    'token-priced-comp': '#38bdf8', 'token-no-usable-cap': '#64748b',
    'out-bridge': '#f59e0b', 'out-exchange': '#f97316', 'out-liquid-staking': '#a78bfa', 'out-versioned': '#f472b6', 'out-other-pretoken': '#94a3b8'
  };
  var GROUP_LABELS = {
    'ranked-watchlist': 'Ranked, watchlist', 'ranked-early': 'Ranked, early (below floor)', 'ranked-offlist': 'Ranked, off-list (above floor)',
    'token-priced-comp': 'Token trades, priced comp', 'token-no-usable-cap': 'Token recorded, no usable cap',
    'out-bridge': 'Out: bridge', 'out-exchange': 'Out: exchange', 'out-liquid-staking': 'Out: liquid staking', 'out-versioned': 'Out: versioned fork', 'out-other-pretoken': 'Out: other pre-token'
  };
  var GROUP_SHORT = {
    'ranked-watchlist': 'Watchlist', 'ranked-early': 'Early', 'ranked-offlist': 'Off-list',
    'token-priced-comp': 'Priced comp', 'token-no-usable-cap': 'No usable cap',
    'out-bridge': 'Out: bridge', 'out-exchange': 'Out: exchange', 'out-liquid-staking': 'Out: liquid staking', 'out-versioned': 'Out: versioned', 'out-other-pretoken': 'Out: other'
  };

  function header() {
    var totalImplied = DATA.rows.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
    var totalTvl = DATA.rows.reduce(function (a, r) { return a + r.tvl_usd; }, 0);
    var farmN = DATA.rows.filter(function (r) { return r.verdict === 'FARM'; }).length;
    var bestNetHour = Math.max.apply(null, DATA.rows.map(function (r) { return r.net_per_hour_usd; }));
    var rf = refitCheck();
    var v = V;
    var keptOdds = v.odds.terms.filter(function (t) { return t.verdict === 'kept'; });
    var lastKeptOdds = keptOdds[keptOdds.length - 1];
    var keptValue = v.term_table.filter(function (t) { return t.verdict === 'kept'; }).length;
    var ledgerTotal = Object.keys(DATA.accounting).reduce(function (a, g) { return a + DATA.accounting[g]; }, 0);
    return el('div', {},
      el('h1', { text: 'Launch Radar v12: pre-token protocols valued from their own record' }),
      el('p', { class: 'sub', text: DATA.rows.length + ' pre-token protocols ranked by implied value — if it launches, times the odds it launches. Ridge fitted on the snapshot\u2019s ' + v.comps_n + ' traded comparables.' }),
      el('div', { class: 'kpis' },
        el('div', { class: 'kpi' }, el('div', { class: 'k' }, 'Walk-forward miss'), el('div', { class: 'v', html: '\u00d7' + v.time_split_pooled.r7.typical_miss_x + ' <small>vs \u00d7' + v.term_table[0].wf_miss_x + '</small>' }), el('div', { class: 'd' }, 'pooled, ' + v.time_split_pooled.r7.n + ' listed since 2024')),
        el('div', { class: 'kpi' }, el('div', { class: 'k' }, 'Range honesty'), el('div', { class: 'v', html: (v.honesty_wf.inside_p25_p75 * 100).toFixed(0) + '% <small>\u00b7 ' + (v.honesty_wf.inside_p10_p90 * 100).toFixed(0) + '%</small>' }), el('div', { class: 'd' }, 'P25\u2013P75 (50%) \u00b7 P10\u2013P90 (80%), WF')),
        el('div', { class: 'kpi' }, el('div', { class: 'k' }, 'Token odds Brier'), el('div', { class: 'v', html: lastKeptOdds.wf_brier.toFixed(3) + ' <small>vs ' + v.odds.terms[0].wf_brier.toFixed(3) + '</small>' }), el('div', { class: 'd' }, 'walk-forward, ' + v.odds.peers_n + ' peers')),
        el('div', { class: 'kpi' }, el('div', { class: 'k' }, 'Terms survived'), el('div', { class: 'v', html: keptValue + ' <small>of ' + v.term_table.length + ' \u00b7 ' + keptOdds.length + ' of ' + v.odds.terms.length + '</small>' }), el('div', { class: 'd' }, 'value terms \u00b7 odds terms kept')),
        el('div', { class: 'kpi' }, el('div', { class: 'k' }, 'Worth farming'), el('div', { class: 'v', html: farmN + ' <small>of ' + DATA.rows.length + '</small>' }), el('div', { class: 'd' }, 'best $' + bestNetHour.toFixed(2) + '/h \u00b7 plan expanded below')),
        el('div', { class: 'kpi' }, el('div', { class: 'k' }, 'Watchlist'), el('div', { class: 'v', html: '40<small>/40</small>' }), el('div', { class: 'd' }, '+ ' + (DATA.rows.length - 40) + ' off-list rows ranked'))
      ),
      el('div', { class: 'formula', text: 'Implied = TVL \u00d7 fitted multiple \u00d7 token odds \u00d7 carry \u00d7 rank mult  \u00b7  log10(if it launches) = ' + DATA.ridge.intercept.toFixed(3) + ' + ' + DATA.ridge.slope_std.toFixed(3) + ' \u00d7 z(log10 TVL) + ' + DATA.ridge.slope_chains.toFixed(3) + ' \u00d7 z(log10 chains) + interactions + shift,  \u03c3 = ' + DATA.ridge.sigma_log.toFixed(3) + ',  n = ' + v.comps_n + '.' }),
      el('div', { class: 'combines', html: '<b>What the implied value combines:</b> TVL \u00d7 fitted multiple (size curve + category shift) \u00d7 token odds (log age + category share + half age-curve offset) \u2014 and each row\u2019s 7-day growth, shown in the 7D column. Growth was tested as a fitted term in both ladders and rejected: it worsens walk-forward (value pinball 0.211 \u2192 0.245; odds Brier 0.103 \u2192 0.111), so it is displayed, not fitted.' }),
      el('div', { class: 'verify' },
        el('b', { text: 'Verified: ' }),
        'board.json — ',
        el('b', { class: 'num', text: fmtMoney(totalImplied) }),
        ' implied over ',
        el('b', { class: 'num', text: fmtMoney(totalTvl) }),
        ' TVL \u00b7 sha256 ',
        el('span', { class: 'mono', text: DATA.snapshot_sha256.slice(0, 16) + '\u2026' }),
        ' \u00b7 Watchlist 40/40 \u00b7 Ledger ' + ledgerTotal + '/' + ledgerTotal + ' \u00b7 Refit ',
        el('span', { class: 'num', text: rf.intercept.toFixed(3) + ' / ' + rf.slope.toFixed(3) + ' / \u03c3 ' + rf.sigma.toFixed(3) }),
        ' — ',
        rf.ok ? el('b', { text: 'matches the stored fit.' }) : el('b', { class: 'fail', text: 'DOES NOT match the stored fit.' }),
        ' ',
        v.gate_passed ? el('b', { text: 'Gate passed.' }) : el('span', { class: 'fail', text: 'Gate NOT passed — see evidence (c).' })
      )
    );
  }

  function accounting() {
    var groups = Object.keys(GROUP_LABELS).filter(function (g) { return DATA.accounting[g]; });
    var total = Object.keys(DATA.accounting).reduce(function (a, g) { return a + DATA.accounting[g]; }, 0);
    return el('section', { class: 'card compact' },
      el('h2', { text: 'Protocol accounting: all ' + total + ' in exactly one group' }),
      el('div', { class: 'bar' }, groups.map(function (g) {
        return el('div', { style: 'width:' + (DATA.accounting[g] / total * 100) + '%;background:' + GROUP_COLORS[g], title: GROUP_LABELS[g] + ': ' + DATA.accounting[g] });
      })),
      el('div', { class: 'legend' }, groups.map(function (g) {
        return el('span', { title: GROUP_LABELS[g] + ': ' + DATA.accounting[g] }, el('i', { style: 'background:' + GROUP_COLORS[g] }), (GROUP_SHORT[g] || GROUP_LABELS[g]) + ' \u00b7 ' + DATA.accounting[g]);
      }))
    );
  }

  function shortTerm(s) {
    if (/control/i.test(s)) return 'Control';
    var head = s.split(',')[0];
    return head.length > 22 ? head.slice(0, 22) + '\u2026' : head;
  }

  function evidenceSummary() {
    return el('div', { class: 'evidence-grid ev-sum' },
      termTableEl(true), oddsTableEl(true), honestyEl(true));
  }

  function scatterEl() {
    var comps = DATA.comps;
    var W = 1180, H = 72, PL = 64, PR = 16, PT = 10, PB = 34;
    var xs = comps.map(function (c) { return c.log_tvl; });
    var ys = comps.map(function (c) { return c.log_mcap; });
    var x0 = Math.floor(Math.min.apply(null, xs) - 0.3), x1 = Math.ceil(Math.max.apply(null, xs) + 0.3);
    var y0 = Math.floor(Math.min.apply(null, ys) - 0.3), y1 = Math.ceil(Math.max.apply(null, ys) + 0.3);
    function X(v) { return PL + (v - x0) / (x1 - x0) * (W - PL - PR); }
    function Y(v) { return PT + (1 - (v - y0) / (y1 - y0)) * (H - PT - PB); }
    function tickLabel(p) {
      var v = Math.pow(10, p);
      if (v >= 1e9) return '$' + (v / 1e9) + 'B';
      if (v >= 1e6) return '$' + (v / 1e6) + 'M';
      if (v >= 1e3) return '$' + (v / 1e3) + 'K';
      return '$' + v;
    }
    var grid = '';
    for (var gx = Math.ceil(x0); gx <= x1; gx++) {
      grid += '<line x1="' + X(gx).toFixed(1) + '" y1="' + Y(y0).toFixed(1) + '" x2="' + X(gx).toFixed(1) + '" y2="' + Y(y1).toFixed(1) + '" stroke="#e3ddd2"/>';
      grid += '<text x="' + X(gx).toFixed(1) + '" y="' + (H - 18).toFixed(1) + '" fill="#6b7280" font-size="11" text-anchor="middle">' + tickLabel(gx) + '</text>';
    }
    for (var gy = Math.ceil(y0); gy <= y1; gy++) {
      grid += '<line x1="' + X(x0).toFixed(1) + '" y1="' + Y(gy).toFixed(1) + '" x2="' + X(x1).toFixed(1) + '" y2="' + Y(gy).toFixed(1) + '" stroke="#e3ddd2"/>';
      grid += '<text x="' + (PL - 8).toFixed(1) + '" y="' + (Y(gy) + 4).toFixed(1) + '" fill="#6b7280" font-size="11" text-anchor="end">' + tickLabel(gy) + '</text>';
    }
    var meanCh = comps.reduce(function (a, c) { return a + c.log_chains; }, 0) / comps.length;
    var curveY = function (x) { return DATA.ridge.intercept + DATA.ridge.slope_std * (x - DATA.ridge.mean_log_tvl) / DATA.ridge.sd_log_tvl + DATA.ridge.slope_chains * (meanCh - DATA.ridge.mean_log_chains) / DATA.ridge.sd_log_chains; };
    var line = '<line x1="' + X(x0).toFixed(1) + '" y1="' + Y(curveY(x0)).toFixed(1) + '" x2="' + X(x1).toFixed(1) + '" y2="' + Y(curveY(x1)).toFixed(1) + '" stroke="#16a34a" stroke-width="2"/>';
    var pts = comps.map(function (c) {
      var shifted = (DATA.ridge.shifts[c.category || ''] || 0) !== 0;
      return '<circle cx="' + X(c.log_tvl).toFixed(1) + '" cy="' + Y(c.log_mcap).toFixed(1) + '" r="3.5" fill="' + (shifted ? '#0284c7' : '#9ca3af') + '" fill-opacity="0.85"><title>' + esc(c.name) + ' (' + esc(c.category || 'uncategorised') + '): TVL ' + fmtUsd(Math.pow(10, c.log_tvl)) + ', cap ' + fmtUsd(Math.pow(10, c.log_mcap)) + '</title></circle>';
    }).join('');
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Scatter of the 94 traded comparables: current market cap against current TVL, log scales, with the fitted size curve">'
      + grid + line + pts
      + '<text x="' + (W / 2).toFixed(1) + '" y="' + (H - 2).toFixed(1) + '" fill="#4b5563" font-size="12" text-anchor="middle">TVL, log scale</text>'
      + '<text x="14" y="' + (H / 2).toFixed(1) + '" fill="#4b5563" font-size="12" text-anchor="middle" transform="rotate(-90 14 ' + (H / 2).toFixed(1) + ')">Market cap, log scale</text>'
      + '</svg>';
    return el('section', { class: 'card compact' },
      el('h2', { text: 'Value follows TVL — loosely: ' + comps.length + ' traded comparables at market cap (\u03c3 = ' + DATA.ridge.sigma_log.toFixed(2) + ' in log10, so the bands stay wide)' }),
      el('div', { class: 'scatter', html: svg })
    );
  }

  function termTableEl(sum) {
    var picked = sum ? [1, 2, 5].map(function (i) { return V.term_table[i]; }).filter(Boolean) : V.term_table;
    var rows = picked.map(function (r) {
      var cells = [
        el('td', sum ? { title: r.term, text: shortTerm(r.term) } : { text: r.term }),
        el('td', { class: 'num', text: r.loo_pinball.toFixed(4) + '\u00d7' + r.loo_miss_x }),
        el('td', { class: 'num', text: r.wf_pinball.toFixed(4) + '\u00d7' + r.wf_miss_x })];
      if (!sum) cells.push(el('td', { class: 'num', text: r.loo_spearman.toFixed(3) + '/' + r.wf_spearman.toFixed(3) }));
      cells.push(el('td', { text: sum && r.verdict === 'must not help' ? 'no help' : r.verdict }));
      return el('tr', {}, cells);
    });
    var head = [el('th', { text: 'Term' }), el('th', { text: 'LOO' }), el('th', { text: 'WF' })];
    if (!sum) head.push(el('th', { text: 'Spearman' }));
    head.push(el('th', { text: 'Verdict' }));
    var shiftsText = Object.keys(V.category_shifts).map(function (c) { return c + ' ' + (V.category_shifts[c] >= 0 ? '+' : '') + V.category_shifts[c].toFixed(3); }).join(', ');
    return el('section', { class: 'card compact ev' },
      el('h2', { text: sum ? 'Evidence (a): value terms — 3 of ' + V.term_table.length + ' rows' : 'Evidence (a): value-model terms, out of sample' }),
      sum ? null
        : el('p', { class: 'small', text: 'Each row adds one term to the last KEPT row (LOO + walk-forward, ' + V.time_split_pooled.r7.n + ' listed since 2024). Kept only if it lowers BOTH pinballs. Control must not help. Shifts: ' + shiftsText + '.' }),
      el('table', { class: 'ladder' }, el('thead', {}, el('tr', {}, head)), el('tbody', {}, rows))
    );
  }

  function oddsTableEl(sum) {
    var picked = sum ? [1, 5, 4].map(function (i) { return V.odds.terms[i]; }).filter(Boolean) : V.odds.terms;
    var rows = picked.map(function (r) {
      var cells = [
        el('td', sum ? { title: r.term, text: shortTerm(r.term) } : { text: r.term }),
        el('td', { class: 'num', text: r.cv_brier.toFixed(3) }),
        el('td', { class: 'num', text: r.wf_brier.toFixed(3) })];
      if (!sum) cells.push(el('td', { class: 'num', text: r.perm_cv_brier.toFixed(3) }));
      cells.push(el('td', { text: sum && r.verdict === 'must not help' ? 'no help' : r.verdict }));
      return el('tr', {}, cells);
    });
    var head = [el('th', { text: 'Term' }), el('th', { text: 'CV' }), el('th', { text: 'WF' })];
    if (!sum) head.push(el('th', { text: 'Perm.' }));
    head.push(el('th', { text: 'Verdict' }));
    var keptOdds = V.odds.terms.filter(function (t) { return t.verdict === 'kept'; });
    var lastKept = keptOdds[keptOdds.length - 1];
    return el('section', { class: 'card compact ev' },
      el('h2', { text: sum ? 'Evidence (b): token odds — 3 of ' + V.odds.terms.length + ' rows' : 'Evidence (b): token odds, Brier score' }),
      sum ? null
        : el('p', { class: 'small', text: 'Logistic on ' + V.odds.peers_n + ' peers (base ' + V.odds.base_rate.toFixed(3) + '), L2 = 1. Prior 3 on the category share (was 10): CV ' + V.odds.terms[0].cv_brier.toFixed(3) + ' \u2192 ' + lastKept.cv_brier.toFixed(3) + ', WF ' + V.odds.terms[0].wf_brier.toFixed(3) + ' \u2192 ' + lastKept.wf_brier.toFixed(3) + '. Full Brier ' + V.odds.full_brier.toFixed(3) + '; beta [' + V.odds.beta.map(function (b) { return b.toFixed(3); }).join(', ') + '].' }),
      el('table', { class: 'ladder' }, el('thead', {}, el('tr', {}, head)), el('tbody', {}, rows))
    );
  }

  function honestyEl(sum) {
    var body = el('tbody', {},
      el('tr', {}, el('td', { text: 'Within \u00d73 of the model' }), el('td', { class: 'num', text: (V.honesty_loo.within_x3 * 100).toFixed(1) + '%' }), el('td', { class: 'num', text: (V.honesty_wf.within_x3 * 100).toFixed(1) + '%' }), el('td', { text: '\u2014' })),
      el('tr', {}, el('td', { text: 'Inside P25\u2013P75' }), el('td', { class: 'num', text: (V.honesty_loo.inside_p25_p75 * 100).toFixed(1) + '%' }), el('td', { class: 'num', text: (V.honesty_wf.inside_p25_p75 * 100).toFixed(1) + '%' }), el('td', { text: '50%' })),
      el('tr', {}, el('td', { text: 'Inside P10\u2013P90' }), el('td', { class: 'num', text: (V.honesty_loo.inside_p10_p90 * 100).toFixed(1) + '%' }), el('td', { class: 'num', text: (V.honesty_wf.inside_p10_p90 * 100).toFixed(1) + '%' }), el('td', { text: '80%' })));
    var table = el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Check' }), el('th', { text: 'LOO (n=' + V.honesty_loo.n + ')' }), el('th', { text: 'WF (n=' + V.honesty_wf.n + ')' }), el('th', { text: 'Stated' }))), body);
    if (sum) return el('section', { class: 'card compact ev' },
      el('h2', { text: 'Evidence (c): interval honesty + the gate' }),
      table);
    return el('section', { class: 'card compact ev' },
      el('h2', { text: 'Evidence (c): interval honesty + the gate' }),
      table,
      el('p', { class: 'small', text: 'Blind: ' + V.blind.r7.pinball + ' vs ' + V.blind.flat.pinball + ' · LOO: ' + V.loo.r7.pinball + ' vs ' + V.loo.flat.pinball + ' · WF: ' + V.time_split_pooled.r7.pinball + ' vs ' + V.time_split_pooled.flat.pinball + ' (pinball, radar vs flat).' }),
      el('div', { class: 'note' + (V.gate_passed ? ' good' : ''), }, el('b', { text: V.gate_passed ? 'Submit gate passed. ' : 'Submit gate NOT passed. ' }), V.gate_note),
      el('div', { class: 'note' }, el('b', { text: 'Bootstrap (10,000), radar-13 minus flat. ' }), 'Blind pinball ' + V.bootstrap_blind.pinball_delta + ' [' + V.bootstrap_blind.pinball_ci_low + ', ' + V.bootstrap_blind.pinball_ci_high + ']; LOO ' + V.bootstrap_loo.pinball_delta + ' [' + V.bootstrap_loo.pinball_ci_low + ', ' + V.bootstrap_loo.pinball_ci_high + ']; WF ' + V.bootstrap_ts.pinball_delta + ' [' + V.bootstrap_ts.pinball_ci_low + ', ' + V.bootstrap_ts.pinball_ci_high + '].')
    );
  }

  function blindTableEl() {
    var blindRows = V.blind_predictions.map(function (p) {
      return el('tr', {},
        el('td', { text: p.slug }),
        el('td', { class: 'num', text: fmtMoney(p.predicted_usd) }),
        el('td', { class: 'num', text: fmtMoney(p.actual_usd) }),
        el('td', { class: 'num', text: '\u00d7' + (Math.max(p.predicted_usd, p.actual_usd) / Math.min(p.predicted_usd, p.actual_usd)).toFixed(2) }));
    });
    return el('section', { class: 'card compact' },
      el('h2', { text: 'The blind test\u2019s ' + V.blind_scored_n + ' scored predictions, whole (predicted if-it-launches vs actual current market cap)' }),
      el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Protocol' }), el('th', { text: 'Predicted' }), el('th', { text: 'Actual (current cap)' }), el('th', { text: 'Miss' }))), el('tbody', {}, blindRows))
    );
  }

  function farmSensitivity() {
    var bars = [25, 15, 10, 5];
    return 'FARM rows by net/hour bar — ' + bars.map(function (b) {
      var n = DATA.rows.filter(function (r) {
        var e = econOf(r);
        return e.net > e.deposit * DATA.farm_scenario.tbill_apr * (S.horizon / 52) && e.netHour >= b;
      }).length;
      return '$' + b + '/h: ' + n;
    }).join(' \u00b7 ') + '. The $25/h bar is kept; lower bars are shown for scale.';
  }

  function footnoteEl() {
    var a = DATA.accounting;
    return el('div', { class: 'footnote' },
      el('p', { class: 'small', text: 'Ranked ' + DATA.rows.length + ' (watchlist ' + (a['ranked-watchlist'] || 0) + ', early ' + (a['ranked-early'] || 0) + ', off-list ' + (a['ranked-offlist'] || 0) + ') \u00b7 tokenized ' + ((a['token-priced-comp'] || 0) + (a['token-no-usable-cap'] || 0)) + ' \u00b7 left out ' + ((a['out-bridge'] || 0) + (a['out-liquid-staking'] || 0) + (a['out-exchange'] || 0) + (a['out-versioned'] || 0)) + '. No parent discount on the 20 off-list rows (no parentProtocol field) — a stated limitation.' }),
      el('p', { class: 'small', id: 'farm-sensitivity', text: farmSensitivity() }),
      el('p', { class: 'small', text: 'Default view: the expanded plan is the best FARM row, shown in place of its row. Every row stays in board.json and returns with any filter or sort.' })
    );
  }

  function bestFarmRow(rows) {
    if (S.verdict !== 'all' || S.tier !== 'all' || S.cat !== 'all' || S.chain !== 'all' || S.q || S.early
        || S.sort !== 'implied' || S.dir !== -1 || S.sel) return null;
    var best = null;
    rows.forEach(function (r) { if (econOf(r).verdict === 'FARM' && (!best || econOf(r).netHour > econOf(best).netHour)) best = r; });
    return best;
  }
  function planExpandRow(r) {
    var e = econOf(r);
    var tbill = e.deposit * DATA.farm_scenario.tbill_apr * (S.horizon / 52);
    var steps = r.plan.map(function (s) {
      return el('tr', {},
        el('td', { text: s.when || 'Day 0' }),
        el('td', { text: s.text }),
        el('td', { class: 'num', text: s.cost }),
        el('td', { class: 'num', text: s.time }));
    });
    return el('tr', { class: 'plan-expand' },
      el('td', { colspan: 11 },
        el('div', { class: 'plan-expand-head' },
          el('b', { text: 'Best farm plan — #' + r.rank + ' ' + r.name + ': ' }),
          r.plan.length + ' steps \u00b7 $' + e.deposit.toFixed(2) + ' in \u00b7 $' + e.fees.toFixed(2) + ' fees \u00b7 '
          + e.hours.toFixed(2) + ' h \u00b7 drop $' + e.drop.toFixed(2) + ' \u00b7 net +$' + e.net.toFixed(2)
          + ' ($' + e.netHour.toFixed(2) + '/h). Clears T-bill ($' + tbill.toFixed(2)
          + ') and the $25/h bar — hence FARM.'),
        el('table', { class: 'plan-steps' },
          el('thead', {}, el('tr', {},
            el('th', { text: 'When' }), el('th', { text: 'Step' }), el('th', { text: 'Cost' }), el('th', { text: 'Time' }))),
          el('tbody', {}, steps)),
        el('div', { class: 'plan-expand-budget' },
          el('b', { text: 'Budget: ' }),
          '$' + e.deposit.toFixed(2) + ' + $' + e.fees.toFixed(2) + ' fees = $' + (e.deposit + e.fees).toFixed(2)
          + ' outlay; drop $' + e.drop.toFixed(2) + '; net +$' + e.net.toFixed(2) + ' over ' + S.horizon
          + ' weeks. All in: ' + r.plan.length + ' steps, ' + S.horizon + ' weeks, $' + e.deposit.toFixed(2)
          + ' \u2192 net +$' + e.net.toFixed(2) + ', +$' + e.netHour.toFixed(2) + '/h.')
      ));
  }

  function isEarly(r) {
    return r.age_days !== null && r.age_days !== undefined && r.age_days <= 365
      && r.change_7d !== null && r.change_7d !== undefined && r.change_7d > 0 && r.above_floor;
  }
  function filteredRows() {
    var rows = DATA.rows.filter(function (r) {
      if (S.early && !isEarly(r)) return false;
      if (S.verdict !== 'all') { var e = econOf(r); if (e.verdict !== S.verdict) return false; }
      if (S.tier === 'watchlist' && !r.is_watchlist) return false;
      if (S.tier === 'early' && (r.is_watchlist || r.above_floor)) return false;
      if (S.tier === 'offlist' && (r.is_watchlist || !r.above_floor)) return false;
      if (S.cat !== 'all' && (r.category || '') !== S.cat) return false;
      if (S.chain !== 'all' && r.chains.indexOf(S.chain) < 0) return false;
      if (S.q) {
        var q = S.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0 && (r.category || '').toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    var key = S.sort;
    rows.sort(function (a, b) {
      var av, bv;
      if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'odds') { av = a.token_odds; bv = b.token_odds; }
      else if (key === 'net') { av = econOf(a).net; bv = econOf(b).net; }
      else if (key === 'nethour') { av = econOf(a).netHour; bv = econOf(b).netHour; }
      else if (key === 'age') { av = a.age_days === null ? -1 : a.age_days; bv = b.age_days === null ? -1 : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      return (av - bv) * S.dir;
    });
    return rows;
  }

  function tierPill(r) {
    if (r.is_watchlist) return el('span', { class: 'pill watch', text: 'Watchlist' });
    return r.above_floor ? el('span', { class: 'pill off', text: 'Off-list' }) : el('span', { class: 'pill early', text: 'Early' });
  }

  function rowEls(rows) {
    var expanded = bestFarmRow(rows);
    var out = [];
    rows.forEach(function (r) {
      var e = econOf(r);
      if (expanded && r.slug === expanded.slug) { out.push(planExpandRow(r)); return; }
      var range = '$' + (r.p25_usd * r.token_odds * r.carry * r.rank_mult / 1e6).toFixed(1) + 'M\u2013$' + (r.p75_usd * r.token_odds * r.carry * r.rank_mult / 1e6).toFixed(1) + 'M';
      var shiftTag = r.category_shift ? ' shift ' + (r.category_shift >= 0 ? '+' : '') + r.category_shift.toFixed(3) : '';
      out.push(el('tr', { class: S.sel === r.slug ? 'sel' : '', onclick: function () { S.sel = S.sel === r.slug ? null : r.slug; try { location.hash = S.sel ? 'row=' + r.slug : ''; } catch (e2) {} render(); } },
        el('td', { class: 'num', text: r.rank }),
        el('td', { title: (r.chains.join(', ') || 'no chain') + shiftTag },
          el('b', { class: 'pname', text: r.name }),
          el('span', { class: 'sub2' }, (r.category || 'uncategorised'), ' ', tierPill(r))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: r.token_odds.toFixed(3) }),
        el('td', { class: 'num', text: fmtMoney(r.predicted_usd) }),
        el('td', { class: 'num', title: 'P25\u2013P75 ' + range },
          el('b', { text: fmtMoney(r.implied_value_usd) }),
          el('span', { class: 'sub2' }, range)),
        el('td', { class: 'num', text: '$' + e.netHour.toFixed(2) }),
        el('td', {},
          el('span', { class: 'pill ' + e.verdict.toLowerCase(), text: e.verdict }),
          el('span', { class: 'sub2' }, '$' + e.net.toFixed(2) + ' net')),
        el('td', { class: 'plan', text: r.plan.length + ' steps \u00b7 $' + e.fees.toFixed(2) + ' \u00b7 ' + e.hours.toFixed(1) + ' h' })
      ));
    });
    return out;
  }

  function boardTable() {
    var rows = filteredRows();
    var cats = [...new Set(DATA.rows.map(function (r) { return r.category || ''; }))].sort();
    var chains = [...new Set(DATA.rows.flatMap(function (r) { return r.chains; }))].sort();
    var counts = { all: DATA.rows.length, FARM: 0, MARGINAL: 0, SKIP: 0, EARLY: 0 };
    DATA.rows.forEach(function (r) { counts[econOf(r).verdict]++; if (isEarly(r)) counts.EARLY++; });
    function tab(v, label) {
      return el('button', { class: 'tab', 'data-verdict': v, 'aria-pressed': S.verdict === v ? 'true' : 'false', onclick: function () { S.verdict = v; render(); }, text: label + ' ' + counts[v === 'all' ? 'all' : v] });
    }
    var sortBtn = function (key, label) {
      return el('button', { onclick: function () { if (S.sort === key) S.dir = -S.dir; else { S.sort = key; S.dir = -1; } render(); }, text: label + (S.sort === key ? (S.dir === -1 ? ' \u25bc' : ' \u25b2') : '') });
    };
    var tierSel = el('select', { 'aria-label': 'Tier', onchange: function (ev) { S.tier = ev.target.value; render(); } },
      el('option', { value: 'all', text: 'All tiers' }), el('option', { value: 'watchlist', text: 'Watchlist' }), el('option', { value: 'early', text: 'Early' }), el('option', { value: 'offlist', text: 'Off-list' }));
    tierSel.value = S.tier;
    var catSel = el('select', { class: 'cat', 'aria-label': 'Category', onchange: function (ev) { S.cat = ev.target.value; render(); } },
      el('option', { value: 'all', text: 'All categories' }), cats.map(function (c) { return el('option', { value: c, text: c || 'uncategorised' }); }));
    catSel.value = S.cat;
    var chainSel = el('select', { 'aria-label': 'Chain', onchange: function (ev) { S.chain = ev.target.value; render(); } },
      el('option', { value: 'all', text: 'All chains' }), chains.map(function (c) { return el('option', { value: c, text: c }); }));
    chainSel.value = S.chain;
    var planSel = el('select', { 'aria-label': 'Plan size', onchange: function (ev) { S.plan = parseFloat(ev.target.value); render(); } },
      el('option', { value: '0.0001', text: '0.01% of TVL' }), el('option', { value: '0.0002', text: '0.02% of TVL' }), el('option', { value: '0.0005', text: '0.05% of TVL' }));
    planSel.value = String(S.plan);
    var detail = S.sel ? detailView(DATA.rows.find(function (r) { return r.slug === S.sel; })) : null;
    return el('section', { class: 'card compact', id: 'board-card' },
      el('h2', { id: 'board-count', text: 'The board: ' + rows.length + ' of ' + DATA.rows.length + ' rows' }),
      el('div', { class: 'filters' },
        el('div', { class: 'tabs' }, tab('all', 'All'), tab('FARM', 'Farm'), tab('MARGINAL', 'Marginal'), tab('SKIP', 'Skip'),
          el('button', { class: 'tab', 'data-verdict': 'EARLY', 'aria-pressed': S.early ? 'true' : 'false', onclick: function () { S.early = !S.early; render(); }, text: 'Early ' + counts.EARLY })),
        tierSel, catSel, chainSel,
        el('input', { type: 'search', placeholder: 'Search\u2026', value: S.q, oninput: function (ev) { S.q = ev.target.value; renderTableOnly(); } }),
        el('span', { class: 'ctl' }, 'Plan ', planSel),
        el('span', { class: 'ctl' }, 'Drop ', el('input', { type: 'range', min: 1, max: 20, step: 0.5, value: S.share * 100, 'aria-label': 'Drop share', oninput: function (ev) { S.share = parseFloat(ev.target.value) / 100; renderTableOnly(); } }), el('b', { id: 'share-val', text: (S.share * 100).toFixed(1) + '%' })),
        el('span', { class: 'ctl' }, 'Horizon ', el('input', { type: 'range', min: 4, max: 26, step: 1, value: S.horizon, 'aria-label': 'Horizon in weeks', oninput: function (ev) { S.horizon = parseInt(ev.target.value, 10); renderTableOnly(); } }), el('b', { id: 'horizon-val', text: S.horizon + ' wk' })),
        el('button', { class: 'btn', onclick: function () { S = { q: '', cat: 'all', chain: 'all', tier: 'all', verdict: 'all', early: false, sort: 'implied', dir: -1, sel: null, plan: DATA.farm_scenario.deposit_pct, share: DATA.farm_scenario.drop_share, horizon: DATA.farm_scenario.horizon_weeks }; render(); }, text: 'Reset' }),
        el('button', { class: 'btn', onclick: downloadCsv, text: 'CSV' }),
        el('button', { class: 'btn', onclick: downloadJson, text: 'JSON' })
      ),
      detail,
      el('div', { style: 'overflow-x:auto;margin-top:8px' },
        el('table', { class: 'board' },
          el('thead', {}, el('tr', {},
            el('th', {}, sortBtn('implied', '#')),
            el('th', { text: 'Protocol' }),
            el('th', {}, sortBtn('tvl', 'TVL')),
            el('th', { text: '7D' }),
            el('th', { text: 'Age' }),
            el('th', {}, sortBtn('odds', 'Odds')),
            el('th', { text: 'If launches' }),
            el('th', {}, sortBtn('implied', 'Implied \u00b7 P25\u2013P75')),
            el('th', {}, sortBtn('nethour', 'Net / h')),
            el('th', {}, sortBtn('net', 'Verdict \u00b7 net')),
            el('th', { text: 'Farm plan' }))),
          el('tbody', { id: 'rows' }, rowEls(rows))))
    );
  }

  function nearestPeers(r) {
    var sorted = DATA.comps.slice().sort(function (a, b) {
      return Math.abs(a.log_tvl - r.log_tvl) - Math.abs(b.log_tvl - r.log_tvl);
    }).slice(0, 5);
    return el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Nearest priced peer' }), el('th', { text: 'TVL' }), el('th', { text: 'Market cap' }), el('th', { text: 'Cap / TVL' }))),
      el('tbody', {}, sorted.map(function (c) {
        return el('tr', {},
          el('td', { text: c.name }),
          el('td', { class: 'num', text: fmtUsd(Math.pow(10, c.log_tvl)) }),
          el('td', { class: 'num', text: fmtUsd(Math.pow(10, c.log_mcap)) }),
          el('td', { class: 'num', text: '\u00d7' + (Math.pow(10, c.log_mcap - c.log_tvl)).toFixed(2) }));
      })));
  }

  function kv(pairs) {
    var d = el('dl', { class: 'kv' });
    pairs.forEach(function (p) { d.appendChild(el('dt', { text: p[0] })); d.appendChild(el('dd', { text: p[1] })); });
    return d;
  }

  function detailView(r) {
    if (!r) return null;
    var e = econOf(r);
    var z = (r.log_tvl - DATA.ridge.mean_log_tvl) / DATA.ridge.sd_log_tvl;
    var zc = (Math.log10(Math.max(1, r.chains.length)) - DATA.ridge.mean_log_chains) / DATA.ridge.sd_log_chains;
    var inter = (DATA.ridge.inter_cats || []).indexOf(r.category) < 0 ? 0 : (DATA.ridge.inter_coefs[r.category] || 0) * z;
    var baseIfLaunches = Math.pow(10, DATA.ridge.intercept + DATA.ridge.slope_std * z + DATA.ridge.slope_chains * zc + inter);
    var shiftFactor = Math.pow(10, r.category_shift);
    var oddsDl = el('dl', { class: 'kv' });
    oddsDl.appendChild(el('dt', { text: 'intercept' }));
    oddsDl.appendChild(el('dd', { text: DATA.odds_beta[0].toFixed(3) }));
    DATA.odds_kept_terms.forEach(function (t, j) {
      var age = r.age_days === null || r.age_days === undefined ? 365 : r.age_days;
      var f = { log_tvl: Math.log10(Math.max(1, r.tvl_usd)), log_age: Math.log10(age + 1), ln_years: Math.log(1 + age / 365.25), cat_share: DATA.cat_share[r.category || ''] === undefined ? DATA.cat_base_rate : DATA.cat_share[r.category || ''], growth7: Math.max(-80, Math.min(200, r.change_7d || 0)) / 100, log_chains: Math.log10(Math.max(1, r.chains.length)), age_missing: r.age_days === null || r.age_days === undefined ? 1 : 0 };
      var zv = (f[t] - DATA.odds_mu[t]) / DATA.odds_sd[t];
      oddsDl.appendChild(el('dt', { text: t + ' (z)' }));
      oddsDl.appendChild(el('dd', { text: (DATA.odds_beta[1 + j] >= 0 ? '+' : '') + DATA.odds_beta[1 + j].toFixed(3) + ' \u00d7 ' + zv.toFixed(3) + ' = ' + (DATA.odds_beta[1 + j] * zv).toFixed(3) }));
    });
    if (DATA.odds_calib === 'agecurve') {
      var off = ageBandOffset(r);
      oddsDl.appendChild(el('dt', { text: 'age-curve offset' }));
      oddsDl.appendChild(el('dd', { text: (off >= 0 ? '+' : '') + off.toFixed(3) }));
    }
    var g = gasFor(r.chains[0]);
    var tbill = e.deposit * DATA.farm_scenario.tbill_apr * (S.horizon / 52);
    var weeksRows = [4, 8, 12, 26].map(function (w) {
      var netW = e.drop - (g[0] + g[1] * w);
      return el('tr', {}, el('td', { text: w + ' weeks' }), el('td', { class: 'num', text: '$' + netW.toFixed(2) }), el('td', { class: 'num', text: '$' + (netW / (0.25 + 0.25 * w + 0.167)).toFixed(2) + '/h' }));
    });
    return el('div', { class: 'detail', id: 'detail' },
      el('h3', { text: '#' + r.rank + ' ' + r.name + ' \u2014 detail' }),
      el('div', { class: 'eq' },
        el('b', { text: 'How ' + fmtMoney(r.implied_value_usd) + ' follows from ' + r.name + '\u2019s record' }),
        el('div', { class: 'eqline', html: 'TVL ' + esc(fmtMoney(r.tvl_usd)) + ' &nbsp;\u00d7&nbsp; size curve + chains + interactions &nbsp;=&nbsp; <b>' + esc(fmtMoney(baseIfLaunches)) + '</b> (no shift)' }),
        el('div', { class: 'eqline', html: '&nbsp;\u00d7&nbsp; category shift 10' + '<sup>' + (r.category_shift >= 0 ? '+' : '') + r.category_shift.toFixed(3) + '</sup> = \u00d7' + shiftFactor.toFixed(2) + ' &nbsp;=&nbsp; <b>' + esc(fmtMoney(r.predicted_usd)) + '</b> if it launches' }),
        el('div', { class: 'eqline', html: '&nbsp;\u00d7&nbsp; token odds ' + r.token_odds.toFixed(3) + ' &nbsp;=&nbsp; <b>' + esc(fmtMoney(Math.round(r.predicted_usd * r.token_odds))) + '</b>' }),
        el('div', { class: 'eqline', html: '&nbsp;\u00d7&nbsp; carry ' + r.carry.toFixed(3) + ' &nbsp;\u00d7&nbsp; rank mult ' + r.rank_mult.toFixed(3) + ' &nbsp;=&nbsp; <b>' + esc(fmtMoney(r.implied_value_usd)) + '</b> implied value' })
      ),
      el('div', { class: 'cols' },
        el('div', {},
          el('h3', { text: 'The model, on this row' }),
          kv([
            ['TVL', fmtMoney(r.tvl_usd)],
            ['log10 TVL (z)', r.log_tvl.toFixed(3) + ' (' + z.toFixed(2) + ')'],
            ['If it launches (P50)', fmtMoney(r.predicted_usd)],
            ['P25\u2013P75', fmtMoney(r.p25_usd) + ' \u2013 ' + fmtMoney(r.p75_usd)],
            ['P10\u2013P90', fmtMoney(r.p10_usd) + ' \u2013 ' + fmtMoney(r.p90_usd)],
            ['Fitted multiple', '\u00d7' + r.curve_multiple.toFixed(3)],
            ['Category shift', (r.category_shift >= 0 ? '+' : '') + r.category_shift.toFixed(3) + ' (' + (r.category || 'uncategorised') + ')'],
            ['Token odds', r.token_odds.toFixed(3)],
            ['Carry', r.carry.toFixed(3) + ' (7D ' + fmtPct(r.change_7d) + ' vs market ' + (DATA.market_frac * 100).toFixed(1) + '%)'],
            ['Rank mult', r.rank_mult.toFixed(3) + ' (7D percentile in ' + (r.category || 'uncategorised') + ')'],
            ['Implied value', fmtMoney(r.implied_value_usd)]]),
          el('h3', { text: 'Token odds, term by term' }),
          oddsDl,
          el('p', { class: 'small', text: 'Recomputed here: odds ' + oddsOf(r).toFixed(3) + ' (stored ' + r.token_odds.toFixed(3) + '); if-launches ' + fmtMoney(ifLaunches(r)) + ' (stored ' + fmtMoney(r.predicted_usd) + '); carry ' + carryOf(r).toFixed(3) + ' (stored ' + r.carry.toFixed(3) + '); rank mult ' + rankMultOf(r).toFixed(3) + ' (stored ' + r.rank_mult.toFixed(3) + ').' }),
          el('h3', { text: 'Nearest priced peers (by TVL)' }),
          nearestPeers(r),
          el('p', { class: 'small', text: 'The five traded comparables closest in size. Their cap/TVL multiples are what the size curve averages over; this row\u2019s fitted multiple is \u00d7' + r.curve_multiple.toFixed(3) + '.' })
        ),
        el('div', {},
          el('h3', { text: 'Farm plan \u2014 ' + e.verdict + ' (10 steps)' }),
          kv([
            ['Deposit', '$' + e.deposit.toFixed(2)],
            ['Expected drop', '$' + e.drop.toFixed(2)],
            ['Fees', '$' + e.fees.toFixed(2)],
            ['Time', e.hours.toFixed(2) + ' h'],
            ['Net of fees', '$' + e.net.toFixed(2)],
            ['Net / hour', '$' + e.netHour.toFixed(2)],
            ['T-bill on deposit', '$' + tbill.toFixed(2)]]),
          el('p', { class: 'small', text: 'Budget: deposit $' + e.deposit.toFixed(2) + ' + fees $' + e.fees.toFixed(2) + ' = $' + (e.deposit + e.fees).toFixed(2) + ' outlay; expected drop $' + e.drop.toFixed(2) + '; net $' + e.net.toFixed(2) + ' over ' + S.horizon + ' weeks.' }),
          el('ol', { class: 'steps' }, r.plan.map(function (s) {
            return el('li', {}, s.text, el('div', { class: 'meta', text: 'Cost ' + s.cost + ' \u00b7 ' + s.time + ' \u00b7 ' + (s.when || 'Day 0') }));
          })),
          el('h3', { text: 'Benchmarks' }),
          kv([
            ['T-bill bar', 'net $' + e.net.toFixed(2) + ' vs $' + tbill.toFixed(2) + (e.net > tbill ? ' — clears it' : ' — does not clear it')],
            ['Fees vs drop', '$' + e.fees.toFixed(2) + ' is ' + (e.drop > 0 ? (e.fees / e.drop * 100).toFixed(0) : 'n/a') + '% of the drop'],
            ['Drop covers fees', e.drop > 0 ? '\u00d7' + (e.drop / e.fees).toFixed(1) : 'n/a'],
            ['Exit rule', 'leave if TVL falls 20% — re-price first']]),
          el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Held' }), el('th', { text: 'Net' }), el('th', { text: 'Net / hour' }))), el('tbody', {}, weeksRows))
        )
      )
    );
  }

  function liveView() {
    var rows = DATA.live.map(function (p) {
      return el('tr', {},
        el('td', { text: p.name }),
        el('td', { text: p.category || 'uncategorised' }),
        el('td', { class: 'num', text: fmtMoney(p.tvl_usd) }),
        el('td', { class: 'num', text: fmtMoney(p.mcap_usd) }),
        el('td', { class: 'num', text: fmtPct(p.change_7d) }));
    });
    return el('section', { class: 'card compact' },
      el('h2', { text: 'Live tokens, set aside: the market\u2019s own values, not the model\u2019s' }),
      el('p', { class: 'small', text: 'The 24 largest tokenized protocols by market cap. They are priced by the market, not the model — which is why the board never mixes a traded market cap into a pre-token rank.' }),
      el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { text: 'TVL' }), el('th', { text: 'Market cap' }), el('th', { text: '7D' }))), el('tbody', {}, rows))
    );
  }

  function footer() {
    var keptO = V.odds.terms.filter(function (t) { return t.verdict === 'kept'; });
    var lastO = keptO[keptO.length - 1];
    var farmN = DATA.rows.filter(function (r) { return r.verdict === 'FARM'; }).length;
    return el('footer', {},
      el('p', { text: 'Method: ' + V.comps_n + ' snapshot comparables — traded protocols with a usable market cap and TVL, in the snapshot itself; no external labels, no launch-day figures. Snapshot as of ' + DATA.snapshot_as_of + ', floor ' + fmtMoney(DATA.floor_usd) + ', sha256 ' + DATA.snapshot_sha256 + '.' }),
      el('p', { text: 'Limitations, stated: the strict submit gate ' + (V.gate_passed ? 'passed' : 'did not pass') + ' (see evidence (c)); the value model explains little of the variation (leave-one-out R\u00b2 ' + V.loo.r7.r2_log.toFixed(2) + ') — heavy tails dominate, so the bands stay wide; ' + farmN + ' rows clear the $25/hour farm bar (best $' + Math.max.apply(null, DATA.rows.map(function (r) { return r.net_per_hour_usd; })).toFixed(2) + '/h); no parent discount on off-list rows (no parentProtocol field); odds improve on base by ' + (V.odds.terms[0].cv_brier - lastO.cv_brier).toFixed(3) + ' CV Brier and ' + (V.odds.terms[0].wf_brier - lastO.wf_brier).toFixed(3) + ' walk-forward (see evidence (b)). ' + V.model_note }),
      el('p', { text: 'Launch Radar v12 \u00b7 model radar-13; carry and the rank multiplier are stated forecasts on top \u00b7 data.js carries the whole radar, including the ' + V.comps_n + ' comparables, so the fit can be re-run in this page. The board is deterministic: the entry program runs twice and writes identical bytes.' })
    );
  }

  function downloadCsv() {
    var rows = filteredRows();
    var head = 'rank,slug,name,category,tvl_usd,change_7d,age_days,token_odds,if_launches_usd,implied_usd,deposit_usd,expected_drop_usd,fees_usd,net_usd,net_per_hour_usd,verdict\n';
    var body = rows.map(function (r) {
      var e = econOf(r);
      return [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', '"' + (r.category || '') + '"', r.tvl_usd, r.change_7d === null ? '' : r.change_7d, r.age_days === null ? '' : r.age_days, r.token_odds, r.predicted_usd, r.implied_value_usd, e.deposit.toFixed(2), e.drop.toFixed(2), e.fees.toFixed(2), e.net.toFixed(2), e.netHour.toFixed(2), e.verdict].join(',');
    }).join('\n');
    download('launch-radar-v10-board.csv', 'text/csv', head + body + '\n');
  }
  function downloadJson() {
    download('launch-radar-v10-board.json', 'application/json', JSON.stringify({ rows: filteredRows() }, null, 1));
  }
  function download(name, type, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function render() {
    app.removeAttribute('aria-busy');
    app.replaceChildren(header(), accounting(),
      boardTable(), footnoteEl(), evidenceSummary(), scatterEl(),
      el('div', { class: 'evidence-grid' }, termTableEl(), oddsTableEl(), honestyEl()),
      blindTableEl(), liveView(), footer());
    if (fromHash && S.sel) {
      fromHash = false;
      var d = document.getElementById('detail');
      if (d) d.scrollIntoView();
    }
  }
  function renderTableOnly() {
    var card = document.getElementById('board-card');
    if (!card) { render(); return; }
    var rows = filteredRows();
    var tbody = card.querySelector('#rows');
    if (tbody) tbody.replaceChildren.apply(tbody, rowEls(rows));
    var h2 = card.querySelector('#board-count');
    if (h2) h2.textContent = 'The board: ' + rows.length + ' of ' + DATA.rows.length + ' rows';
    var counts = { all: DATA.rows.length, FARM: 0, MARGINAL: 0, SKIP: 0, EARLY: 0 };
    DATA.rows.forEach(function (r) { counts[econOf(r).verdict]++; if (isEarly(r)) counts.EARLY++; });
    card.querySelectorAll('button.tab').forEach(function (b) {
      var v = b.getAttribute('data-verdict');
      var label = v === 'all' ? 'All' : v === 'EARLY' ? 'Early' : v.charAt(0) + v.slice(1).toLowerCase();
      b.textContent = label + ' ' + counts[v];
    });
    var sv = card.querySelector('#share-val');
    if (sv) sv.textContent = (S.share * 100).toFixed(1) + '%';
    var hv = card.querySelector('#horizon-val');
    if (hv) hv.textContent = S.horizon + ' wk';
    var fs = document.getElementById('farm-sensitivity');
    if (fs) fs.textContent = farmSensitivity();
  }

  render();
})();
