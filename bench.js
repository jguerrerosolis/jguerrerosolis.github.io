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

  // Card art, drawn for the square card instead of cropping a figure. Kill tests are a panel meter
  // reading the result against the pass line; projects are a trace on ECG paper.
  const artCache = {};
  const LBL = "'Barlow Semi Condensed', sans-serif", SER = "'STIX Two Text', Georgia, serif";
  function plate(ctx, W, code) {
    ctx.fillStyle = "#f6f2e7"; ctx.fillRect(0, 0, W, W);
    for (let n = 0; n < 9000; n++) { ctx.fillStyle = `rgba(80,60,30,${Math.random() * 0.05})`; ctx.fillRect(Math.random() * W, Math.random() * W, 1.5, 1.5); }
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.strokeRect(28, 28, W - 56, W - 56);
    ctx.lineWidth = 1; ctx.strokeRect(36, 36, W - 72, W - 72);
    ctx.fillStyle = C.ink; ctx.font = `600 46px ${LBL}`; ctx.textAlign = "left"; ctx.fillText(code, 64, 104);
  }
  function meter(ctx, W, r) {
    const k = r.kill, f = fmt(k), cx = W / 2, cy = 560, R = 320, lo = k.lo ?? 0;
    const a0 = Math.PI * (1 + 1 / 9), a1 = Math.PI * (2 - 1 / 9), A = v => a0 + (a1 - a0) * Math.min(1, Math.max(0, (v - lo) / (k.max - lo)));
    const P = (a, rad) => [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad];
    // fail band up to the pass line, hatched; pass band beyond it
    ctx.lineCap = "butt";
    ctx.strokeStyle = "rgba(184,50,43,0.85)"; ctx.lineWidth = 22; ctx.beginPath(); ctx.arc(cx, cy, R - 11, a0, A(k.need)); ctx.stroke();
    ctx.strokeStyle = C.ok; ctx.lineWidth = 22; ctx.beginPath(); ctx.arc(cx, cy, R - 11, A(k.need), a1); ctx.stroke();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R - 22, a0, a1); ctx.stroke();
    // ticks and numbers
    const span = k.max - lo, step = span <= 1.2 ? 0.2 : span <= 12 ? 2 : span <= 20 ? 4 : 20;
    ctx.fillStyle = C.ink; ctx.font = `500 34px ${LBL}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (let i = 0; lo + i * step / 4 <= k.max + 1e-9; i++) {
      const v = lo + i * step / 4, a = A(v), major = i % 4 === 0, [x1, y1] = P(a, R), [x2, y2] = P(a, R + (major ? 24 : 12));
      ctx.lineWidth = major ? 3 : 1.5; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (major) { const [tx, ty] = P(a, R + 52); ctx.fillText(+v.toFixed(2) + "", tx, ty); }
    }
    // the pass line, written before the calculation
    const [p1x, p1y] = P(A(k.need), R - 40), [p2x, p2y] = P(A(k.need), R + 26);
    ctx.setLineDash([8, 6]); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.stroke(); ctx.setLineDash([]);
    const [lx, ly] = P(A(k.need), R - 70);
    ctx.font = `600 30px ${LBL}`; ctx.fillText("PASS", lx, ly);
    // needle with a soft shadow, then the pivot
    const [nx, ny] = P(A(k.got), R - 30);
    ctx.save(); ctx.translate(5, 7); ctx.strokeStyle = "rgba(0,0,0,0.18)"; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(nx, ny); ctx.stroke(); ctx.restore();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 4; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(nx, ny); ctx.stroke();
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(cx, cy, 20, 0, 7); ctx.fill();
    ctx.fillStyle = "#c9c2ad"; ctx.beginPath(); ctx.arc(cx, cy, 7, 0, 7); ctx.fill();
    // the reading
    ctx.fillStyle = C.ink; ctx.textBaseline = "alphabetic";
    ctx.font = `500 104px ${SER}`; ctx.fillText(k.unit ? f(k.got) : "AUC " + f(k.got), cx, 688);
    ctx.font = `500 38px ${LBL}`; ctx.fillStyle = "#475366"; ctx.fillText("needed " + f(k.need), cx, 742);
    ctx.textAlign = "left";
  }
  // A synthetic beat: P, QRS, ST level st (mV), T. t in seconds from the beat start.
  const beat = (t, st) => {
    const g = (c, w, a) => a * Math.exp(-(((t - c) / w) ** 2));
    let v = g(0.1, 0.03, 0.15) + g(0.22, 0.01, -0.12) + g(0.25, 0.012, 1.2) + g(0.28, 0.012, -0.3) + g(0.48, 0.06, 0.35);
    if (t > 0.3 && t < 0.42) v += st; else if (t >= 0.42 && t < 0.5) v += st * (0.5 - t) / 0.08; else if (t > 0.28 && t <= 0.3) v += st * (t - 0.28) / 0.02;
    return v;
  };
  function trace(ctx, W, key) {
    ctx.fillStyle = C.ink; ctx.font = `600 46px ${LBL}`; ctx.textAlign = "left";
    ctx.fillText(REPORTS[key].no, 48, 92);
    ctx.font = `500 38px ${LBL}`;
    if (key === "st") {
      const X = t => 40 + t * 480, Y = v => 470 - v * 200, T = 0.8;
      const line = (st, col, wdt, dash) => {
        ctx.strokeStyle = col; ctx.lineWidth = wdt; ctx.setLineDash(dash || []); ctx.beginPath();
        for (let i = 0; i <= 1500; i++) { const t = i / 1000, v = beat(t % T, st); i ? ctx.lineTo(X(t), Y(v)) : ctx.moveTo(X(t), Y(v)); }
        ctx.stroke(); ctx.setLineDash([]);
      };
      ctx.fillStyle = "rgba(184,50,43,0.12)"; ctx.fillRect(X(0.3), Y(0.2), X(0.42) - X(0.3), Y(0.07) - Y(0.2));
      ctx.fillRect(X(1.1), Y(0.2), X(1.22) - X(1.1), Y(0.07) - Y(0.2));
      line(0.2, "rgba(20,33,58,0.45)", 3, [10, 7]); line(0.07, C.accent, 4.5);
      ctx.fillStyle = C.ink; ctx.fillText("+200 µV elevation", 300, 170);
      ctx.fillStyle = C.accent; ctx.fillText("after a filter that passes", 300, 640);
      ctx.fillStyle = C.ink;
    } else if (key === "overload") {
      const X = t => 40 + t * 240, rail = 210, Y = v => 520 - v * 160;
      ctx.strokeStyle = C.ink; ctx.setLineDash([12, 8]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(40, rail); ctx.lineTo(760, rail); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillText("supply rail", 560, rail - 16);
      ctx.strokeStyle = C.accent; ctx.lineWidth = 4.5; ctx.beginPath();
      for (let i = 0; i <= 3000; i++) {
        const t = i / 1000; let v = beat(t % 0.8, 0) * 0.9;
        if (t > 0.9) v += 4 * Math.exp(-(t - 0.9) / 0.45) * (t < 0.95 ? (t - 0.9) / 0.05 : 1);
        const y = Math.max(rail, Y(v)); i ? ctx.lineTo(X(t), y) : ctx.moveTo(X(t), y);
      }
      ctx.stroke();
      ctx.fillText("overload", X(0.7), rail - 16);
      ctx.fillText("recovery", X(1.5), Y(1.6) - 20);
    } else if (key === "microwave") {
      const cx = 400, cy = 400;
      for (let i = 9; i >= 1; i--) { ctx.strokeStyle = `rgba(184,50,43,${0.08 + i * 0.05})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, 700, 60 + i * 52, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke(); }
      const layer = (rx, ry, fill, stroke) => { ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, 7); ctx.fill(); ctx.stroke(); };
      layer(250, 190, "rgba(233,198,70,0.25)", C.ink); layer(225, 168, "rgba(184,50,43,0.18)", C.ink); layer(60, 50, "#f6f2e7", C.ink);
      ctx.fillStyle = C.ink; ctx.fillRect(250, 690, 300, 14);
      ctx.textAlign = "center"; ctx.fillText("antenna", 400, 755); ctx.fillText("muscle", 400, 300); ctx.fillText("fat", 640, 210); ctx.textAlign = "left";
    } else {
      const X = t => 60 + t / 2 * 520, Yv = v => 470 - v * 110;
      ctx.strokeStyle = C.ink; ctx.globalAlpha = 0.35; ctx.lineWidth = 3; ctx.beginPath();
      ctx.moveTo(X(0), Yv(0)); ctx.lineTo(X(0.2), Yv(0)); ctx.lineTo(X(0.2), Yv(3)); ctx.lineTo(X(0.3), Yv(3)); ctx.lineTo(X(0.3), Yv(0)); ctx.lineTo(X(2), Yv(0)); ctx.stroke();
      ctx.globalAlpha = 1; ctx.strokeStyle = C.accent; ctx.lineWidth = 4; ctx.beginPath();
      const tau = 1 / (2 * Math.PI * 0.05);
      for (let i = 0; i <= 400; i++) { const t = i / 200, s = t - 0.2; let y = 0; if (s >= 0 && s < 0.1) y = 3 * Math.exp(-s / tau); else if (s >= 0.1) y = 3 * (Math.exp(-s / tau) - Math.exp(-(s - 0.1) / tau)); i ? ctx.lineTo(X(t), Yv(y)) : ctx.moveTo(X(t), Yv(y)); }
      ctx.stroke();
    }
  }
  function rack(ctx, W) {
    const x0 = 210, x1 = 720, top = 136, rowH = 50;
    ctx.textBaseline = "middle";
    KILLS.forEach((k, i) => {
      const y = top + i * rowH + rowH / 2, lo = k.lo ?? 0, X = v => x0 + (x1 - x0) * Math.min(1, (v - lo) / (k.max - lo));
      ctx.fillStyle = C.ink; ctx.font = `500 30px ${LBL}`; ctx.textAlign = "left"; ctx.fillText("KT-" + String(i + 1).padStart(2, "0"), 64, y);
      ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.strokeRect(x0, y - 12, x1 - x0, 24);
      ctx.fillStyle = C.ink; ctx.fillRect(x0, y - 12, X(k.got) - x0, 24);
      ctx.strokeStyle = C.accent; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(X(k.need), y - 20); ctx.lineTo(X(k.need), y + 20); ctx.stroke();
    });
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
    ctx.fillStyle = C.ink; ctx.font = `500 52px ${SER}`; ctx.fillText("0 of 10 passed", W / 2, 718);
    ctx.fillStyle = "#475366"; ctx.font = `500 32px ${LBL}`; ctx.fillText("red tick: pass line fixed in advance", W / 2, 756);
    ctx.textAlign = "left";
  }
  function art(key) {
    if (artCache[key]) return artCache[key];
    const r = REPORTS[key], W = 800, cv = document.createElement("canvas"); cv.width = cv.height = W;
    const ctx = cv.getContext("2d");
    if (r.kill) { plate(ctx, W, r.no); meter(ctx, W, r); }
    else if (r.members) { plate(ctx, W, "KT-01 to KT-10"); rack(ctx, W); }
    else { ecgGrid(ctx, W, W, 16); trace(ctx, W, key); }
    return (artCache[key] = cv.toDataURL("image/png"));
  }
  // Prints drawn before the label font arrived would keep a fallback face: redraw them once it loads.
  const ART_FONT = "500 26px 'Barlow Semi Condensed'";
  if (!document.fonts.check(ART_FONT) || !document.fonts.check("500 96px 'STIX Two Text'")) Promise.all([document.fonts.load(ART_FONT), document.fonts.load("600 30px 'Barlow Semi Condensed'"), document.fonts.load("500 96px 'STIX Two Text'")]).then(() => {
    for (const k in artCache) delete artCache[k];
    document.querySelectorAll("img[data-art]").forEach(img => { img.src = art(img.dataset.art); });
  });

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
