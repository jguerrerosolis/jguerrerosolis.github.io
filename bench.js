// Live experiments for the bench. Everything is computed in the browser; no data leaves the page.
(() => {
  "use strict";

  // If the bench has not started after 12 s, offer the plain page instead.
  setTimeout(() => { const lab = document.getElementById("lab"); if (lab && !lab.classList.contains("ready")) lab.classList.add("no-webgl"); }, 12000);
  const FS = 250;
  const C = { ink: "#14213a", accent: "#b8322b", grid1: "#f4dcd6", grid5: "#e9b9ae", ok: "#2e7a57" };

  // ---------- signal helpers ----------
  // Synthetic beat train (mV) with an ST plateau of `st` mV from the J point to the end of the T wave.
  function beats(hr, st, seconds) {
    const rr = 60 / hr, n = Math.round(seconds * FS), x = new Float64Array(n);
    const g = (u, c, w) => Math.exp(-(((u - c) / w) ** 2));
    const dur = 0.36 * Math.sqrt(rr), j = 0.08;
    for (let i = 0; i < n; i++) {
      const t = i / FS;
      let k = Math.floor((t - 0.25 + rr / 2) / rr);
      let v = 0;
      for (const kk of [k - 1, k, k + 1]) {
        if (kk < 0) continue;
        const u = t - (kk * rr + 0.25);
        if (u < -0.4 || u > 0.9) continue;
        v += 0.12 * g(u, -0.16, 0.025) - 0.10 * g(u, 0, 0.008) + 1.2 * g(u, 0.03, 0.01) - 0.25 * g(u, 0.06, 0.01);
        v += st * Math.min(Math.max((u - j) / 0.02, 0), 1) * Math.min(Math.max((j + dur - u) / (0.35 * dur), 0), 1);
        v += 0.3 * g(u, j + 0.6 * dur, 0.12 * dur);
      }
      x[i] = v;
    }
    return { x, rr };
  }

  function medfilt(x, w) {
    const n = x.length, h = Math.floor(w / 2), out = new Float64Array(n), buf = [];
    for (let i = 0; i < n; i++) {
      buf.length = 0;
      for (let k = i - h; k <= i + h; k++) buf.push(x[Math.min(Math.max(k, 0), n - 1)]);
      buf.sort((a, b) => a - b);
      out[i] = buf[h];
    }
    return out;
  }
  // Cascaded 200/600 ms median baseline, subtracted (beats are always detected in these ECGs).
  function gatedMedian(x) {
    const b = medfilt(medfilt(x, Math.round(0.2 * FS) | 1), Math.round(0.6 * FS) | 1);
    return x.map((v, i) => v - b[i]);
  }
  function highpass(x, fc) {
    const tau = 1 / (2 * Math.PI * fc), a = tau / (tau + 1 / FS), y = new Float64Array(x.length);
    for (let i = 1; i < x.length; i++) y[i] = a * (y[i - 1] + x[i] - x[i - 1]);
    return y;
  }
  // ST at J+60 ms minus PR mean (60 to 20 ms before QRS), median over beats after the first two.
  function measureST(y, rr) {
    const v = [];
    for (let k = 2; ; k++) {
      const t0 = k * rr + 0.25, iST = Math.round((t0 + 0.14) * FS);
      if (iST >= y.length) break;
      let s = 0, m = 0;
      for (let i = Math.round((t0 - 0.06) * FS); i < Math.round((t0 - 0.02) * FS); i++) { s += y[i]; m++; }
      v.push(y[iST] - s / m);
    }
    v.sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  }

  function ecgGrid(ctx, w, h, px) {
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    for (let s of [1, 5]) {
      ctx.strokeStyle = s === 1 ? C.grid1 : C.grid5; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= w; x += px * s) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
      for (let y = 0; y <= h; y += px * s) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
      ctx.stroke();
    }
  }
  function plot(ctx, y, i0, i1, X, Y, color, width, alpha = 1) {
    ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = "round";
    ctx.beginPath();
    for (let i = i0; i < i1; i++) { const px = X(i), py = Y(y[i]); i === i0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py); }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- impulse test ----------
  (function impulse() {
    const cv = document.getElementById("imp-canvas"); if (!cv) return;
    const ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
    const sl = document.getElementById("imp-slider"), lab = document.getElementById("imp-fc"), ver = document.getElementById("imp-verdict");
    const a = 3, T = 0.1, tmax = 2.0;
    sl.value = Math.round(1000 * Math.log(5) / Math.log(67));
    function draw() {
      const fc = 0.01 * Math.pow(67, sl.value / 1000), tau = 1 / (2 * Math.PI * fc);
      lab.textContent = fc < 0.1 ? fc.toFixed(3) : fc.toFixed(2);
      const X = t => 30 + (t + 0.2) / (tmax + 0.2) * (W - 40), Y = v => H * 0.78 - v * (H * 0.62 / 3);
      ecgGrid(ctx, W, H, 11);
      ctx.fillStyle = "rgba(46,122,87,0.16)"; ctx.fillRect(X(T), Y(0.1), X(tmax) - X(T), Y(-0.1) - Y(0.1));
      const N = 600, inp = [], outp = [];
      for (let k = 0; k <= N; k++) {
        const t = -0.2 + k / N * (tmax + 0.2);
        inp.push([t, t >= 0 && t < T ? a : 0]);
        let y = 0;
        if (t >= 0 && t < T) y = a * Math.exp(-t / tau);
        else if (t >= T) y = a * (Math.exp(-t / tau) - Math.exp(-(t - T) / tau));
        outp.push([t, y]);
      }
      const line = (pts, c, w, al) => { ctx.globalAlpha = al; ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); pts.forEach(([t, v], i) => i ? ctx.lineTo(X(t), Y(v)) : ctx.moveTo(X(t), Y(v))); ctx.stroke(); ctx.globalAlpha = 1; };
      line(inp, C.ink, 2, 0.35); line(outp, C.accent, 2.4, 1);
      const disp = a * (1 - Math.exp(-T / tau)), slope = disp / tau;
      ctx.font = "500 15px 'Barlow Semi Condensed', sans-serif"; ctx.fillStyle = C.ok; ctx.fillText("±0.1 mV", X(1.55), Y(0.1) - 6);
      const pass = disp <= 0.1 && slope <= 0.3;
      ver.className = "verdict " + (pass ? "pass" : "fail");
      ver.textContent = `Offset after the pulse ${(1000 * disp).toFixed(0)} µV (limit 100), slope ${slope.toFixed(2)} mV/s (limit 0.30). ` +
        (pass ? "Passes." : "Fails.") + (fc >= 0.66 ? " No linear filter with a 0.67 Hz cut-off passes this test (Proposition 0 of the paper)." : "");
    }
    sl.addEventListener("input", draw); draw();
  })();

  // ---------- ST hiding ----------
  (function stDemo() {
    const cv = document.getElementById("st-canvas"); if (!cv) return;
    const ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
    const sl = document.getElementById("st-slider"), lab = document.getElementById("st-hr"), ver = document.getElementById("st-verdict");
    const btns = [...document.querySelectorAll("#st .seg button")];
    let method = "med", timer = null;
    btns.forEach(b => b.addEventListener("click", () => { method = b.dataset.m; btns.forEach(o => o.classList.toggle("on", o === b)); draw(); }));
    function draw() {
      const hr = +sl.value; lab.textContent = hr;
      const { x, rr } = beats(hr, 0.2, 12);
      const y = method === "med" ? gatedMedian(x) : method === "hp" ? highpass(x, 0.05) : x;
      const st = measureST(y, rr) * 1000;
      ecgGrid(ctx, W, H, 11);
      const i0 = Math.round((5 * rr) * FS), i1 = Math.min(i0 + 3 * FS, x.length);
      const X = i => (i - i0) / (i1 - i0) * W, Yv = v => H * 0.7 - v * (H * 0.5);
      plot(ctx, x, i0, i1, X, Yv, C.ink, 1.8, 0.35);
      plot(ctx, y, i0, i1, X, Yv, C.accent, 2.3);
      let txt = `Measured ST ${st >= 0 ? "+" : ""}${st.toFixed(0)} µV for a true +200 µV. `;
      let bad = false;
      if (st < 100) { txt += "Below the 100 µV threshold: the elevation is hidden."; bad = true; }
      else if (st > 250) { txt += "Exaggerated."; bad = true; }
      else txt += "Kept.";
      txt += method === "none" ? "" : " This method passes the impulse test.";
      ver.className = "verdict " + (bad ? "fail" : "pass"); ver.textContent = txt;
    }
    sl.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(draw, 60); });
    draw();
  })();

  // ---------- the gate ----------
  const KILLS = [
    { id: "radial", short: "Radial gap", metric: "waveform difference between cases 10 mmHg apart, mmHg", hyp: "In patients on vasopressors the radial arterial line can read several mmHg below the aorta. The idea was that the shape of the radial waveform alone would reveal how big that gap is, without placing a femoral line.", how: "A simulated circulation (aorta, arm arteries, catheter) with 20 parameters over their physiological ranges. At eight operating points a global search looked for two patients whose gap differs by 10 mmHg but whose radial waves look the same. Regressors were then trained on 20,000 simulated patients.", found: "Every operating point had such a pair: radial waves differing by 0.053 mmHg or less, against at least 1 mmHg required. The best trained regressor reached an error of 4.0 mmHg, against 5.2 for always guessing the population mean.", why: "The arm is an unknown filter driven by an unknown aortic wave, and one waveform cannot separate the two. The only manoeuvre that broke the confusion, briefly occluding the hand, was already published as a bedside test in 1994.", name: "Radial-to-central pressure gap", got: 0.053, need: 1, max: 1.2, unit: " mmHg", better: "up",
      crit: "Two cases 10 mmHg apart must give radial waveforms that differ by at least 1 mmHg.",
      res: "They differ by 0.053 mmHg or less, so the gap is not identifiable from the radial wave alone.", dir: "radial-central-pressure-gap" },
    { id: "catheter", short: "Catheter rings", metric: "withdrawals told apart, %", hyp: "Nerve-block catheters often slip back out of the anaesthetic depot without any visible sign. Four ring electrodes at unequal spacing near the tip, as in well-logging tools, could measure resistivity at several depths and detect the slip against a baseline taken after placement.", how: "An axisymmetric finite-volume model of catheter, fibrin sheath, depot and tissue, checked against analytical solutions. 60 simulated patients with sheath, depot size and conductivities varied. For each failure state, its distance in noise units to the nearest working state. The same test with four equally spaced rings, the layout of the closest patent.", found: "Withdrawal was told apart in 94.7 % of cases, against 95 % required. Equally spaced rings reached 94.5 %. Counting by patient, the interval runs from 89 % to 99 %, so the result cannot tell 95 % from 90 %.", why: "Not the 0.3 points. The unequal spacing was the only new element, and it gave no advantage over the equally spaced layout already patented for insulin cannulas, so there was no invention left. The write-up lists the model's known limitations.", name: "Catheter laterolog rings", got: 94.7, need: 95, max: 100, lo: 80, unit: " %",
      crit: "Detect catheter withdrawal in at least 95 % of simulated cases.",
      res: "94.7 %, and equally spaced rings, the known layout, reached 94.5 %.", dir: "catheter-laterolog-impedance" },
    { id: "bandage", short: "Bandage wave", metric: "legs within ±5 mmHg, %", hyp: "Nurses hit the target pressure of a compression bandage in few applications, and checking it needs a sensor slid under the bandage. The speed of a bending wave along the bandage depends on its tension, and modelling the leg underneath could turn that speed into pressure.", how: "An exact dispersion model of a tensioned bandage on viscoelastic tissue over bone, verified against known limits. Two million simulated legs. The inversion at three frequencies was compared with the classic free-fabric formula, calibrated once.", found: "The wave can be measured in 95.7 % of legs. The inversion puts pressure within ±5 mmHg in 66.6 % of them, against 95 % required, and its worst-case error is only 16 % lower than that of the simple formula.", why: "Tissue viscosity kills the wave above about 1.5 kHz, and mode mixing spoils it below 500 Hz. In the narrow band left, bandage tension and tissue stiffness change the wave in the same way.", name: "Bandage flexural wave", got: 66.6, need: 95, max: 100, unit: " %",
      crit: "Pressure within ±5 mmHg in at least 95 % of legs.",
      res: "66.6 %. The wave is measurable, but the tissue underneath blurs the tension.", dir: "bandage-tension-flexural-wave" },
    { id: "incubator", short: "Incubator balance", metric: "scenarios within ±20 mL/kg/day, %", hyp: "A preterm infant's evaporative water loss is estimated today from weights and daily fluid balances. The incubator already controls humidity, so its vapour balance (water added plus water evaporated equals water carried out by the air) could give that loss continuously and without contact.", how: "A Monte Carlo of the vapour balance with 100,000 scenarios, drawing humidity and flow sensor errors, air renewal and conditions from realistic ranges, then repeated with sensor errors scaled down.", found: "41.2 % of scenarios were within ±20 mL/kg/day, against 80 % required.", why: "The infant's evaporation is only about 6.5 % of the water leaving with the air, so ordinary sensor errors swamp it. Raising humidity does not help: it raises the air term and lowers the infant's evaporation at once.", name: "Incubator vapour balance", got: 41.2, need: 80, max: 100, unit: " %",
      crit: "Infant water loss within ±20 mL/kg/day in at least 80 % of scenarios.",
      res: "41.2 %. The infant's evaporation is 6.5 % of the water leaving with the air.", dir: "incubator-water-loss" },
    { id: "bladder", short: "Bladder tracer", metric: "scenarios within 25 % or 30 mL, %", hyp: "During continuous bladder irrigation after prostate surgery, the retained volume is tracked with a weight balance whose error builds up. A small saline bolus in the inflow, read by a conductivity cell on the outflow, could give the absolute bladder volume from the shape of the washout curve.", how: "Simulated washout curves with mixing, part of the inflow short-circuiting to the drainage eyes, noise and drift. Volume, short-circuit fraction and delay were fitted inside a 30 minute window, from several starting values.", found: "51.0 % of scenarios were within 25 % or 30 mL, against 80 % required. Without noise the same fit reached 92.5 %.", why: "Irrigation flow is low, about 10 mL/min, so with strong short-circuiting the tail of the curve lasts hours and looks like baseline drift. Over hours the existing weight balance is better, and it already detects obstruction within minutes.", name: "Bladder tracer curve", got: 51.0, need: 80, max: 100, unit: " %",
      crit: "Bladder volume within max(25 %, 30 mL) in at least 80 % of scenarios, 30 min window.",
      res: "51.0 % of scenarios within the criterion. At low irrigation flow the washout tail looks like baseline drift.", dir: "bladder-tracer" },
    { id: "uterus", short: "Uterine belt", metric: "cases within ±30 %, %", hyp: "After birth, uterine atony is caught by hand. A belt that presses the abdomen with punches of several radii could separate the abdominal wall from the uterus and track uterine firmness continuously, with a softening alarm.", how: "A contact model of a layer on a half-space, verified against known limits. A simulated population of wall thicknesses and stiffnesses, inverting uterine firmness from the forces at three radii with 5 % noise.", found: "46.1 % of cases were within ±30 %, against 80 % required. A single radius gave 23.8 %; thin walls or 2 % noise did not reach the line either.", why: "The inversion is ill-conditioned: 100 % correct without noise, 78 % at 1 % noise, 46 % at 5 %. A firm uterus under a soft wall is barely visible through it.", name: "Uterine firmness belt", got: 46.1, need: 80, max: 100, unit: " %",
      crit: "Uterine stiffness within ±30 % in at least 80 % of cases at 5 % noise.",
      res: "46.1 %. Wall and uterus cannot be separated at realistic noise.", dir: "uterine-firmness-indentation" },
    { id: "mouthpiece", short: "Spirometry", metric: "leaks detected at 90 % specificity, %", hyp: "In home spirometry without supervision, a leak at the lips or a closed glottis spoils the blow. A speaker and microphone in the mouthpiece, measuring acoustic impedance at 120 and 650 Hz just before the blow, could block bad manoeuvres.", how: "An acoustic model of mouthpiece, airway, leak and flowmeter, with the flowmeter resistance capped by the ATS/ERS back-pressure limit. A Monte Carlo of seven classes with 3000 draws each, and exploratory runs moving the source.", found: "Sensitivity for a 10 mm² lip leak was 28 % at 90 % specificity, against 90 % required. No source position reached the line.", why: "The flowmeter keeps the tube open, and that opening short-circuits the sound source, so the microphone hardly hears what lies behind the lips. Leaks also happen during the blow, when flow noise covers the probe.", name: "Acoustic spirometry mouthpiece", got: 28, need: 90, max: 100, unit: " %",
      crit: "Detect a 10 mm² lip leak with at least 90 % sensitivity at 90 % specificity.",
      res: "28 %. The open flowmeter short-circuits the sound source.", dir: "acoustic-spirometry-mouthpiece" },
    { id: "lymphedema", short: "Two-radius indent", metric: "AUC, fluid against other tissue", hyp: "In lymphedema the share of fluid, fat and fibrosis decides the surgery, and today it needs MRI or elastography. Indenting the limb with two punch sizes and comparing the relaxation times could tell fluid-dominated tissue at the bedside.", how: "Finite elements for layered poroelastic and viscoelastic tissue, verified against theory. 120 simulated limbs in four tissue classes, with force curves for both radii including noise and drift.", found: "AUC 0.57 for fluid-dominated tissue, against 0.75 required. A single radius alone reached 0.72, so the second radius added nothing.", why: "The skin is 10 to 50 times stiffer than the tissue beneath and spreads the load like a plate, so the punch size stops mattering. The relaxation of skin and muscle dominates the signal.", name: "Two-radius indentation, lymphedema", got: 0.57, need: 0.75, max: 1, unit: "", fmt: 2,
      crit: "AUC of at least 0.75 for fluid-dominated tissue, and better than one radius.",
      res: "AUC 0.57; a single radius reached 0.72.", dir: "lymphedema-indentation" },
    { id: "foslevodopa", short: "Foslevodopa plume", metric: "scenarios above levodopa solubility, %", hyp: "Subcutaneous foslevodopa causes nodules at the infusion site in almost every patient, and no mechanism has been proposed. The hypothesis was that tissue enzymes convert the prodrug near the cannula until free levodopa exceeds its solubility and precipitates.", how: "A steady-state model around the cannula tip with convection, diffusion, enzymatic conversion and absorption, in three tests of increasing realism. The last used saturable enzyme kinetics over 1500 scenarios.", found: "Levodopa exceeded its solubility in 1.1 % of scenarios, against 10 % needed for the mechanism to be plausible. The median local peak was 0.27 mg/mL against a solubility of 5.8 mg/mL.", why: "At the prodrug concentration near the cannula the enzymes run at their maximum rate, so local conversion is far slower than first-order estimates suggest. Precipitation does not explain the nodules.", name: "Foslevodopa infusion plume", got: 1.1, need: 10, max: 12, unit: " %",
      crit: "Levodopa must exceed its solubility in at least 10 % of scenarios for precipitation to explain the nodules.",
      res: "1.1 % of 1500 scenarios; the median local peak is 0.27 mg/mL against 5.8 mg/mL solubility.", dir: "foslevodopa-infusion-plume" },
    { id: "thermodilution", short: "Thermodilution TR", metric: "points gained over the monitor", hyp: "Thermodilution misreads cardiac output in patients with tricuspid regurgitation, and studies disagree on the direction. Fitting a two-chamber model with backflow to the whole temperature curve could give a corrected value.", how: "Simulated right atrium and ventricle with regurgitant backflow, heat loss, breathing noise and thermistor lag in 150 cases. The monitor's standard integration was compared with the fitted model.", found: "The corrected fit was within ±10 % in every moderate or severe case, against 88 % for the monitor: a gain of 12 points where 15 were required, which is inconclusive.", why: "The model did not contain the error it was meant to fix. With regurgitation the monitor's bias was almost the same as without it, so there was nothing real to correct.", name: "Thermodilution with TR", got: 12, need: 15, max: 20, unit: " points", inconclusive: true,
      crit: "The corrected estimate must beat the monitor by at least 15 points (dies below 5).",
      res: "12 points: inconclusive. The model did not reproduce the clinical bias it was meant to correct, so the idea was dropped.", dir: "thermodilution-tricuspid-regurgitation" },
  ];
  (function gate() {
    const list = document.getElementById("gate-list"), det = document.getElementById("gate-detail"); if (!list) return;
    KILLS.forEach((k, i) => {
      const li = document.createElement("li"), b = document.createElement("button");
      b.textContent = k.name; b.addEventListener("click", () => show(i)); li.appendChild(b); list.appendChild(li);
    });
    function show(i) {
      const k = KILLS[i];
      [...list.querySelectorAll("button")].forEach((b, j) => { b.classList.toggle("on", i === j); b.setAttribute("aria-pressed", i === j); });
      det.innerHTML = `<h4>${k.name}</h4><p>${k.crit}</p>
        ${window.gaugeHTML(k)}
        <span class="stamp ${k.inconclusive ? "hold" : "fail"}">${k.inconclusive ? "Inconclusive" : "Fail"}</span>
        ${window.storyHTML(k)}
        <p class="gate-links"><a href="#${k.id}">Open this test</a><a href="https://github.com/jguerrerosolis/biomedical-kill-tests/tree/main/${k.dir}">Code and numbers</a></p>`;
      window.runGauges(det);
    }
    window.gateShow = show;
  })();

  // ---------- oref0 splitTimespan ----------
  // The shipped loop and the fixed loop of lib/iob/history.js, in whole minutes of the local day.
  (function orefSplit() {
    const cv = document.getElementById("oref-canvas"); if (!cv) return;
    const ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
    const sd = document.getElementById("oref-dur"), sc = document.getElementById("oref-chg");
    const ld = document.getElementById("oref-dur-v"), lc = document.getElementById("oref-chg-v"), ver = document.getElementById("oref-verdict");
    const START = 670, T0 = 660, T1 = 870;
    const hm = m => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
    function splitOne(p, o) {
      const e = o.s + o.d;
      if (o.d > 30 || (o.s < p && p < e) || (e > 1440 && p < e - 1440)) {
        const u = o.d > 30 ? 30 : e > 1440 ? 1440 - o.s : p - o.s;
        return [{ s: o.s, d: u }, { s: (o.s + u) % 1440, d: o.d - u }];
      }
      return null;
    }
    // shared = true is the shipped code: one splitFound flag for the whole pass.
    function split(o, P, shared) {
      let res = [o], found = true;
      while (found) {
        const out = []; found = false;
        for (const seg of res) {
          let mine = false;
          for (const p of P) { const r = splitOne(p, seg); if (r) { out.push(...r); found = mine = true; break; } }
          if (!(shared ? found : mine)) out.push(seg);
        }
        res = out;
      }
      return res;
    }
    function draw() {
      const dur = +sd.value;
      sc.max = dur - 1; if (+sc.value > dur - 1) sc.value = dur - 1;
      const chg = START + +sc.value;
      ld.textContent = dur; lc.textContent = hm(chg);
      const P = [0, chg], temp = { s: START, d: dur };
      const fixed = split(temp, P, false), shipped = split(temp, P, true);
      const X = m => 40 + (m - T0) / (T1 - T0) * (W - 80);
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
      ctx.font = "500 15px 'Barlow Semi Condensed', sans-serif"; ctx.textBaseline = "middle";
      for (let m = T0; m <= T1; m += 30) {
        ctx.strokeStyle = "#e3e7e0"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X(m), 40); ctx.lineTo(X(m), H - 40); ctx.stroke();
        ctx.fillStyle = "#475366"; ctx.textAlign = "center"; ctx.fillText(hm(m), X(m), H - 22);
      }
      ctx.setLineDash([5, 5]); ctx.strokeStyle = "#7c7c86";
      for (let m = START + 30; m < START + dur; m += 30) { ctx.beginPath(); ctx.moveTo(X(m), 70); ctx.lineTo(X(m), 230); ctx.stroke(); }
      ctx.setLineDash([]);
      const row = (segs, y, label, col) => {
        ctx.fillStyle = C.ink; ctx.textAlign = "left"; ctx.fillText(label, 40, y - 24);
        ctx.strokeStyle = C.accent; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
        ctx.strokeRect(X(START), y - 12, X(START + dur) - X(START), 24); ctx.setLineDash([]);
        segs.forEach(g => { ctx.fillStyle = col; ctx.fillRect(X(g.s) + 1, y - 12, X(g.s + g.d) - X(g.s) - 2, 24); });
      };
      row(fixed, 105, "Fixed code: segments counted in IOB", "#2e7a57");
      row(shipped, 195, "Shipped code: segments counted in IOB", C.ink);
      ctx.strokeStyle = C.accent; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(X(chg), 60); ctx.lineTo(X(chg), 240); ctx.stroke();
      ctx.fillStyle = C.accent; ctx.textAlign = "center"; ctx.fillText("basal change " + hm(chg), X(chg), 250);
      const kept = shipped.reduce((a, g) => a + g.d, 0), lost = dur - kept;
      const gone = fixed.filter(f => !shipped.some(g => g.s === f.s && g.d === f.d));
      ver.className = "verdict " + (lost ? "fail" : "pass");
      ver.textContent = lost
        ? `The shipped code drops ${lost} of ${dur} min (${gone.map(g => hm(g.s) + " to " + hm(g.s + g.d)).join(", ")}): that insulin disappears from IOB. The fixed code keeps all of it.`
        : `Nothing is lost: the change is not inside the temp's second-to-last 30-minute chunk.`;
    }
    sd.addEventListener("input", draw); sc.addEventListener("input", draw); draw();
  })();

  // ---------- reports ----------
  const GH = "https://github.com/jguerrerosolis/", KT = GH + "biomedical-kill-tests/tree/main/";
  const fmt = k => v => v.toFixed(k.fmt ?? (v < 1 ? 3 : 1)) + k.unit;
  const REPORTS = {
    st: { no: "R-01", cat: "project", topic: "ECG standards", title: "IEC 60601-2-25 ST fidelity",
      dut: "Baseline filters of electrocardiographs", ref: "IEC 60601-2-25, impulse response test",
      crit: "A filter that passes the impulse test must keep a +200 µV ST elevation above 100 µV.",
      meas: "About half hidden", measSub: "by a beat-gated filter that passes", stamp: ["review", "Under review"],
      sum: "Every electrocardiograph filter has to pass the impulse test of IEC 60601-2-25. Passing it does not guarantee that an ST elevation survives the filter.",
      code: GH + "iec-60601-2-25-st-fidelity", body: "st" },
    impulse: { no: "IEC", cat: "project", topic: "Reference test", title: "The impulse test itself",
      dut: "First-order high-pass filter", ref: "IEC 60601-2-25: 3 mV pulse, 100 ms",
      crit: "Offset at most 0.1 mV and slope at most 0.30 mV/s after the pulse.",
      stamp: ["review", "Reference test"], sum: "The conformance test every baseline filter must pass. Move the cut-off and see where a first-order filter starts to fail.",
      code: GH + "iec-60601-2-25-st-fidelity", body: "impulse", hidden: true },
    overload: { no: "R-02", cat: "project", topic: "Front-end circuits", title: "ECG front-end overload recovery",
      dut: "3.3 V single-supply ECG front-end", ref: "Recovery after an overload pulse",
      crit: "Not yet public.", meas: "Not yet public", stamp: ["prep", "In preparation"],
      sum: "How long a 3.3 V ECG front-end takes to recover after an overload pulse. Closed-form bounds checked against LTspice, an adversarial search and MIT-BIH." },
    microwave: { no: "R-03", cat: "project", topic: "Microwave sensing", title: "Microwave sensing of muscle compression",
      dut: "Antenna under a lying patient", ref: "Finite elements, openEMS, Cramér-Rao bounds",
      crit: "Not yet public.", meas: "Not yet public", stamp: ["prep", "In preparation"],
      sum: "Can an antenna under a lying patient sense compression of deep muscle? Finite elements, openEMS simulations and Cramér-Rao bounds on what the reflected signal can tell." },
    oref0: { no: "R-04", cat: "project", topic: "Software verification", title: "oref0 IOB split bug",
      dut: "oref0 lib/iob/history.js, splitTimespan (also in Trio v0.2.0 to v0.8.4)", ref: "Lean 4 model of the splitter, closed-loop replay of the real code with SMB",
      crit: "Every minute of a temp basal must be counted in insulin on board.",
      meas: "Last chunk dropped", measSub: "real IOB up to 0.40 U above max_iob in the replay", stamp: ["fail", "Bug confirmed"],
      sum: "oref0, the open-source algorithm behind OpenAPS, drops the last chunk of a long temp basal from insulin on board when a basal change falls in the chunk before it. A Lean 4 model gives the exact condition, and a closed-loop replay of the real code shows SMBs that pass max_iob.",
      code: GH + "oref0-iob-split-bug", body: "oref0" },
    "kill-tests": { no: "KT", cat: "kill", topic: "Collection", title: "Ten kill tests", dut: "Ten device ideas", ref: "biomedical-kill-tests",
      crit: "Each idea had its own pass line, written before the first calculation.",
      meas: "0 of 10", measSub: "reached its pass line", stamp: ["fail", "All abandoned"], sum: "Ten device ideas, each with a pass line written before the first calculation. None of them reached it.",
      code: GH + "biomedical-kill-tests", body: "kill-tests", idx: 0, members: KILLS.map(k => k.id) },
  };
  KILLS.forEach((k, i) => {
    const f = fmt(k);
    REPORTS[k.id] = { no: "KT-" + String(i + 1).padStart(2, "0"), cat: "kill", topic: "Kill test", title: k.name,
      dut: "Device idea, modelled", ref: "biomedical-kill-tests / " + k.dir,
      crit: k.crit, meas: f(k.got), measSub: "needed " + f(k.need), stamp: k.inconclusive ? ["hold", "Inconclusive"] : ["fail", "Fail"],
      sum: k.res, code: KT + k.dir, kill: k, parent: "kill-tests" };
  });
  // The shelf holds the projects and the collection; a kill test steps only through its collection.
  const ORDER = Object.keys(REPORTS).filter(k => !REPORTS[k].hidden && !REPORTS[k].parent);
  const seqOf = key => REPORTS[key].parent ? REPORTS[REPORTS[key].parent].members : ORDER;

  // Card art: labelled explanatory figures on cream ECG paper. Drawn at 800 px inside a margin,
  // below the top-right corner where the stamp sits. Labels are large enough to read on a card.
  const artCache = {};
  const INK = { paper: "#fdf6ee", minor: "#f7dfd7", major: "#ecbcb4", red: "#b8323f", navy: "#1e2742", slate: "#4d6178", grey: "#7c7c86", pass: "#2e7a57" };
  const S = 800, L = "'Barlow Semi Condensed', sans-serif", R = "'STIX Two Text', Georgia, serif";
  function paper(ctx) {
    ctx.fillStyle = INK.paper; ctx.fillRect(0, 0, S, S);
    for (const [step, col, w] of [[16, INK.minor, 1], [80, INK.major, 1.4]]) {
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
      for (let p = 0; p <= S + 0.1; p += step) { ctx.moveTo(p, 0); ctx.lineTo(p, S); ctx.moveTo(0, p); ctx.lineTo(S, p); }
      ctx.stroke();
    }
  }
  function label(ctx, s, x, y, o = {}) {
    ctx.font = `${o.w || 500} ${o.size || 34}px ${o.serif ? R : L}`; ctx.fillStyle = o.color || INK.navy;
    ctx.textAlign = o.align || "left"; ctx.textBaseline = o.base || "alphabetic";
    const w = ctx.measureText(s).width;
    if (ctx.textAlign === "left") x = Math.min(x, S - 40 - w);
    if (o.halo) { ctx.save(); ctx.strokeStyle = INK.paper; ctx.lineWidth = 10; ctx.lineJoin = "round"; ctx.strokeText(s, x, y); ctx.restore(); }
    ctx.fillText(s, x, y); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  }
  function path(ctx, n, fx, fy, col, w, dash) {
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineJoin = ctx.lineCap = "round"; ctx.setLineDash(dash || []);
    ctx.beginPath();
    for (let i = 0; i <= n; i++) { const x = fx(i / n), y = fy(i / n); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke(); ctx.setLineDash([]);
  }
  function arrow(ctx, x1, y1, x2, y2, col = INK.navy) {
    ctx.strokeStyle = ctx.fillStyle = col; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    const a = Math.atan2(y2 - y1, x2 - x1); ctx.beginPath(); ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 14 * Math.cos(a - 0.4), y2 - 14 * Math.sin(a - 0.4)); ctx.lineTo(x2 - 14 * Math.cos(a + 0.4), y2 - 14 * Math.sin(a + 0.4)); ctx.fill();
  }
  const gauss = (t, c, w, a) => a * Math.exp(-(((t - c) / w) ** 2));
  const beat = (t, st) => {
    let v = gauss(t, 0.1, 0.022, 0.16) + gauss(t, 0.215, 0.008, -0.12) + gauss(t, 0.24, 0.009, 1.5) + gauss(t, 0.262, 0.009, -0.35) + gauss(t, 0.46, 0.045, 0.42);
    if (t > 0.27 && t < 0.52) v += st * Math.min(1, (t - 0.27) / 0.012) * Math.min(1, (0.52 - t) / 0.06);
    return v;
  };
  const DRAW = {
    // One beat, before and after a baseline filter that passes the impulse test.
    st(ctx) {
      const X = t => 90 + t / 0.8 * 560, Y = v => 560 - v * 260;
      path(ctx, 800, u => X(u * 0.8), u => Y(beat(u * 0.8, 0.2)), INK.grey, 4, [12, 9]);
      path(ctx, 800, u => X(u * 0.8), u => Y(beat(u * 0.8, 0.08)), INK.red, 5);
      ctx.strokeStyle = INK.navy; ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(X(0.05), Y(0)); ctx.lineTo(X(0.78), Y(0)); ctx.stroke(); ctx.setLineDash([]);
      const xb = X(0.36);
      arrow(ctx, xb, Y(0), xb, Y(0.2) + 4); arrow(ctx, xb + 70, Y(0), xb + 70, Y(0.08) + 4, INK.red);
      label(ctx, "ST +200 µV", X(0.52), Y(0.2) - 36, { color: INK.slate });
      label(ctx, "left after the filter", X(0.52), Y(0) + 70, { color: INK.red });
      label(ctx, "baseline", 90, Y(0) + 40, { size: 28, color: INK.slate });
      label(ctx, "before", 560, 190, { color: INK.grey }); label(ctx, "after", 560, 235, { color: INK.red });
      path(ctx, 1, u => 470 + u * 70, () => 178, INK.grey, 4, [12, 9]); path(ctx, 1, u => 470 + u * 70, () => 223, INK.red, 5);
    },
    // An overload pulse drives the amplifier into its rail; the trace takes time to come back.
    overload(ctx) {
      const X = u => 70 + u * 660, base = 600, rail = 260, Y = v => Math.max(rail, base - v * 260);
      const v = u => { let s = gauss((u * 3) % 0.75, 0.24, 0.008, 0.9) - 0; if (u > 0.22) s += 2.2 * Math.exp(-(u - 0.22) / 0.16) * Math.min(1, (u - 0.22) / 0.01); return s; };
      ctx.strokeStyle = INK.navy; ctx.lineWidth = 2; ctx.setLineDash([12, 8]); ctx.beginPath(); ctx.moveTo(70, rail); ctx.lineTo(730, rail); ctx.stroke(); ctx.setLineDash([]);
      label(ctx, "supply rail", 430, rail - 18, { color: INK.slate });
      path(ctx, 1600, X, u => Y(v(u)), INK.red, 5);
      arrow(ctx, X(0.22), 690, X(0.62), 690);
      ctx.strokeStyle = INK.navy; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(0.22), 670); ctx.lineTo(X(0.22), 710); ctx.stroke();
      label(ctx, "recovery time", X(0.42), 740, { align: "center" });
      label(ctx, "overload", X(0.22), rail - 18, { align: "center", color: INK.red });
      label(ctx, "ECG", 70, 170, { color: INK.slate });
    },
    // Cross-section of a thigh lying on an antenna; the wave has to reach the muscle and come back.
    microwave(ctx) {
      const cx = 400, cy = 400;
      ctx.fillStyle = "#f3e2c4"; ctx.strokeStyle = INK.navy; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(cx, cy, 250, 190, 0, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#e9b2ab"; ctx.beginPath(); ctx.ellipse(cx, cy + 8, 205, 150, 0, 0, 7); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.beginPath(); ctx.ellipse(cx, cy + 8, 205, 150, 0, 0, 7); ctx.clip();
      ctx.strokeStyle = INK.red; ctx.lineWidth = 2; for (let x = 160; x < 640; x += 14) { ctx.beginPath(); ctx.moveTo(x, 600); ctx.lineTo(x + 120, 440); ctx.stroke(); }
      ctx.restore();
      ctx.fillStyle = INK.paper; ctx.beginPath(); ctx.ellipse(cx - 10, cy - 10, 48, 40, 0, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK.navy; ctx.fillRect(230, 640, 340, 16);
      for (let i = 1; i <= 3; i++) { ctx.strokeStyle = `rgba(184,50,63,${0.9 - i * 0.2})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, 648, 40 + i * 40, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
      label(ctx, "antenna under the patient", cx, 712, { align: "center" });
      label(ctx, "bone", cx - 10, cy - 2, { align: "center", base: "middle", size: 28 });
      label(ctx, "muscle", cx + 120, cy - 60, { halo: true });
      label(ctx, "compressed", cx + 40, cy + 112, { halo: true, color: INK.red, size: 30 });
      label(ctx, "fat and skin", cx + 150, 196, { halo: true, size: 30 });
    },
    // A long temp basal cut into 30-min chunks; the last chunk is dropped from insulin on board.
    oref0(ctx) {
      const X = m => 110 + m / 120 * 580, y = 330, h = 110;
      ctx.fillStyle = "rgba(30,39,66,0.12)"; ctx.fillRect(X(0), y, X(90) - X(0), h);
      ctx.strokeStyle = INK.navy; ctx.lineWidth = 3; ctx.strokeRect(X(0), y, X(90) - X(0), h);
      ctx.strokeStyle = INK.red; ctx.lineWidth = 3; ctx.setLineDash([12, 9]); ctx.strokeRect(X(90), y, X(120) - X(90), h); ctx.setLineDash([]);
      ctx.save(); ctx.beginPath(); ctx.rect(X(90), y, X(120) - X(90), h); ctx.clip();
      ctx.strokeStyle = "rgba(184,50,63,0.45)"; ctx.lineWidth = 2; for (let x = X(90) - h; x < X(120); x += 16) { ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + h, y); ctx.stroke(); }
      ctx.restore();
      ctx.strokeStyle = INK.navy; ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]);
      for (const m of [30, 60]) { ctx.beginPath(); ctx.moveTo(X(m), y - 20); ctx.lineTo(X(m), y + h + 20); ctx.stroke(); }
      ctx.setLineDash([]);
      ctx.strokeStyle = INK.red; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(X(80), y - 60); ctx.lineTo(X(80), y + h + 30); ctx.stroke();
      label(ctx, "basal change", X(80), y - 76, { align: "center", color: INK.red });
      label(ctx, "temp basal", X(0), y + h + 70, { color: INK.slate });
      label(ctx, "dropped", X(105), y + h + 70, { align: "center", color: INK.red });
      label(ctx, "30-min chunks", X(45), y - 40, { align: "center", size: 28, color: INK.slate });
      label(ctx, "insulin on board", 110, 620, { size: 30, color: INK.navy });
      path(ctx, 200, u => 110 + u * 580, u => 700 - 60 * Math.exp(-(((u - 0.45) / 0.3) ** 2)) - 40 * u, INK.grey, 4, [12, 9]);
      path(ctx, 200, u => 110 + u * 580, u => 700 - 60 * Math.exp(-(((u - 0.45) / 0.3) ** 2)) - 40 * u + 45 * Math.min(1, Math.max(0, (u - 0.6) / 0.15)), INK.red, 5);
      label(ctx, "real", 600, 640, { size: 28, color: INK.grey }); label(ctx, "counted", 600, 760, { size: 28, color: INK.red });
    },
  };
  // Collection: how much of its own pass line each idea reached.
  function collection(ctx) {
    const x0 = 290, x1 = 690, top = 190, rowH = 52;
    label(ctx, "Share of its pass line reached", 60, 140, { size: 32, color: INK.slate });
    KILLS.forEach((k, i) => {
      const y = top + i * rowH, f = Math.max(0, Math.min(1.15, (k.got) / k.need)), x = x0 + (x1 - x0) * f / 1.15;
      label(ctx, k.short, 60, y + 30, { size: 30 });
      ctx.fillStyle = INK.navy; ctx.fillRect(x0, y + 8, x - x0, 30);
    });
    const xp = x0 + (x1 - x0) / 1.15;
    ctx.strokeStyle = INK.red; ctx.lineWidth = 3.5; ctx.setLineDash([10, 7]);
    ctx.beginPath(); ctx.moveTo(xp, top - 10); ctx.lineTo(xp, top + 10 * rowH + 4); ctx.stroke(); ctx.setLineDash([]);
    label(ctx, "pass line", xp, top + 10 * rowH + 44, { align: "center", color: INK.red, size: 30 });
    label(ctx, "0", x0, top + 10 * rowH + 44, { align: "center", size: 28, color: INK.slate });
  }
  // One kill test: its own metric on an axis, the pass line and the measured value.
  function single(ctx, k) {
    const lo = k.lo ?? 0, x0 = 80, x1 = 720, ay = 470, X = v => x0 + (x1 - x0) * Math.min(1, Math.max(0, (v - lo) / (k.max - lo)));
    const f = v => v.toFixed(k.fmt ?? (v < 1 ? 3 : 1)) + k.unit;
    label(ctx, k.metric, 70, 150, { size: 32, color: INK.slate });
    ctx.fillStyle = "rgba(184,50,63,0.10)"; ctx.fillRect(x0, ay - 170, X(k.need) - x0, 170);
    ctx.fillStyle = "rgba(46,122,87,0.14)"; ctx.fillRect(X(k.need), ay - 170, x1 - X(k.need), 170);
    ctx.fillStyle = INK.navy; ctx.fillRect(x0, ay - 110, Math.max(4, X(k.got) - x0), 60);
    ctx.strokeStyle = INK.navy; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x0, ay); ctx.lineTo(x1, ay); ctx.stroke();
    const span = k.max - lo, step = span <= 1.2 ? 0.2 : span <= 12 ? 2 : span <= 20 ? 4 : 20;
    for (let v = lo; v <= k.max + 1e-9; v += step) {
      ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(X(v), ay); ctx.lineTo(X(v), ay + 14); ctx.stroke();
      label(ctx, +v.toFixed(2) + "", X(v), ay + 48, { align: "center", size: 28, color: INK.slate });
    }
    ctx.strokeStyle = INK.red; ctx.lineWidth = 4; ctx.setLineDash([10, 7]);
    ctx.beginPath(); ctx.moveTo(X(k.need), ay - 200); ctx.lineTo(X(k.need), ay + 4); ctx.stroke(); ctx.setLineDash([]);
    const px = X(k.need), right = px > 520;
    label(ctx, "pass line " + f(k.need), right ? px - 12 : px + 12, ay - 214, { align: right ? "right" : "left", color: INK.red, size: 30 });
    label(ctx, "fail", x0 + 14, ay - 140, { size: 28, color: INK.red });
    if (x1 - px > 70) label(ctx, "pass", x1 - 14, ay - 140, { size: 28, color: INK.pass, align: "right" });
    label(ctx, "measured", 70, 640, { size: 32, color: INK.slate });
    label(ctx, f(k.got), 70, 720, { size: 80, serif: true });
  }
  function art(key) {
    if (artCache[key]) return artCache[key];
    const r = REPORTS[key], cv = document.createElement("canvas"); cv.width = cv.height = S;
    const ctx = cv.getContext("2d");
    paper(ctx);
    if (r.kill) single(ctx, r.kill); else if (r.members) collection(ctx); else if (DRAW[key]) DRAW[key](ctx);
    return (artCache[key] = cv.toDataURL("image/png"));
  }
  // Figures drawn before the label fonts arrived would keep a fallback face: redraw them once they load.
  const FONTS = ["500 34px 'Barlow Semi Condensed'", "500 80px 'STIX Two Text'"];
  if (!FONTS.every(f => document.fonts.check(f))) Promise.all(FONTS.map(f => document.fonts.load(f))).then(() => {
    for (const k in artCache) delete artCache[k];
    document.querySelectorAll("img[data-art]").forEach(img => { img.src = art(img.dataset.art); });
  });
  function storyHTML(k) {
    return `<dl class="story"><dt>The idea</dt><dd>${k.hyp}</dd><dt>How it was tested</dt><dd>${k.how}</dd>
      <dt>What came out</dt><dd>${k.found}</dd><dt>Why it was abandoned</dt><dd>${k.why}</dd></dl>`;
  }
  window.storyHTML = storyHTML;
  function gaugeHTML(k) {
    const f = fmt(k), got = 100 * k.got / k.max, need = 100 * k.need / k.max;
    return `<div class="gauge" data-got="${got / 100}"><div class="fill"></div><div class="gap" style="left:${got}%;width:${need - got}%"></div><div class="line" style="left:${need}%"></div></div>
      <div class="gauge-legend"><span>Measured ${f(k.got)}</span><span>Needed ${f(k.need)}</span></div>`;
  }
  function runGauges(el) {
    requestAnimationFrame(() => requestAnimationFrame(() => el.querySelectorAll(".gauge").forEach(g => {
      g.querySelector(".fill").style.transform = `scaleX(${g.dataset.got})`;
      g.querySelector(".gap").style.opacity = 1;
    })));
  }
  window.gaugeHTML = gaugeHTML; window.runGauges = runGauges;

  const reader = document.getElementById("reader"), rbody = document.getElementById("reader-body");
  const $ = id => document.getElementById(id);
  let slot = null, current = null;
  function borrow(id) {
    const el = document.getElementById(id);
    slot = { el, home: el.parentNode, next: el.nextSibling };
    rbody.appendChild(el);
  }
  function giveBack() {
    if (slot) { slot.home.insertBefore(slot.el, slot.next); slot = null; }
    rbody.innerHTML = "";
  }
  const stampHTML = st => `<span class="stamp ${st[0]}">${st[1]}</span>`;
  function fill(key) {
    const r = REPORTS[key];
    const cat = $("rep-cat");
    if (r.parent) {
      cat.innerHTML = `<button type="button" class="rd-up">${REPORTS[r.parent].title}</button> · ${r.no}`;
      cat.querySelector("button").addEventListener("click", () => window.openReport(r.parent, "replace"));
    } else cat.textContent = r.no + " · " + r.topic;
    $("report-title").textContent = r.title;
    $("rep-fig").src = art(key); $("rep-fig").dataset.art = key;
    $("rep-sum").textContent = r.sum || "";
    const code = $("rep-code"); code.hidden = !r.code; if (r.code) code.href = r.code;
    $("rep-dut").textContent = r.dut;
    $("rep-ref").textContent = r.ref;
    $("rep-crit").textContent = r.crit;
    $("rep-res").textContent = r.meas ? r.meas + (r.measSub ? ", " + r.measSub : "") : "Run the test below.";
    $("rep-verdict").innerHTML = stampHTML(r.stamp);
    const seq = seqOf(key), i = seq.indexOf(key);
    $("rep-nav").hidden = i < 0;
    $("rep-pos").textContent = i < 0 ? "" : `${i + 1} / ${seq.length}`;
    giveBack();
    if (r.kill) { rbody.innerHTML = gaugeHTML(r.kill) + storyHTML(r.kill); runGauges(rbody); }
    else if (r.body) { borrow(r.body); if (r.idx !== undefined && window.gateShow) window.gateShow(r.idx); }
    else rbody.innerHTML = `<p class="soon">The write-up and code will be published here.</p>`;
  }
  // Open a report. Every report is addressable by URL hash, and Back closes it.
  window.openReport = (key, push = true) => {
    if (!REPORTS[key]) return;
    fill(key); current = key;
    if (!reader.open) reader.showModal();
    $("rep-scroll").scrollTop = 0;
    $("reader-close").focus({ preventScroll: true });
    requestAnimationFrame(() => { $("rep-scroll").scrollTop = 0; });
    if (push === "replace") history.replaceState({ report: key }, "", "#" + key);
    else if (push && location.hash !== "#" + key) history.pushState({ report: key }, "", "#" + key);
  };
  const step = d => { if (!current) return; const seq = seqOf(current), i = seq.indexOf(current); if (i >= 0) window.openReport(seq[(i + d + seq.length) % seq.length], "replace"); };
  $("rep-prev").addEventListener("click", () => step(-1));
  $("rep-next").addEventListener("click", () => step(1));
  reader.addEventListener("keydown", e => {
    if (e.target.closest("input, textarea, select")) return;
    if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1);
  });
  reader.addEventListener("close", () => {
    giveBack();
    if (current && location.hash === "#" + current) history.pushState(null, "", location.pathname + location.search);
    current = null;
  });
  $("reader-close").addEventListener("click", () => reader.close());
  reader.addEventListener("click", e => { if (e.target === reader) reader.close(); });
  const route = () => {
    const h = decodeURIComponent(location.hash.slice(1));
    if (REPORTS[h]) window.openReport(h, false);
    else if (reader.open) { current = null; reader.close(); }
    if (h === "register" && $("register")) $("register").open = true;
  };
  addEventListener("popstate", route);
  addEventListener("hashchange", route);

  // ---------- the shelf (plain page) ----------
  (function shelf() {
    const track = $("shelf-track"); if (!track) return;
    ORDER.forEach((key, i) => {
      const r = REPORTS[key], b = document.createElement("button");
      b.type = "button"; b.className = r.members ? "card collection" : "card";
      b.innerHTML = `<span class="card-art"><img src="${art(key)}" data-art="${key}" alt="" loading="lazy">${stampHTML(r.stamp)}</span>
        <span class="card-label"><small>${r.members ? `Collection of ${r.members.length}` : r.topic} · ${String(i + 1).padStart(2, "0")}/${String(ORDER.length).padStart(2, "0")}</small><b>${r.title}</b></span>`;
      b.addEventListener("click", () => window.openReport(key));
      track.appendChild(b);
    });
    const by = d => track.scrollBy({ left: d * (track.querySelector(".card").offsetWidth + 24) * 2, behavior: reduced ? "auto" : "smooth" });
    $("shelf-prev").addEventListener("click", () => by(-1));
    $("shelf-next").addEventListener("click", () => by(1));
  })();

  (function register() {
    const body = $("reg-body"); if (!body) return;
    const q = $("reg-search"), tabs = [...document.querySelectorAll("#reg-tabs button")], empty = $("reg-empty");
    let cat = "all";
    ORDER.flatMap(key => [key, ...(REPORTS[key].members || [])]).forEach(key => {
      const r = REPORTS[key], tr = document.createElement("tr");
      if (r.parent) tr.className = "sub"; else if (r.members) tr.className = "group";
      tr.dataset.c = r.cat; tr.dataset.s = [r.no, r.title, r.crit, r.meas, r.stamp[1]].join(" ").toLowerCase();
      tr.innerHTML = `<td class="no">${r.no}</td>
        <td class="entry"><button type="button">${r.title}</button>${r.cat === "project" ? `<small>${r.dut}</small>` : ""}</td>
        <td class="crit">${r.crit}</td>
        <td class="meas">${r.meas ? `<b>${r.meas}</b>${r.measSub ? `<span>${r.measSub}</span>` : ""}` : ""}</td>
        <td class="verd">${stampHTML(r.stamp)}</td>`;
      tr.addEventListener("click", () => window.openReport(key));
      body.appendChild(tr);
    });
    function filter() {
      const s = q.value.trim().toLowerCase(); let n = 0;
      [...body.children].forEach(tr => { const ok = (cat === "all" || tr.dataset.c === cat) && tr.dataset.s.includes(s); tr.hidden = !ok; n += ok; });
      empty.hidden = n > 0;
    }
    q.addEventListener("input", filter);
    tabs.forEach(b => b.addEventListener("click", () => {
      cat = b.dataset.c;
      tabs.forEach(o => { o.classList.toggle("on", o === b); o.setAttribute("aria-pressed", o === b); });
      filter();
    }));
    $("reg-clear").addEventListener("click", () => { q.value = ""; tabs[0].click(); });
  })();

  window.LAB_DATA = { KILLS, REPORTS };
  route();
  // The browser scrolls to a fragment target after load; some targets now live inside the report.
  addEventListener("load", () => { if (reader.open) $("rep-scroll").scrollTop = 0; });
})();
