'use strict';
// Every texture in CloneCraft is painted by code at startup - there are no image
// files. Each tile is 16x16 pixels. To add a texture, call tile('name', painter).
(function () {
  const S = 16;
  const tiles = [];
  CC.TILE = {};      // tile name -> layer index
  CC.TILE_SIZE = S;

  function tile(name, paint) {
    CC.TILE[name] = tiles.length;
    tiles.push({ name, paint, data: null, canvas: null });
  }

  // ------------------------------------------------------------- helpers ---
  const px = (d, x, y, c, a) => {
    const i = ((y & 15) * S + (x & 15)) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a === undefined ? 255 : a;
  };
  const mul = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  // Fill the tile with a base colour plus random brightness grain.
  function grain(d, r, base, amp, alpha) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(d, x, y, mul(base, 1 + (r() - 0.5) * amp), alpha);
  }
  function speckle(d, r, n, color, alpha) {
    for (let i = 0; i < n; i++) px(d, (r() * S) | 0, (r() * S) | 0, mul(color, 0.9 + r() * 0.2), alpha);
  }
  // Rounded "cells" that tile seamlessly - used for cobble, gravel and bedrock.
  function cells(d, r, n, base, contrast, edge) {
    const pts = [];
    for (let i = 0; i < n; i++) pts.push([r() * S, r() * S, 1 + (r() - 0.5) * contrast]);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        let d1 = 1e9, d2 = 1e9, best = 0;
        for (let i = 0; i < n; i++) {
          let dx = Math.abs(x - pts[i][0]), dy = Math.abs(y - pts[i][1]);
          if (dx > 8) dx = S - dx;
          if (dy > 8) dy = S - dy;
          const q = dx * dx + dy * dy;
          if (q < d1) { d2 = d1; d1 = q; best = i; } else if (q < d2) d2 = q;
        }
        const isEdge = Math.sqrt(d2) - Math.sqrt(d1) < 1.0;
        px(d, x, y, mul(base, (isEdge ? edge : pts[best][2]) * (0.95 + r() * 0.1)));
      }
    }
  }
  function blobs(d, r, n, color) {
    for (let i = 0; i < n; i++) {
      const cx = 1 + ((r() * 13) | 0), cy = 1 + ((r() * 13) | 0);
      px(d, cx, cy, color);
      px(d, cx + 1, cy, mul(color, 0.85));
      if (r() < 0.7) px(d, cx, cy + 1, mul(color, 1.1));
      if (r() < 0.5) px(d, cx + 1, cy + 1, mul(color, 0.7));
    }
  }
  function stone(d, r) {
    grain(d, r, [126, 127, 131], 0.1);
    for (let i = 0; i < 7; i++) {
      const x = (r() * S) | 0, y = (r() * S) | 0, len = 2 + ((r() * 4) | 0), f = r() < 0.5 ? 0.86 : 1.1;
      for (let k = 0; k < len; k++) px(d, x + k, y, mul([126, 127, 131], f));
    }
  }
  function dirt(d, r) {
    grain(d, r, [124, 88, 60], 0.16);
    speckle(d, r, 10, [96, 66, 44]);
    speckle(d, r, 4, [150, 120, 96]);
  }
  function rings(d, r, wood, bark) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dist = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      if (dist > 7) px(d, x, y, mul(bark, 0.9 + r() * 0.2));
      else px(d, x, y, mul(wood, ((dist | 0) % 2 ? 0.86 : 1.02) + r() * 0.06));
    }
  }
  function leaves(d, r, base) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (r() < 0.24) px(d, x, y, base, 0);
      else px(d, x, y, mul(base, 0.7 + r() * 0.55));
    }
  }
  function bricks(d, r, base, mortar, bw, bh) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const row = (y / bh) | 0;
      const ox = (x + (row % 2) * (bw / 2)) % bw;
      if (y % bh === bh - 1 || ox === bw - 1) px(d, x, y, mul(mortar, 0.94 + r() * 0.1));
      else px(d, x, y, mul(base, (y % bh === 0 ? 1.1 : 1) * (0.9 + r() * 0.2)));
    }
  }
  function flower(d, r, petal, heart) {
    for (let y = 8; y < S; y++) px(d, 7, y, mul([58, 130, 52], 0.9 + r() * 0.2));
    px(d, 8, 11, [70, 150, 60]); px(d, 9, 10, [70, 150, 60]); px(d, 6, 13, [70, 150, 60]); px(d, 5, 12, [70, 150, 60]);
    for (let y = 2; y < 9; y++) for (let x = 4; x < 11; x++) {
      const q = (x - 7) * (x - 7) + (y - 5) * (y - 5);
      if (q <= 1) px(d, x, y, heart);
      else if (q <= 9 && (x + y) % 2 === 0 || q <= 5) px(d, x, y, mul(petal, 0.85 + r() * 0.3));
    }
  }

  // --------------------------------------------------------------- tiles ---
  tile('grass_top', (d, r) => { grain(d, r, [88, 152, 68], 0.2); speckle(d, r, 12, [112, 176, 80]); });
  tile('dirt', dirt);
  tile('grass_side', (d, r) => {
    dirt(d, r);
    for (let x = 0; x < S; x++) {
      const depth = 2 + ((r() * 3) | 0);
      for (let y = 0; y < depth; y++) px(d, x, y, mul([88, 152, 68], 0.85 + r() * 0.3));
    }
  });
  tile('stone', stone);
  tile('cobble', (d, r) => cells(d, r, 10, [128, 128, 130], 0.4, 0.55));
  tile('mossy', (d, r) => { cells(d, r, 10, [124, 128, 122], 0.4, 0.55); speckle(d, r, 60, [78, 128, 64]); });
  tile('sand', (d, r) => { grain(d, r, [222, 208, 160], 0.08); speckle(d, r, 8, [200, 184, 134]); });
  tile('gravel', (d, r) => cells(d, r, 26, [134, 128, 124], 0.5, 0.7));
  tile('log_side', (d, r) => {
    for (let x = 0; x < S; x++) {
      const col = 0.8 + r() * 0.35;
      for (let y = 0; y < S; y++) px(d, x, y, mul([104, 80, 50], col * (0.94 + r() * 0.12)));
    }
  });
  tile('log_top', (d, r) => rings(d, r, [176, 142, 92], [96, 74, 46]));
  tile('leaves', (d, r) => leaves(d, r, [58, 128, 48]));
  tile('planks', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const row = y >> 2;
      const seam = (y & 3) === 3 || ((x + row * 5) & 15) === 0;
      px(d, x, y, mul([174, 138, 86], (seam ? 0.72 : 1) * (0.93 + r() * 0.14)));
    }
  });
  tile('glass', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const border = x === 0 || y === 0 || x === 15 || y === 15;
      px(d, x, y, [206, 230, 240], border ? 255 : 0);
    }
    for (let k = 0; k < 4; k++) { px(d, 3 + k, 6 - k, [235, 248, 255]); px(d, 9 + k, 12 - k, [235, 248, 255]); }
  });
  tile('water', (d, r) => {
    grain(d, r, [46, 104, 204], 0.1, 150);
    for (let x = 0; x < S; x++) {
      px(d, x, 3 + Math.round(Math.sin(x * 0.8) * 1.2), [92, 150, 232], 165);
      px(d, x, 11 + Math.round(Math.sin(x * 0.8 + 2) * 1.2), [92, 150, 232], 165);
    }
  });
  tile('bedrock', (d, r) => cells(d, r, 14, [70, 70, 74], 0.9, 0.4));
  tile('ore_coal', (d, r) => { stone(d, r); blobs(d, r, 6, [36, 36, 40]); });
  tile('ore_iron', (d, r) => { stone(d, r); blobs(d, r, 5, [206, 156, 122]); });
  tile('ore_gold', (d, r) => { stone(d, r); blobs(d, r, 5, [244, 208, 72]); });
  tile('ore_crystal', (d, r) => { stone(d, r); blobs(d, r, 5, [96, 228, 238]); });
  tile('brick', (d, r) => bricks(d, r, [156, 74, 58], [196, 190, 180], 8, 4));
  tile('snow', (d, r) => grain(d, r, [240, 245, 250], 0.05));
  tile('ice', (d, r) => {
    grain(d, r, [156, 200, 242], 0.06, 190);
    for (let k = 0; k < 6; k++) { px(d, 2 + k, 4 + (k >> 1), [222, 240, 255], 220); px(d, 8 + k, 13 - (k >> 1), [222, 240, 255], 220); }
  });
  tile('sandstone_side', (d, r) => {
    for (let y = 0; y < S; y++) {
      const band = (y === 0 || y === 5 || y === 11) ? 0.84 : (y > 5 && y < 11 ? 0.96 : 1);
      for (let x = 0; x < S; x++) px(d, x, y, mul([214, 198, 148], band * (0.96 + r() * 0.08)));
    }
  });
  tile('sandstone_top', (d, r) => grain(d, r, [218, 203, 154], 0.05));
  tile('lamp', (d, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const border = x === 0 || y === 0 || x === 15 || y === 15;
      const q = Math.hypot(x - 7.5, y - 7.5) / 10;
      px(d, x, y, border ? mul([150, 108, 50], 0.9 + r() * 0.2) : mix([255, 250, 214], [250, 196, 96], q));
    }
  });
  tile('pale_log_side', (d, r) => {
    grain(d, r, [218, 214, 200], 0.06);
    for (let i = 0; i < 9; i++) {
      const x = (r() * S) | 0, y = (r() * S) | 0, len = 1 + ((r() * 4) | 0);
      for (let k = 0; k < len; k++) px(d, x + k, y, [62, 60, 56]);
    }
  });
  tile('pale_log_top', (d, r) => rings(d, r, [208, 190, 142], [214, 210, 196]));
  tile('pale_leaves', (d, r) => leaves(d, r, [112, 160, 62]));
  tile('pine_leaves', (d, r) => leaves(d, r, [38, 92, 62]));
  tile('cactus_side', (d, r) => {
    for (let x = 0; x < S; x++) {
      const rib = x % 4 === 1 ? 1.2 : (x % 4 === 3 ? 0.82 : 1);
      for (let y = 0; y < S; y++) px(d, x, y, mul([72, 134, 62], rib * (0.94 + r() * 0.12)));
    }
    speckle(d, r, 9, [226, 226, 190]);
  });
  tile('cactus_top', (d, r) => rings(d, r, [96, 158, 78], [62, 118, 54]));
  tile('flower_red', (d, r) => flower(d, r, [214, 52, 46], [250, 214, 70]));
  tile('flower_yellow', (d, r) => flower(d, r, [246, 212, 60], [150, 96, 30]));
  tile('tallgrass', (d, r) => {
    for (let x = 1; x < S; x += 1 + ((r() * 2) | 0)) {
      const h = 5 + ((r() * 9) | 0);
      let bx = x;
      for (let y = 15; y > 15 - h; y--) {
        px(d, bx, y, mul([84, 156, 66], 0.8 + r() * 0.4));
        if (r() < 0.2) bx += r() < 0.5 ? -1 : 1;
        if (bx < 0 || bx > 15) break;
      }
    }
  });
  tile('clay', (d, r) => grain(d, r, [160, 166, 178], 0.06));
  tile('stonebrick', (d, r) => bricks(d, r, [124, 124, 128], [84, 84, 88], 8, 8));
  const cloth = {
    white: [234, 234, 234], red: [176, 50, 46], orange: [226, 132, 46], yellow: [236, 206, 62],
    green: [84, 150, 58], blue: [54, 86, 186], purple: [132, 62, 176], black: [34, 34, 38],
  };
  for (const name in cloth) {
    tile('cloth_' + name, (d, r) => {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        px(d, x, y, mul(cloth[name], ((x + y) % 2 ? 0.93 : 1.03) * (0.96 + r() * 0.08)));
      }
    });
  }
  // Break animation: each stage keeps the cracks of the stage before it.
  for (let s = 0; s < 5; s++) {
    tile('crack' + s, d => {
      const r = CC.rng(777);
      for (let w = 0; w < (s + 1) * 2; w++) {
        let x = 6 + r() * 4, y = 6 + r() * 4, ang = r() * 6.283;
        for (let k = 0; k < 10; k++) {
          if (x < 0 || y < 0 || x >= 16 || y >= 16) break;
          px(d, x | 0, y | 0, [18, 18, 20], 180);
          ang += (r() - 0.5) * 1.5;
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
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    if (CC.SHAPE[id] === 1) {
      g.drawImage(CC.tileCanvas(CC.TEX_SIDE[id]), 8, 8, 48, 48);
    } else {
      const k = 28 / 16, h = 14 / 16;
      g.setTransform(k, h, -k, h, 32, 4);
      g.drawImage(CC.tileCanvas(CC.TEX_TOP[id]), 0, 0);
      g.setTransform(k, h, 0, k, 4, 18);
      g.drawImage(shaded(CC.TEX_SIDE[id], 0.22), 0, 0);
      g.setTransform(k, -h, 0, k, 32, 32);
      g.drawImage(shaded(CC.TEX_SIDE[id], 0.42), 0, 0);
    }
    return (iconCache[id] = c.toDataURL());
  };
})();
