/* Page wiring for the machine hour-rate calculator. Logic lives in costing.js. No network. */
(function () {
  "use strict";
  var C = window.Costing;
  var KEY = "omsme-mhr-v1";
  var LOCALE = { INR: "en-IN", PHP: "en-PH" };
  var SYM = { INR: "₹", PHP: "₱" };

  var EXAMPLE = {
    cur: "INR",
    shop: { daysPerYear: "300", shiftsPerDay: "1", hoursPerShift: "8", interestPct: "10",
      rentMonthly: "20000", indirectMonthly: "30000", overheadMonthly: "10000", quotedRate: "300" },
    machines: [
      { name: "CNC turning centre", cost: "1500000", salvage: "150000", lifeYears: "10", kw: "15", loadPct: "60",
        tariff: "9", maintenanceAnnual: "45000", operatorMonthly: "18000", areaSqm: "20",
        consumablesPerHour: "25", utilPct: "75" },
      { name: "Conventional lathe", cost: "300000", salvage: "30000", lifeYears: "15", kw: "5", loadPct: "50",
        tariff: "9", maintenanceAnnual: "12000", operatorMonthly: "15000", areaSqm: "10",
        consumablesPerHour: "10", utilPct: "50" }
    ]
  };

  function blankMachine(n) {
    var m = { name: "Machine " + n };
    Object.keys(C.MACHINE_FIELDS).forEach(function (k) { m[k] = ""; });
    return m;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.shop && Array.isArray(s.machines)) return s;
    } catch (e) { /* storage blocked or corrupt: fall back to the example */ }
    return clone(EXAMPLE);
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode */ } }

  var state = load();
  if (!SYM[state.cur]) state.cur = "INR";

  function money(p) {
    return new Intl.NumberFormat(LOCALE[state.cur], { style: "currency", currency: state.cur })
      .format(C.toDecimalString(p, 2)); // exact decimal string, no float
  }
  function dec(vS, digits) {
    return new Intl.NumberFormat(LOCALE[state.cur], { maximumFractionDigits: digits })
      .format(C.toDecimalString(vS, 4));
  }
  function hours(vS) { return dec(vS, 0) + " h"; }
  function pct(vS) { return dec(vS, 1) + "%"; }
  function beText(r) {
    if (state.shop.quotedRate === "" || r.quotedGap === null) return "enter the rate you quote today";
    if (r.breakEvenUtilPctS === null) return "never — the rate does not cover running cost";
    var s = pct(r.breakEvenUtilPctS) + " (" + hours(r.breakEvenHoursS) + ")";
    return r.breakEvenUtilPctS > 100n * C.S ? s + " — cannot break even" : s;
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function row(tbody, label, value, cls) {
    var tr = el("tr", cls);
    tr.appendChild(el("td", null, label));
    tr.appendChild(el("td", "num", value));
    tbody.appendChild(tr);
  }

  // ---- inputs ----
  var shopInputs = document.querySelectorAll("[data-shop]");
  function fillShop() {
    for (var i = 0; i < shopInputs.length; i++) shopInputs[i].value = state.shop[shopInputs[i].getAttribute("data-shop")] || "";
  }
  for (var i = 0; i < shopInputs.length; i++) {
    shopInputs[i].addEventListener("input", function (e) {
      state.shop[e.target.getAttribute("data-shop")] = e.target.value;
      update();
    });
  }

  var mbox = document.getElementById("machines");
  var tpl = document.getElementById("machine-tpl");
  var seq = 0;

  function renderMachines() {
    mbox.textContent = "";
    state.machines.forEach(function (m, idx) {
      var node = tpl.content.firstElementChild.cloneNode(true);
      var uid = "m" + (seq++);
      var labels = node.querySelectorAll("label[data-for]");
      for (var j = 0; j < labels.length; j++) labels[j].htmlFor = uid + "-" + labels[j].getAttribute("data-for");
      var inputs = node.querySelectorAll("[data-m]");
      for (var k = 0; k < inputs.length; k++) {
        var f = inputs[k].getAttribute("data-m");
        inputs[k].id = uid + "-" + f;
        inputs[k].value = m[f] || "";
        inputs[k].addEventListener("input", (function (field) {
          return function (e) { state.machines[idx][field] = e.target.value; update(); };
        })(f));
      }
      var rm = node.querySelector(".rm");
      rm.setAttribute("aria-label", "Remove " + (m.name || "machine"));
      rm.addEventListener("click", function () {
        state.machines.splice(idx, 1);
        renderMachines();
        update();
      });
      mbox.appendChild(node);
    });
    paintSymbols();
  }

  function paintSymbols() {
    var spans = document.querySelectorAll(".cursym");
    for (var i = 0; i < spans.length; i++) spans[i].textContent = SYM[state.cur];
    var btns = document.querySelectorAll("[data-cur]");
    for (var j = 0; j < btns.length; j++) btns[j].setAttribute("aria-pressed", btns[j].getAttribute("data-cur") === state.cur ? "true" : "false");
  }

  // ---- outputs ----
  var out = {
    errors: document.getElementById("errors"),
    rate: document.getElementById("shop-rate"),
    sub: document.getElementById("shop-sub"),
    summary: document.getElementById("summary"),
    buildup: document.getElementById("buildup")
  };

  function update() {
    save();
    var r = C.compute(state);
    var cards = mbox.querySelectorAll(".machine");
    out.summary.textContent = "";
    out.buildup.textContent = "";
    for (var c = 0; c < cards.length; c++) cards[c].querySelector(".mres").textContent = "";

    if (r.errors.length) {
      out.errors.hidden = false;
      out.errors.textContent = "";
      out.errors.appendChild(el("strong", null, "Fix these to see the rate:"));
      var ul = el("ul");
      r.errors.forEach(function (e) { ul.appendChild(el("li", null, e)); });
      out.errors.appendChild(ul);
      out.rate.textContent = "—";
      out.sub.textContent = "—";
      return;
    }
    out.errors.hidden = true;

    var s = r.shop;
    out.rate.textContent = money(s.rate) + " / h";
    out.sub.textContent = money(s.rateExOperator) + " / h without operator · " +
      hours(s.productiveHoursS) + " productive of " + hours(s.availableHoursS) + " (" + pct(s.utilPctS) + ")";

    var t = out.summary;
    row(t, "Total yearly cost of the machines", money(s.totalAnnual));
    row(t, "of which fixed (spent even when idle)", money(s.fixedAnnual), "sub");
    if (s.quotedGap !== null) {
      row(t, "Rate you quote today", money(s.quotedRate) + " / h");
      row(t, s.quotedGap < 0n ? "Under-recovery per hour" : "Margin per hour over cost",
        money(s.quotedGap < 0n ? -s.quotedGap : s.quotedGap), s.quotedGap < 0n ? "bad" : "");
      row(t, s.planResult < 0n ? "Loss per year at planned hours" : "Surplus per year at planned hours",
        money(s.planResult < 0n ? -s.planResult : s.planResult), s.planResult < 0n ? "bad" : "");
    }
    row(t, "Break-even utilisation at today's rate", beText(s), "total");

    r.machines.forEach(function (m, i) {
      var box = cards[i] && cards[i].querySelector(".mres");
      if (!box) return;
      box.appendChild(el("div", "mrate", money(m.rate) + " / h"));
      box.appendChild(el("div", "fine", money(m.rateExOperator) + " / h without operator · " +
        hours(m.productiveHoursS) + " productive a year · break-even: " + beText(m)));
    });

    // build-up table: lines down, machines + shop across
    var cols = r.machines.concat([Object.assign({ name: "Shop (blended)" }, s)]);
    var thead = el("thead"), hr = el("tr");
    hr.appendChild(el("th", null, "Per productive hour"));
    cols.forEach(function (m) { hr.appendChild(el("th", "num", m.name)); });
    thead.appendChild(hr);
    var tb = el("tbody");
    function line(label, fn, cls) {
      var tr = el("tr", cls);
      tr.appendChild(el("td", null, label));
      cols.forEach(function (m) { tr.appendChild(el("td", "num", fn(m))); });
      tb.appendChild(tr);
    }
    C.LINES.forEach(function (l) { line(l.label, function (m) { return money(m.perHour[l.key]); }); });
    line("Machine-hour rate", function (m) { return money(m.rate); }, "total");
    line("Rate without operator", function (m) { return money(m.rateExOperator); }, "sub");
    line("Productive hours a year", function (m) { return hours(m.productiveHoursS); }, "sub");
    line("Yearly cost", function (m) { return money(m.totalAnnual); }, "sub");
    if (s.quotedGap !== null) {
      line("Today's rate minus cost / h", function (m) { return money(m.quotedGap); }, "sub");
      line("Break-even utilisation", function (m) {
        return m.breakEvenUtilPctS === null ? "never" : pct(m.breakEvenUtilPctS);
      }, "sub");
    }
    out.buildup.appendChild(thead);
    out.buildup.appendChild(tb);
  }

  // ---- controls ----
  var curBtns = document.querySelectorAll("[data-cur]");
  for (var b = 0; b < curBtns.length; b++) {
    curBtns[b].addEventListener("click", function (e) {
      state.cur = e.currentTarget.getAttribute("data-cur");
      paintSymbols();
      update();
    });
  }
  document.getElementById("add").addEventListener("click", function () {
    state.machines.push(blankMachine(state.machines.length + 1));
    renderMachines();
    update();
    var last = mbox.lastElementChild && mbox.lastElementChild.querySelector("[data-m=cost]");
    if (last) last.focus();
  });
  document.getElementById("print").addEventListener("click", function () { window.print(); });
  document.getElementById("example").addEventListener("click", function () {
    var cur = state.cur;
    state = clone(EXAMPLE);
    state.cur = cur;
    fillShop(); renderMachines(); update();
  });
  document.getElementById("reset").addEventListener("click", function () {
    state.machines = [blankMachine(1)];
    Object.keys(state.shop).forEach(function (k) { state.shop[k] = ""; });
    fillShop(); renderMachines(); update();
  });

  fillShop();
  renderMachines();
  update();
})();
