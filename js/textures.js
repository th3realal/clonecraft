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
    light_gray: [158, 158, 152], gray: [72, 74, 78], cyan: [40, 130, 140], light_blue: [104, 162, 222], magenta: [186, 74, 178], pink: [232, 150, 178], lime: [128, 196, 48], brown: [110, 72, 44],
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

  // --------------------------------------------------- workstation blocks ---
  function rect(d, x0, y0, x1, y1, c, r) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(d, x, y, r ? mul(c, 0.92 + r() * 0.16) : c);
  }
  function frame(d, w, c, r) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const e = Math.min(x, y, 31 - x, 31 - y);
      if (e < w) px(d, x, y, mul(c, (e === 0 ? 0.75 : 1) * (0.94 + r() * 0.12)));
    }
  }
  function boards(d, r, base) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const row = y >> 3, oy = y & 7, joint = (x + row * 11) & 31;
      const f = oy === 7 || joint === 0 ? 0.64 : oy === 0 || joint === 1 ? 1.1 : 1;
      px(d, x, y, mul(base, f * (0.95 + r() * 0.1)));
    }
    streaks(d, r, 30, 4, 10, false, 0.9);
  }
  function smooth(d, r, base) { surface(d, r, base, 0.08, 0.06); frame(d, 2, mul(base, 0.72), r); }
  tile('table_top', (d, r) => {
    boards(d, r, [184, 146, 92]);
    for (const k of [10, 21]) for (let t = 3; t < 29; t++) { tint(d, k, t, 0.7); tint(d, t, k, 0.7); }
    frame(d, 3, [98, 68, 40], r);
  });
  function tableSide(d, r) {
    boards(d, r, [156, 116, 70]);
    rect(d, 0, 0, 31, 4, [96, 66, 38], r);
    rect(d, 2, 5, 5, 31, [110, 76, 44], r); rect(d, 26, 5, 29, 31, [110, 76, 44], r);
    for (let y = 18; y < S; y++) for (let x = 6; x < 26; x++) tint(d, x, y, 0.72);
  }
  tile('table_side', tableSide);
  tile('table_front', (d, r) => {
    tableSide(d, r);
    rect(d, 8, 9, 17, 12, [176, 178, 184], r);                            // saw blade
    for (let x = 8; x <= 17; x += 2) px(d, x, 13, [120, 122, 128]);
    rect(d, 6, 8, 7, 13, [112, 80, 42]);                                  // saw handle
    rect(d, 21, 9, 22, 17, [112, 80, 42]);                                // hammer
    rect(d, 19, 7, 25, 9, [150, 152, 158], r);
  });
  tile('furnace_side', (d, r) => { smooth(d, r, [122, 122, 126]); for (let x = 2; x < 30; x++) tint(d, x, 15, 0.72); });
  tile('furnace_top', (d, r) => smooth(d, r, [132, 132, 136]));
  function furnaceFront(d, r, lit) {
    smooth(d, r, [122, 122, 126]);
    rect(d, 8, 15, 23, 16, [158, 158, 162], r);                           // lintel
    rect(d, 9, 17, 22, 27, [20, 20, 22]);
    if (lit) {
      for (let y = 17; y <= 27; y++) for (let x = 9; x <= 22; x++) {
        const k = (y - 17) / 10 + (r() - 0.5) * 0.35;
        if (k > 0.25) px(d, x, y, mix([250, 110, 20], [255, 236, 120], Math.min(1, (k - 0.25) * 1.6)));
      }
    }
    for (const y of [20, 24]) for (let x = 9; x <= 22; x++) px(d, x, y, lit ? [70, 40, 20] : [64, 64, 68]);
  }
  tile('furnace_front', (d, r) => furnaceFront(d, r, false));
  tile('furnace_front_lit', (d, r) => furnaceFront(d, r, true));
  function chestBase(d, r) {
    surface(d, r, [138, 94, 48], 0.1, 0.1);
    streaks(d, r, 24, 4, 10, false, 0.86);
    frame(d, 2, [74, 48, 24], r);
  }
  tile('chest_top', chestBase);
  tile('chest_side', (d, r) => { chestBase(d, r); for (let x = 0; x < S; x++) { px(d, x, 11, [60, 38, 18]); tint(d, x, 12, 1.12); } });
  tile('chest_front', (d, r) => {
    chestBase(d, r);
    for (let x = 0; x < S; x++) { px(d, x, 11, [60, 38, 18]); tint(d, x, 12, 1.12); }
    rect(d, 13, 8, 18, 15, [40, 40, 44]); rect(d, 14, 9, 17, 14, [196, 198, 204], r);
  });
  tile('torch', d => {
    for (let y = 16; y < S; y++) for (let x = 14; x < 18; x++) px(d, x, y, mul([118, 84, 44], x === 14 ? 1.15 : x === 17 ? 0.75 : 1));
    const flame = [[255, 250, 205], [255, 222, 96], [250, 160, 40], [214, 96, 22]];
    for (let y = 12; y < 16; y++) for (let x = 14; x < 18; x++) px(d, x, y, flame[y - 12]);
  });

  // ---------------------------------------------------------- item sprites ---
  // Items are flat sprites with see-through backgrounds. finish() adds a dark
  // outline and a light top-left edge, the classic chunky "item" look.
  function stamp(d, x, y, w, c) {
    const s = Math.max(1, Math.round(w)), x0 = Math.round(x - s / 2), y0 = Math.round(y - s / 2);
    for (let oy = 0; oy < s; oy++) for (let ox = 0; ox < s; ox++) {
      if (x0 + ox >= 0 && x0 + ox < S && y0 + oy >= 0 && y0 + oy < S) px(d, x0 + ox, y0 + oy, c);
    }
  }
  function line(d, x0, y0, x1, y1, w, c) {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2) + 1;
    for (let i = 0; i <= n; i++) stamp(d, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, w, c);
  }
  function poly(d, pts, c, r) {
    for (let y = 0; y < S; y++) {
      const cy = y + 0.5, xs = [];
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
        if ((ay <= cy) !== (by <= cy)) xs.push(ax + (cy - ay) / (by - ay) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.ceil(xs[k] - 0.5); x <= Math.floor(xs[k + 1] - 0.5); x++) {
          if (x >= 0 && x < S) px(d, x, y, r ? mul(c, 0.93 + r() * 0.14) : c);
        }
      }
    }
  }
  function blob(d, cx, cy, rx, ry, c, r, wobble) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const a = Math.atan2(y + 0.5 - cy, x + 0.5 - cx);
      const k = 1 + (wobble || 0) * Math.sin(a * 3 + 1) * 0.5 + (wobble || 0) * Math.sin(a * 5) * 0.3;
      if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= k * k) px(d, x, y, mul(c, 0.92 + r() * 0.16));
    }
  }
  function finish(d) {
    const alpha = new Uint8Array(S * S);
    for (let i = 0; i < S * S; i++) alpha[i] = d[i * 4 + 3] > 0 ? 1 : 0;
    const on = (x, y) => x >= 0 && y >= 0 && x < S && y < S && alpha[y * S + x];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (on(x, y)) {
        if (!on(x - 1, y) || !on(x, y - 1)) tint(d, x, y, 1.22);
        else if (!on(x + 1, y) || !on(x, y + 1)) tint(d, x, y, 0.72);
        continue;
      }
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (on(nx, ny)) { px(d, x, y, mul(get(d, nx, ny), 0.32)); break; }
      }
    }
  }
  const HANDLE = [116, 82, 44];
  const MATERIAL = { wood: [170, 128, 72], stone: [138, 138, 142], iron: [222, 224, 230], gold: [248, 208, 70], crystal: [98, 226, 238] };
  CC.TOOL_MATERIALS = Object.keys(MATERIAL);
  for (const mat of CC.TOOL_MATERIALS) {
    const c = MATERIAL[mat];
    tile(mat + '_pickaxe', d => {
      line(d, 7, 26, 20, 13, 2.6, HANDLE);
      for (let t = -1; t <= 1.0001; t += 0.02) {
        const x = 20 + t * 7.8 - t * t * 2.8, y = 12 + t * 7.8 + t * t * 2.8;
        stamp(d, x, y, 3.4 - Math.abs(t) * 1.6, mul(c, 1 - t * 0.12));
      }
      finish(d);
    });
    tile(mat + '_axe', d => {
      line(d, 7, 27, 21, 13, 2.6, HANDLE);
      poly(d, [[15, 11], [14, 4], [19, 2], [26, 6], [24, 12], [19, 15]], c);
      line(d, 15, 4, 19, 2, 1, mul(c, 1.2));
      finish(d);
    });
    tile(mat + '_shovel', d => {
      line(d, 6, 27, 18, 15, 2.6, HANDLE);
      poly(d, [[17, 13], [20, 7], [25, 5], [27, 7], [25, 12], [19, 15]], c);
      finish(d);
    });
    tile(mat + '_sword', d => {
      line(d, 5, 27, 9, 23, 2.6, HANDLE);
      line(d, 6, 19, 13, 26, 2.6, mul(c, 0.78));
      line(d, 11, 21, 25, 7, 3, c);
      line(d, 12, 19, 24, 7, 1, mul(c, 1.25));
      stamp(d, 26, 6, 1.5, c);
      stamp(d, 4, 28, 2, mul(c, 0.8));
      finish(d);
    });
  }
  tile('stick', d => { line(d, 8, 25, 24, 9, 2.4, HANDLE); finish(d); });
  tile('coal', (d, r) => { blob(d, 16, 17, 9, 8, [42, 42, 46], r, 0.25); speckle(d, r, 30, 1.6); finish(d); });
  function ingot(c) {
    return d => {
      poly(d, [[5, 17], [16, 11], [28, 16], [17, 22]], mul(c, 1.12));
      poly(d, [[5, 17], [17, 22], [17, 27], [5, 22]], mul(c, 0.86));
      poly(d, [[17, 22], [28, 16], [28, 21], [17, 27]], mul(c, 0.7));
      finish(d);
    };
  }
  tile('iron_ingot', ingot(MATERIAL.iron));
  tile('gold_ingot', ingot(MATERIAL.gold));
  tile('crystal', d => {
    poly(d, [[16, 4], [26, 12], [16, 28], [6, 12]], MATERIAL.crystal);
    poly(d, [[16, 4], [26, 12], [16, 13], [6, 12]], mul(MATERIAL.crystal, 1.2));
    poly(d, [[16, 13], [26, 12], [16, 28]], mul(MATERIAL.crystal, 0.75));
    finish(d);
  });
  tile('apple', (d, r) => {
    blob(d, 16, 19, 9, 8.5, [206, 34, 32], r);
    stamp(d, 12, 15, 2.5, [250, 140, 130]);
    line(d, 16, 11, 17, 6, 1.5, HANDLE);
    poly(d, [[18, 8], [23, 5], [25, 7], [20, 10]], [70, 150, 50]);
    finish(d);
  });
  function slab(c, fat) {
    return (d, r) => {
      poly(d, [[5, 12], [12, 7], [25, 8], [28, 15], [24, 24], [10, 25], [4, 19]], c, r);
      for (let i = 0; i < 4; i++) line(d, 8 + i * 4, 11 + i, 12 + i * 4, 20 - i, 1, fat);
      line(d, 5, 12, 12, 7, 1.5, fat); line(d, 12, 7, 25, 8, 1.5, fat);
      finish(d);
    };
  }
  function leg(c, bone) {
    return (d, r) => {
      line(d, 13, 19, 6, 26, 3, bone);
      stamp(d, 5, 25, 3, bone); stamp(d, 7, 28, 3, bone);
      blob(d, 19, 13, 9, 8, c, r, 0.12);
      finish(d);
    };
  }
  const BONE = [236, 230, 214];
  tile('raw_pork', slab([238, 150, 148], [252, 222, 216]));
  tile('cooked_pork', slab([194, 118, 66], [232, 184, 122]));
  tile('raw_beef', slab([188, 42, 40], [236, 196, 192]));
  tile('steak', slab([118, 70, 40], [168, 116, 72]));
  tile('raw_chicken', leg([240, 192, 172], BONE));
  tile('cooked_chicken', leg([204, 140, 70], BONE));
  tile('raw_mutton', leg([200, 66, 64], BONE));
  tile('cooked_mutton', leg([146, 86, 48], BONE));
  tile('spoiled_meat', (d, r) => {
    poly(d, [[6, 13], [13, 7], [24, 9], [27, 17], [21, 25], [9, 24]], [122, 112, 62], r);
    speckle(d, r, 40, 0.6);
    finish(d);
  });
  tile('leather', (d, r) => {
    poly(d, [[6, 8], [12, 5], [20, 6], [26, 9], [25, 18], [27, 25], [18, 27], [10, 26], [5, 20]], [152, 94, 52], r);
    for (let t = 0; t < 1; t += 0.12) px(d, Math.round(8 + t * 16), Math.round(9 + t * 2), [200, 150, 100]);
    finish(d);
  });
  tile('feather', d => {
    for (let t = 0; t <= 1; t += 0.04) {
      const x = 8 + t * 16, y = 26 - t * 20, w = Math.sin(t * Math.PI) * 5;
      line(d, x, y, x - w, y - w * 0.6, 1, [240, 240, 236]);
      line(d, x, y, x + w * 0.6, y + w, 1, [222, 222, 218]);
    }
    line(d, 7, 27, 24, 6, 1, [160, 160, 150]);
    finish(d);
  });
  tile('string', d => {
    for (let t = 0; t <= 1; t += 0.01) stamp(d, 5 + t * 22, 16 + Math.sin(t * 12) * 5 * (1 - t * 0.5), 1.4, [236, 236, 232]);
    finish(d);
  });

  // ------------------------------------------------------------ mob skins ---
  function eyes(d, y, h, xs, w, white, pupil) {
    for (const x of xs) { rect(d, x, y, x + w - 1, y + h - 1, white); if (pupil) rect(d, x + (x < 16 ? w - 2 : 0), y, x + (x < 16 ? w - 1 : 1), y + h - 1, pupil); }
  }
  const PIG = [234, 156, 150], COW = [94, 64, 46], SHEEP = [216, 196, 172], SHAMB = [120, 110, 94], SPIDER = [56, 44, 54];
  tile('pig_skin', (d, r) => surface(d, r, PIG, 0.1, 0.06));
  tile('pig_face', (d, r) => { surface(d, r, PIG, 0.1, 0.06); eyes(d, 10, 4, [3, 23], 6, [250, 250, 250], [24, 20, 20]); });
  tile('pig_snout', (d, r) => { surface(d, r, [216, 126, 124], 0.08, 0.05); rect(d, 7, 10, 11, 21, [120, 60, 60]); rect(d, 20, 10, 24, 21, [120, 60, 60]); });
  function hide(d, r) {
    surface(d, r, COW, 0.12, 0.08);
    const spots = blotch(r, 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (spots(x, y) > 0.62) px(d, x, y, mul([232, 226, 216], 0.94 + r() * 0.1));
  }
  tile('cow_hide', hide);
  tile('cow_face', (d, r) => {
    surface(d, r, COW, 0.12, 0.08);
    rect(d, 13, 0, 18, 18, [232, 226, 216], r);
    eyes(d, 9, 4, [3, 24], 5, [20, 16, 14]);
    rect(d, 6, 20, 25, 31, [204, 168, 150], r);
    rect(d, 10, 24, 12, 27, [90, 50, 40]); rect(d, 19, 24, 21, 27, [90, 50, 40]);
  });
  tile('bone', (d, r) => surface(d, r, BONE, 0.06, 0.06));
  tile('wool', (d, r) => {
    surface(d, r, [236, 234, 228], 0.08, 0.05);
    for (let i = 0; i < 26; i++) {
      const x = r() * S, y = r() * S;
      for (let a = 0; a < 3.2; a += 0.5) tint(d, Math.round(x + Math.cos(a) * 2), Math.round(y + Math.sin(a) * 2), 0.86);
    }
  });
  tile('sheep_skin', (d, r) => surface(d, r, SHEEP, 0.08, 0.05));
  tile('sheep_face', (d, r) => {
    surface(d, r, SHEEP, 0.08, 0.05);
    eyes(d, 11, 4, [3, 23], 6, [250, 250, 250], [24, 20, 20]);
    rect(d, 12, 21, 19, 24, [214, 146, 140]);
  });
  tile('chicken_feather', (d, r) => { surface(d, r, [244, 244, 240], 0.06, 0.05); streaks(d, r, 30, 3, 6, false, 0.92); });
  tile('chicken_face', (d, r) => { surface(d, r, [244, 244, 240], 0.06, 0.05); rect(d, 2, 8, 6, 12, [20, 20, 20]); rect(d, 25, 8, 29, 12, [20, 20, 20]); });
  tile('beak', (d, r) => surface(d, r, [236, 162, 42], 0.08, 0.06));
  tile('wattle', (d, r) => surface(d, r, [204, 40, 40], 0.08, 0.06));
  function bark2(d, r) {
    surface(d, r, SHAMB, 0.16, 0.1);
    const moss = blotch(r, 5);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (moss(x, y) + r() * 0.2 > 0.78) px(d, x, y, mul([82, 116, 60], 0.85 + r() * 0.3));
  }
  tile('shamb_skin', bark2);
  tile('shamb_face', (d, r) => {
    bark2(d, r);
    rect(d, 4, 9, 27, 10, mul(SHAMB, 0.5));
    for (const x0 of [5, 20]) { rect(d, x0, 11, x0 + 6, 14, [255, 176, 48]); rect(d, x0 + 2, 12, x0 + 4, 13, [255, 240, 170]); }
    rect(d, 9, 21, 22, 24, [38, 28, 26]);
    for (let x = 10; x < 22; x += 3) px(d, x, 21, [196, 190, 160]);
  });
  tile('shamb_shirt', (d, r) => {
    surface(d, r, [58, 86, 92], 0.14, 0.1);
    rect(d, 6, 8, 12, 14, [80, 72, 56], r);
    for (let x = 0; x < S; x++) if (r() < 0.5) rect(d, x, 28 + ((r() * 3) | 0), x, 31, [40, 58, 62]);
  });
  tile('shamb_pants', (d, r) => { surface(d, r, [72, 58, 46], 0.12, 0.1); for (let y = 2; y < S; y += 4) px(d, 15, y, [120, 104, 80]); });
  tile('spider_body', (d, r) => { surface(d, r, SPIDER, 0.16, 0.14); speckle(d, r, 60, 1.5); speckle(d, r, 40, 0.6); });
  tile('spider_face', (d, r) => {
    surface(d, r, SPIDER, 0.16, 0.14);
    for (const [x, y, s] of [[7, 13, 4], [21, 13, 4], [4, 9, 2], [10, 8, 2], [20, 8, 2], [26, 9, 2], [12, 19, 2], [18, 19, 2]]) {
      rect(d, x, y, x + s - 1, y + s - 1, [255, 156, 36]);
      px(d, x, y, [255, 236, 160]);
    }
  });
  tile('spider_leg', (d, r) => { surface(d, r, mul(SPIDER, 0.8), 0.1, 0.1); for (let x = 7; x < S; x += 8) rect(d, x, 0, x, 31, mul(SPIDER, 1.5)); });
  tile('skin', (d, r) => surface(d, r, [214, 168, 130], 0.06, 0.04));


  // --------------------------------------------------- farming and village ---
  tile('farmland', (d, r) => {
    surface(d, r, [92, 60, 38], 0.12, 0.1);
    for (let y = 1; y < S; y += 4) for (let x = 0; x < S; x++) { tint(d, x, y, 0.62); tint(d, x, y + 1, 1.12); }
  });
  tile('path_top', (d, r) => { surface(d, r, [148, 120, 74], 0.12, 0.1); speckle(d, r, 30, 0.8); speckle(d, r, 20, 1.15); });
  tile('path_side', (d, r) => {
    dirt(d, r);
    for (let x = 0; x < S; x++) { const k = 3 + ((r() * 2) | 0); for (let y = 0; y < k; y++) px(d, x, y, mul([148, 120, 74], 0.9 + r() * 0.2)); }
  });
  tile('hay_top', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const a = Math.atan2(y - 15.5, x - 15.5), q = Math.hypot(x - 15.5, y - 15.5);
      px(d, x, y, mul([214, 178, 70], 0.8 + 0.25 * Math.abs(Math.sin(a * 9 + q * 0.4)) + r() * 0.08));
    }
    frame(d, 1, [150, 120, 40], r);
  });
  tile('hay_side', (d, r) => {
    for (let x = 0; x < S; x++) { const k = 0.82 + r() * 0.3; for (let y = 0; y < S; y++) px(d, x, y, mul([214, 178, 70], k * (0.94 + r() * 0.12))); }
    for (const y0 of [5, 24]) for (let y = y0; y < y0 + 3; y++) for (let x = 0; x < S; x++) px(d, x, y, mul([140, 40, 30], y === y0 ? 1.15 : 0.9));
  });
  tile('ore_amber', (d, r) => { stone(d, r); gems(d, r, 4, [255, 156, 34]); });
  for (let s = 0; s < 8; s++) {
    tile('wheat' + s, (d, r) => {
      const h = 5 + s * 3.4, c = mix([74, 156, 52], [214, 184, 74], Math.max(0, (s - 3) / 4));
      for (let i = 0; i < 7; i++) {
        const bx = 3 + i * 4.3 + r() * 2, lean = (r() - 0.5) * 3;
        for (let t = 0; t < h; t++) px(d, Math.round(bx + lean * t / h), 31 - t, mul(c, 0.8 + r() * 0.3));
        if (s >= 4) for (let k = 0; k < 2 + s - 4; k++) { const x = Math.round(bx + lean), y = 31 - Math.round(h) + k; px(d, x - 1, y, mul(c, 1.1)); px(d, x + 1, y, mul(c, 0.9)); }
      }
    });
  }
  for (let s = 0; s < 4; s++) {
    tile('carrot' + s, (d, r) => {
      const h = 4 + s * 4;
      for (let i = 0; i < 5; i++) {
        const bx = 4 + i * 6 + r() * 2;
        for (let t = 0; t < h; t++) { px(d, Math.round(bx + Math.sin(t * 0.6 + i) * 1.2), 31 - t, mul([60, 150, 50], 0.8 + r() * 0.35)); }
        px(d, Math.round(bx) - 1, 31 - h, [80, 176, 60]); px(d, Math.round(bx) + 1, 31 - h, [80, 176, 60]);
        if (s === 3) { px(d, Math.round(bx), 31, [236, 120, 30]); px(d, Math.round(bx), 30, [220, 104, 24]); }
      }
    });
  }

  // ------------------------------------------------------- more item sprites ---
  tile('bow', d => {
    for (let t = -1; t <= 1.0001; t += 0.02) stamp(d, 8 + (1 - t * t) * 10, 16 + t * 13, 2.4, mul(HANDLE, 1 + t * 0.15));
    line(d, 8, 3, 8, 29, 1, [230, 230, 220]);
    stamp(d, 18, 16, 2.6, [70, 50, 30]);
    finish(d);
  });
  tile('arrow', d => {
    line(d, 7, 25, 23, 9, 1.4, [190, 160, 110]);
    poly(d, [[22, 6], [27, 5], [26, 10], [21, 11]], [120, 120, 126]);
    line(d, 4, 24, 8, 26, 1.4, [240, 240, 236]); line(d, 6, 28, 8, 24, 1.4, [220, 220, 216]);
    finish(d);
  });
  tile('bone', d => {
    line(d, 9, 23, 23, 9, 2.6, BONE);
    for (const [x, y] of [[7, 22], [10, 25], [22, 7], [25, 10]]) stamp(d, x, y, 3.2, BONE);
    finish(d);
  });
  tile('flint', (d, r) => { poly(d, [[10, 8], [19, 5], [25, 13], [22, 25], [12, 26], [7, 17]], [64, 64, 70], r); poly(d, [[10, 8], [19, 5], [17, 13], [9, 15]], [96, 96, 104]); finish(d); });
  tile('blast_powder', (d, r) => {
    blob(d, 16, 21, 11, 6, [74, 74, 78], r, 0.15); blob(d, 15, 16, 6, 5, [84, 84, 88], r, 0.2);
    speckle(d, r, 40, 1.5); speckle(d, r, 30, 0.6);
    finish(d);
  });
  tile('amber', d => {
    poly(d, [[16, 4], [25, 10], [25, 21], [16, 28], [7, 21], [7, 10]], [240, 146, 30]);
    poly(d, [[16, 4], [25, 10], [16, 14], [7, 10]], [255, 196, 90]);
    poly(d, [[16, 14], [25, 21], [16, 28]], [196, 100, 18]);
    stamp(d, 12, 11, 2, [255, 236, 190]);
    finish(d);
  });
  tile('seeds', (d, r) => {
    for (let i = 0; i < 7; i++) { const x = 7 + r() * 18, y = 9 + r() * 16; stamp(d, x, y, 2.6, mix([90, 140, 50], [180, 160, 90], r())); }
    finish(d);
  });
  tile('wheat_item', (d, r) => {
    for (let i = 0; i < 5; i++) {
      const x0 = 12 + i * 2;
      line(d, x0, 28, x0 + 4 - i, 8, 1, mul([214, 184, 74], 0.85 + r() * 0.2));
      for (let k = 0; k < 4; k++) stamp(d, x0 + 4 - i + (k % 2 ? 1 : -1), 8 + k * 2, 1.6, [232, 200, 90]);
    }
    line(d, 10, 22, 22, 22, 1.4, [150, 90, 40]);
    finish(d);
  });
  tile('bread', (d, r) => {
    blob(d, 16, 18, 13, 7, [196, 136, 66], r, 0.05);
    for (let k = 0; k < 3; k++) line(d, 9 + k * 6, 15, 12 + k * 6, 20, 1, [236, 196, 120]);
    finish(d);
  });
  tile('carrot', d => {
    poly(d, [[17, 9], [23, 13], [9, 28]], [236, 120, 30]);
    for (let k = 0; k < 3; k++) line(d, 15 + k * 3, 14 + k * 3, 17 + k * 3, 16 + k * 3, 1, [196, 90, 20]);
    line(d, 20, 10, 22, 4, 1.5, [70, 160, 50]); line(d, 20, 10, 27, 7, 1.5, [60, 140, 44]); line(d, 20, 10, 25, 3, 1.5, [80, 176, 60]);
    finish(d);
  });
  tile('raw_rabbit', leg([228, 150, 140], BONE));
  tile('cooked_rabbit', leg([180, 110, 56], BONE));
  tile('rabbit_hide', (d, r) => { poly(d, [[9, 9], [22, 8], [25, 18], [20, 25], [10, 24], [7, 16]], [176, 132, 90], r); finish(d); });
  tile('shears', d => {
    line(d, 9, 9, 22, 22, 2.2, [210, 212, 218]); line(d, 22, 9, 9, 22, 2.2, [190, 192, 198]);
    stamp(d, 7, 25, 4, [60, 60, 66]); stamp(d, 24, 25, 4, [60, 60, 66]);
    finish(d);
  });
  for (const mat of CC.TOOL_MATERIALS) {
    tile(mat + '_hoe', d => {
      line(d, 7, 27, 21, 13, 2.6, HANDLE);
      poly(d, [[17, 9], [21, 5], [27, 7], [24, 10], [21, 13]], MATERIAL[mat]);
      finish(d);
    });
  }

  // --------------------------------------------------------- new mob skins ---
  const BONEC = [222, 216, 196], WOLF = [196, 192, 184], RABBIT = [150, 112, 76], SETTLER = [196, 146, 108], STONEC = [116, 120, 112];
  tile('bone_body', (d, r) => {
    surface(d, r, mul(BONEC, 0.45), 0.1, 0.1);
    for (let y = 2; y < S; y += 5) rect(d, 4, y, 27, y + 2, BONEC, r);
    rect(d, 14, 0, 17, 31, BONEC, r);
  });
  tile('skull_face', (d, r) => {
    surface(d, r, BONEC, 0.08, 0.06);
    rect(d, 5, 10, 11, 16, [34, 30, 28]); rect(d, 20, 10, 26, 16, [34, 30, 28]);
    rect(d, 7, 12, 8, 13, [140, 220, 255]); rect(d, 23, 12, 24, 13, [140, 220, 255]);
    rect(d, 14, 18, 17, 20, [60, 54, 50]);
    for (let x = 9; x <= 22; x += 2) rect(d, x, 24, x, 26, [50, 46, 42]);
  });
  tile('bone_skull', (d, r) => surface(d, r, BONEC, 0.08, 0.06));
  tile('hood', (d, r) => { surface(d, r, [58, 66, 60], 0.14, 0.12); streaks(d, r, 20, 4, 10, true, 0.8); });
  tile('puff_cap', (d, r) => {
    surface(d, r, [176, 84, 46], 0.14, 0.08);
    for (let i = 0; i < 6; i++) disc(d, 3 + r() * 26, 3 + r() * 26, 2 + r() * 2.5, [240, 226, 196], r);
  });
  tile('puff_stalk', (d, r) => { surface(d, r, [226, 214, 186], 0.08, 0.06); streaks(d, r, 18, 5, 12, true, 0.9); });
  tile('puff_face', (d, r) => {
    surface(d, r, [226, 214, 186], 0.08, 0.06);
    rect(d, 6, 8, 11, 14, [40, 26, 22]); rect(d, 20, 8, 25, 14, [40, 26, 22]);
    rect(d, 13, 18, 18, 25, [40, 26, 22]); rect(d, 14, 19, 17, 24, [90, 30, 30]);
  });
  tile('wolf_fur', (d, r) => { surface(d, r, WOLF, 0.12, 0.08); streaks(d, r, 30, 3, 7, false, 0.85); });
  tile('wolf_face', (d, r) => {
    surface(d, r, WOLF, 0.1, 0.08);
    rect(d, 4, 9, 9, 12, [30, 30, 32]); rect(d, 22, 9, 27, 12, [30, 30, 32]);
    rect(d, 5, 9, 6, 10, [230, 230, 230]); rect(d, 25, 9, 26, 10, [230, 230, 230]);
  });
  tile('wolf_snout', (d, r) => { surface(d, r, mul(WOLF, 1.05), 0.08, 0.06); rect(d, 11, 4, 20, 10, [30, 28, 28]); });
  tile('collar', (d, r) => surface(d, r, [196, 40, 40], 0.08, 0.06));
  tile('rabbit_fur', (d, r) => { surface(d, r, RABBIT, 0.14, 0.1); speckle(d, r, 40, 1.2); });
  tile('rabbit_face', (d, r) => {
    surface(d, r, RABBIT, 0.12, 0.1);
    rect(d, 3, 9, 7, 13, [20, 16, 14]); rect(d, 24, 9, 28, 13, [20, 16, 14]);
    rect(d, 14, 17, 17, 19, [220, 140, 140]); rect(d, 13, 22, 18, 26, [236, 230, 220]);
  });
  tile('settler_skin', (d, r) => surface(d, r, SETTLER, 0.06, 0.04));
  tile('settler_face', (d, r) => {
    surface(d, r, SETTLER, 0.06, 0.04);
    rect(d, 5, 9, 12, 10, [80, 52, 36]); rect(d, 19, 9, 26, 10, [80, 52, 36]);
    rect(d, 6, 12, 11, 15, [250, 250, 250]); rect(d, 20, 12, 25, 15, [250, 250, 250]);
    rect(d, 9, 12, 11, 15, [60, 110, 70]); rect(d, 20, 12, 22, 15, [60, 110, 70]);
    rect(d, 14, 16, 17, 20, mul(SETTLER, 0.82));
    rect(d, 11, 24, 20, 25, [130, 70, 60]);
  });
  const ROBES = { farmer: [150, 112, 70], smith: [70, 70, 76], butcher: [226, 222, 214], mason: [92, 108, 136], fletcher: [70, 116, 64] };
  for (const job in ROBES) {
    tile('robe_' + job, (d, r) => {
      surface(d, r, ROBES[job], 0.12, 0.08);
      streaks(d, r, 18, 6, 14, true, 0.88);
      if (job === 'smith') rect(d, 6, 4, 25, 31, [120, 80, 46], r);                 // leather apron
      if (job === 'butcher') { rect(d, 6, 4, 25, 31, [250, 250, 248], r); for (let i = 0; i < 6; i++) disc(d, 8 + r() * 15, 10 + r() * 18, 1.2, [170, 40, 40]); }
      rect(d, 0, 0, 31, 1, mul(ROBES[job], 0.7));
    });
  }
  tile('straw', (d, r) => { surface(d, r, [222, 190, 96], 0.1, 0.12); streaks(d, r, 40, 4, 10, false, 0.82); });
  tile('cap_leather', (d, r) => surface(d, r, [112, 74, 42], 0.12, 0.1));
  tile('sentinel_body', (d, r) => {
    cells(d, r, 12, STONEC, 0.35, 0.55);
    const moss = blotch(r, 5);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (moss(x, y) + r() * 0.2 > 0.8) px(d, x, y, mul([70, 120, 56], 0.8 + r() * 0.4));
  });
  tile('sentinel_face', (d, r) => {
    cells(d, r, 12, STONEC, 0.35, 0.55);
    rect(d, 4, 11, 27, 12, [40, 40, 38]);
    rect(d, 6, 13, 12, 16, [255, 170, 40]); rect(d, 19, 13, 25, 16, [255, 170, 40]);
    rect(d, 8, 14, 10, 15, [255, 236, 170]); rect(d, 21, 14, 23, 15, [255, 236, 170]);
  });
  tile('sentinel_core', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(d, x, y, mix([255, 230, 150], [230, 120, 20], Math.min(1, Math.hypot(x - 15.5, y - 15.5) / 18)));
  });

  // ----------------------------------------------------------------- nether ---
  tile('netherrack', (d, r) => {
    cells(d, r, 18, [112, 42, 40], 0.35, 0.62);
    speckle(d, r, 40, 1.25); speckle(d, r, 30, 0.7);
  });
  tile('soul_sand', (d, r) => {
    surface(d, r, [86, 64, 50], 0.22, 0.16);
    for (let i = 0; i < 10; i++) disc(d, 2 + r() * 28, 2 + r() * 28, 1.2 + r() * 1.6, [52, 38, 30], r);
  });
  tile('glowstone', (d, r) => {
    cells(d, r, 14, [236, 196, 110], 0.4, 0.6);
    for (let i = 0; i < 14; i++) disc(d, r() * 32, r() * 32, 1 + r() * 1.5, [255, 244, 190]);
  });
  tile('ore_quartz', (d, r) => {
    cells(d, r, 18, [112, 42, 40], 0.35, 0.62);
    for (let i = 0; i < 7; i++) { const x = 3 + r() * 24, y = 3 + r() * 24; line(d, x, y, x + 2 + r() * 4, y - 1 - r() * 3, 1.6, [236, 228, 218]); }
  });
  tile('nether_bricks', (d, r) => bricks(d, r, [62, 26, 32], [30, 12, 16], 16, 8, 0.25));
  tile('quartz_block', (d, r) => { surface(d, r, [232, 226, 218], 0.05, 0.04); frame(d, 1, [210, 204, 196], r); });
  tile('spawner', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const bar = x % 8 < 2 || y % 8 < 2 || x > 29 || y > 29;
      px(d, x, y, mul([40, 44, 54], bar ? 0.9 + r() * 0.3 : 1), bar ? 255 : 0);
    }
  });
  tile('fire', (d, r) => {
    const n = blotch(r, 6);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const h = (y / S) + (n(x, y * 0.5) - 0.5) * 0.45 + Math.abs(x - 15.5) / 40;   // taller flames in the middle
      if (h < 0.42) { px(d, x, y, [0, 0, 0], 0); continue; }
      px(d, x, y, h > 0.85 ? [255, 236, 140] : h > 0.65 ? [252, 170, 40] : [226, 84, 20]);
    }
  });
  tile('portal', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const a = Math.atan2(y - 15.5, x - 15.5), q = Math.hypot(x - 15.5, y - 15.5);
      const swirl = Math.sin(a * 3 + q * 0.5) * 0.5 + 0.5;
      px(d, x, y, mix([60, 10, 120], [200, 110, 255], swirl * 0.8 + r() * 0.2), 170);
    }
  });
  tile('cinder_core', (d, r) => {
    surface(d, r, [92, 30, 18], 0.25, 0.14);
    for (let i = 0; i < 8; i++) { let x = r() * 32, y = r() * 32; for (let k = 0; k < 8; k++) { px(d, x | 0, y | 0, [255, 150, 40]); x += r() * 2 - 1; y += r() * 2 - 1; } }
  });
  tile('cinder_face', (d, r) => {
    surface(d, r, [92, 30, 18], 0.25, 0.14);
    rect(d, 5, 11, 12, 15, [255, 236, 120]); rect(d, 19, 11, 26, 15, [255, 236, 120]);
    rect(d, 10, 21, 21, 23, [255, 130, 30]);
  });
  tile('cinder_rod_block', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(d, x, y, mul([255, 160, 40], (y % 8 < 2 ? 0.6 : 1) * (0.9 + r() * 0.2)));
  });
  tile('fireball', (d, r) => surface(d, r, [255, 130, 30], 0.3, 0.2));
  tile('ash_skin', (d, r) => {
    surface(d, r, [70, 62, 60], 0.16, 0.12);
    for (let i = 0; i < 6; i++) { let x = r() * 32, y = r() * 32; for (let k = 0; k < 6; k++) { px(d, x | 0, y | 0, [220, 90, 30]); x += r() * 2 - 1; y += 1; } }
  });
  tile('ash_face', (d, r) => {
    surface(d, r, [70, 62, 60], 0.16, 0.12);
    rect(d, 5, 11, 11, 14, [255, 120, 30]); rect(d, 20, 11, 26, 14, [255, 120, 30]);
    rect(d, 9, 21, 22, 23, [30, 24, 24]);
  });
  tile('ash_cloth', (d, r) => { surface(d, r, [92, 70, 44], 0.14, 0.12); for (let x = 0; x < S; x++) if (r() < 0.4) rect(d, x, 27 + ((r() * 4) | 0), x, 31, [60, 46, 30]); });
  tile('gold_bar', (d, r) => surface(d, r, [244, 204, 70], 0.08, 0.08));

  // Nether items
  tile('cinder_rod', d => { line(d, 8, 25, 24, 7, 3, [255, 160, 40]); for (let t = 0; t < 1; t += 0.2) stamp(d, 8 + t * 16, 25 - t * 18, 3.2, [200, 90, 20]); finish(d); });
  tile('cinder_essence', (d, r) => { blob(d, 16, 20, 10, 6, [255, 150, 30], r, 0.2); blob(d, 15, 15, 5, 4, [255, 210, 80], r, 0.2); speckle(d, r, 30, 1.3); finish(d); });
  tile('quartz', d => {
    poly(d, [[9, 22], [14, 6], [19, 6], [23, 22], [16, 27]], [236, 228, 218]);
    poly(d, [[14, 6], [19, 6], [16, 14]], [255, 255, 255]);
    finish(d);
  });
  tile('nether_brick_item', (d, r) => {
    poly(d, [[5, 15], [17, 10], [28, 14], [16, 19]], [96, 40, 46], r);
    poly(d, [[5, 15], [16, 19], [16, 23], [5, 19]], [70, 28, 34]); poly(d, [[16, 19], [28, 14], [28, 18], [16, 23]], [54, 22, 26]);
    finish(d);
  });

  // Spawn eggs: an egg in the mob's two colours.
  CC.EGG_TYPES = ['pig', 'cow', 'sheep', 'chicken', 'rabbit', 'wolf', 'settler', 'sentinel', 'shambler', 'spider', 'archer', 'puffcap', 'cinder', 'ashen', 'ashbone', 'weeper', 'magma', 'voidwalker', 'stonemite', 'shellkin'];
  CC.EGG_NAMES = ['Pig', 'Cow', 'Sheep', 'Chicken', 'Rabbit', 'Wolf', 'Settler', 'Sentinel', 'Shambler', 'Spider', 'Bone Archer', 'Puffcap', 'Cinder', 'Ashen Shambler', 'Ashbone', 'Weeper', 'Magma Blob', 'Voidwalker', 'Stonemite', 'Shellkin'];
  const EGG_COLORS = [[PIG, [200, 110, 110]], [COW, [232, 226, 216]], [[236, 234, 228], [200, 170, 150]], [[244, 244, 240], [210, 40, 40]],
    [RABBIT, [236, 230, 220]], [WOLF, [120, 110, 100]], [SETTLER, [150, 112, 70]], [STONEC, [255, 170, 40]],
    [SHAMB, [58, 86, 92]], [SPIDER, [255, 156, 36]], [BONEC, [58, 66, 60]], [[176, 84, 46], [240, 226, 196]], [[92, 30, 18], [255, 160, 40]], [[70, 62, 60], [244, 204, 70]],
    [[40, 40, 44], [110, 110, 116]], [[236, 236, 234], [170, 170, 176]], [[64, 30, 20], [250, 160, 40]],
    [[22, 20, 26], [200, 110, 240]], [[132, 132, 138], [92, 92, 98]], [[158, 110, 158], [220, 214, 140]]];
  CC.EGG_TYPES.forEach((type, i) => tile('egg_' + type, (d, r) => {
    const [a, b] = EGG_COLORS[i];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dy = (y - 17) / (y < 17 ? 12 : 10), dx = (x - 15.5) / 9;
      if (dx * dx + dy * dy <= 1) px(d, x, y, mul(a, 0.9 + r() * 0.15 + (x < 13 && y < 14 ? 0.15 : 0)));
    }
    for (let i2 = 0; i2 < 7; i2++) disc(d, 9 + r() * 14, 9 + r() * 16, 1.4 + r() * 1.3, b);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {               // keep spots inside the egg
      const dy = (y - 17) / (y < 17 ? 12 : 10), dx = (x - 15.5) / 9;
      if (dx * dx + dy * dy > 1) px(d, x, y, [0, 0, 0], 0);
    }
    finish(d);
  }));
  tile('smoke', (d, r) => surface(d, r, [200, 200, 200], 0.2, 0.1));
  tile('heart_p', (d, r) => surface(d, r, [236, 50, 60], 0.1, 0.05));
  tile('spark', (d, r) => surface(d, r, [255, 240, 200], 0.05, 0.05));


  // ------------------------------------------- lava, obsidian, TNT, fixtures ---
  tile('lava', (d, r) => {
    const a = blotch(r, 4), b = blotch(r, 9);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const k = a(x, y) * 0.65 + b(x, y) * 0.35;
      px(d, x, y, k > 0.58 ? mix([255, 190, 60], [255, 240, 150], (k - 0.58) * 4) : mix([190, 50, 10], [250, 130, 30], k / 0.58));
    }
  });
  tile('obsidian', (d, r) => {
    surface(d, r, [26, 20, 40], 0.3, 0.2);
    for (let i = 0; i < 9; i++) { const x = (r() * S) | 0, y = (r() * S) | 0; for (let k = 0; k < 3 + r() * 4; k++) px(d, x + k, y + (k >> 1), [70, 56, 104]); }
  });
  tile('tnt_side', (d, r) => {
    surface(d, r, [196, 44, 36], 0.1, 0.08);
    for (let x = 0; x < S; x += 8) for (let y = 0; y < S; y++) tint(d, x, y, 0.7);
    rect(d, 0, 11, 31, 20, [236, 232, 222], r);
    const T1 = [[2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5]];
    const N1 = [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 1], [2, 2], [3, 3], [4, 4], [5, 0], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5]];
    for (const [x, y] of T1) { px(d, 3 + x, 13 + y, [30, 30, 34]); px(d, 21 + x, 13 + y, [30, 30, 34]); }
    for (const [x, y] of N1) px(d, 13 + x, 13 + y, [30, 30, 34]);
  });
  tile('tnt_top', (d, r) => {
    surface(d, r, [196, 44, 36], 0.1, 0.08);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) disc(d, 4 + i * 8, 4 + j * 8, 2.6, [120, 30, 26]);
    disc(d, 15.5, 15.5, 3.4, [236, 232, 222]); disc(d, 15.5, 15.5, 1.4, [40, 40, 44]);
  });
  tile('tnt_bottom', (d, r) => { surface(d, r, [176, 40, 32], 0.1, 0.08); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) disc(d, 4 + i * 8, 4 + j * 8, 2.6, [110, 28, 24]); });
  function sapling(leaf, trunk) {
    return (d, r) => {
      for (let y = 18; y < S; y++) { px(d, 15, y, trunk); px(d, 16, y, mul(trunk, 0.8)); }
      for (let y = 5; y < 22; y++) for (let x = 6; x < 26; x++) {
        const q = ((x - 15.5) / 9) ** 2 + ((y - 13) / 8) ** 2;
        if (q < 1 && r() > q * 0.7) px(d, x, y, mul(leaf, 0.7 + r() * 0.5));
      }
    };
  }
  tile('sapling_oak', sapling([58, 130, 48], [104, 80, 50]));
  tile('sapling_pale', sapling([114, 162, 62], [200, 196, 180]));
  tile('sapling_pine', sapling([38, 94, 62], [90, 66, 42]));
  tile('ladder', (d, r) => {
    for (let y = 0; y < S; y++) for (const x0 of [4, 24]) for (let x = x0; x < x0 + 4; x++) px(d, x, y, mul([150, 112, 62], (x === x0 ? 1.15 : x === x0 + 3 ? 0.75 : 1) * (0.92 + r() * 0.16)));
    for (const y0 of [3, 11, 19, 27]) for (let y = y0; y < y0 + 3; y++) for (let x = 2; x < 30; x++) px(d, x, y, mul([166, 124, 70], (y === y0 ? 1.12 : y === y0 + 2 ? 0.72 : 1) * (0.92 + r() * 0.16)));
  });
  function doorPanel(d, r, top) {
    boards(d, r, [150, 108, 60]);
    frame(d, 2, [96, 66, 36], r);
    if (top) {
      for (const [x0, y0] of [[6, 6], [18, 6], [6, 16], [18, 16]]) { rect(d, x0, y0, x0 + 7, y0 + 7, [0, 0, 0]); for (let y = y0; y <= y0 + 7; y++) for (let x = x0; x <= x0 + 7; x++) px(d, x, y, [150, 108, 60], 0); }
    } else {
      rect(d, 6, 6, 25, 24, [128, 90, 48], r); frame(d, 2, [96, 66, 36], r);
      for (let x = 6; x <= 25; x++) { tint(d, x, 6, 0.7); tint(d, x, 24, 1.15); }
    }
    rect(d, 25, top ? 27 : 2, 27, top ? 30 : 5, [60, 60, 64]);
  }
  tile('door_top', (d, r) => doorPanel(d, r, true));
  tile('door_bottom', (d, r) => doorPanel(d, r, false));
  tile('door_item', (d, r) => {
    rect(d, 9, 3, 22, 28, [150, 108, 60], r);
    for (const [x0, y0] of [[11, 5], [17, 5]]) rect(d, x0, y0, x0 + 3, y0 + 5, [190, 220, 232]);
    rect(d, 11, 14, 20, 26, [128, 90, 48], r);
    rect(d, 19, 15, 20, 16, [60, 60, 64]);
    finish(d);
  });
  tile('bed_head', (d, r) => { surface(d, r, [236, 236, 232], 0.06, 0.04); frame(d, 2, [200, 200, 196], r); });
  tile('bed_foot', (d, r) => { surface(d, r, [176, 44, 44], 0.1, 0.06); for (let y = 6; y < S; y += 8) for (let x = 0; x < S; x++) tint(d, x, y, 0.85); });
  tile('bed_side', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(d, x, y, [0, 0, 0], 0);
    rect(d, 0, 14, 31, 19, [176, 44, 44], r); rect(d, 0, 20, 31, 25, [150, 110, 62], r);
    rect(d, 0, 26, 5, 31, [112, 80, 42], r); rect(d, 26, 26, 31, 31, [112, 80, 42], r);
  });
  tile('bed_item', (d, r) => {
    poly(d, [[3, 14], [22, 9], [29, 13], [10, 19]], [176, 44, 44], r);
    poly(d, [[20, 9.5], [26, 8], [29, 13], [23, 14.5]], [236, 236, 232]);
    poly(d, [[3, 14], [10, 19], [10, 24], [3, 19]], [140, 100, 56]); poly(d, [[10, 19], [29, 13], [29, 18], [10, 24]], [112, 80, 42]);
    finish(d);
  });
  tile('xp', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(d, x, y, mix([240, 255, 120], [90, 220, 40], Math.min(1, Math.hypot(x - 15.5, y - 15.5) / 20)));
  });

  // --------------------------------------------- buckets, armour and friends ---
  function bucket(fill) {
    return (d, r) => {
      poly(d, [[7, 9], [25, 9], [22, 26], [10, 26]], [200, 204, 212], r);
      poly(d, [[7, 9], [25, 9], [24, 12], [8, 12]], fill || [120, 124, 132]);
      line(d, 7, 9, 16, 3, 1.4, [150, 154, 162]); line(d, 16, 3, 25, 9, 1.4, [150, 154, 162]);
      finish(d);
    };
  }
  tile('bucket', bucket());
  tile('water_bucket', bucket([60, 120, 220]));
  tile('lava_bucket', bucket([250, 130, 30]));
  tile('bone_meal', (d, r) => { blob(d, 16, 20, 10, 6, [232, 228, 214], r, 0.2); blob(d, 14, 15, 5, 4, [244, 240, 228], r, 0.2); speckle(d, r, 20, 0.85); finish(d); });
  tile('flint_steel', d => {
    poly(d, [[5, 9], [13, 5], [16, 14], [8, 17]], [64, 64, 70]);
    for (let t = 0; t <= 1; t += 0.03) stamp(d, 16 + Math.cos(t * 4.2 - 0.9) * 7, 19 + Math.sin(t * 4.2 - 0.9) * 7, 2.4, [200, 204, 212]);
    finish(d);
  });
  tile('shield', (d, r) => {
    poly(d, [[7, 4], [25, 4], [25, 19], [16, 29], [7, 19]], [150, 108, 60], r);
    for (let y = 5; y < 26; y += 5) for (let x = 8; x < 25; x++) if (get(d, x, y)[0]) tint(d, x, y, 0.75);
    rect(d, 14, 4, 17, 27, [200, 204, 212], r); rect(d, 7, 10, 25, 12, [200, 204, 212], r);
    finish(d);
  });
  const ARMOR_COLORS = { leather: [150, 92, 52], iron: [222, 224, 230], gold: [248, 208, 70], crystal: [98, 226, 238] };
  CC.ARMOR_MATERIALS = Object.keys(ARMOR_COLORS);
  const ARMOR_SHAPES = {
    helmet: [[[8, 13], [10, 7], [22, 7], [24, 13], [24, 23], [20, 23], [20, 17], [12, 17], [12, 23], [8, 23]]],
    chestplate: [[[5, 6], [11, 6], [13, 9], [19, 9], [21, 6], [27, 6], [29, 13], [24, 15], [24, 27], [8, 27], [8, 15], [3, 13]]],
    leggings: [[[9, 5], [23, 5], [24, 27], [18, 27], [16, 13], [14, 27], [8, 27]]],
    boots: [[[6, 9], [12, 9], [12, 19], [14, 21], [14, 25], [5, 25], [5, 19]], [[20, 9], [26, 9], [27, 19], [27, 25], [18, 25], [18, 21], [20, 19]]],
  };
  CC.ARMOR_PIECES = Object.keys(ARMOR_SHAPES);
  for (const mat of CC.ARMOR_MATERIALS) for (const piece of CC.ARMOR_PIECES) {
    tile(mat + '_' + piece, (d, r) => {
      for (const p of ARMOR_SHAPES[piece]) poly(d, p, ARMOR_COLORS[mat], r);
      if (piece === 'chestplate') line(d, 16, 10, 16, 26, 1, mul(ARMOR_COLORS[mat], 0.75));
      if (piece === 'helmet') line(d, 10, 12, 22, 12, 1, mul(ARMOR_COLORS[mat], 1.2));
      finish(d);
    });
  }

  // ------------------------------------------- building blocks, biomes and tools ---
  tile('iron_bars', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const bar = x % 8 === 3 || x % 8 === 4, rail = y === 2 || y === 3 || y === 28 || y === 29;
      if (bar || rail) px(d, x, y, mul([150, 152, 160], (bar && x % 8 === 3 ? 1.18 : 0.86) * (0.92 + r() * 0.12)));
    }
  });
  tile('flower_blue', (d, r) => flower(d, r, [70, 112, 222], [236, 230, 130]));
  tile('flower_white', (d, r) => flower(d, r, [238, 238, 232], [242, 200, 64]));
  tile('flower_pink', (d, r) => flower(d, r, [238, 146, 186], [250, 232, 126]));
  tile('sugar_cane', (d, r) => {
    for (const x0 of [5, 14, 23]) for (let y = 0; y < S; y++) for (let x = x0; x < x0 + 3; x++) {
      const joint = (y + x0) % 9 === 0;
      px(d, x, y, mul([136, 196, 86], (joint ? 0.68 : x === x0 ? 1.15 : x === x0 + 2 ? 0.82 : 1) * (0.92 + r() * 0.12)));
    }
    for (let k = 0; k < 6; k++) { const x0 = [6, 15, 24][k % 3], y0 = 6 + k * 4; line(d, x0, y0, x0 + (k % 2 ? 5 : -5), y0 - 4, 1, [104, 168, 66]); }
  });
  tile('bookshelf', (d, r) => {
    const COLS = [[150, 40, 40], [50, 80, 150], [60, 120, 60], [168, 134, 60], [110, 60, 120], [96, 64, 42]];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (y < 3 || y > 28 || y === 15 || y === 16) { px(d, x, y, mul([176, 140, 88], (y === 0 || y === 16 ? 1.12 : y === 2 || y === 31 ? 0.7 : 1) * (0.93 + r() * 0.12))); continue; }
      const band = y < 15 ? 0 : 1, bx = x + band * 3, book = (bx / 4) | 0;
      const c = COLS[(CC.hash2(book, band, 5) * COLS.length) | 0], top = (band ? 17 : 3) + ((CC.hash2(book, band, 9) * 4) | 0);
      px(d, x, y, y < top ? [42, 30, 22] : mul(c, (bx % 4 === 0 ? 0.6 : 1) * (y === top ? 1.25 : 1) * (0.92 + r() * 0.12)));
    }
  });
  tile('cobweb', d => {
    const W = [236, 236, 242];
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + 0.2; line(d, 16, 16, 16 + Math.cos(a) * 17, 16 + Math.sin(a) * 17, 0.8, W); }
    for (const rad of [4, 8, 12]) for (let k = 0; k < 72; k++) { const a = k / 72 * 6.283; px(d, Math.round(16 + Math.cos(a) * rad), Math.round(16 + Math.sin(a) * rad), W); }
  });
  tile('vines', (d, r) => {
    for (let s = 0; s < 8; s++) {
      let x = (r() * 32) | 0;
      const len = 14 + ((r() * 18) | 0);
      for (let y = 0; y < len; y++) {
        if (r() < 0.25) x += r() < 0.5 ? -1 : 1;
        px(d, x, y, mul([46, 108, 38], 0.8 + r() * 0.4));
        if (r() < 0.4) px(d, x + (r() < 0.5 ? -1 : 1), y, mul([64, 140, 50], 0.8 + r() * 0.4));
      }
    }
  });
  tile('lily_pad', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = x - 15.5, dy = y - 15.5, q = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      if (q < 14 && !(a > -0.3 && a < 0.15 && q > 1.5)) px(d, x, y, mul([44, 122, 42], (q > 12.6 ? 0.72 : 1) * (1 + Math.sin(a * 9) * 0.06) * (0.88 + r() * 0.2)));
    }
  });
  tile('dead_bush', (d, r) => {
    const c = [122, 88, 50];
    line(d, 16, 31, 16, 19, 1.3, c);
    for (let k = 0; k < 8; k++) { const a = -Math.PI / 2 + (r() - 0.5) * 2.6, len = 6 + r() * 9, y0 = 19 + r() * 10; line(d, 16, y0, 16 + Math.cos(a) * len, y0 + Math.sin(a) * len, 1, mul(c, 0.75 + r() * 0.45)); }
  });
  tile('red_sand', (d, r) => { surface(d, r, [192, 104, 52], 0.08, 0.07); speckle(d, r, 50, 0.88); speckle(d, r, 24, 1.08); });
  const TERRA = { terracotta: [152, 94, 68], terracotta_orange: [162, 84, 38], terracotta_yellow: [186, 132, 36], terracotta_red: [142, 60, 46],
    terracotta_brown: [80, 54, 38], terracotta_white: [210, 178, 160], terracotta_light_gray: [134, 106, 98] };
  for (const n in TERRA) tile(n, (d, r) => { surface(d, r, TERRA[n], 0.07, 0.05); speckle(d, r, 30, 0.93); });
  tile('teak_log_side', (d, r) => { bark(d, r, [96, 72, 40], 30); speckle(d, r, 40, 0.8); });
  tile('teak_log_top', (d, r) => rings(d, r, [178, 124, 80], [92, 70, 40], 3));
  tile('teak_leaves', (d, r) => leaves(d, r, [42, 124, 30]));
  tile('sapling_teak', sapling([42, 124, 30], [96, 72, 40]));
  tile('sun_log_side', (d, r) => bark(d, r, [112, 106, 98], 22));
  tile('sun_log_top', (d, r) => rings(d, r, [186, 98, 56], [112, 106, 98], 3));
  tile('sun_leaves', (d, r) => leaves(d, r, [98, 132, 40]));
  tile('sapling_sun', sapling([98, 132, 40], [112, 106, 98]));
  // Dyes: a little pile of coloured powder.
  CC.DYES = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'];
  CC.DYE_NAMES = ['White', 'Orange', 'Magenta', 'Light Blue', 'Yellow', 'Lime', 'Pink', 'Gray', 'Light Gray', 'Cyan', 'Purple', 'Blue', 'Brown', 'Green', 'Red', 'Black'];
  CC.DYE_RGB = { white: [240, 240, 236], orange: [236, 132, 40], magenta: [196, 76, 190], light_blue: [110, 172, 230], yellow: [244, 212, 56], lime: [132, 204, 44],
    pink: [240, 156, 186], gray: [80, 82, 88], light_gray: [160, 160, 154], cyan: [36, 138, 150], purple: [128, 56, 180], blue: [52, 76, 190],
    brown: [118, 76, 44], green: [76, 112, 36], red: [180, 44, 40], black: [32, 32, 36] };
  for (const c of CC.DYES) tile('dye_' + c, (d, r) => { blob(d, 16, 19, 9, 8, CC.DYE_RGB[c], r, 0.22); blob(d, 13, 15, 3, 2.5, mul(CC.DYE_RGB[c], 1.25), r, 0); finish(d); });
  tile('paper', (d, r) => { poly(d, [[7, 6], [25, 4], [26, 26], [8, 28]], [238, 234, 222], r); for (let y = 10; y < 25; y += 4) line(d, 10, y, 22, y - 1, 0.6, [196, 190, 178]); finish(d); });
  tile('book', (d, r) => { poly(d, [[6, 8], [22, 5], [26, 24], [10, 27]], [128, 62, 40], r); poly(d, [[9, 9], [22, 6.5], [23.5, 9.5], [10, 12]], [238, 232, 216], r); line(d, 7, 9, 11, 27, 1.5, [92, 44, 30]); finish(d); });
  tile('compass', (d, r) => { disc(d, 16, 16, 12, [150, 152, 158], r); disc(d, 16, 16, 9.5, [214, 208, 196], r); line(d, 16, 16, 21, 9, 1.4, [214, 40, 40]); line(d, 16, 16, 11, 23, 1.4, [92, 92, 98]); finish(d); });
  tile('clock', (d, r) => {
    disc(d, 16, 16, 12, [226, 184, 60], r);
    for (let y = 7; y < 26; y++) for (let x = 7; x < 26; x++) { const q = Math.hypot(x - 15.5, y - 15.5); if (q < 9.5) px(d, x, y, y < 16 ? mul([78, 140, 226], 0.9 + r() * 0.2) : mul([62, 122, 40], 0.9 + r() * 0.2)); }
    disc(d, 20, 11, 2.5, [250, 232, 96]); finish(d);
  });
  tile('map_empty', (d, r) => { rect(d, 5, 5, 26, 26, [218, 204, 164], r); rect(d, 5, 5, 26, 5, [184, 168, 126]); rect(d, 5, 26, 26, 26, [184, 168, 126]); finish(d); });
  tile('map', (d, r) => {
    rect(d, 5, 5, 26, 26, [218, 204, 164], r);
    blob(d, 12, 13, 6, 5, [110, 150, 80], r, 0.4); blob(d, 21, 20, 5, 6, [90, 130, 200], r, 0.4); blob(d, 20, 10, 3, 3, [120, 160, 90], r, 0.3);
    line(d, 8, 22, 15, 19, 0.6, [150, 40, 40]); finish(d);
  });
  tile('fishing_rod', d => { line(d, 6, 27, 25, 5, 1.8, HANDLE); line(d, 25, 5, 27, 21, 0.6, [226, 226, 226]); stamp(d, 27, 22, 1, [170, 170, 180]); finish(d); });
  const fish = (body, belly) => (d, r) => { blob(d, 14, 16, 10, 6, body, r, 0.1); poly(d, [[22, 16], [29, 10], [29, 22]], mul(body, 0.85), r); blob(d, 13, 18, 7, 2.5, belly, r, 0); px(d, 7, 14, [20, 20, 20]); finish(d); };
  tile('raw_fish', fish([120, 150, 172], [212, 222, 222]));
  tile('cooked_fish', fish([172, 120, 70], [224, 182, 122]));
  tile('boat', (d, r) => { poly(d, [[3, 13], [29, 13], [25, 24], [7, 24]], [152, 114, 64], r); rect(d, 3, 11, 28, 13, [120, 88, 48], r); line(d, 9, 16, 23, 16, 0.6, [110, 80, 44]); finish(d); });
  tile('cocoa', (d, r) => { blob(d, 16, 17, 7, 10, [142, 86, 40], r, 0.1); line(d, 16, 8, 16, 26, 0.6, [110, 64, 30]); finish(d); });
  tile('glowstone_dust', (d, r) => { blob(d, 16, 19, 10, 7, [238, 204, 112], r, 0.3); speckle(d, r, 40, 1.2); finish(d); });
  tile('bobber', d => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(d, x, y, y < 16 ? [222, 40, 40] : [238, 238, 238]); });

  // ---------------------------------------------------- the Nether, part two ---
  // Nether wart: four growth stages of knobbly red sprouts.
  for (let s = 0; s < 4; s++) tile('wart' + s, (d, r) => {
    const n = 3 + s * 2, top = 26 - s * 5;
    for (let k = 0; k < n; k++) {
      const x = 4 + ((k * 7 + s * 3) % 24), h = top + ((r() * 4) | 0);
      line(d, x, 31, x + (r() - 0.5) * 3, h, 1.2, [118, 22, 26]);
      disc(d, x, h, 1.4 + s * 0.45, [166, 34, 38], r);
    }
  });
  tile('nether_wart_item', (d, r) => { for (let k = 0; k < 4; k++) disc(d, 10 + k * 4, 18 - (k % 2) * 4, 3.4, [160, 32, 38], r); finish(d); });
  // Ashbone: a tall soot-black skeleton from the fortresses.
  tile('ashbone_bone', (d, r) => { surface(d, r, [30, 30, 33], 0.2, 0.15); for (let y = 2; y < S; y += 6) rect(d, 0, y, 31, y, [26, 26, 30]); });
  tile('ashbone_skull', (d, r) => surface(d, r, [36, 36, 40], 0.18, 0.12));
  tile('ashbone_face', (d, r) => {
    surface(d, r, [36, 36, 40], 0.18, 0.12);
    rect(d, 6, 12, 12, 18, [10, 10, 12]); rect(d, 19, 12, 25, 18, [10, 10, 12]);
    rect(d, 14, 20, 17, 23, [16, 16, 18]); for (let x = 8; x < 24; x += 3) rect(d, x, 26, x + 1, 28, [14, 14, 16]);
  });
  tile('ashbone_skull_item', (d, r) => {
    rect(d, 7, 6, 24, 24, [56, 56, 60], r); rect(d, 9, 25, 22, 27, [46, 46, 50], r);
    rect(d, 10, 12, 13, 15, [12, 12, 14]); rect(d, 18, 12, 21, 15, [12, 12, 14]); rect(d, 15, 18, 16, 20, [16, 16, 18]); finish(d);
  });
  // The Weeper: a huge, pale floating cube with a sad face, trailing tentacles.
  tile('weeper_skin', (d, r) => { surface(d, r, [232, 232, 230], 0.08, 0.05); speckle(d, r, 30, 0.94); });
  const weeperFace = open => (d, r) => {
    surface(d, r, [232, 232, 230], 0.08, 0.05);
    if (open) { rect(d, 6, 9, 12, 12, [40, 40, 44]); rect(d, 19, 9, 25, 12, [40, 40, 44]); rect(d, 11, 18, 20, 26, [120, 20, 20]); rect(d, 13, 20, 18, 24, [200, 60, 30]); }
    else {
      rect(d, 6, 11, 12, 12, [40, 40, 44]); rect(d, 19, 11, 25, 12, [40, 40, 44]); rect(d, 12, 21, 19, 22, [40, 40, 44]);
      for (let y = 13; y < 20; y++) { px(d, 8, y, [150, 170, 200]); px(d, 22, y + 1, [150, 170, 200]); }   // tears
    }
  };
  tile('weeper_face', weeperFace(false));
  tile('weeper_face_fire', weeperFace(true));
  tile('weeper_tear', (d, r) => { poly(d, [[16, 4], [23, 18], [16, 28], [9, 18]], [206, 226, 236], r); blob(d, 14, 15, 2, 3, [250, 252, 255], r, 0); finish(d); });
  // Magma blobs: glowing cracks in dark rock.
  tile('magma_skin', (d, r) => {
    surface(d, r, [60, 30, 22], 0.25, 0.2);
    for (let k = 0; k < 9; k++) { let x = r() * 32, y = r() * 32; for (let s = 0; s < 8; s++) { px(d, x | 0, y | 0, [250, 140 + r() * 60, 30]); x += r() * 2 - 1; y += r() * 2 - 1; } }
  });
  tile('magma_face', (d, r) => {
    surface(d, r, [60, 30, 22], 0.25, 0.2);
    rect(d, 7, 11, 12, 14, [250, 200, 60]); rect(d, 19, 11, 24, 14, [250, 200, 60]); rect(d, 9, 20, 22, 22, [250, 120, 30]);
  });
  tile('magma_cream', (d, r) => { blob(d, 16, 17, 9, 8, [222, 140, 40], r, 0.25); blob(d, 14, 14, 3, 2.5, [250, 220, 120], r, 0); finish(d); });
  tile('gold_nugget', (d, r) => { blob(d, 16, 17, 6, 5, [242, 200, 66], r, 0.4); blob(d, 14, 15, 2, 1.5, [255, 244, 170], r, 0); finish(d); });
  tile('fire_charge', (d, r) => { disc(d, 16, 16, 9, [70, 40, 30], r); for (let k = 0; k < 18; k++) px(d, 9 + ((r() * 14) | 0), 9 + ((r() * 14) | 0), [250, 130 + r() * 90, 30]); finish(d); });
  // The enchanting table: a red cloth top with crystal corners, over dark obsidian sides.
  tile('enchant_top', (d, r) => {
    surface(d, r, [150, 30, 36], 0.12, 0.08);
    for (let k = 0; k < S; k++) { px(d, k, 0, [40, 20, 40]); px(d, k, 31, [40, 20, 40]); px(d, 0, k, [40, 20, 40]); px(d, 31, k, [40, 20, 40]); }
    for (const [x, y] of [[3, 3], [26, 3], [3, 26], [26, 26]]) rect(d, x, y, x + 2, y + 2, [98, 226, 238]);
    for (let k = 8; k < 24; k++) { px(d, k, 15, [200, 160, 60]); px(d, 15, k, [200, 160, 60]); }
  });
  tile('enchant_side', (d, r) => {
    surface(d, r, [28, 20, 36], 0.18, 0.1);
    rect(d, 0, 0, 31, 7, [150, 30, 36], r);
    for (let x = 0; x < S; x += 4) rect(d, x, 8, x + 1, 9, [150, 30, 36]);
    for (let k = 0; k < 6; k++) px(d, 4 + ((r() * 24) | 0), 14 + ((r() * 14) | 0), [120, 90, 160]);
  });
  tile('blight_star', (d, r) => {
    const pts = [];
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283 - 1.571, rad = k % 2 ? 5 : 13; pts.push([16 + Math.cos(a) * rad, 16 + Math.sin(a) * rad]); }
    poly(d, pts, [214, 226, 240], r); disc(d, 16, 16, 3.5, [250, 252, 255]); finish(d);
  });
  tile('ash', d => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(d, x, y, [90, 86, 84]); });

  // ------------------------------------------------------------------ the End ---
  tile('void_stone', (d, r) => { surface(d, r, [222, 222, 168], 0.09, 0.07); for (let k = 0; k < 40; k++) { const x = (r() * 32) | 0, y = (r() * 32) | 0; tint(d, x, y, 0.86); tint(d, x + 1, y, 0.9); } });
  tile('void_bricks', (d, r) => bricks(d, r, [224, 224, 172], [176, 176, 128], 16, 8, 0.08));
  const VIOLITE = [168, 120, 168];
  tile('violite', (d, r) => {
    surface(d, r, VIOLITE, 0.07, 0.05);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (x % 16 === 0 || y % 16 === 0) px(d, x, y, mul(VIOLITE, 0.78));
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (x % 16 === 1 || y % 16 === 1) tint(d, x, y, 1.1);
  });
  tile('violite_pillar_side', (d, r) => {
    surface(d, r, VIOLITE, 0.06, 0.05);
    for (let y = 0; y < S; y++) { for (const x of [2, 9, 16, 23, 30]) { px(d, x, y, mul(VIOLITE, 0.75)); px(d, x + 1, y, mul(VIOLITE, 1.12)); } }
  });
  tile('violite_pillar_top', (d, r) => { surface(d, r, VIOLITE, 0.06, 0.05); frame(d, 2, mul(VIOLITE, 0.75), r); rect(d, 10, 10, 21, 21, mul(VIOLITE, 0.85), r); });
  tile('glow_rod', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 14; x < 18; x++) px(d, x, y, mul([248, 244, 236], x === 14 ? 1 : x === 17 ? 0.82 : 0.95));
    rect(d, 12, 0, 19, 2, [120, 92, 130]);
  });
  tile('spire_stem', (d, r) => { surface(d, r, [104, 72, 112], 0.2, 0.12); speckle(d, r, 40, 1.15); });
  tile('spire_flower', (d, r) => { surface(d, r, [150, 112, 160], 0.15, 0.1); for (let k = 0; k < 4; k++) rect(d, 4 + k * 7, 4 + (k % 2) * 16, 8 + k * 7, 9 + (k % 2) * 16, [216, 200, 226], r); frame(d, 1, [96, 64, 104], r); });
  const STARS = (d, r, base) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(d, x, y, mul(base, 0.8 + r() * 0.3));
    for (let k = 0; k < 26; k++) { const c = [[120, 230, 210], [180, 140, 255], [240, 250, 255]][(r() * 3) | 0]; px(d, (r() * 32) | 0, (r() * 32) | 0, c); }
  };
  tile('void_portal', (d, r) => STARS(d, r, [8, 18, 22]));
  tile('gateway', (d, r) => STARS(d, r, [14, 10, 26]));
  tile('void_frame_side', (d, r) => { surface(d, r, [210, 214, 170], 0.08, 0.06); rect(d, 0, 0, 31, 9, [42, 92, 84], r); for (let x = 2; x < 30; x += 5) rect(d, x, 6, x + 2, 8, [26, 62, 56]); });
  tile('void_frame_top', (d, r) => { surface(d, r, [44, 96, 88], 0.12, 0.08); frame(d, 3, [210, 214, 170], r); rect(d, 9, 9, 22, 22, [22, 44, 40], r); });
  tile('void_frame_eye', (d, r) => {
    surface(d, r, [44, 96, 88], 0.12, 0.08); frame(d, 3, [210, 214, 170], r);
    disc(d, 15.5, 15.5, 7, [60, 150, 110], r); disc(d, 15.5, 15.5, 3.5, [16, 40, 30]);
  });
  tile('wyrm_egg', (d, r) => { surface(d, r, [18, 10, 24], 0.2, 0.15); for (let k = 0; k < 30; k++) px(d, (r() * 32) | 0, (r() * 32) | 0, [140, 60, 180]); });
  tile('stonebrick_cracked', (d, r) => {
    bricks(d, r, [126, 126, 130], [78, 78, 82], 16, 16, 0.12);
    for (let k = 0; k < 3; k++) { let x = r() * 32, y = r() * 32; for (let s = 0; s < 14; s++) { px(d, x | 0, y | 0, [52, 52, 56]); x += r() * 2 - 0.6; y += r() * 2 - 1; } }
  });
  tile('stand_side', (d, r) => { surface(d, r, [176, 140, 88], 0.08, 0.06); frame(d, 2, [120, 92, 58], r); });
  tile('stand_top_elytra', (d, r) => {
    surface(d, r, [176, 140, 88], 0.08, 0.06); frame(d, 2, [120, 92, 58], r);
    poly(d, [[16, 7], [6, 10], [4, 24], [12, 22], [16, 14]], [132, 136, 160], r); poly(d, [[16, 7], [26, 10], [28, 24], [20, 22], [16, 14]], [132, 136, 160], r);
  });
  tile('shell_box', (d, r) => { surface(d, r, [150, 104, 150], 0.1, 0.08); rect(d, 0, 12, 31, 14, [104, 70, 104]); frame(d, 1, [110, 76, 110], r); });
  // Items
  tile('void_pearl', (d, r) => { disc(d, 16, 16, 9, [26, 74, 70], r); disc(d, 16, 16, 5, [60, 150, 130], r); disc(d, 13, 13, 2, [180, 240, 220]); finish(d); });
  tile('seeker_eye', (d, r) => { disc(d, 16, 16, 9, [70, 140, 90], r); disc(d, 16, 16, 4.5, [210, 220, 120], r); disc(d, 16, 16, 2, [20, 30, 20]); finish(d); });
  tile('elytra', (d, r) => {
    const c = [130, 134, 158];
    poly(d, [[15, 5], [4, 8], [3, 26], [9, 29], [14, 16]], c, r); poly(d, [[17, 5], [28, 8], [29, 26], [23, 29], [18, 16]], c, r);
    for (let y = 9; y < 27; y += 4) { line(d, 5, y, 13, y - 2, 0.6, mul(c, 0.7)); line(d, 19, y - 2, 27, y, 0.6, mul(c, 0.7)); }
    finish(d);
  });
  tile('firework', d => { rect(d, 13, 10, 18, 26, [200, 40, 40]); rect(d, 13, 14, 18, 15, [240, 240, 240]); rect(d, 14, 5, 17, 9, [200, 200, 200]); line(d, 15.5, 26, 15.5, 30, 0.8, [120, 90, 60]); finish(d); });
  tile('spire_fruit', (d, r) => { blob(d, 16, 17, 9, 9, [150, 104, 160], r, 0.35); speckle(d, r, 30, 1.25); finish(d); });
  tile('popped_fruit', (d, r) => { blob(d, 16, 17, 9, 9, [200, 160, 200], r, 0.45); speckle(d, r, 30, 0.85); finish(d); });
  tile('shell', (d, r) => { poly(d, [[5, 18], [16, 6], [27, 18], [24, 26], [8, 26]], [158, 110, 158], r); line(d, 8, 21, 24, 21, 0.8, [110, 76, 110]); finish(d); });
  tile('void_crystal', (d, r) => { poly(d, [[16, 3], [27, 16], [16, 29], [5, 16]], [228, 150, 220], r); poly(d, [[16, 9], [21, 16], [16, 23], [11, 16]], [252, 220, 248], r); finish(d); });
  // Mob skins
  tile('walker_skin', (d, r) => surface(d, r, [22, 20, 26], 0.15, 0.12));
  tile('walker_face', (d, r) => { surface(d, r, [22, 20, 26], 0.15, 0.12); rect(d, 3, 16, 12, 18, [210, 120, 250]); rect(d, 19, 16, 28, 18, [210, 120, 250]); rect(d, 6, 16, 9, 18, [250, 200, 255]); rect(d, 22, 16, 25, 18, [250, 200, 255]); });
  tile('walker_face_angry', (d, r) => { surface(d, r, [22, 20, 26], 0.15, 0.12); rect(d, 3, 16, 12, 18, [210, 120, 250]); rect(d, 19, 16, 28, 18, [210, 120, 250]); rect(d, 8, 22, 23, 27, [8, 6, 10]); for (let x = 9; x < 23; x += 2) px(d, x, 22, [230, 230, 230]); });
  tile('mite_skin', (d, r) => { surface(d, r, [132, 132, 138], 0.2, 0.15); for (let y = 0; y < S; y += 6) rect(d, 0, y, 31, y, [92, 92, 98]); });
  tile('shellkin_shell', (d, r) => { surface(d, r, [158, 110, 158], 0.1, 0.08); frame(d, 1, [110, 76, 110], r); });
  tile('shellkin_head', (d, r) => { surface(d, r, [220, 214, 140], 0.1, 0.08); rect(d, 9, 12, 13, 15, [40, 40, 40]); rect(d, 19, 12, 23, 15, [40, 40, 40]); });
  tile('bullet', d => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(d, x, y, (x + y) % 8 < 4 ? [244, 240, 210] : [200, 180, 220]); });
  // The Wyrm: charcoal scales edged in grey, glowing violet eyes, leathery wings on dark bones.
  tile('wyrm_scale', (d, r) => {
    surface(d, r, [52, 46, 60], 0.22, 0.12);
    for (let y = 0; y < S; y += 4) for (let x = (y / 4 % 2) * 4; x < S; x += 8) { rect(d, x, y, x + 5, y, [104, 94, 118]); rect(d, x + 1, y + 1, x + 4, y + 1, [78, 70, 90]); }
  });
  tile('wyrm_face', (d, r) => {
    surface(d, r, [52, 46, 60], 0.22, 0.12);
    rect(d, 2, 8, 12, 13, [40, 10, 60]); rect(d, 19, 8, 29, 13, [40, 10, 60]);
    rect(d, 3, 9, 11, 12, [236, 120, 255]); rect(d, 20, 9, 28, 12, [236, 120, 255]); rect(d, 5, 10, 8, 11, [255, 220, 255]); rect(d, 22, 10, 25, 11, [255, 220, 255]);
    rect(d, 4, 22, 27, 24, [30, 24, 36]); for (let x = 5; x < 27; x += 3) px(d, x, 25, [220, 214, 200]);
  });
  tile('wyrm_wing', (d, r) => { surface(d, r, [86, 74, 98], 0.16, 0.1); for (let x = 0; x < S; x += 8) { rect(d, x, 0, x + 1, 31, [30, 26, 36]); } for (let y = 6; y < S; y += 10) rect(d, 0, y, 31, y, [70, 60, 80]); });
  tile('crystal_core', (d, r) => { surface(d, r, [236, 120, 220], 0.2, 0.1); frame(d, 2, [255, 220, 250], r); });
  tile('crystal_cage', (d, r) => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (x < 2 || y < 2 || x > 29 || y > 29 || x === y || x === 31 - y) px(d, x, y, [210, 200, 230]); });
  tile('acid', d => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(d, x, y, [190, 80, 230]); });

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

  // The average colour of a tile (maps use it).
  CC.tileColor = function (i) {
    const d = tiles[i].data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 128) { r += d[k]; g += d[k + 1]; b += d[k + 2]; n++; }
    return n ? [r / n, g / n, b / n] : [128, 128, 128];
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
  // Boxes in the same view as the cube icons: each box shows its top, its +z side (left) and its +x side (right).
  function drawModel(g, boxes, id) {
    const k = 42 / S, h = 21 / S, K = 42 / 16, Hh = 21 / 16, f = id * 6;
    const order = boxes.slice().sort((a, b) => (a[0] + a[3] + a[2] + a[5] + (a[1] + a[4]) * 0.5) - (b[0] + b[3] + b[2] + b[5] + (b[1] + b[4]) * 0.5));
    const top = CC.tileCanvas(CC.TEXF[f + 2]), left = shaded(CC.TEXF[f + 4], 0.22), right = shaded(CC.TEXF[f + 0], 0.42);
    const crop = (img, sx0, sy0, sx1, sy1) => { if (sx1 > sx0 && sy1 > sy0) g.drawImage(img, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0, sy0, sx1 - sx0, sy1 - sy0); };
    for (const b of order) {
      const [x0, y0, z0, x1, y1, z1] = b;
      g.setTransform(k, h, -k, h, 48, 6 + K * (16 - y1));
      crop(top, x0 * 2, z0 * 2, x1 * 2, z1 * 2);
      g.setTransform(k, h, 0, k, 48 - K * z1, 6 + Hh * z1);
      crop(left, x0 * 2, (16 - y1) * 2, x1 * 2, (16 - y0) * 2);
      g.setTransform(k, -h, 0, k, 48 + K * (x1 - 16), 6 + Hh * (x1 + 16));
      crop(right, (16 - z1) * 2, (16 - y1) * 2, (16 - z0) * 2, (16 - y0) * 2);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  CC.icon = function (id) {
    if (iconCache[id]) return iconCache[id];
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    if (CC.MODEL && CC.MODEL[id]) {                                        // stairs, slabs, fences...: their real shape
      drawModel(g, CC.iconBoxes(id), id);
    } else if (CC.isFlat(id)) {                                            // items, plants, torches, doors: flat sprite
      g.drawImage(CC.tileCanvas(CC.flatTile(id)), 4, 4, 88, 88);
    } else {
      // Isometric cube: top, the -z face (a block's front) on the left, +x on the right.
      const k = 42 / S, h = 21 / S, f = id * 6;
      g.setTransform(k, h, -k, h, 48, 6);
      g.drawImage(CC.tileCanvas(CC.TEXF[f + 2]), 0, 0);
      g.setTransform(k, h, 0, k, 6, 27);
      g.drawImage(shaded(CC.TEXF[f + 5], 0.22), 0, 0);
      g.setTransform(k, -h, 0, k, 48, 48);
      g.drawImage(shaded(CC.TEXF[f + 0], 0.42), 0, 0);
    }
    return (iconCache[id] = c.toDataURL());
  };


  // ------------------------------------------------------------- HUD icons ---
  // 9x9 pixel icons for health, hunger and air. kind: heart|food|air, fill: full|half|empty
  // '#' outline, '@' main colour, '+' highlight, 'o' second colour (bone / bubble rim).
  const HUD = {
    heart: ['.##...##.', '#++#.#@@#', '#+@@#@@@#', '#@@@@@@@#', '.#@@@@@#.', '..#@@@#..', '...#@#...', '....#....'],
    food: ['....####.', '...#+@@@#', '..#+@@@@#', '..#@@@@@#', '.#@@@@@#.', '#o#@@@#..', '#oo###...', '.##......'],
    air: ['..###....', '.#ooo#...', '#o+oo#...', '#o+ooo#..', '#ooooo#..', '.#ooo#...', '..###....'],
    armor: ['##.....##', '#+#####@#', '#+@@@@@@#', '.#+@@@@#.', '.#@@@@@#.', '.#@@@@@#.', '.#@@@@@#.', '..#####..'],
  };
  const HUD_COLORS = {
    heart: { '@': [220, 30, 36], '+': [255, 160, 160], empty: [44, 22, 22] },
    food: { '@': [184, 96, 44], '+': [236, 160, 100], 'o': [236, 230, 214], empty: [52, 36, 26] },
    air: { 'o': [96, 168, 240], '+': [236, 248, 255] },
    armor: { '@': [196, 200, 210], '+': [244, 246, 250], empty: [50, 50, 56] },
  };
  const hudCache = {};
  CC.hudIcon = function (kind, fill) {
    const key = kind + fill;
    if (hudCache[key]) return hudCache[key];
    const c = document.createElement('canvas');
    c.width = c.height = 9;
    const g = c.getContext('2d'), pal = HUD_COLORS[kind];
    HUD[kind].forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === '.') return;
      let rgb;
      if (ch === '#') rgb = [14, 10, 10];
      else if (fill === 'empty' || (fill === 'half' && x > 4)) rgb = pal.empty;
      else rgb = pal[ch];
      if (!rgb) return;                                  // empty air bubbles just vanish
      g.fillStyle = 'rgb(' + rgb.join(',') + ')';
      g.fillRect(x, y, 1, 1);
    }));
    return (hudCache[key] = c.toDataURL());
  };
})();
