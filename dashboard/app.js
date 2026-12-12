// Token Radar console (radar-3). Reads window.RADAR from ../data.js; no network.
// Views: Board (198 ranked, P10-P90, farm verdict per row), Farm verdicts
// (same rows by net $/active-hour), Coverage (all 758 protocols with the rule
// that ranked, set aside or excluded each), Validation (5-fold holdout on the
// protocols that already trade, two fold schemes, calibration, limits), Live.
// Every figure comes from data.js, which main.ts writes from the same model
// that writes board.json, so page and board cannot drift apart. Farm steps
// and economics are read from the row, not re-derived here.
// Hash state (#tab=coverage, #category=Dexs, #p=<slug>) makes each view
// linkable and is how the three screenshots are taken.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', verdict: 'all', tab: 'board', sort: 'implied', dir: -1, selected: null };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtMoney(n) { return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2); }
  function fmtPct(n) { return n === null || n === undefined ? 'n/a' : (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function fmtAge(d) {
    if (d === null || d === undefined) return 'unknown';
    return d >= 365 ? (d / 365).toFixed(1) + 'y' : Math.max(0, Math.round(d)) + 'd';
  }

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
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    ['q', 'category', 'chain', 'verdict', 'tab'].forEach(function (k) { if (params.get(k)) state[k] = params.get(k); });
    if (params.get('p')) state.selected = params.get('p');
    if (state.tab === 'farm') { state.sort = 'netHour'; state.dir = -1; }
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.verdict !== 'all') params.set('verdict', state.verdict);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }

  function positiveFarms() { return DATA.rows.filter(function (r) { return r.farm.net_ev_usd > 0; }); }
  function verdictBadge(r) {
    var v = r.farm.verdict;
    return el('span', { class: 'badge ' + (v === "don't" ? 'dont' : v), text: v.toUpperCase() });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), 'Token Radar'),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: DATA.model_version + ' model' }),
        el('span', { text: 'no network, sealed snapshot only' })));
  }

  function lede() {
    var cov = DATA.coverage, bt = DATA.backtest.schemes[0];
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { html: '<b>' + cov.total + ' accounted for.</b> ' + cov.ranked + ' pre-token protocols ranked by implied value.' }),
        el('p', { html: 'Every protocol in the snapshot is classified: <b>' + cov.ranked + ' ranked</b> (records no token, passes the watchlist product rules, floor removed), <b>' + cov.live + ' already trade</b>, <b>' + cov.excluded + ' excluded</b> as wrapped, staked, bridged, versioned or exchange products. Value is priced off what the market pays for the same kind of protocol per dollar of TVL, shown as a <b>P10-P90 range</b>, backtested out of sample, and every farm plan is costed to a <b>net $/hour verdict</b>.' })),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: cov.watchlist_ranked + ' / ' + cov.watchlist_size }), el('small', { text: 'the $50M floor is a subset of the board' })),
        el('div', { class: 'fact' }, el('span', { text: 'Holdout AUC (mcap >= $100M)' }), el('b', { text: bt.auc_mcap_100m.toFixed(3) }), el('small', { text: '5-fold, n=' + DATA.backtest.n + ' live protocols' })),
        el('div', { class: 'fact' }, el('span', { text: 'P10-P90 interval coverage' }), el('b', { text: Math.round(bt.interval_coverage * 100) + '%' }), el('small', { text: 'nominal 80%, measured out of sample' })),
        el('div', { class: 'fact' }, el('span', { text: 'Farm plans net-positive' }), el('b', { text: positiveFarms().length + ' / ' + cov.ranked }), el('small', { text: 'after gas, time and capital costs' }))));
  }

  function coverageStrip() {
    return el('div', { class: 'coverage', 'aria-label': 'Coverage by reason' },
      DATA.coverage.by_reason.map(function (r) {
        return el('span', { class: 'chip' + (r.reason === 'ranked' ? ' ranked' : ''), html: '<b>' + r.count + '</b> ' + r.reason });
      }));
  }

  function spotlight() {
    return el('section', { class: 'spot', 'aria-label': 'Top four by implied value' },
      DATA.rows.slice(0, 4).map(function (r) {
        return el('button', { class: 'card', type: 'button', onclick: function () { openDetail(r.slug); } },
          el('span', { class: 'rank' + (r.rank === 1 ? ' first' : ''), text: 'Rank ' + r.rank + (r.watchlist ? ' · watchlist' : '') }),
          el('b', { text: r.name }),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) }),
          el('span', { class: 'sub', text: 'implied · P10-P90 ' + fmtUsd(r.implied_p10_usd) + ' to ' + fmtUsd(r.implied_p90_usd) }),
          el('div', { class: 'rowline' },
            el('span', { class: 'sub', text: 'TVL ' + fmtUsd(r.tvl_usd) + ' · ' + fmtPct(r.change_7d) + ' 7d' }),
            verdictBadge(r)));
      }));
  }

  function tabs() {
    var defs = [['board', 'Board'], ['farm', 'Farm verdicts'], ['coverage', 'Coverage ledger'], ['validation', 'Validation'], ['live', 'Live token']];
    return el('div', { class: 'tabs', role: 'tablist' }, defs.map(function (d) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === d[0] ? 'true' : 'false', text: d[1],
        onclick: function () {
          state.tab = d[0];
          if (d[0] === 'farm') { state.sort = 'netHour'; state.dir = -1; }
          if (d[0] === 'board') { state.sort = 'implied'; state.dir = -1; }
          writeHash(); render();
        } });
    }));
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (a, r) { return a.concat(r.chains || []); }, []))).sort();
    function select(id, label, options, value, onChange) {
      var node = el('select', { id: id, 'aria-label': label },
        options.map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
      node.value = value;
      node.addEventListener('change', function () { onChange(node.value); });
      return el('div', { class: 'field' }, el('label', { for: id, text: label }), node);
    }
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); renderTable(); });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      select('category', 'Category', [['all', 'All categories']].concat(categories.map(function (c) { return [c, c]; })), state.category,
        function (v) { state.category = v; writeHash(); renderTable(); }),
      select('chain', 'Chain', [['all', 'All chains']].concat(chains.map(function (c) { return [c, c]; })), state.chain,
        function (v) { state.chain = v; writeHash(); renderTable(); }),
      select('verdict', 'Farm verdict', [['all', 'Any verdict'], ['do', 'DO'], ['marginal', 'MARGINAL'], ["don't", "DON'T"]], state.verdict,
        function (v) { state.verdict = v; writeHash(); renderTable(); }),
      el('span', { class: 'count', id: 'row-count' }));
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.verdict !== 'all' && r.farm.verdict !== state.verdict) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    function value(r) {
      if (key === 'name') return r.name.toLowerCase();
      if (key === 'tvl') return r.tvl_usd;
      if (key === 'growth') return r.change_7d === null ? -Infinity : r.change_7d;
      if (key === 'age') return r.age_days === null ? Infinity : r.age_days;
      if (key === 'comps') return r.model.comps_multiple;
      if (key === 'net') return r.farm.net_ev_usd;
      if (key === 'netHour') return r.farm.net_per_active_hour_usd;
      return r.implied_value_usd;
    }
    return list.slice().sort(function (a, b) {
      var av = value(a), bv = value(b);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.rank - b.rank;
    });
  }
  function sortHeader(key, label, numeric) {
    return el('th', { scope: 'col', class: numeric ? 'num' : null },
      el('button', { type: 'button', text: label + (state.sort === key ? (state.dir < 0 ? ' v' : ' ^') : ''),
        onclick: function () {
          if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; }
          renderTable();
        } }));
  }

  function boardTable() {
    var list = sortedRows(filteredRows());
    var count = document.getElementById('row-count');
    if (count) count.textContent = list.length + ' of ' + DATA.rows.length + ' ranked rows shown';
    if (list.length === 0) {
      return el('div', { class: 'panel empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters',
          onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; writeHash(); render(); } }));
    }
    var max = DATA.rows[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      tbody.appendChild(el('tr', { 'data-slug': r.slug, tabindex: '0',
          onclick: function () { openDetail(r.slug); },
          onkeydown: function (e) { if (e.key === 'Enter') openDetail(r.slug); } },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + (r.chains.slice(0, 2).join(', ') || 'unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: r.model.comps_multiple.toFixed(2) + 'x' }),
        el('td', null,
          el('div', { class: 'bar' }, el('i', { class: r.rank === 1 ? 'first' : null, style: 'width:' + Math.max(3, Math.round(r.implied_value_usd / max * 100)) + '%' })),
          el('span', { text: fmtUsd(r.implied_value_usd) }),
          el('span', { class: 'range', text: '  ' + fmtUsd(r.implied_p10_usd) + '–' + fmtUsd(r.implied_p90_usd) })),
        el('td', null, verdictBadge(r),
          el('span', { class: 'range', text: ' ' + fmtMoney(r.farm.net_per_active_hour_usd) + '/h' })),
        el('td', null, r.watchlist
          ? el('span', { class: 'badge watch', text: 'watchlist' })
          : r.tvl_usd >= DATA.floor_usd
            ? el('span', { class: 'badge flag', text: 'above floor, verify parent' })
            : el('span', { class: 'badge', text: 'early' }))));
    });
    var caption = state.tab === 'farm'
      ? 'Farm verdicts, best net $/active-hour first. Gross EV is conditional on a launch at implied value; costs are gas, time at $' +
        DATA.farm_assumptions.time_value_usd_per_hour + '/h, capital and slippage. Select a row for the full costing.'
      : DATA.ranking_basis + ' Select a row for its equation, range and costed farm plan.';
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null,
        el('caption', { class: 'sub', text: caption }),
        el('thead', null, el('tr', null,
          sortHeader('implied', 'Rank', true), sortHeader('name', 'Protocol'),
          sortHeader('tvl', 'TVL', true), sortHeader('growth', '7d', true),
          sortHeader('age', 'Age', true), sortHeader('comps', 'Comps', true),
          sortHeader('implied', 'Implied value (P10–P90)'),
          sortHeader('netHour', 'Farm verdict · net/h'),
          el('th', { scope: 'col', text: 'Source' }))),
        tbody)));
  }

  function coverageTable() {
    var q = state.q.trim().toLowerCase();
    var list = DATA.ledger.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, r.status, r.reason].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    var count = document.getElementById('row-count');
    if (count) count.textContent = list.length + ' of ' + DATA.ledger.length + ' protocols shown';
    var tbody = el('tbody');
    list.slice(0, 400).forEach(function (r) {
      tbody.appendChild(el('tr', r.rank ? { 'data-slug': r.slug, tabindex: '0', onclick: function () { openDetail(r.slug); } } : null,
        el('td', { class: 'num', text: r.rank ? '#' + r.rank : '—' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + (r.watchlist ? ' · watchlist' : '') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', null, el('span', { class: 'badge ' + (r.status === 'ranked' ? 'watch' : ''), text: r.status })),
        el('td', { class: 'sub', text: r.reason })));
    });
    return el('div', { class: 'panel' },
      el('h2', { text: 'Coverage ledger: all ' + DATA.coverage.total + ' protocols' }),
      el('p', { class: 'sub', text: DATA.coverage.ranked + ' ranked + ' + DATA.coverage.live + ' live + ' + DATA.coverage.excluded +
        ' excluded = ' + DATA.coverage.total + '. Nothing is silently dropped: each row names the rule that decided it. ' +
        (list.length > 400 ? 'Showing the first 400; search to narrow.' : '') }),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', class: 'num', text: 'Rank' }), el('th', { scope: 'col', text: 'Protocol' }),
          el('th', { scope: 'col', class: 'num', text: 'TVL' }), el('th', { scope: 'col', text: 'Status' }),
          el('th', { scope: 'col', text: 'Reason' }))),
        tbody)));
  }

  function validationPanel() {
    var bt = DATA.backtest, m = DATA.model;
    function schemeRow(s) {
      return el('tr', null,
        el('td', { text: s.scheme }),
        el('td', { class: 'num', text: s.auc_mcap_100m.toFixed(3) }),
        el('td', { class: 'num', text: s.auc_mcap_10m.toFixed(3) }),
        el('td', { class: 'num', text: s.spearman.toFixed(3) }),
        el('td', { class: 'num', text: s.median_abs_log10_error.toFixed(2) }),
        el('td', { class: 'num', text: Math.round(s.within_3x_share * 100) + '%' }),
        el('td', { class: 'num', text: s.median_pred_over_actual.toFixed(2) + 'x' }),
        el('td', { class: 'num', text: Math.round(s.interval_coverage * 100) + '%' }));
    }
    return el('div', null,
      el('section', { class: 'panel' },
        el('h2', { text: 'Holdout backtest: does the pricing function recover tokens that already trade?' }),
        el('p', { class: 'sub', text: 'Universe: ' + bt.universe + ' (n=' + bt.n + ', ' + bt.positives_100m +
          ' at or above $100M). Five folds; category comps are rebuilt from the training folds only, so a protocol never prices itself. ' +
          'Two fold assignments, so no single split carries the claim. TVL alone scores AUC ' + bt.tvl_only_auc_100m.toFixed(3) +
          ' on the same task: size does most of the work, and the model says so.' }),
        el('div', { class: 'table-wrap' }, el('table', null,
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Fold scheme' }),
            el('th', { scope: 'col', class: 'num', text: 'AUC >=$100M' }),
            el('th', { scope: 'col', class: 'num', text: 'AUC >=$10M' }),
            el('th', { scope: 'col', class: 'num', text: 'Spearman' }),
            el('th', { scope: 'col', class: 'num', text: 'Median |log10 err|' }),
            el('th', { scope: 'col', class: 'num', text: 'Within 3x' }),
            el('th', { scope: 'col', class: 'num', text: 'Median pred/actual' }),
            el('th', { scope: 'col', class: 'num', text: 'P10-P90 coverage' }))),
          el('tbody', null, bt.schemes.map(schemeRow)))),
        el('p', { class: 'warn', text: bt.limitation })),
      el('div', { class: 'grid2' },
        el('section', { class: 'panel' },
          el('h2', { text: 'Calibration by predicted quintile' }),
          el('p', { class: 'sub', text: 'Median predicted vs median actual market cap, out of sample (slug-order folds). The model over-prices the top quintile and under-prices the bottom: read implied value as scale, not price.' }),
          el('table', null,
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Quintile' }), el('th', { scope: 'col', class: 'num', text: 'n' }),
              el('th', { scope: 'col', class: 'num', text: 'Median predicted' }),
              el('th', { scope: 'col', class: 'num', text: 'Median actual' }))),
            el('tbody', null, bt.calibration.map(function (c) {
              return el('tr', null,
                el('td', { text: 'Q' + c.quintile }), el('td', { class: 'num', text: String(c.n) }),
                el('td', { class: 'num', text: fmtUsd(c.median_predicted_usd) }),
                el('td', { class: 'num', text: fmtUsd(c.median_actual_usd) }));
            })))),
        el('section', { class: 'panel' },
          el('h2', { text: 'How implied value is computed' }),
          el('div', { class: 'formula', text: 'implied = TVL x comps x (1 + clamp(7d,-50,150)/100 x ' + m.growth_weight +
            ') x (' + m.maturity_floor + ' + min(age,1095)/1095 x ' + m.maturity_range + ') x (1 + ' + m.breadth_step + ' x min(chains-1,4))' }),
          el('p', { class: 'sub', text: 'comps = category median mcap/TVL among live-token protocols, ratios winsorised at ' +
            m.ratio_winsor_cap + 'x, shrunk toward the global median (' + DATA.global_comps.toFixed(2) + 'x, prior weight ' +
            m.comps_prior_weight + '), clamped [' + m.comps_floor + ', ' + m.comps_cap + ']. P10/P90 use the category P10/P90 multiple, shrunk the same way. ' +
            'Adjustment weights are half of radar-2: the holdout ablation showed full weights hurt out-of-sample rank correlation.' }),
          el('p', { class: 'sub', text: DATA.ranking_basis }))));
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + r.chains.slice(0, 2).join(', ') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.mcap_tvl === null ? 'n/a' : r.mcap_tvl.toFixed(3) + 'x' }),
        el('td', null, el('span', { class: 'badge', text: 'already trades' }))));
    });
    return el('div', { class: 'panel' },
      el('h2', { text: 'Live token: the comparables' }),
      el('p', { class: 'sub', text: 'Top ' + DATA.live.length + ' of ' + DATA.coverage.live +
        ' protocols that already record a token, by market cap. Their mcap/TVL is what prices the board; they are never ranked as candidates.' }),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', class: 'num', text: 'TVL' }),
          el('th', { scope: 'col', class: 'num', text: 'Market cap' }), el('th', { scope: 'col', class: 'num', text: 'Mcap/TVL' }),
          el('th', { scope: 'col', text: 'Status' }))),
        tbody)));
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var r = DATA.rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    state.selected = slug; writeHash();
    var f = r.farm, a = DATA.farm_assumptions;
    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'sub', text: 'Rank ' + r.rank + ' of ' + DATA.rows.length + (r.watchlist ? ' · watchlist' : '') }),
        el('h2', { id: 'detail-title', text: r.name }),
        el('p', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains.join(', ') || 'an unnamed chain') + ' · records no token' })),
      el('button', { class: 'close', type: 'button', text: 'Close', onclick: function () { dialog.close(); } })));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value and range' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(r.tvl_usd) })),
        el('div', null, el('span', { text: 'Comps (' + r.model.comps_live_count + ' live in category)' }), el('b', { text: r.model.comps_multiple.toFixed(3) + 'x' })),
        el('div', null, el('span', { text: 'Growth x maturity x breadth' }),
          el('b', { text: r.model.growth_multiplier.toFixed(2) + ' x ' + r.model.maturity_multiplier.toFixed(2) + ' x ' + r.model.breadth_multiplier.toFixed(2) })),
        el('div', { class: 'total' }, el('span', { text: 'Implied (rank basis)' }), el('b', { text: fmtUsd(r.implied_value_usd) })),
        el('div', null, el('span', { text: 'P10' }), el('b', { text: fmtUsd(r.implied_p10_usd) })),
        el('div', null, el('span', { text: 'P90' }), el('b', { text: fmtUsd(r.implied_p90_usd) })),
        el('div', null, el('span', { text: '7d TVL change' }), el('b', { text: fmtPct(r.change_7d) })),
        el('div', null, el('span', { text: 'Age, no token' }), el('b', { text: fmtAge(r.age_days) }))),
      el('p', { class: 'sub', text: 'Range = same product at the category P10/P90 mcap/TVL multiple. Out of sample, that interval contained the actual market cap ' +
        Math.round(DATA.backtest.schemes[0].interval_coverage * 100) + '% of the time (nominal 80%). An estimate of scale, not a price or a launch prediction.' })));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { html: 'Farm plan: ' + f.verdict.toUpperCase() + ' — net ' + fmtMoney(f.net_ev_usd) + ' (' + fmtMoney(f.net_per_active_hour_usd) + ' per active hour)' }),
      el('div', { class: 'kv' },
        el('span', { text: 'Capital / chain / hold' }), el('b', { text: '$' + f.capital_usd + ' on ' + f.chain + ', ' + f.hold_days + ' days, ' + f.transactions + ' transactions' }),
        el('span', { text: 'Gas' }), el('b', { text: fmtMoney(f.gas_usd) }),
        el('span', { text: 'Active time (' + f.active_minutes + ' min at $' + a.time_value_usd_per_hour + '/h)' }), el('b', { text: fmtMoney(f.time_cost_usd) }),
        el('span', { text: 'Capital cost + slippage' }), el('b', { text: fmtMoney(f.capital_cost_usd + f.slippage_usd) }),
        el('span', { text: 'All-in cost' }), el('b', { text: fmtMoney(f.total_cost_usd) }),
        el('span', { text: 'Conditional gross EV' }), el('b', { text: fmtMoney(f.gross_ev_usd) })),
      el('p', { class: 'sub', text: 'Gross EV assumes a launch at implied value, ' + Math.round(a.community_alloc * 100) +
        '% to early users spread over ' + (a.eligible_tvl_share * 100) + '% of TVL farming for it, with a ' +
        Math.round(a.eligibility_haircut * 100) + '% eligibility factor. Change those assumptions and the verdict moves; they are stated so you can.' }),
      el('ol', { class: 'steps' }, r.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        return el('li', null, el('b', { text: at >= 0 ? s.slice(0, at) : s }),
          el('span', { class: 'cost', text: at >= 0 ? s.slice(at + 1) : '' }));
      }))));
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }

  var tableHost = null;
  function renderTable() {
    if (!tableHost) return;
    tableHost.textContent = '';
    tableHost.appendChild(
      state.tab === 'coverage' ? coverageTable() :
      state.tab === 'validation' ? validationPanel() :
      state.tab === 'live' ? liveTable() : boardTable());
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(coverageStrip());
    shell.appendChild(spotlight());
    shell.appendChild(tabs());
    if (state.tab !== 'validation') shell.appendChild(controls());
    tableHost = el('div');
    shell.appendChild(tableHost);
    shell.appendChild(el('footer', { class: 'foot' },
      el('span', { text: 'Data: ' + DATA.source + ' Snapshot ' + DATA.as_of + '. "Records no token" is DefiLlama\'s record, not proof a token does not exist.' }),
      el('span', { text: 'Implied value is a model estimate with a stated range. Not a price, a launch prediction, or financial advice.' })));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    renderTable();
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
})();
