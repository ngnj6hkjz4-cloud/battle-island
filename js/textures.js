'use strict';
// Procedural textures drawn on canvases, with Sobel normal maps derived from their brightness.

const Tex = (() => {
  const cache = {};
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function rnd(seed) { return U.rng(seed); }

  function normalFrom(c, strength = 2.5) {
    const w = c.width, h = c.height;
    const src = c.getContext('2d').getImageData(0, 0, w, h).data;
    const lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      lum[i] = (src[i * 4] * 0.299 + src[i * 4 + 1] * 0.587 + src[i * 4 + 2] * 0.114) / 255;
    }
    const out = canvas(w, h);
    const ctx = out.getContext('2d');
    const img = ctx.createImageData(w, h);
    const d = img.data;
    const L = (x, y) => lum[((y + h) % h) * w + ((x + w) % w)];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tl = L(x - 1, y - 1), tc = L(x, y - 1), tr = L(x + 1, y - 1);
        const ml = L(x - 1, y), mr = L(x + 1, y);
        const bl = L(x - 1, y + 1), bc = L(x, y + 1), br = L(x + 1, y + 1);
        const dx = ((tr + 2 * mr + br) - (tl + 2 * ml + bl)) * 0.25 * strength;
        const dy = ((bl + 2 * bc + br) - (tl + 2 * tc + tr)) * 0.25 * strength;
        const l = Math.hypot(dx, dy, 1);
        const i = (y * w + x) * 4;
        d[i] = (-dx / l * 0.5 + 0.5) * 255;
        d[i + 1] = (dy / l * 0.5 + 0.5) * 255;
        d[i + 2] = (1 / l * 0.5 + 0.5) * 255;
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  function drawNail(g, x, y, r = 6) {
    g.fillStyle = 'rgba(20, 10, 4, 0.55)';
    g.beginPath(); g.arc(x + 1.5, y + 2, r + 1.5, 0, Math.PI * 2); g.fill();
    const rg = g.createRadialGradient(x - r * 0.35, y - r * 0.35, 1, x, y, r);
    rg.addColorStop(0, '#7a7570');
    rg.addColorStop(0.55, '#3b3734');
    rg.addColorStop(1, '#1a1715');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  function wood() {
    const S = 1024;
    const c = canvas(S, S), g = c.getContext('2d'), R = rnd(11);
    g.fillStyle = '#8b562b';
    g.fillRect(0, 0, S, S);

    const planks = 8, ph = S / planks;
    for (let i = 0; i < planks; i++) {
      const y = i * ph;
      const tone = (R() - 0.5) * 32;
      const r0 = Math.round(166 + tone), g0 = Math.round(108 + tone * 0.7), b0 = Math.round(54 + tone * 0.4);
      const grad = g.createLinearGradient(0, y, 0, y + ph);
      grad.addColorStop(0, `rgb(${r0 + 18},${g0 + 14},${b0 + 8})`);
      grad.addColorStop(0.45, `rgb(${r0},${g0},${b0})`);
      grad.addColorStop(1, `rgb(${r0 - 24},${g0 - 18},${b0 - 12})`);
      g.fillStyle = grad;
      g.fillRect(0, y, S, ph);

      // Fine organic timber grain
      for (let k = 0; k < 42; k++) {
        const dark = R() < 0.72;
        g.strokeStyle = dark
          ? `rgba(48, 22, 7, ${0.06 + R() * 0.14})`
          : `rgba(245, 198, 142, ${0.04 + R() * 0.08})`;
        g.lineWidth = 1 + R() * 2.4;
        g.beginPath();
        const yy = y + 6 + R() * (ph - 12);
        const freq = 0.012 + R() * 0.016;
        const amp = 1.5 + R() * 3.5;
        const phase = R() * 6.28;
        g.moveTo(0, yy);
        for (let x = 0; x <= S; x += 32) {
          g.lineTo(x, yy + Math.sin(x * freq + phase) * amp);
        }
        g.stroke();
      }

      // Growth-ring knots
      const knots = R() < 0.7 ? 2 : 1;
      for (let k = 0; k < knots; k++) {
        const kx = 90 + R() * (S - 180);
        const ky = y + ph * (0.28 + R() * 0.44);
        const rx = 18 + R() * 14, ry = 8 + R() * 6;
        for (let ring = 3; ring >= 1; ring--) {
          g.strokeStyle = `rgba(42, 18, 5, ${0.18 + (4 - ring) * 0.12})`;
          g.lineWidth = 2;
          g.beginPath();
          g.ellipse(kx, ky, rx * (ring * 0.42), ry * (ring * 0.42), 0, 0, Math.PI * 2);
          g.stroke();
        }
        const rg = g.createRadialGradient(kx, ky, 1, kx, ky, rx * 0.65);
        rg.addColorStop(0, 'rgba(34, 15, 4, 0.9)');
        rg.addColorStop(1, 'rgba(56, 26, 8, 0)');
        g.fillStyle = rg;
        g.beginPath(); g.ellipse(kx, ky, rx * 0.65, ry * 0.65, 0, 0, Math.PI * 2); g.fill();
      }

      // Staggered vertical plank butt-joint
      const seam = 140 + ((i * 317 + Math.floor(R() * 220)) % (S - 280));
      g.fillStyle = 'rgba(28, 12, 3, 0.75)';
      g.fillRect(seam, y, 5, ph);
      g.fillStyle = 'rgba(255, 218, 170, 0.2)';
      g.fillRect(seam + 5, y + 4, 3, ph - 8);
      drawNail(g, seam - 18, y + ph * 0.28, 5);
      drawNail(g, seam - 18, y + ph * 0.72, 5);
      drawNail(g, seam + 22, y + ph * 0.28, 5);
      drawNail(g, seam + 22, y + ph * 0.72, 5);

      // Horizontal plank bevels
      g.fillStyle = 'rgba(24, 10, 2, 0.88)';
      g.fillRect(0, y, S, 6);
      g.fillStyle = 'rgba(255, 224, 180, 0.24)';
      g.fillRect(0, y + 6, S, 3);
    }

    // Diagonal structural cross-brace timber
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(-Math.PI / 4);
    const bw = 96;
    g.fillStyle = 'rgba(22, 10, 3, 0.42)';
    g.fillRect(-S, -bw / 2 + 8, S * 2, bw);
    const bGrad = g.createLinearGradient(0, -bw / 2, 0, bw / 2);
    bGrad.addColorStop(0, '#b57842');
    bGrad.addColorStop(0.5, '#965e2e');
    bGrad.addColorStop(1, '#6f421d');
    g.fillStyle = bGrad;
    g.fillRect(-S, -bw / 2, S * 2, bw);
    g.strokeStyle = 'rgba(32, 14, 4, 0.85)';
    g.lineWidth = 5;
    g.strokeRect(-S, -bw / 2, S * 2, bw);
    g.strokeStyle = 'rgba(255, 220, 175, 0.28)';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(-S, -bw / 2 + 5); g.lineTo(S, -bw / 2 + 5); g.stroke();
    g.restore();

    // Heavy perimeter timber frame
    const fw = 46;
    g.fillStyle = '#5c3517';
    g.fillRect(0, 0, S, fw);
    g.fillRect(0, S - fw, S, fw);
    g.fillRect(0, 0, fw, S);
    g.fillRect(S - fw, 0, fw, S);

    g.strokeStyle = 'rgba(255, 215, 165, 0.26)';
    g.lineWidth = 4;
    g.strokeRect(fw + 2, fw + 2, S - (fw + 2) * 2, S - (fw + 2) * 2);
    g.strokeStyle = 'rgba(22, 10, 2, 0.85)';
    g.lineWidth = 6;
    g.strokeRect(3, 3, S - 6, S - 6);

    for (const [x, y] of [
      [23, 23], [S - 23, 23], [23, S - 23], [S - 23, S - 23],
      [S * 0.33, 23], [S * 0.67, 23], [S * 0.33, S - 23], [S * 0.67, S - 23],
      [23, S * 0.33], [23, S * 0.67], [S - 23, S * 0.33], [S - 23, S * 0.67]
    ]) {
      drawNail(g, x, y, 8);
    }
    return c;
  }

  function brick() {
    const S = 1024;
    const c = canvas(S, S), g = c.getContext('2d'), R = rnd(23);

    // Textured mortar bed
    g.fillStyle = '#b9ae9e';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 28000; i++) {
      const v = (R() - 0.5) * 0.28;
      g.fillStyle = v > 0 ? `rgba(255,250,240,${v})` : `rgba(45,40,35,${-v})`;
      g.fillRect(R() * S, R() * S, 2 + R() * 3, 2 + R() * 3);
    }

    const rows = 12, cols = 5;
    const bh = S / rows, bw = S / cols;
    const gap = 9;

    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (bw * 0.5);
      for (let i = -1; i <= cols; i++) {
        const bx = i * bw + off + gap * 0.5;
        const by = r * bh + gap * 0.5;
        const w = bw - gap;
        const h = bh - gap;

        // Kiln-fired clay variation
        const darkHeader = R() < 0.14;
        const hue = darkHeader ? 12 + R() * 10 : 7 + R() * 16;
        const sat = darkHeader ? 26 + R() * 14 : 48 + R() * 20;
        const lit = darkHeader ? 24 + R() * 9 : 34 + R() * 16;

        // Subtle drop shadow in mortar
        g.fillStyle = 'rgba(30, 22, 18, 0.35)';
        g.fillRect(bx + 2, by + 3, w, h);

        const bGrad = g.createLinearGradient(bx, by, bx, by + h);
        bGrad.addColorStop(0, `hsl(${hue}, ${sat}%, ${lit + 6}%)`);
        bGrad.addColorStop(0.5, `hsl(${hue}, ${sat}%, ${lit}%)`);
        bGrad.addColorStop(1, `hsl(${hue - 2}, ${sat + 4}%, ${lit - 7}%)`);
        g.fillStyle = bGrad;
        g.fillRect(bx, by, w, h);

        // Clay aggregate & pitting
        for (let k = 0; k < 70; k++) {
          const px = bx + 4 + R() * (w - 8);
          const py = by + 4 + R() * (h - 8);
          g.fillStyle = R() < 0.45
            ? `rgba(255, 226, 200, ${0.06 + R() * 0.14})`
            : `rgba(28, 10, 6, ${0.08 + R() * 0.2})`;
          g.fillRect(px, py, 2 + R() * 5, 2 + R() * 4);
        }

        // Crisp top-left highlight & bottom-right bevel
        g.fillStyle = 'rgba(255, 232, 212, 0.2)';
        g.fillRect(bx, by, w, 4);
        g.fillRect(bx, by, 3, h);
        g.fillStyle = 'rgba(20, 8, 4, 0.28)';
        g.fillRect(bx, by + h - 4, w, 4);
        g.fillRect(bx + w - 3, by, 3, h);
      }
    }

    // Concrete / stone perimeter coping border
    const border = 38;
    g.fillStyle = '#8b857c';
    g.fillRect(0, 0, S, border);
    g.fillRect(0, S - border, S, border);
    g.fillRect(0, 0, border, S);
    g.fillRect(S - border, 0, border, S);

    g.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    g.lineWidth = 4;
    g.strokeRect(border, border, S - border * 2, S - border * 2);
    g.strokeStyle = 'rgba(35, 32, 28, 0.65)';
    g.lineWidth = 5;
    g.strokeRect(2.5, 2.5, S - 5, S - 5);

    // Coping expansion seams
    g.fillStyle = 'rgba(40, 36, 32, 0.6)';
    for (let p = 128; p < S; p += 128) {
      g.fillRect(p, 0, 4, border);
      g.fillRect(p, S - border, 4, border);
      g.fillRect(0, p, border, 4);
      g.fillRect(S - border, p, border, 4);
    }
    return c;
  }

  function metal() {
    const S = 1024;
    const c = canvas(S, S), g = c.getContext('2d'), R = rnd(37);

    // Base galvanized steel plate
    const baseGrad = g.createLinearGradient(0, 0, S, S);
    baseGrad.addColorStop(0, '#9aa7b4');
    baseGrad.addColorStop(0.5, '#8693a0');
    baseGrad.addColorStop(1, '#717e8b');
    g.fillStyle = baseGrad;
    g.fillRect(0, 0, S, S);

    // Brushed alloy micro-grain
    for (let i = 0; i < 4500; i++) {
      const y = R() * S;
      g.fillStyle = R() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(20,28,36,0.05)';
      g.fillRect(R() * S, y, 25 + R() * 90, 1.5);
    }

    // Trapezoidal industrial corrugation ribs
    const ribW = 64;
    for (let x = 44; x < S - 44; x += ribW) {
      const rg = g.createLinearGradient(x, 0, x + ribW, 0);
      rg.addColorStop(0.0, 'rgba(18, 24, 30, 0.28)');
      rg.addColorStop(0.18, 'rgba(235, 245, 255, 0.26)');
      rg.addColorStop(0.52, 'rgba(215, 228, 240, 0.14)');
      rg.addColorStop(0.82, 'rgba(18, 24, 30, 0.30)');
      rg.addColorStop(1.0, 'rgba(18, 24, 30, 0.12)');
      g.fillStyle = rg;
      g.fillRect(x, 52, ribW, S - 104);
    }

    // Horizontal panel weld seam across middle
    g.fillStyle = 'rgba(24, 30, 38, 0.65)';
    g.fillRect(44, S / 2 - 4, S - 88, 8);
    g.fillStyle = 'rgba(235, 245, 255, 0.25)';
    g.fillRect(44, S / 2 + 4, S - 88, 3);

    // Surface scratches & wear
    for (let i = 0; i < 180; i++) {
      g.strokeStyle = R() < 0.6 ? `rgba(240, 248, 255, ${0.06 + R() * 0.12})` : `rgba(25, 32, 40, ${0.08 + R() * 0.12})`;
      g.lineWidth = 1 + R() * 1.4;
      g.beginPath();
      const x = 50 + R() * (S - 100), y = 50 + R() * (S - 100);
      g.moveTo(x, y);
      g.lineTo(x + (R() - 0.5) * 90, y + (R() - 0.5) * 35);
      g.stroke();
    }

    // Industrial hazard stripe along bottom sill
    g.save();
    g.beginPath();
    g.rect(48, S - 92, S - 96, 40);
    g.clip();
    g.fillStyle = '#262a2e';
    g.fillRect(48, S - 92, S - 96, 40);
    for (let x = -60; x < S + 60; x += 56) {
      g.fillStyle = '#e5ad18';
      g.beginPath();
      g.moveTo(x, S - 52);
      g.lineTo(x + 28, S - 52);
      g.lineTo(x + 68, S - 92);
      g.lineTo(x + 40, S - 92);
      g.fill();
    }
    g.fillStyle = 'rgba(0, 0, 0, 0.25)';
    g.fillRect(48, S - 92, S - 96, 5);
    g.restore();

    // Heavy structural steel perimeter frame & corner gusset plates
    const fw = 52;
    g.fillStyle = '#535d67';
    g.fillRect(0, 0, S, fw);
    g.fillRect(0, S - fw, S, fw);
    g.fillRect(0, 0, fw, S);
    g.fillRect(S - fw, 0, fw, S);

    // Corner gussets
    g.fillStyle = '#475059';
    for (const [gx, gy] of [[0, 0], [S - 110, 0], [0, S - 110], [S - 110, S - 110]]) {
      g.fillRect(gx, gy, 110, 110);
      g.strokeStyle = 'rgba(220, 235, 250, 0.2)';
      g.lineWidth = 3;
      g.strokeRect(gx + 3, gy + 3, 104, 104);
    }

    g.strokeStyle = 'rgba(230, 242, 255, 0.26)';
    g.lineWidth = 4;
    g.strokeRect(fw, fw, S - fw * 2, S - fw * 2);
    g.strokeStyle = 'rgba(20, 25, 30, 0.8)';
    g.lineWidth = 6;
    g.strokeRect(3, 3, S - 6, S - 6);

    // Shaded steel hex bolts
    const drawBolt = (bx, by) => {
      g.fillStyle = 'rgba(15, 20, 25, 0.65)';
      g.beginPath(); g.arc(bx, by, 12, 0, Math.PI * 2); g.fill();
      const rg = g.createRadialGradient(bx - 3, by - 3, 1, bx, by, 10);
      rg.addColorStop(0, '#eef4fa');
      rg.addColorStop(0.65, '#8c97a3');
      rg.addColorStop(1, '#394149');
      g.fillStyle = rg;
      g.beginPath(); g.arc(bx, by, 9.5, 0, Math.PI * 2); g.fill();
    };
    for (let p = 84; p <= S - 84; p += 107) {
      drawBolt(p, 26);
      drawBolt(p, S - 26);
      drawBolt(26, p);
      drawBolt(S - 26, p);
    }
    return c;
  }

  function detail(seed, base, varAmt, size = 256) {
    const c = canvas(size, size), g = c.getContext('2d'), R = rnd(seed);
    g.fillStyle = base; g.fillRect(0, 0, size, size);
    for (let i = 0; i < size * size / 6; i++) {
      const v = (R() - 0.5) * varAmt;
      g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
      g.fillRect(R() * size, R() * size, 1 + R() * 2, 1 + R() * 2);
    }
    return c;
  }

  function grassBlade() {
    const c = canvas(64, 128), g = c.getContext('2d'), R = rnd(5);
    for (let i = 0; i < 9; i++) {
      const x = 6 + R() * 52, w = 3 + R() * 4, h = 60 + R() * 64, lean = (R() - 0.5) * 22;
      const gr = g.createLinearGradient(0, 128, 0, 128 - h);
      gr.addColorStop(0, '#5f8f3a'); gr.addColorStop(1, '#c6ec7c');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(x - w, 128); g.quadraticCurveTo(x + lean * 0.3, 128 - h * 0.6, x + lean, 128 - h); g.quadraticCurveTo(x + lean * 0.3 + w * 0.3, 128 - h * 0.6, x + w, 128); g.fill();
    }
    return c;
  }

  function blueprint() {
    const S = 512;
    const c = canvas(S, S), g = c.getContext('2d');
    g.fillStyle = 'rgba(42, 148, 255, 0.26)';
    g.fillRect(0, 0, S, S);

    // Minor drafting subdivisions
    g.strokeStyle = 'rgba(150, 215, 255, 0.22)';
    g.lineWidth = 1.5;
    for (let i = 1; i < 16; i++) {
      if (i % 4 === 0) continue;
      g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, S); g.stroke();
      g.beginPath(); g.moveTo(0, i * 32); g.lineTo(S, i * 32); g.stroke();
    }

    // Major architectural grid lines
    g.strokeStyle = 'rgba(185, 232, 255, 0.55)';
    g.lineWidth = 2.5;
    for (let i = 1; i < 4; i++) {
      g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, S); g.stroke();
      g.beginPath(); g.moveTo(0, i * 128); g.lineTo(S, i * 128); g.stroke();
    }

    // Glowing outer frame + corner registration ticks
    g.strokeStyle = 'rgba(205, 240, 255, 0.95)';
    g.lineWidth = 10;
    g.strokeRect(5, 5, S - 10, S - 10);

    g.strokeStyle = 'rgba(235, 248, 255, 0.95)';
    g.lineWidth = 4;
    const m = 34;
    for (const [cx, cy, sx, sy] of [[18, 18, 1, 1], [S - 18, 18, -1, 1], [18, S - 18, 1, -1], [S - 18, S - 18, -1, -1]]) {
      g.beginPath();
      g.moveTo(cx + sx * m, cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + sy * m);
      g.stroke();
    }
    return c;
  }

  function glow() {
    const c = canvas(128, 128), g = c.getContext('2d');
    const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.25, 'rgba(255,255,255,0.6)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
    return c;
  }
  function flash() {
    const c = canvas(128, 128), g = c.getContext('2d');
    g.translate(64, 64);
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3);
      const gr = g.createLinearGradient(0, 0, 60, 0);
      gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(1, 'rgba(255,160,40,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, -7); g.lineTo(62, 0); g.lineTo(0, 7); g.fill();
    }
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, 30);
    rg.addColorStop(0, 'rgba(255,255,230,1)'); rg.addColorStop(1, 'rgba(255,180,60,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 30, 0, 7); g.fill();
    return c;
  }
  function flame() {
    const c = canvas(64, 128), g = c.getContext('2d');
    const R = rnd(77);
    for (let k = 0; k < 3; k++) {
      const w = [26, 18, 9][k], col = ['rgba(255,150,40,0.55)', 'rgba(255,210,110,0.8)', 'rgba(255,255,235,1)'][k];
      g.fillStyle = col; g.beginPath(); g.moveTo(32 - w, 128);
      for (let i = 0; i <= 8; i++) g.lineTo(32 - w * (1 - i / 9) * (0.8 + R() * 0.4), 128 - i * 14);
      g.lineTo(32, 8 + k * 22);
      for (let i = 8; i >= 0; i--) g.lineTo(32 + w * (1 - i / 9) * (0.8 + R() * 0.4), 128 - i * 14);
      g.closePath(); g.fill();
    }
    return c;
  }
  function cloud() {
    const c = canvas(256, 256), g = c.getContext('2d');
    const R = rnd(5);
    for (let i = 0; i < 26; i++) {
      const a = R() * 6.28, r = R() * 70, x = 128 + Math.cos(a) * r * 1.2, y = 140 + Math.sin(a) * r * 0.55, s = 30 + R() * 45;
      const rg = g.createRadialGradient(x, y - s * 0.2, 0, x, y, s);
      const sh = Math.round(228 + R() * 27);
      rg.addColorStop(0, `rgba(${sh},${sh},${Math.min(255, sh + 6)},0.85)`); rg.addColorStop(0.6, 'rgba(232,238,250,0.45)'); rg.addColorStop(1, 'rgba(232,238,250,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill();
    }
    return c;
  }
  function beam() {
    const c = canvas(64, 256), g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 256, 0, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
    const hg = g.createLinearGradient(0, 0, 64, 0);
    hg.addColorStop(0, 'rgba(0,0,0,1)'); hg.addColorStop(0.5, 'rgba(0,0,0,0)'); hg.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = hg; g.fillRect(0, 0, 64, 256);
    return c;
  }

  function get(name) {
    if (cache[name]) return cache[name];
    let t;
    const mk = (cv, srgb = true, rep = true) => {
      const tx = new THREE.CanvasTexture(cv);
      if (srgb) tx.colorSpace = THREE.SRGBColorSpace;
      if (rep) { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; }
      tx.anisotropy = 8;
      return tx;
    };
    switch (name) {
      case 'wood': { const c = wood(); t = { map: mk(c), normal: mk(normalFrom(c, 3.2), false) }; break; }
      case 'brick': { const c = brick(); t = { map: mk(c), normal: mk(normalFrom(c, 4.2), false) }; break; }
      case 'metal': { const c = metal(); t = { map: mk(c), normal: mk(normalFrom(c, 2.8), false) }; break; }
      case 'ground': t = mk(detail(3, '#d8d8d8', 0.35, 256)); break;
      case 'grass': t = mk(grassBlade(), true, false); break;
      case 'blueprint': t = mk(blueprint(), true); break;
      case 'glow': t = mk(glow(), true, false); break;
      case 'flash': t = mk(flash(), true, false); break;
      case 'beam': t = mk(beam(), true, false); break;
      case 'flame': t = mk(flame(), true, false); break;
      case 'cloud': t = mk(cloud(), true, false); break;
    }
    cache[name] = t;
    return t;
  }
  return { get };
})();
