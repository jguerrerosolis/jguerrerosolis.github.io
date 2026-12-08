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
    { id: "radial", name: "Radial-to-central pressure gap", got: 0.053, need: 1, max: 1.2, unit: " mmHg", better: "up",
      crit: "Two cases 10 mmHg apart must give radial waveforms that differ by at least 1 mmHg.",
      res: "They differ by 0.053 mmHg or less, so the gap is not identifiable from the radial wave alone.", dir: "radial-central-pressure-gap" },
    { id: "catheter", name: "Catheter laterolog rings", got: 94.7, need: 95, max: 100, lo: 80, unit: " %",
      crit: "Detect catheter withdrawal in at least 95 % of simulated cases.",
      res: "94.7 %, and equally spaced rings, the known layout, reached 94.5 %.", dir: "catheter-laterolog-impedance" },
    { id: "bandage", name: "Bandage flexural wave", got: 66.6, need: 95, max: 100, unit: " %",
      crit: "Pressure within ±5 mmHg in at least 95 % of legs.",
      res: "66.6 %. The wave is measurable, but the tissue underneath blurs the tension.", dir: "bandage-tension-flexural-wave" },
    { id: "incubator", name: "Incubator vapour balance", got: 41.2, need: 80, max: 100, unit: " %",
      crit: "Infant water loss within ±20 mL/kg/day in at least 80 % of scenarios.",
      res: "41.2 %. The infant's evaporation is 6.5 % of the water leaving with the air.", dir: "incubator-water-loss" },
    { id: "bladder", name: "Bladder tracer curve", got: 51.0, need: 80, max: 100, unit: " %",
      crit: "Bladder volume within max(25 %, 30 mL) in at least 80 % of scenarios, 30 min window.",
      res: "51.0 %.", dir: "bladder-tracer" },
    { id: "uterus", name: "Uterine firmness belt", got: 46.1, need: 80, max: 100, unit: " %",
      crit: "Uterine stiffness within ±30 % in at least 80 % of cases at 5 % noise.",
      res: "46.1 %. Wall and uterus cannot be separated at realistic noise.", dir: "uterine-firmness-indentation" },
    { id: "mouthpiece", name: "Acoustic spirometry mouthpiece", got: 28, need: 90, max: 100, unit: " %",
      crit: "Detect a 10 mm² lip leak with at least 90 % sensitivity at 90 % specificity.",
      res: "28 %. The open flowmeter short-circuits the sound source.", dir: "acoustic-spirometry-mouthpiece" },
    { id: "lymphedema", name: "Two-radius indentation, lymphedema", got: 0.57, need: 0.75, max: 1, unit: "", fmt: 2,
      crit: "AUC of at least 0.75 for fluid-dominated tissue, and better than one radius.",
      res: "AUC 0.57; a single radius reached 0.72.", dir: "lymphedema-indentation" },
    { id: "foslevodopa", name: "Foslevodopa infusion plume", got: 1.1, need: 10, max: 12, unit: " %",
      crit: "Levodopa must exceed its solubility in at least 10 % of scenarios for precipitation to explain the nodules.",
      res: "1.1 % of 1500 scenarios; the median local peak is 0.27 mg/mL against 5.8 mg/mL solubility.", dir: "foslevodopa-infusion-plume" },
    { id: "thermodilution", name: "Thermodilution with TR", got: 12, need: 15, max: 20, unit: " points", inconclusive: true,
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
        <p>${k.res}</p>
        <p class="gate-links"><a href="#${k.id}">Open this test</a><a href="https://github.com/jguerrerosolis/biomedical-kill-tests/tree/main/${k.dir}">Code and numbers</a></p>`;
      window.runGauges(det);
    }
    window.gateShow = show;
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

  // Card art in the style of the printed figures: cream ECG paper, red and navy ink, no labels.
  // Everything is drawn inside a margin, below the corner where the stamp sits, so nothing is cut.
  const artCache = {};
  const INK = { paper: "#fdf6ee", minor: "#f6d9d0", major: "#e6aba3", red: "#b8323f", navy: "#1e2742", slate: "#4d6178", grey: "#8a8a93", pale: "#d9d3cc" };
  const S = 640, M = 56, TOP = 112, BOT = S - 56;
  function paper(ctx) {
    ctx.fillStyle = INK.paper; ctx.fillRect(0, 0, S, S);
    for (const [step, col, w] of [[12.8, INK.minor, 1], [64, INK.major, 1.4]]) {
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
      for (let p = 0; p <= S + 0.1; p += step) { ctx.moveTo(p, 0); ctx.lineTo(p, S); ctx.moveTo(0, p); ctx.lineTo(S, p); }
      ctx.stroke();
    }
  }
  function path(ctx, n, fx, fy, col, w, dash) {
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineJoin = ctx.lineCap = "round"; ctx.setLineDash(dash || []);
    ctx.beginPath();
    for (let i = 0; i <= n; i++) { const x = fx(i / n), y = fy(i / n); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke(); ctx.setLineDash([]);
  }
  const gauss = (t, c, w, a) => a * Math.exp(-(((t - c) / w) ** 2));
  // One beat in mV; st raises the ST segment and the T wave with it.
  const beat = (t, st) => {
    let v = gauss(t, 0.1, 0.022, 0.16) + gauss(t, 0.215, 0.008, -0.12) + gauss(t, 0.24, 0.009, 1.5) + gauss(t, 0.262, 0.009, -0.35) + gauss(t, 0.46, 0.045, 0.42);
    if (t > 0.27 && t < 0.52) v += st * Math.min(1, (t - 0.27) / 0.012) * Math.min(1, (0.52 - t) / 0.06);
    return v;
  };
  const DRAW = {
    st(ctx) {
      const X = t => M + (t / 1.6) * (S - 2 * M), Y = v => BOT - 90 - v * 230;
      const fy = st => u => Y(beat((u * 1.6) % 0.8, st));
      path(ctx, 1600, u => X(u * 1.6), fy(0.2), INK.grey, 3.5);
      path(ctx, 1600, u => X(u * 1.6), fy(0.07), INK.red, 4.5);
    },
    overload(ctx) {
      const X = u => M + u * (S - 2 * M), base = BOT - 40, top = TOP + 40, Y = v => base - v * (base - top);
      const rise = u => u < 0.08 ? 0 : Math.min(1, (u - 0.08) / 0.02) * 0.7;
      const ideal = u => u < 0.1 ? rise(u) : 0.7 * Math.exp(-(u - 0.1) / 0.05);
      const real = u => u < 0.1 ? rise(u) : 0.7 * (1 + 0.6 * (1 - Math.exp(-(u - 0.1) / 0.025))) * Math.exp(-(u - 0.1) / 0.16);
      path(ctx, 800, X, u => Y(ideal(u)), INK.grey, 3.5, [12, 9]);
      path(ctx, 800, X, u => Y(real(u)), INK.red, 4.5);
    },
    microwave(ctx) {
      const x0 = M, y0 = TOP - 20, w = S - 2 * M, h = BOT - y0, cx = S / 2, ay = y0 + h * 0.3;
      ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip();
      const img = ctx.getImageData(x0, y0, w, h), d = img.data;
      const red = [184, 50, 63], navy = [30, 39, 66], bg = [253, 246, 238];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const px = x0 + x, py = y0 + y, r = Math.hypot(px - cx, py - ay), above = py < ay;
        const wave = Math.cos(r / 34), fall = above ? 1 : Math.exp(-r / 230) * 0.75, a = Math.min(1, Math.abs(wave) * 1.25) * fall;
        const c = wave > 0 ? red : navy, i = (y * w + x) * 4;
        for (let k = 0; k < 3; k++) d[i + k] = bg[k] + (c[k] - bg[k]) * a;
        d[i + 3] = 255;
      }
      ctx.putImageData(img, x0, y0);
      ctx.restore();
      ctx.strokeStyle = INK.navy; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x0, ay); ctx.lineTo(x0 + w, ay); ctx.stroke();
    },
    impulse(ctx) {
      const X = u => M + u * (S - 2 * M), base = BOT - 150, Y = v => base - v * 95;
      const tau = 1 / (2 * Math.PI * 0.05);
      path(ctx, 2, X, u => Y(0), INK.grey, 2, [8, 8]);
      path(ctx, 800, X, u => { const t = u * 2, s = t - 0.2; return Y(s < 0 || s >= 0.1 ? 0 : 3); }, INK.grey, 3.5);
      path(ctx, 800, X, u => { const t = u * 2, s = t - 0.2; let y = 0; if (s >= 0 && s < 0.1) y = 3 * Math.exp(-s / tau); else if (s >= 0.1) y = 3 * (Math.exp(-s / tau) - Math.exp(-(s - 0.1) / tau)); return Y(y); }, INK.red, 4.5);
    },
  };
  // Kill tests: one bar per idea against its pass line. A single test shows its own bar in ink.
  function bars(ctx, only) {
    const n = KILLS.length, gap = 14, bw = (S - 2 * M - gap * (n - 1)) / n, H = BOT - TOP;
    KILLS.forEach((k, i) => {
      const lo = k.lo ?? 0, f = v => Math.min(1, Math.max(0, (v - lo) / (k.max - lo))), x = M + i * (bw + gap);
      const on = !only || only === k.id;
      ctx.fillStyle = on ? INK.navy : INK.pale; ctx.fillRect(x, BOT - f(k.got) * H, bw, f(k.got) * H);
      ctx.fillStyle = on ? INK.red : "#e7b7b5"; ctx.fillRect(x - 6, BOT - f(k.need) * H - 2.5, bw + 12, 5);
    });
  }
  function art(key) {
    if (artCache[key]) return artCache[key];
    const r = REPORTS[key], cv = document.createElement("canvas"); cv.width = cv.height = S;
    const ctx = cv.getContext("2d");
    paper(ctx);
    if (r.kill) bars(ctx, key); else if (r.members) bars(ctx); else (DRAW[key] || DRAW.impulse)(ctx);
    return (artCache[key] = cv.toDataURL("image/png"));
  }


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
    $("rep-fig").src = art(key);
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
    if (r.kill) { rbody.innerHTML = gaugeHTML(r.kill); runGauges(rbody); }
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
      b.innerHTML = `<span class="card-art"><img src="${art(key)}" alt="" loading="lazy">${stampHTML(r.stamp)}</span>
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
