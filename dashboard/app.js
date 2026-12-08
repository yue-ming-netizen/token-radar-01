// Token Radar dashboard (model radar-2). Reads window.RADAR, written beside
// dashboard/ by main.ts, and renders the ranked board, filters, sorting, a
// per-protocol detail view with the value breakdown and farm plan, and the
// live-token comparison set. No network: every byte shown is in data.js.
(function () {
  "use strict";
  var DATA = window.RADAR;
  var app = document.getElementById("board");
  if (!DATA || !app) return;
  app.setAttribute("aria-busy", "false");

  var state = { q: "", category: "all", watchlistOnly: false, tab: "pre", sort: "implied", dir: -1, selected: null };
  var rows = DATA.rows || [];
  var live = DATA.live || [];

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return "n/a";
    if (Math.abs(n) >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (Math.abs(n) >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
    if (Math.abs(n) >= 1e3) return "$" + Math.round(n / 1e3) + "K";
    return "$" + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return "n/a";
    return (n > 0 ? "+" : "") + n.toFixed(1) + "%";
  }
  function fmtAge(d) {
    if (d === null || d === undefined) return "unknown";
    if (d >= 365) return (d / 365).toFixed(1) + "y";
    return Math.max(0, Math.round(d)) + "d";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  // The model, recomputed here from the snapshot figures the row carries, so
  // the page's arithmetic and board.json's number are visibly the same:
  // implied = TVL x peerMultiple x growth x maturity x odds.
  function impliedOf(r) {
    var growth = 1 + (Math.min(150, Math.max(-50, r.change7d === null ? 0 : r.change7d)) / 100) * 0.4;
    var age = r.ageDays === null ? 365 : r.ageDays;
    var maturity = 0.7 + (Math.min(age, 1460) / 1460) * 0.5;
    var odds = Math.min(1.0, Math.max(0.6, 0.6 + (0.4 * Math.log10(Math.max(r.tvl, 1000000) / 1000000)) / 3));
    return Math.max(1, Math.round(r.tvl * r.peerMultiple * growth * maturity * odds));
  }

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== undefined) n.innerHTML = html;
    return n;
  }

  function categories() {
    var seen = {};
    rows.forEach(function (r) { seen[r.category || "Uncategorized"] = true; });
    return Object.keys(seen).sort();
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.watchlistOnly && !r.watchlist) return false;
      if (state.category !== "all" && (r.category || "Uncategorized") !== state.category) return false;
      if (q && (r.name + " " + r.slug + " " + (r.category || "")).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var key = state.sort;
    list.sort(function (a, b) {
      var va = key === "implied" ? a.implied : key === "tvl" ? a.tvl : key === "growth" ? (a.change7d || 0) : (a.ageDays === null ? 365 : a.ageDays);
      var vb = key === "implied" ? b.implied : key === "tvl" ? b.tvl : key === "growth" ? (b.change7d || 0) : (b.ageDays === null ? 365 : b.ageDays);
      return (va - vb) * state.dir;
    });
    return list;
  }

  function renderDetail(r) {
    var d = el("section", "detail");
    var check = impliedOf(r);
    var agree = check === r.implied ? "page recomputes the same number" : "page recomputes " + fmtUsd(check);
    d.innerHTML =
      "<h2>" + esc(r.name) + (r.watchlist ? '<span class="badge">watchlist</span>' : "") + "</h2>" +
      '<div class="meta">Rank #' + r.rank + " &middot; " + esc(r.category || "Uncategorized") + " &middot; chains: " +
      esc((r.chains || []).join(", ") || "n/a") + " &middot; snapshot " + esc(DATA.asOf) + "</div>" +
      '<div class="breakdown">' +
      "<div><div class='v'>" + fmtUsd(r.implied) + "</div><div class='k'>implied value (" + esc(agree) + ")</div></div>" +
      "<div><div class='v'>" + fmtUsd(r.tvl) + "</div><div class='k'>TVL</div></div>" +
      "<div><div class='v'>" + r.peerMultiple.toFixed(2) + "x</div><div class='k'>peer multiple (" + esc(r.category || "Uncategorized") + " median mcap/TVL)</div></div>" +
      "<div><div class='v'>" + fmtUsd(r.base) + "</div><div class='k'>base = TVL x peer multiple</div></div>" +
      "<div><div class='v'>" + r.growthMult.toFixed(2) + "x</div><div class='k'>growth (" + fmtPct(r.change7d) + " in 7d)</div></div>" +
      "<div><div class='v'>" + r.maturityMult.toFixed(2) + "x</div><div class='k'>maturity (" + fmtAge(r.ageDays) + " with no token recorded)</div></div>" +
      "<div><div class='v'>" + r.oddsMult.toFixed(2) + "x</div><div class='k'>launch-odds factor</div></div>" +
      "</div>" +
      "<h3>Farm plan — concrete steps, cost and time</h3><ol>" +
      r.steps.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("") +
      "</ol>" +
      "<p class='note'>The snapshot records no token for this protocol; that is not proof it has none. " +
      "Implied value is this radar's own claim from the snapshot's figures, never a promise of a launch or a payout.</p>";
    return d;
  }

  function render() {
    app.innerHTML = "";
    var wrap = el("div", "wrap");
    var head = el("header");
    head.innerHTML =
      "<h1>Token Radar <b>radar-2</b></h1>" +
      "<p class='sub'>Pre-token protocols ranked by peer-calibrated implied value. A protocol is worth what " +
      "the market already pays, per dollar of TVL, for protocols in its own category that do have a token — " +
      "not a flat multiple for everyone. Snapshot " + esc(DATA.asOf) + "; " + rows.length + " rows.</p>";
    wrap.appendChild(head);

    var stats = el("div", "stats");
    var top = rows[0];
    stats.innerHTML =
      "<div class='stat'><div class='v'>" + rows.length + "</div><div class='k'>ranked rows</div></div>" +
      "<div class='stat'><div class='v'>" + DATA.watchlistSize + "</div><div class='k'>watchlist covered</div></div>" +
      "<div class='stat'><div class='v'>" + fmtUsd(top ? top.implied : 0) + "</div><div class='k'>top implied value</div></div>" +
      "<div class='stat'><div class='v'>" + DATA.globalPeerMedian.toFixed(2) + "x</div><div class='k'>global peer median</div></div>";
    wrap.appendChild(stats);

    var model = el("div", "model");
    model.innerHTML = "<b>How the number is built.</b> <code>implied = TVL &times; peer multiple &times; growth &times; maturity &times; odds</code>. " +
      "Peer multiple is the median market-cap / TVL of live-token protocols in the same category, used only when the category has at least 3 live peers; " +
      "thin categories fall back to the global median (" + DATA.globalPeerMedian.toFixed(2) + "x), because a single peer at 400x is one outlier's opinion, not a price. " +
      "Growth clamps the 7-day TVL change to [-50%, +150%] at 0.4 weight; maturity rises with days listed with no token recorded, to 1.2x at 4 years; " +
      "odds rises with TVL, 0.6x to 1.0x. Wrapped, staked, bridged and exchange products are never ranked: they are not launches to farm. " +
      "No name is ever special-cased.";
    wrap.appendChild(model);

    var tabs = el("div", "tabs");
    [["pre", "Pre-token board (" + rows.length + ")"], ["live", "Already trading (" + live.length + ")"]].forEach(function (t) {
      var b = el("button", state.tab === t[0] ? "on" : "", esc(t[1]));
      b.addEventListener("click", function () { state.tab = t[0]; state.selected = null; render(); });
      tabs.appendChild(b);
    });
    wrap.appendChild(tabs);

    if (state.tab === "live") {
      var lt = el("table");
      lt.innerHTML = "<thead><tr><th>#</th><th>Protocol</th><th>Category</th><th class='num'>TVL</th><th class='num'>Market cap</th><th class='num'>mcap / TVL</th></tr></thead>";
      var lb = el("tbody");
      live.forEach(function (p, i) {
        var tr = el("tr");
        tr.innerHTML = "<td>" + (i + 1) + "</td><td><span class='name'>" + esc(p.name) + "</span></td><td>" +
          esc(p.category || "—") + "</td><td class='num'>" + fmtUsd(p.tvl_usd) + "</td><td class='num'>" +
          fmtUsd(p.mcap_usd) + "</td><td class='num'>" + p.multiple.toFixed(2) + "x</td>";
        lb.appendChild(tr);
      });
      lt.appendChild(lb);
      wrap.appendChild(lt);
      wrap.appendChild(el("p", "note", "These protocols already trade, so they are never ranked — they are the market evidence the peer multiples are built from."));
      app.appendChild(wrap);
      return;
    }

    var ctl = el("div", "controls");
    var q = el("input"); q.type = "search"; q.placeholder = "Search name or slug…"; q.value = state.q;
    q.setAttribute("aria-label", "Search protocols");
    q.addEventListener("input", function () { state.q = q.value; render(); });
    var sel = el("select"); sel.setAttribute("aria-label", "Category");
    sel.innerHTML = "<option value='all'>All categories</option>" + categories().map(function (c) {
      return "<option value='" + esc(c) + "'" + (state.category === c ? " selected" : "") + ">" + esc(c) + "</option>";
    }).join("");
    sel.addEventListener("change", function () { state.category = sel.value; render(); });
    var sort = el("select"); sort.setAttribute("aria-label", "Sort by");
    [["implied", "Sort: implied value"], ["tvl", "Sort: TVL"], ["growth", "Sort: 7d growth"], ["age", "Sort: age"]].forEach(function (o) {
      var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1];
      if (state.sort === o[0]) op.selected = true;
      sort.appendChild(op);
    });
    sort.addEventListener("change", function () { state.sort = sort.value; render(); });
    var wl = el("button", state.watchlistOnly ? "on" : "", "Watchlist only");
    wl.addEventListener("click", function () { state.watchlistOnly = !state.watchlistOnly; render(); });
    ctl.appendChild(q); ctl.appendChild(sel); ctl.appendChild(sort); ctl.appendChild(wl);
    wrap.appendChild(ctl);

    var list = filtered();
    if (state.selected) {
      var selRow = rows.filter(function (r) { return r.slug === state.selected; })[0];
      if (selRow) wrap.appendChild(renderDetail(selRow));
    }

    var table = el("table");
    var thead = el("thead");
    thead.innerHTML = "<tr><th>#</th><th>Protocol</th><th class='num'>Implied value</th><th class='num'>TVL</th><th class='num'>7d</th><th class='num'>Peer mult.</th></tr>";
    table.appendChild(thead);
    var tb = el("tbody");
    if (list.length === 0) {
      var tr0 = el("tr"); tr0.innerHTML = "<td colspan='6' class='empty'>No protocols match this filter.</td>";
      tb.appendChild(tr0);
    }
    list.forEach(function (r) {
      var tr = el("tr", state.selected === r.slug ? "sel" : "");
      var chg = r.change7d === null ? "n/a" : fmtPct(r.change7d);
      var cls = r.change7d === null ? "" : r.change7d >= 0 ? "pos" : "neg";
      tr.innerHTML = "<td>" + r.rank + "</td><td><span class='name'>" + esc(r.name) + "</span>" +
        "<div class='cat'>" + esc(r.category || "Uncategorized") + (r.watchlist ? '<span class="badge">watchlist</span>' : "") + "</div></td>" +
        "<td class='num'><b>" + fmtUsd(r.implied) + "</b></td><td class='num'>" + fmtUsd(r.tvl) + "</td>" +
        "<td class='num " + cls + "'>" + chg + "</td><td class='num'>" + r.peerMultiple.toFixed(2) + "x</td>";
      tr.addEventListener("click", function () {
        state.selected = state.selected === r.slug ? null : r.slug;
        render();
        if (state.selected) {
          var d = wrap.querySelector(".detail");
          if (d) d.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    wrap.appendChild(table);
    wrap.appendChild(el("p", "note", "Showing " + list.length + " of " + rows.length + " rows. Click a row for its value breakdown and farm plan. " +
      "Implied values are this radar's claims from the sealed snapshot of " + esc(DATA.asOf) + "; they predict no launch date."));
    app.appendChild(wrap);
  }
  render();
})();
