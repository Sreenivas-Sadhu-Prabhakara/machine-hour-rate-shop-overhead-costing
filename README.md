# Machine hour-rate & shop-overhead costing calculator

A free, single-page calculator that replaces the guessed "₹300 an hour" with a
**defensible machine-hour rate per machine** and a **blended shop rate**, built from your
real depreciation, interest, power, labour, floor rent, consumables and utilisation. It
shows the full currency build-up and the **break-even utilisation** at the rate you quote
today. Part of **Open MSME**, open-source tools for micro and small businesses in
**India and the Philippines**.

Live: <https://sreenivas-sadhu-prabhakara.github.io/machine-hour-rate-shop-overhead-costing/>

## What it does

For the shop you enter the working calendar (days a year, shifts, hours per shift), monthly
rent, indirect labour, other shop overheads, an interest rate on capital and (optionally)
the hourly rate you quote today. For each machine you enter capital cost, salvage value,
useful life, rated kW, average load, power tariff, maintenance/AMC/insurance, the assigned
operator's monthly cost, floor area, consumables & tooling per hour and expected
utilisation. The tool then computes, per productive hour:

| line | how it is worked out |
|---|---|
| Depreciation | (capital cost − salvage) ÷ useful life (straight line) ÷ productive hours |
| Interest on capital | rate × (capital cost + salvage) ÷ 2 (average investment) ÷ productive hours |
| Maintenance, AMC & insurance | yearly spend ÷ productive hours |
| Floor rent | yearly rent shared by each machine's floor area ÷ productive hours |
| Indirect labour, other overheads | yearly cost shared by each machine's productive hours ÷ productive hours |
| Power | rated kW × average load % × tariff per kWh |
| Consumables & tooling | entered per hour |
| Assigned operator | monthly cost × 12 ÷ productive hours (shown separately, so you get the rate with and without operator) |

Productive hours = days × shifts × hours per shift × utilisation %. The **machine-hour
rate** is the sum of the rounded lines, so the column adds up exactly. The **blended shop
rate** is the total yearly cost of all machines ÷ total productive hours.

At the rate you quote today it shows the under-recovery (or margin) per hour, the yearly
loss (or surplus) at planned hours, and **break-even utilisation**: fixed yearly cost ÷
(quoted rate − running cost per hour), as hours and as a share of available hours. Over
100% means that rate can never recover the machine's cost.

Feed the result into the Open MSME
[machining quote calculator](https://sreenivas-sadhu-prabhakara.github.io/machining-quote-calculator/).

## Who it's for

Job-shop and machine-shop owners who quote using a machine rate they have never actually
calculated, and want to see which machines and which rates actually make money.

## The named rules it implements

There is no statutory machine-hour rate. The tool implements a costing method, not a
regulation:

| rule / method | where | how it is used |
|---|---|---|
| Machine-hour-rate method of overhead absorption (cost accounting) | all machines | yearly standing and running costs ÷ productive hours |
| Straight-line depreciation over working life | depreciation line | (cost − salvage) ÷ life; tax depreciation rates are deliberately **not** used |
| Interest on average investment | interest line | rate × (cost + salvage) ÷ 2; the rate is your own input |
| Floor-area basis for rent; machine-hour basis for indirect labour and overheads | apportionment | shares sum back to the full shop cost |
| Contribution / break-even analysis | break-even | fixed cost ÷ (price − variable cost per hour) |

Statutory employer contributions (EPF/ESI in India; SSS, PhilHealth, Pag-IBIG in the
Philippines) are named only as things to include in the monthly labour cost you enter; the
tool applies no contribution rates. Check current rules for those amounts.

## Install and run

Static page — no build step, no dependencies, no network calls. Serve the folder and open it:

```sh
python3 -m http.server 8137
# then open http://localhost:8137/
```

Opening `index.html` directly also works. Inputs are saved in the browser's localStorage only.

Tests (Node 20+, no packages to install):

```sh
node --test
```

The core logic is in `assets/costing.js` (pure functions, no DOM); `assets/app.js` wires the
page. Money is held as integer paise/centavos (BigInt) and all arithmetic is integer — no
binary floats in currency maths.

## Scope and accuracy

- An **estimate to support pricing**, not a costing system of record. Check the inputs
  against your books.
- One shop calendar for all machines; utilisation is set per machine. No per-shift tariffs,
  time-of-day electricity pricing, demand/fixed electricity charges (put those in other
  overheads), or multiple operators per machine (enter their combined monthly cost).
- Depreciation is straight line over the working life you enter; no reducing-balance or tax
  depreciation, no inflation or replacement-cost adjustment.
- Rent is apportioned by machine floor area only (the area unit does not matter — it is a
  ratio); indirect labour and other overheads by productive hours only. No other bases.
- Rounding: yearly shares to the paisa, then each per-hour line to the paisa; blended line
  values can differ from a hand calculation by a paisa.
- Switching ₹ / ₱ changes the symbol and formatting only; nothing is converted.
- Adding a machine starts with blank fields; the result stays hidden until its required
  fields (useful life, utilisation) are filled — a deliberate choice so a half-entered
  machine can't silently distort the blended rate.
- No margin or profit mark-up is added here; that belongs in the quote.

MIT licensed. Part of Open MSME — <https://sreenivas-sadhu-prabhakara.github.io/openmsme/>.
