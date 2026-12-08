"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../assets/costing.js");

const shop = {
  daysPerYear: "300", shiftsPerDay: "1", hoursPerShift: "8", interestPct: "10",
  rentMonthly: "20000", indirectMonthly: "30000", overheadMonthly: "10000", quotedRate: "300"
};
const cnc = {
  name: "CNC lathe", cost: "1500000", salvage: "150000", lifeYears: "10", kw: "15", loadPct: "60",
  tariff: "9", maintenanceAnnual: "45000", operatorMonthly: "18000", areaSqm: "20",
  consumablesPerHour: "25", utilPct: "75"
};
const lathe = {
  name: "Conventional lathe", cost: "300000", salvage: "30000", lifeYears: "15", kw: "5", loadPct: "50",
  tariff: "9", maintenanceAnnual: "12000", operatorMonthly: "15000", areaSqm: "10",
  consumablesPerHour: "10", utilPct: "50"
};
const P = (rupees) => BigInt(Math.round(rupees * 100)); // test helper only: literal rupees -> paise

test("parseMoney is exact and rejects bad input", () => {
  assert.equal(C.parseMoney("1,23,456.78"), 12345678n);
  assert.equal(C.parseMoney("0.1"), 10n);
  assert.equal(C.parseMoney("2.005"), 201n); // half-up on the dropped digit
  assert.equal(C.parseMoney("2.004"), 200n);
  assert.equal(C.parseMoney(""), 0n);
  assert.equal(C.parseMoney("-5"), null);
  assert.equal(C.parseMoney("abc"), null);
  assert.equal(C.parseMoney("."), null);
  assert.equal(C.parseDec("7.5"), 75000n);
});

test("divRound rounds half away from zero", () => {
  assert.equal(C.divRound(5n, 2n), 3n);
  assert.equal(C.divRound(4n, 3n), 1n);
  assert.equal(C.divRound(-5n, 2n), -3n);
  assert.throws(() => C.divRound(1n, 0n), RangeError);
});

test("toDecimalString", () => {
  assert.equal(C.toDecimalString(5n, 2), "0.05");
  assert.equal(C.toDecimalString(-12345n, 2), "-123.45");
  assert.equal(C.toDecimalString(75000n, 4), "7.5000");
});

test("single-machine build-up matches the hand-worked example", () => {
  const r = C.compute({ shop, machines: [cnc, lathe] });
  assert.deepEqual(r.errors, []);
  const m = r.machines[0];
  assert.equal(m.availableHoursS, 2400n * C.S);
  assert.equal(m.productiveHoursS, 1800n * C.S);
  assert.deepEqual(m.annual, {
    depreciation: P(135000), interest: P(82500), maintenance: P(45000), rent: P(160000),
    indirect: P(216000), overhead: P(72000), operator: P(216000), power: P(145800), consumables: P(45000)
  });
  assert.deepEqual(m.perHour, {
    depreciation: P(75), interest: P(45.83), maintenance: P(25), rent: P(88.89), indirect: P(120),
    overhead: P(40), operator: P(120), power: P(81), consumables: P(25)
  });
  assert.equal(m.rate, P(620.72));
  assert.equal(m.rateExOperator, P(500.72));
  assert.equal(m.fixedAnnual, P(926500));
  assert.equal(m.variablePerHour, P(106));
  assert.equal(m.quotedGap, P(-320.72));
  assert.equal(m.planResult, P(194 * 1800 - 926500));
  // 926500 / (300 - 106) = 4775.7732 h, i.e. 198.99% of 2400 h: cannot break even
  assert.equal(m.breakEvenHoursS, 47757732n);
  assert.equal(m.breakEvenUtilPctS, 1989906n);
});

test("second machine and hour-weighted shop blend", () => {
  const r = C.compute({ shop, machines: [cnc, lathe] });
  const b = r.machines[1];
  assert.equal(b.productiveHoursS, 1200n * C.S);
  assert.equal(b.perHour.rent, P(66.67));
  assert.equal(b.perHour.power, P(22.5));
  assert.equal(b.rate, P(447.92));

  const s = r.shop;
  assert.equal(s.productiveHoursS, 3000n * C.S);
  assert.equal(s.availableHoursS, 4800n * C.S);
  assert.equal(s.utilPctS, 625000n); // 62.5%
  // rent and indirect are fully recovered across machines
  assert.equal(s.annual.rent, P(240000));
  assert.equal(s.annual.indirect, P(360000));
  assert.equal(s.annual.overhead, P(120000));
  const sumLines = C.LINES.reduce((a, l) => a + s.perHour[l.key], 0n);
  assert.equal(s.rate, sumLines);
  // the blended rate recovers the whole annual cost over planned hours (within rounding)
  const recovered = s.rate * 3000n;
  assert.ok(recovered - s.totalAnnual < 1000n && s.totalAnnual - recovered < 1000n);
  assert.equal(s.planResult, P(300 * 3000) - s.totalAnnual);
});

test("break-even utilisation when the quoted rate covers costs", () => {
  const r = C.compute({ shop: { ...shop, quotedRate: "700" }, machines: [cnc] });
  const m = r.machines[0];
  // single machine takes all rent/indirect/overhead; fixed = 135000+82500+45000+240000+360000+120000+216000
  assert.equal(m.fixedAnnual, P(1198500));
  // 1198500 / (700 - 106) = 2017.6768 h
  assert.equal(m.breakEvenHoursS, 20176768n);
  assert.equal(m.breakEvenUtilPctS, divPct(20176768n, 2400n * C.S));
  assert.equal(r.shop.breakEvenHoursS, m.breakEvenHoursS);
});

function divPct(partS, wholeS) { return C.divRound(partS * 100n * C.S, wholeS); }

test("no break-even when the quoted rate does not cover variable cost", () => {
  const r = C.compute({ shop: { ...shop, quotedRate: "100" }, machines: [cnc] });
  assert.equal(r.machines[0].breakEvenHoursS, null);
  assert.equal(r.machines[0].breakEvenUtilPctS, null);
  assert.equal(r.shop.breakEvenHoursS, null);
});

test("blank quoted rate skips break-even and gap", () => {
  const r = C.compute({ shop: { ...shop, quotedRate: "" }, machines: [cnc] });
  assert.equal(r.machines[0].quotedGap, null);
  assert.equal(r.shop.breakEvenHoursS, null);
  assert.ok(r.shop.rate > 0n);
});

test("breakEvenHours handles fractional variable cost", () => {
  // F = 1000.00, R = 10.00/h, V = 2.50/h -> 133.3333 h
  assert.equal(C.breakEvenHours(100000n, 1000n, 500n, 2n), 1333333n);
  assert.equal(C.breakEvenHours(100000n, 250n, 500n, 2n), null);
});

test("validation errors instead of nonsense numbers", () => {
  const bad = C.compute({
    shop: { ...shop, hoursPerShift: "0" },
    machines: [{ ...cnc, lifeYears: "0", salvage: "9999999", utilPct: "120", kw: "-3" }]
  });
  assert.equal(bad.machines.length, 0);
  const text = bad.errors.join("\n");
  for (const want of ["Useful life", "Salvage value", "Utilisation", "Rated power", "hours per shift"]) {
    assert.match(text, new RegExp(want));
  }
  assert.match(C.compute({ shop, machines: [] }).errors[0], /at least one machine/);
  assert.match(C.compute({ shop, machines: [{ ...cnc, areaSqm: "" }] }).errors.join(), /floor area/);
  assert.match(C.compute({ shop: { ...shop, shiftsPerDay: "3", hoursPerShift: "9" }, machines: [cnc] }).errors.join(), /24 hours/);
});

test("zero rent with zero area is allowed", () => {
  const r = C.compute({ shop: { ...shop, rentMonthly: "0" }, machines: [{ ...cnc, areaSqm: "0" }] });
  assert.deepEqual(r.errors, []);
  assert.equal(r.machines[0].perHour.rent, 0n);
});
