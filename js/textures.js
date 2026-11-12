'use strict';
// Every texture in CloneCraft is painted by code at startup - there are no image
// files. Each tile is 32x32 pixels. To add a texture, call tile('name', painter).
// A painter gets (d, r): d is the pixel buffer (use px to draw), r is a seeded
// random function, so a tile looks the same every time the game starts.
(function () {
  const S = 32;
  const tiles = [];
  CC.TILE = {};      // tile name -> layer index
  CC.TILE_SIZE = S;

  function tile(name, paint) {
    CC.TILE[name] = tiles.length;
    tiles.push({ name, paint, data: null, canvas: null });
  }

  // ------------------------------------------------------------- helpers ---
  const px = (d, x, y, c, a) => {
    const i = ((y & 31) * S + (x & 31)) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a === undefined ? 255 : a;
  };
  const get = (d, x, y) => { const i = ((y & 31) * S + (x & 31)) * 4; return [d[i], d[i + 1], d[i + 2]]; };
  const mul = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const tint = (d, x, y, f) => px(d, x, y, mul(get(d, x, y), f));

  // Smooth blotchy noise that wraps at the tile edges. g = blotches per side.
  function blotch(r, g) {
    const v = [];
    for (let i = 0; i < g * g; i++) v.push(r());
    return (x, y) => {
      const fx = x / S * g, fy = y / S * g, x0 = Math.floor(fx), y0 = Math.floor(fy);
      let tx = fx - x0, ty = fy - y0;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const a = v[(y0 % g) * g + x0 % g], b = v[(y0 % g) * g + (x0 + 1) % g];
      const c = v[((y0 + 1) % g) * g + x0 % g], e = v[((y0 + 1) % g) * g + (x0 + 1) % g];
      return (a + (b - a) * tx) * (1 - ty) + (c + (e - c) * tx) * ty;
    };
  }
  // Fill with a base colour: big soft blotches + medium patches + fine grain.
  function surface(d, r, base, soft, fine, alpha) {
    const n1 = blotch(r, 3), n2 = blotch(r, 8);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      px(d, x, y, mul(base, 1 + (n1(x, y) - 0.5) * soft + (n2(x, y) - 0.5) * soft * 0.7 + (r() - 0.5) * fine), alpha);
    }
  }
  function speckle(d, r, n, f) {
    for (let i = 0; i < n; i++) tint(d, (r() * S) | 0, (r() * S) | 0, f * (0.92 + r() * 0.16));
  }
  // Short straight streaks (wood grain, bark, cracks).
  function streaks(d, r, n, minLen, maxLen, vertical, f) {
    for (let i = 0; i < n; i++) {
      const x = (r() * S) | 0, y = (r() * S) | 0, len = minLen + ((r() * (maxLen - minLen)) | 0), k = f * (0.95 + r() * 0.1);
      for (let t = 0; t < len; t++) tint(d, vertical ? x : x + t, vertical ? y + t : y, k);
    }
  }
  // Rounded "cells" that tile seamlessly - used for cobble, gravel and bedrock.
  function cells(d, r, n, base, contrast, edge) {
    const pts = [];
    for (let i = 0; i < n; i++) pts.push([r() * S, r() * S, 1 + (r() - 0.5) * contrast]);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        let d1 = 1e9, d2 = 1e9, best = 0, bx = 0, by = 0;
        for (let i = 0; i < n; i++) {
          let dx = x - pts[i][0], dy = y - pts[i][1];
          if (dx > 16) dx -= S; else if (dx < -16) dx += S;
          if (dy > 16) dy -= S; else if (dy < -16) dy += S;
          const q = dx * dx + dy * dy;
          if (q < d1) { d2 = d1; d1 = q; best = i; bx = dx; by = dy; } else if (q < d2) d2 = q;
        }
        const gap = Math.sqrt(d2) - Math.sqrt(d1);
        const bevel = 1 - (bx + by) * 0.022;            // lit from the top-left
        px(d, x, y, mul(base, (gap < 1.3 ? edge : pts[best][2] * bevel) * (0.95 + r() * 0.1)));
      }
    }
  }
  function stone(d, r) {
    surface(d, r, [128, 129, 133], 0.16, 0.07);
    for (let i = 0; i < 7; i++) {                       // hairline cracks with a lit lower edge
      let x = r() * S, y = r() * S;
      const len = 5 + r() * 9;
      for (let t = 0; t < len; t++) {
        tint(d, x | 0, y | 0, 0.74); tint(d, x | 0, (y | 0) + 1, 1.1);
        x += 1; y += (r() - 0.5) * 1.6;
      }
    }
  }
  function gems(d, r, n, color) {
    for (let i = 0; i < n; i++) {
      const cx = 2 + r() * 24, cy = 2 + r() * 24, m = 2 + ((r() * 3) | 0);
      for (let k = 0; k < m; k++) {
        const x = (cx + r() * 5) | 0, y = (cy + r() * 5) | 0;
        px(d, x, y, mul(color, 1.25)); px(d, x + 1, y, color);
        px(d, x, y + 1, color); px(d, x + 1, y + 1, mul(color, 0.7));
        tint(d, x, y + 2, 0.6); tint(d, x + 1, y + 2, 0.6); tint(d, x + 2, y + 1, 0.7);
      }
    }
  }
  function dirt(d, r) {
    surface(d, r, [124, 88, 60], 0.2, 0.12);
    speckle(d, r, 46, 0.76);
    for (let i = 0; i < 9; i++) {                       // pebbles
      const x = (r() * S) | 0, y = (r() * S) | 0;
      px(d, x, y, [158, 130, 106]); px(d, x + 1, y, [146, 118, 94]);
      tint(d, x, y + 1, 0.7); tint(d, x + 1, y + 1, 0.7);
    }
  }
  function grass(d, r) {
    surface(d, r, [88, 152, 68], 0.22, 0.12);
    streaks(d, r, 60, 2, 4, true, 1.16);
    streaks(d, r, 40, 2, 4, true, 0.84);
  }
  function rings(d, r, wood, bark, barkWidth) {
    const wob = blotch(r, 5);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = Math.abs(x - 15.5), dy = Math.abs(y - 15.5);
      const dist = Math.pow(Math.pow(dx, 3) + Math.pow(dy, 3), 1 / 3) + wob(x, y) * 1.5;   // rounded square
      if (dist > 16 - barkWidth) px(d, x, y, mul(bark, 0.85 + r() * 0.3));
      else px(d, x, y, mul(wood, (Math.floor(dist / 2.2) % 2 ? 0.84 : 1.02) * (0.96 + r() * 0.08)));
    }
  }
  function bark(d, r, base, grooves) {
    let b = 1;
    for (let x = 0; x < S; x++) {
      b = Math.max(0.78, Math.min(1.18, b + (r() - 0.5) * 0.28));
      for (let y = 0; y < S; y++) px(d, x, y, mul(base, b * (0.94 + r() * 0.12)));
    }
    streaks(d, r, grooves, 6, 18, true, 0.72);
    streaks(d, r, grooves, 4, 12, true, 1.14);
  }
  // Leaves: clumps of foliage with see-through gaps between them.
  function leaves(d, r, base) {
    const holes = blotch(r, 7), shade = blotch(r, 5);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (holes(x, y) * 0.6 + r() * 0.4 < 0.29) px(d, x, y, base, 0);
      else px(d, x, y, mul(base, 0.62 + shade(x, y) * 0.5 + r() * 0.22));
    }
  }
  function bricks(d, r, base, mortar, bw, bh, vary) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const row = (y / bh) | 0, sx = x + (row % 2) * (bw / 2), ox = sx % bw, oy = y % bh;
      const each = 1 + (CC.hash2((sx / bw) | 0, row, 99) - 0.5) * vary;
      if (oy === bh - 1 || ox === bw - 1) px(d, x, y, mul(mortar, 0.92 + r() * 0.14));
      else px(d, x, y, mul(base, each * (oy === 0 || ox === 0 ? 1.14 : oy === bh - 2 || ox === bw - 2 ? 0.84 : 1) * (0.93 + r() * 0.14)));
    }
  }
  function disc(d, cx, cy, rad, color, r) {
    for (let y = Math.floor(cy - rad); y <= cy + rad; y++) for (let x = Math.floor(cx - rad); x <= cx + rad; x++) {
      const q = Math.hypot(x - cx, y - cy);
      if (q <= rad) px(d, x, y, mul(color, 1.12 - q / rad * 0.3 + (r ? (r() - 0.5) * 0.12 : 0)));
    }
  }
  function flower(d, r, petal, heart) {
    for (let y = 13; y < S; y++) { px(d, 15, y, mul([52, 124, 48], 0.9 + r() * 0.2)); px(d, 16, y, mul([70, 150, 60], 0.9 + r() * 0.2)); }
    for (let k = 0; k < 5; k++) { px(d, 14 - k, 25 - (k >> 1), [66, 146, 58]); px(d, 14 - k, 26 - (k >> 1), [50, 118, 46]); px(d, 17 + k, 21 - (k >> 1), [66, 146, 58]); px(d, 17 + k, 22 - (k >> 1), [50, 118, 46]); }
    for (let k = 0; k < 6; k++) disc(d, 15.5 + Math.cos(k * 1.047) * 4.6, 9 + Math.sin(k * 1.047) * 4.6, 3.1, petal, r);
    disc(d, 15.5, 9, 2.6, heart, r);
  }

  // --------------------------------------------------------------- tiles ---
  tile('grass_top', grass);
  tile('dirt', dirt);
  tile('grass_side', (d, r) => {
    dirt(d, r);
    const top = new Uint8ClampedArray(S * S * 4);
    grass(top, r);
    const edge = blotch(r, 6);
    for (let x = 0; x < S; x++) {
      const depth = 5 + Math.round(edge(x, 0) * 5 + r() * 2);
      for (let y = 0; y < depth; y++) px(d, x, y, mul(get(top, x, y), y >= depth - 2 ? 0.8 : 1));
    }
  });
  tile('stone', stone);
  tile('cobble', (d, r) => cells(d, r, 13, [130, 130, 133], 0.4, 0.5));
  tile('mossy', (d, r) => {
    cells(d, r, 13, [126, 130, 126], 0.4, 0.5);
    const moss = blotch(r, 5);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (moss(x, y) + r() * 0.25 > 0.68) px(d, x, y, mul([70, 124, 58], 0.75 + r() * 0.5));
    }
  });
  tile('sand', (d, r) => { surface(d, r, [224, 210, 162], 0.08, 0.07); speckle(d, r, 50, 0.9); speckle(d, r, 24, 1.07); });
  tile('gravel', (d, r) => cells(d, r, 46, [136, 130, 126], 0.55, 0.62));
  tile('log_side', (d, r) => bark(d, r, [104, 80, 50], 26));
  tile('log_top', (d, r) => rings(d, r, [180, 146, 94], [96, 74, 46], 3));
  tile('leaves', (d, r) => leaves(d, r, [58, 130, 48]));
  tile('planks', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const row = y >> 3, oy = y & 7, joint = (x + row * 11) & 31;
      const board = 1 + (CC.hash2(row, (x + row * 11) >> 5, 7) - 0.5) * 0.14;
      const f = oy === 7 || joint === 0 ? 0.62 : oy === 0 || joint === 1 ? 1.12 : 1;
      px(d, x, y, mul([176, 140, 88], f * board * (0.95 + r() * 0.1)));
    }
    streaks(d, r, 46, 4, 12, false, 0.88);
    for (let row = 0; row < 4; row++) { tint(d, 3 - row * 11, row * 8 + 3, 0.55); tint(d, 29 - row * 11, row * 8 + 3, 0.55); }   // nails
  });
  tile('glass', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const e = Math.min(x, y, 31 - x, 31 - y);
      px(d, x, y, e === 0 ? [226, 242, 250] : [176, 208, 222], e < 2 ? 255 : 0);
    }
    for (let k = 0; k < 8; k++) {
      px(d, 6 + k, 13 - k, [240, 250, 255]); px(d, 7 + k, 13 - k, [240, 250, 255]);
      if (k < 5) { px(d, 19 + k, 25 - k, [240, 250, 255]); px(d, 10 + k, 14 - k, [240, 250, 255]); }
    }
  });
  tile('water', (d, r) => {
    surface(d, r, [44, 108, 206], 0.16, 0.04, 150);
    for (let k = 0; k < 4; k++) {
      const y0 = 4 + k * 8, ph = r() * 6;
      for (let x = 0; x < S; x++) {
        const y = y0 + Math.round(Math.sin(x * Math.PI / 8 + ph) * 1.6);
        px(d, x, y, [104, 164, 238], 172); px(d, x, y + 1, [66, 130, 222], 160);
      }
    }
  });
  tile('bedrock', (d, r) => cells(d, r, 20, [72, 72, 76], 0.9, 0.35));
  tile('ore_coal', (d, r) => { stone(d, r); gems(d, r, 6, [38, 38, 42]); });
  tile('ore_iron', (d, r) => { stone(d, r); gems(d, r, 5, [208, 158, 124]); });
  tile('ore_gold', (d, r) => { stone(d, r); gems(d, r, 5, [246, 210, 74]); });
  tile('ore_crystal', (d, r) => { stone(d, r); gems(d, r, 5, [98, 230, 240]); });
  tile('brick', (d, r) => bricks(d, r, [158, 76, 60], [198, 192, 182], 16, 8, 0.22));
  tile('snow', (d, r) => { surface(d, r, [238, 243, 250], 0.05, 0.03); speckle(d, r, 30, 1.05); speckle(d, r, 18, 0.94); });
  tile('ice', (d, r) => {
    surface(d, r, [156, 202, 244], 0.1, 0.04, 190);
    for (let i = 0; i < 5; i++) {
      let x = r() * S, y = r() * S;
      const dx = r() < 0.5 ? 1 : -1, len = 6 + r() * 10;
      for (let t = 0; t < len; t++) { px(d, x | 0, y | 0, [226, 242, 255], 225); x += dx; y += 0.5 + r() * 0.6; }
    }
  });
  tile('sandstone_side', (d, r) => {
    surface(d, r, [216, 200, 150], 0.06, 0.06);
    for (const [y0, f] of [[0, 0.82], [1, 1.08], [10, 0.86], [11, 1.06], [22, 0.86], [23, 1.06], [31, 0.8]]) {
      for (let x = 0; x < S; x++) tint(d, x, y0 + (y0 > 1 && y0 < 31 ? Math.round(Math.sin(x * Math.PI / 16 + y0) * 1.2) : 0), f);
    }
  });
  tile('sandstone_top', (d, r) => surface(d, r, [220, 205, 156], 0.06, 0.05));
  tile('lamp', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const e = Math.min(x, y, 31 - x, 31 - y), q = Math.hypot(x - 15.5, y - 15.5) / 20;
      if (e < 3) px(d, x, y, mul([156, 112, 52], (e === 0 ? 0.7 : e === 1 ? 1.15 : 0.85) * (0.94 + r() * 0.12)));
      else px(d, x, y, mul(mix([255, 252, 222], [250, 190, 88], q), x === 15 || x === 16 || y === 15 || y === 16 ? 0.9 : 1));
    }
    for (const [x, y] of [[1, 1], [29, 1], [1, 29], [29, 29]]) { px(d, x, y, [214, 176, 96]); px(d, x + 1, y + 1, [92, 62, 26]); }
  });
  tile('pale_log_side', (d, r) => {
    surface(d, r, [220, 216, 202], 0.07, 0.05);
    for (let i = 0; i < 12; i++) {                      // dark lens-shaped marks
      const x = (r() * S) | 0, y = (r() * S) | 0, len = 3 + ((r() * 7) | 0);
      for (let k = 0; k < len; k++) { px(d, x + k, y, [58, 56, 52]); if (k > 0 && k < len - 1 && len > 5) px(d, x + k, y + 1, [86, 82, 76]); }
    }
  });
  tile('pale_log_top', (d, r) => rings(d, r, [212, 194, 146], [216, 212, 198], 3));
  tile('pale_leaves', (d, r) => leaves(d, r, [114, 162, 62]));
  tile('pine_leaves', (d, r) => leaves(d, r, [38, 94, 62]));
  tile('cactus_side', (d, r) => {
    for (let x = 0; x < S; x++) {
      const rib = [0.72, 0.92, 1.12, 1.2, 1.1, 1, 0.92, 0.82][x & 7];
      for (let y = 0; y < S; y++) px(d, x, y, mul([70, 132, 60], rib * (0.94 + r() * 0.12)));
    }
    for (let i = 0; i < 12; i++) {
      const x = 3 + 8 * ((r() * 4) | 0), y = (r() * S) | 0;
      px(d, x, y, [232, 232, 198]); px(d, x - 1, y - 1, [210, 210, 176]); px(d, x + 1, y - 1, [210, 210, 176]);
    }
  });
  tile('cactus_top', (d, r) => rings(d, r, [98, 160, 80], [62, 118, 54], 3));
  tile('flower_red', (d, r) => flower(d, r, [216, 54, 48], [250, 214, 70]));
  tile('flower_yellow', (d, r) => flower(d, r, [248, 214, 62], [156, 100, 34]));
  tile('tallgrass', (d, r) => {
    for (let i = 0; i < 13; i++) {
      const bx = 2 + r() * 28, h = 12 + r() * 18, lean = (r() - 0.5) * 9, shade = 0.8 + r() * 0.35;
      for (let t = 0; t < h; t++) {
        const k = t / h, x = Math.round(bx + lean * k * k), c = mul([78, 150, 62], shade * (0.75 + k * 0.5));
        px(d, x, 31 - t, c);
        if (k < 0.55) px(d, x + 1, 31 - t, mul(c, 0.84));
      }
    }
  });
  tile('clay', (d, r) => surface(d, r, [160, 166, 178], 0.08, 0.04));
  tile('stonebrick', (d, r) => bricks(d, r, [126, 126, 130], [78, 78, 82], 16, 16, 0.12));
  const cloth = {
    white: [234, 234, 234], red: [176, 50, 46], orange: [226, 132, 46], yellow: [236, 206, 62],
    green: [84, 150, 58], blue: [54, 86, 186], purple: [132, 62, 176], black: [38, 38, 42],
  };
  for (const name in cloth) {
    tile('cloth_' + name, (d, r) => {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const weave = (((x >> 1) + (y >> 1)) & 1) ? ((x & 1) ? 0.9 : 0.98) : ((y & 1) ? 0.94 : 1.05);
        px(d, x, y, mul(cloth[name], weave * (0.96 + r() * 0.08)));
      }
    });
  }
  // Break animation: each stage keeps the cracks of the stage before it.
  for (let s = 0; s < 5; s++) {
    tile('crack' + s, d => {
      const r = CC.rng(777);
      for (let w = 0; w < (s + 1) * 3; w++) {
        let x = 12 + r() * 8, y = 12 + r() * 8, ang = r() * 6.283;
        for (let k = 0; k < 20; k++) {
          if (x < 0 || y < 0 || x >= S || y >= S) break;
          px(d, x | 0, y | 0, [14, 14, 16], 200);
          if (k % 3 === 0) px(d, (x | 0) + 1, y | 0, [14, 14, 16], 150);
          ang += (r() - 0.5) * 1.3;
          x += Math.cos(ang); y += Math.sin(ang);
        }
      }
    });
  }

  // ------------------------------------------------------------ painting ---
  function paint(t, i) {
    const d = new Uint8ClampedArray(S * S * 4);
    t.paint(d, CC.rng(1000 + i * 7919));
    // Give see-through pixels the tile's average colour so edges don't go dark
    // when the GPU blends pixels together at a distance.
    let r = 0, g = 0, b = 0, n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 0) { r += d[k]; g += d[k + 1]; b += d[k + 2]; n++; }
    if (n) for (let k = 0; k < d.length; k += 4) if (d[k + 3] === 0) { d[k] = r / n; d[k + 1] = g / n; d[k + 2] = b / n; }
    t.data = d;
  }
  tiles.forEach(paint);

  CC.tileCount = tiles.length;

  // All tiles stacked into one byte array, ready to upload as a texture array.
  CC.tilePixels = function () {
    const out = new Uint8Array(tiles.length * S * S * 4);
    tiles.forEach((t, i) => out.set(t.data, i * S * S * 4));
    return out;
  };

  CC.tileCanvas = function (i) {
    const t = tiles[i];
    if (!t.canvas) {
      t.canvas = document.createElement('canvas');
      t.canvas.width = t.canvas.height = S;
      t.canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(t.data), S, S), 0, 0);
    }
    return t.canvas;
  };

  // --------------------------------------------------------------- icons ---
  // Inventory icons: a little 3D-looking cube drawn with the 2D canvas.
  const iconCache = {};
  function shaded(tileIndex, dark) {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.drawImage(CC.tileCanvas(tileIndex), 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(0,0,0,' + dark + ')';
    g.fillRect(0, 0, S, S);
    return c;
  }
  CC.icon = function (id) {
    if (iconCache[id]) return iconCache[id];
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    if (CC.SHAPE[id] === 1) {
      g.drawImage(CC.tileCanvas(CC.TEX_SIDE[id]), 8, 8, 80, 80);
    } else {
      const k = 42 / S, h = 21 / S;
      g.setTransform(k, h, -k, h, 48, 6);
      g.drawImage(CC.tileCanvas(CC.TEX_TOP[id]), 0, 0);
      g.setTransform(k, h, 0, k, 6, 27);
      g.drawImage(shaded(CC.TEX_SIDE[id], 0.22), 0, 0);
      g.setTransform(k, -h, 0, k, 48, 48);
      g.drawImage(shaded(CC.TEX_SIDE[id], 0.42), 0, 0);
    }
    return (iconCache[id] = c.toDataURL());
  };
})();
