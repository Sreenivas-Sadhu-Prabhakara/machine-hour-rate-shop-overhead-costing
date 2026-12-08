/* Machine hour-rate & shop-overhead costing — pure logic, no DOM, no network.
   Money is BigInt paise/centavos (1/100 of the currency unit). Hours, kW, %,
   years and floor area are BigInt scaled by S (4 decimal places). No binary
   floats touch currency arithmetic. Works as a browser global and a CommonJS module. */
(function (root) {
  "use strict";

  var S = 10000n; // scale for non-money decimals
  var HUNDRED = 100n;

  // Parse a non-negative decimal string into a BigInt with `dp` decimal places.
  // "" -> 0n. Invalid or negative -> null. Extra digits round half-up.
  function parseScaled(text, dp) {
    var t = String(text == null ? "" : text).trim().replace(/,/g, "");
    if (t === "") return 0n;
    var m = /^(\d*)(?:\.(\d*))?$/.exec(t);
    if (!m || (m[1] === "" && !m[2])) return null;
    var frac = m[2] || "";
    var keep = (frac + "0".repeat(dp)).slice(0, dp);
    var v = BigInt((m[1] || "0") + keep);
    if (frac.length > dp && frac.charCodeAt(dp) >= 53) v += 1n; // '5'..'9'
    return v;
  }
  function parseMoney(t) { return parseScaled(t, 2); }
  function parseDec(t) { return parseScaled(t, 4); }

  // Integer division rounded half away from zero. d > 0.
  function divRound(n, d) {
    if (d <= 0n) throw new RangeError("divRound: divisor must be positive");
    if (n < 0n) return -divRound(-n, d);
    return (n * 2n + d) / (2n * d);
  }

  // Render a scaled BigInt as a plain decimal string ("-12.50").
  function toDecimalString(v, dp) {
    var neg = v < 0n;
    var a = (neg ? -v : v).toString().padStart(dp + 1, "0");
    var s = dp ? a.slice(0, a.length - dp) + "." + a.slice(a.length - dp) : a;
    return (neg ? "-" : "") + s;
  }

  // Line items of the hour-rate build-up, in display order.
  var LINES = [
    { key: "depreciation", label: "Depreciation", kind: "fixed" },
    { key: "interest", label: "Interest on capital", kind: "fixed" },
    { key: "maintenance", label: "Maintenance, AMC & insurance", kind: "fixed" },
    { key: "rent", label: "Floor rent (by area)", kind: "fixed" },
    { key: "indirect", label: "Indirect labour (by hours)", kind: "fixed" },
    { key: "overhead", label: "Other shop overheads (by hours)", kind: "fixed" },
    { key: "power", label: "Power", kind: "variable" },
    { key: "consumables", label: "Consumables & tooling", kind: "variable" },
    { key: "operator", label: "Assigned operator labour", kind: "fixed" }
  ];

  var SHOP_FIELDS = {
    daysPerYear: ["dec", "Working days per year"],
    shiftsPerDay: ["dec", "Shifts per day"],
    hoursPerShift: ["dec", "Hours per shift"],
    interestPct: ["dec", "Interest rate on capital"],
    rentMonthly: ["money", "Shop rent per month"],
    indirectMonthly: ["money", "Indirect labour per month"],
    overheadMonthly: ["money", "Other shop overheads per month"],
    quotedRate: ["money", "Rate you quote today"]
  };
  var MACHINE_FIELDS = {
    cost: ["money", "Capital cost"],
    salvage: ["money", "Salvage value"],
    lifeYears: ["dec", "Useful life"],
    kw: ["dec", "Rated power"],
    loadPct: ["dec", "Average load"],
    tariff: ["money", "Power tariff per kWh"],
    maintenanceAnnual: ["money", "Maintenance, AMC & insurance per year"],
    operatorMonthly: ["money", "Assigned operator cost per month"],
    areaSqm: ["dec", "Floor area"],
    consumablesPerHour: ["money", "Consumables & tooling per hour"],
    utilPct: ["dec", "Utilisation"]
  };

  function parseFields(src, spec, prefix, errors) {
    var out = {};
    Object.keys(spec).forEach(function (k) {
      var v = (spec[k][0] === "money" ? parseMoney : parseDec)(src ? src[k] : "");
      if (v === null) { errors.push(prefix + spec[k][1] + ": enter a number of zero or more."); v = 0n; }
      out[k] = v;
    });
    return out;
  }

  // Break-even hours for fixed annual cost F at a charge rate R with variable
  // cost per hour expressed as varNum/varDen paise. Returns hours * S, or null
  // when each hour sold does not even cover its own variable cost.
  function breakEvenHours(F, R, varNum, varDen) {
    var margin = R * varDen - varNum; // (R - V) * varDen
    if (margin <= 0n) return null;
    return divRound(F * varDen * S, margin);
  }

  function pctOf(partS, wholeS) { // percent scaled by S
    return wholeS > 0n ? divRound(partS * HUNDRED * S, wholeS) : null;
  }

  /* compute(input) -> { errors, machines[], shop }
     input.shop: strings for SHOP_FIELDS; input.machines: [{ name, ...MACHINE_FIELDS }] */
  function compute(input) {
    var errors = [];
    var shopIn = parseFields(input && input.shop, SHOP_FIELDS, "Shop — ", errors);
    var list = (input && input.machines) || [];
    if (list.length === 0) errors.push("Add at least one machine.");
    var ms = list.map(function (m, i) {
      var name = String((m && m.name) || "").trim() || "Machine " + (i + 1);
      var p = parseFields(m, MACHINE_FIELDS, name + " — ", errors);
      p.name = name;
      if (p.lifeYears === 0n) errors.push(name + " — Useful life must be more than zero.");
      if (p.salvage > p.cost) errors.push(name + " — Salvage value cannot exceed capital cost.");
      if (p.utilPct === 0n || p.utilPct > HUNDRED * S) errors.push(name + " — Utilisation must be above 0% and at most 100%.");
      if (p.loadPct > HUNDRED * S) errors.push(name + " — Average load cannot exceed 100%.");
      return p;
    });
    if (shopIn.daysPerYear > 366n * S) errors.push("Shop — Working days per year cannot exceed 366.");
    var dayHoursS = divRound(shopIn.shiftsPerDay * shopIn.hoursPerShift, S);
    if (dayHoursS > 24n * S) errors.push("Shop — Shifts × hours per shift cannot exceed 24 hours a day.");
    var availS = divRound(shopIn.daysPerYear * dayHoursS, S); // available hours per machine per year
    if (availS === 0n) errors.push("Shop — Working days, shifts and hours per shift must all be above zero.");

    var totalAreaS = ms.reduce(function (a, m) { return a + m.areaSqm; }, 0n);
    if (shopIn.rentMonthly > 0n && totalAreaS === 0n) errors.push("Enter the floor area of at least one machine so rent can be shared out.");

    if (errors.length) return { errors: errors, machines: [], shop: null };

    var rentAnnual = shopIn.rentMonthly * 12n;
    var indirectAnnual = shopIn.indirectMonthly * 12n;
    var overheadAnnual = shopIn.overheadMonthly * 12n;
    var R = shopIn.quotedRate;

    ms.forEach(function (m) { m.prodS = divRound(availS * m.utilPct, HUNDRED * S); });
    var totalProdS = ms.reduce(function (a, m) { return a + m.prodS; }, 0n);
    if (totalProdS === 0n) return { errors: ["Productive hours work out to zero — raise utilisation or working hours."], machines: [], shop: null };

    var machines = ms.map(function (m) {
      if (m.prodS === 0n) throw new RangeError("unreachable: productive hours are zero");
      var annual = {
        depreciation: divRound((m.cost - m.salvage) * S, m.lifeYears),
        interest: divRound((m.cost + m.salvage) * shopIn.interestPct, 2n * HUNDRED * S), // on average investment
        maintenance: m.maintenanceAnnual,
        rent: totalAreaS > 0n ? divRound(rentAnnual * m.areaSqm, totalAreaS) : 0n,
        indirect: divRound(indirectAnnual * m.prodS, totalProdS),
        overhead: divRound(overheadAnnual * m.prodS, totalProdS),
        operator: m.operatorMonthly * 12n
      };
      var perHour = {};
      LINES.forEach(function (l) {
        if (l.kind === "fixed") perHour[l.key] = divRound(annual[l.key] * S, m.prodS);
      });
      perHour.power = divRound(m.kw * m.loadPct * m.tariff, S * S * HUNDRED);
      perHour.consumables = m.consumablesPerHour;
      annual.power = divRound(perHour.power * m.prodS, S);
      annual.consumables = divRound(perHour.consumables * m.prodS, S);

      var rate = 0n;
      LINES.forEach(function (l) { rate += perHour[l.key]; });
      var fixedAnnual = 0n, totalAnnual = 0n;
      LINES.forEach(function (l) {
        totalAnnual += annual[l.key];
        if (l.kind === "fixed") fixedAnnual += annual[l.key];
      });
      var varPerHour = perHour.power + perHour.consumables;
      var beS = R > 0n ? breakEvenHours(fixedAnnual, R, varPerHour, 1n) : null;
      return {
        name: m.name,
        availableHoursS: availS,
        productiveHoursS: m.prodS,
        annual: annual,
        perHour: perHour,
        rateExOperator: rate - perHour.operator,
        rate: rate, // sum of the rounded per-hour lines, so the build-up adds up
        fixedAnnual: fixedAnnual,
        totalAnnual: totalAnnual,
        variablePerHour: varPerHour,
        quotedGap: R > 0n ? R - rate : null, // negative = quoting below cost
        planResult: R > 0n ? divRound((R - varPerHour) * m.prodS, S) - fixedAnnual : null,
        breakEvenHoursS: beS,
        breakEvenUtilPctS: beS === null ? null : pctOf(beS, availS)
      };
    });

    // Shop: hour-weighted blend of all machines.
    var annual = {}, perHour = {};
    LINES.forEach(function (l) {
      annual[l.key] = machines.reduce(function (a, m) { return a + m.annual[l.key]; }, 0n);
      perHour[l.key] = divRound(annual[l.key] * S, totalProdS);
    });
    var rate = 0n, fixedAnnual = 0n, varAnnual = 0n, totalAnnual = 0n;
    LINES.forEach(function (l) {
      rate += perHour[l.key];
      totalAnnual += annual[l.key];
      if (l.kind === "fixed") fixedAnnual += annual[l.key]; else varAnnual += annual[l.key];
    });
    var totalAvailS = availS * BigInt(machines.length);
    // Variable cost per hour = varAnnual / (totalProdS / S) = varAnnual*S / totalProdS.
    var beS = R > 0n ? breakEvenHours(fixedAnnual, R, varAnnual * S, totalProdS) : null;
    var shop = {
      availableHoursS: totalAvailS,
      productiveHoursS: totalProdS,
      utilPctS: pctOf(totalProdS, totalAvailS),
      annual: annual,
      perHour: perHour,
      rateExOperator: rate - perHour.operator,
      rate: rate,
      fixedAnnual: fixedAnnual,
      totalAnnual: totalAnnual,
      quotedRate: R,
      quotedGap: R > 0n ? R - rate : null,
      planResult: R > 0n ? divRound(R * totalProdS, S) - totalAnnual : null,
      breakEvenHoursS: beS,
      breakEvenUtilPctS: beS === null ? null : pctOf(beS, totalAvailS)
    };
    return { errors: [], machines: machines, shop: shop };
  }

  var api = {
    S: S, LINES: LINES, SHOP_FIELDS: SHOP_FIELDS, MACHINE_FIELDS: MACHINE_FIELDS,
    parseMoney: parseMoney, parseDec: parseDec, divRound: divRound,
    toDecimalString: toDecimalString, breakEvenHours: breakEvenHours, compute: compute
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Costing = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
