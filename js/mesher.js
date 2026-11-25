'use strict';
// Turns a chunk's blocks into triangles for the GPU, and works out lighting.
//
// To mesh one chunk we copy it and its 8 neighbours into a 48x48 "region", flood
// light through that region (sunlight from above, plus lamps), then emit a quad
// for every block face that touches something see-through. Light reaches at most
// 15 blocks, so a 16-block border is always enough to get the middle chunk right.
(function () {
  const B = CC.B, H = CC.HEIGHT;
  const W = 48, A = W * W, LAYERS = H + 2;      // region layer = world y + 1
  const R = new Uint8Array(A * LAYERS);         // block ids
  const SKY = new Uint8Array(A * LAYERS);       // sunlight 0-15
  const BLK = new Uint8Array(A * LAYERS);       // lamp light 0-15
  R.fill(B.BEDROCK, 0, A);                      // below the world: solid
  SKY.fill(15, A * (H + 1));                    // above the world: open sky
  const QMASK = (1 << 21) - 1;
  const Q = new Int32Array(QMASK + 1);
  const { OPAQUE, ATTEN, EMIT, SHAPE, BLEND, CULLSELF, LEAF, TEXF, TEX_SIDE } = CC;

  // ---- face tables ----
  // Each face: outward normal and its 4 corners (bottom-left, bottom-right,
  // top-right, top-left when looking at the face from outside).
  const FACES = [
    { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 2 },
    { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 2 },
    { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 0 },
    { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], shade: 3 },
    { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 1 },
    { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 1 },
  ];
  const STRIDE = [1, A, W];                     // region index step for x, y, z
  const SIDE_UV = [[0, 16], [16, 16], [16, 0], [0, 0]];
  const nOff = new Int32Array(6);
  const dS1 = new Int32Array(24), dS2 = new Int32Array(24), dC = new Int32Array(24);
  const cX = new Uint8Array(24), cY = new Uint8Array(24), cZ = new Uint8Array(24);
  const cU = new Uint8Array(24), cV = new Uint8Array(24);
  FACES.forEach((f, fi) => {
    nOff[fi] = f.n[0] * STRIDE[0] + f.n[1] * STRIDE[1] + f.n[2] * STRIDE[2];
    const tangents = [0, 1, 2].filter(a => f.n[a] === 0);
    f.c.forEach((c, k) => {
      const j = fi * 4 + k;
      const s1 = (c[tangents[0]] ? 1 : -1) * STRIDE[tangents[0]];
      const s2 = (c[tangents[1]] ? 1 : -1) * STRIDE[tangents[1]];
      dS1[j] = s1; dS2[j] = s2; dC[j] = s1 + s2;
      cX[j] = c[0]; cY[j] = c[1]; cZ[j] = c[2];
      if (f.n[1] !== 0) { cU[j] = c[0] * 16; cV[j] = c[2] * 16; }
      else { cU[j] = SIDE_UV[k][0]; cV[j] = SIDE_UV[k][1]; }
    });
  });
  CC.FACES = FACES;

  // ---- growable vertex buffers (2 packed uint32 per vertex) ----
  let ob = new Uint32Array(1 << 16), on = 0;    // opaque + cut-out
  let tb = new Uint32Array(1 << 14), tn = 0;    // see-through (water, ice)
  function grow(buf) { const n = new Uint32Array(buf.length * 2); n.set(buf); return n; }

  // Vertex layout (see the shader in renderer.js):
  //   a: x(9 bits) y(12) z(9) in 1/16 blocks, face shade(2)
  //   b: u(5) v(5) texture layer(10) sky light(5) lamp light(5) ambient occlusion(2)
  //   (light comes in as 0-60 and is stored at half precision: 0-30)
  CC.packA = (x, y, z, shade) => x | (y << 9) | (z << 21) | (shade << 30);
  CC.packB = (u, v, layer, sky, blk, ao) => (u | (v << 5) | (layer << 10) | ((sky >> 1) << 20) | ((blk >> 1) << 25) | (ao << 30)) >>> 0;

  function flood(L, head, tail, topLayer) {
    while (head !== tail) {
      const i = Q[head]; head = (head + 1) & QMASK;
      const l = L[i];
      if (l <= 1) continue;
      const x = i % W, z = ((i / W) | 0) % W, ly = (i / A) | 0;
      let n, id, nl;
      if (x > 0) { n = i - 1; id = R[n]; if (!OPAQUE[id]) { nl = l - 1 - ATTEN[id]; if (nl > L[n]) { L[n] = nl; Q[tail] = n; tail = (tail + 1) & QMASK; } } }
      if (x < W - 1) { n = i + 1; id = R[n]; if (!OPAQUE[id]) { nl = l - 1 - ATTEN[id]; if (nl > L[n]) { L[n] = nl; Q[tail] = n; tail = (tail + 1) & QMASK; } } }
      if (z > 0) { n = i - W; id = R[n]; if (!OPAQUE[id]) { nl = l - 1 - ATTEN[id]; if (nl > L[n]) { L[n] = nl; Q[tail] = n; tail = (tail + 1) & QMASK; } } }
      if (z < W - 1) { n = i + W; id = R[n]; if (!OPAQUE[id]) { nl = l - 1 - ATTEN[id]; if (nl > L[n]) { L[n] = nl; Q[tail] = n; tail = (tail + 1) & QMASK; } } }
      if (ly > 1) { n = i - A; id = R[n]; if (!OPAQUE[id]) { nl = l - 1 - ATTEN[id]; if (nl > L[n]) { L[n] = nl; Q[tail] = n; tail = (tail + 1) & QMASK; } } }
      if (ly < topLayer) { n = i + A; id = R[n]; if (!OPAQUE[id]) { nl = l - 1 - ATTEN[id]; if (nl > L[n]) { L[n] = nl; Q[tail] = n; tail = (tail + 1) & QMASK; } } }
    }
  }

  function light(world, chunk) {
    // 1. Copy the 3x3 chunks into the region.
    let top = 0;
    const nine = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const c = world.chunk(chunk.cx + dx, chunk.cz + dz);
      nine.push(c);
      if (c.maxY > top) top = c.maxY;
    }
    top = Math.min(H - 1, top + 1);             // highest world y we need to light
    for (let k = 0; k < 9; k++) {
      const src = nine[k].blocks, bx = (k % 3) * 16, bz = ((k / 3) | 0) * 16;
      for (let y = 0; y <= top; y++) {
        for (let z = 0; z < 16; z++) {
          const s = (y * 16 + z) * 16;
          R.set(src.subarray(s, s + 16), ((y + 1) * W + bz + z) * W + bx);
        }
      }
    }
    SKY.fill(0, A, A * (top + 2));
    BLK.fill(0, A, A * (top + 2));

    // 2. Sunlight falls straight down each column until something stops it.
    for (let z = 0; z < W; z++) {
      for (let x = 0; x < W; x++) {
        let l = 15;
        for (let i = ((top + 1) * W + z) * W + x; i >= A; i -= A) {
          const id = R[i];
          if (OPAQUE[id]) break;
          l -= ATTEN[id];
          if (l <= 0) break;
          SKY[i] = l;
        }
      }
    }

    // 3. Find where light must spread sideways (cave mouths, overhangs) and lamps.
    let tail = 0;
    const lamps = [];
    for (let ly = 1; ly <= top + 1; ly++) {
      for (let z = 0; z < W; z++) {
        let i = (ly * W + z) * W;
        for (let x = 0; x < W; x++, i++) {
          if (EMIT[R[i]]) lamps.push(i);
          const l = SKY[i];
          if (l < 2) continue;
          if ((x > 0 && SKY[i - 1] < l - 1 && !OPAQUE[R[i - 1]]) ||
              (x < W - 1 && SKY[i + 1] < l - 1 && !OPAQUE[R[i + 1]]) ||
              (z > 0 && SKY[i - W] < l - 1 && !OPAQUE[R[i - W]]) ||
              (z < W - 1 && SKY[i + W] < l - 1 && !OPAQUE[R[i + W]]) ||
              (ly > 1 && SKY[i - A] < l - 1 && !OPAQUE[R[i - A]])) {
            Q[tail] = i; tail = (tail + 1) & QMASK;
          }
        }
      }
    }
    flood(SKY, 0, tail, top + 1);
    if (lamps.length) {
      tail = 0;
      for (const i of lamps) { BLK[i] = EMIT[R[i]]; Q[tail] = i; tail = (tail + 1) & QMASK; }
      flood(BLK, 0, tail, top + 1);
    }
  }

  // How far below the top of its cell each liquid's surface sits (in 1/16 block).
  const FLUID = CC.FLUID, LIQTOP = new Uint8Array(256);
  for (let id = 0; id < 256; id++) if (FLUID[id]) { const l = CC.FLUID_LEVEL[id]; LIQTOP[id] = l === 0 || l === 8 ? 2 : Math.min(14, 2 + Math.round(l * 1.6)); }

  CC.smoothLight = true;   // Options > Video > Smooth Lighting
  CC.fastLeaves = false;   // Options > Video > Fancy Leaves (off = hide faces between leaves)

  CC.mesher = {
    // Build (or rebuild) the mesh for one chunk and hand it to the renderer.
    built: 0,          // how many chunk meshes have been built (shown in the F3 profiler)
    build(world, chunk, renderer) {
      this.built++;
      light(world, chunk);
      on = 0; tn = 0;
      const maxY = Math.min(H - 1, chunk.maxY);
      const sk = [0, 0, 0, 0], bl = [0, 0, 0, 0], ao = [0, 0, 0, 0];

      for (let y = 0; y <= maxY; y++) {
        for (let z = 0; z < 16; z++) {
          let i = ((y + 1) * W + z + 16) * W + 16;
          for (let x = 0; x < 16; x++, i++) {
            const id = R[i];
            if (id === 0) continue;
            const shape = SHAPE[id];

            if (shape === 1) {                  // plants: two crossed quads
              if (on + 32 > ob.length) ob = grow(ob);
              const s = SKY[i] * 4, l = Math.max(BLK[i], EMIT[id]) * 4, tex = TEX_SIDE[id];
              const X = x * 16, Y = y * 16, Z = z * 16;
              for (let q = 0; q < 2; q++) {
                const z0 = q ? Z + 16 : Z, z1 = q ? Z : Z + 16;
                ob[on++] = CC.packA(X, Y, z0, 0); ob[on++] = CC.packB(0, 16, tex, s, l, 3);
                ob[on++] = CC.packA(X + 16, Y, z1, 0); ob[on++] = CC.packB(16, 16, tex, s, l, 3);
                ob[on++] = CC.packA(X + 16, Y + 16, z1, 0); ob[on++] = CC.packB(16, 0, tex, s, l, 3);
                ob[on++] = CC.packA(X, Y + 16, z0, 0); ob[on++] = CC.packB(0, 0, tex, s, l, 3);
                // ...and the same quad facing the other way, so it shows from both sides
                ob[on++] = CC.packA(X, Y + 16, z0, 0); ob[on++] = CC.packB(0, 0, tex, s, l, 3);
                ob[on++] = CC.packA(X + 16, Y + 16, z1, 0); ob[on++] = CC.packB(16, 0, tex, s, l, 3);
                ob[on++] = CC.packA(X + 16, Y, z1, 0); ob[on++] = CC.packB(16, 16, tex, s, l, 3);
                ob[on++] = CC.packA(X, Y, z0, 0); ob[on++] = CC.packB(0, 16, tex, s, l, 3);
              }
              continue;
            }

            if (shape === 3) {                  // torch: a thin upright post (2x10 pixels of a block)
              if (on + 48 > ob.length) ob = grow(ob);
              const s = SKY[i] * 4, l = EMIT[id] * 4, tex = TEX_SIDE[id];
              for (let f = 0; f < 6; f++) {
                const v0 = f === 2 ? 6 : f === 3 ? 14 : 6, v1 = f === 2 ? 8 : 16;
                for (let k = 0; k < 4; k++) {
                  const j = f * 4 + k;
                  ob[on++] = CC.packA(x * 16 + 7 + cX[j] * 2, y * 16 + cY[j] * 10, z * 16 + 7 + cZ[j] * 2, FACES[f].shade);
                  ob[on++] = CC.packB(cU[j] ? 9 : 7, cV[j] ? v1 : v0, tex, s, l, 3);
                }
              }
              continue;
            }

            if (shape >= 4) {                   // boxes: slabs, stairs, fences, doors, beds, ladders, wall torches...
              const clear = BLEND[id];                      // see-through boxes (portals) go in the transparent pass
              const ci = i;
              const boxes = CC.shapeBoxes(id, (dx, dz) => R[ci + dx + dz * W]), uv = CC.BOXUV[id];
              const need = boxes.length * 48;
              if (clear) { while (tn + need > tb.length) tb = grow(tb); } else { while (on + need > ob.length) ob = grow(ob); }
              const buf = clear ? tb : ob;
              let n = clear ? tn : on;
              const own = Math.max(BLK[i], EMIT[id]);
              for (const bx of boxes) {
                for (let f = 0; f < 6; f++) {
                  const nb = i + nOff[f], nid = R[nb];
                  // A face flush with the cell edge is hidden by a solid neighbour (or by the next portal pane).
                  const atEdge = f === 0 ? bx[3] === 16 : f === 1 ? bx[0] === 0 : f === 2 ? bx[4] === 16 : f === 3 ? bx[1] === 0 : f === 4 ? bx[5] === 16 : bx[2] === 0;
                  if (atEdge && (OPAQUE[nid] || (clear && nid === id))) continue;
                  // Light the face from the space it looks into (so a slab's top is as bright as the air above it).
                  const lit = OPAQUE[nid] ? i : nb;
                  const s = Math.max(SKY[lit], SKY[i]) * 4, l = Math.max(BLK[lit], own) * 4;
                  const tex = TEXF[id * 6 + f];
                  for (let k = 0; k < 4; k++) {
                    const j = f * 4 + k;
                    const px = cX[j] ? bx[3] : bx[0], py = cY[j] ? bx[4] : bx[1], pz = cZ[j] ? bx[5] : bx[2];
                    let u, v;
                    if (uv) { u = cU[j] ? uv[2] : uv[0]; v = f === 2 || f === 3 ? (cV[j] ? uv[1] + 2 : uv[1]) : (cV[j] ? uv[3] : uv[1]); }
                    else if (f < 2) { u = pz; v = 16 - py; }
                    else if (f < 4) { u = px; v = pz; }
                    else { u = px; v = 16 - py; }
                    buf[n++] = CC.packA(x * 16 + px, y * 16 + py, z * 16 + pz, FACES[f].shade);
                    buf[n++] = CC.packB(u, v, tex, s, l, 3);
                  }
                }
              }
              if (clear) tn = n; else on = n;
              continue;
            }

            const blend = BLEND[id], cull = CULLSELF[id] || (CC.fastLeaves && LEAF[id]), glow = EMIT[id] * 4;
            // Liquid surfaces sit lower the weaker the flow (a source is nearly full).
            const fl = FLUID[id], lowered = shape === 2 && FLUID[R[i + A]] !== fl ? LIQTOP[id] : 0;
            for (let f = 0; f < 6; f++) {
              const nb = i + nOff[f], nid = R[nb];
              if (OPAQUE[nid]) continue;
              if (fl) {
                if (FLUID[nid] === fl) {
                  if (f === 2 || f === 3) continue;                         // no faces between liquid stacked on liquid
                  if ((FLUID[R[nb + A]] === fl ? 0 : LIQTOP[nid]) <= lowered) continue;   // a side only shows above a lower neighbour
                }
              } else if (cull && nid === id) continue;
              // Smooth lighting: each corner averages the 4 cells around it.
              for (let k = 0; k < 4; k++) {
                const j = f * 4 + k;
                if (!CC.smoothLight) { sk[k] = SKY[nb] * 4; bl[k] = Math.max(glow, BLK[nb] * 4); ao[k] = 3; continue; }
                const o1 = OPAQUE[R[nb + dS1[j]]], o2 = OPAQUE[R[nb + dS2[j]]];
                let s = SKY[nb], l = BLK[nb], cnt = 1, a = 0;
                if (!o1) { s += SKY[nb + dS1[j]]; l += BLK[nb + dS1[j]]; cnt++; }
                if (!o2) { s += SKY[nb + dS2[j]]; l += BLK[nb + dS2[j]]; cnt++; }
                if (!(o1 && o2)) {
                  const oc = OPAQUE[R[nb + dC[j]]];
                  if (!oc) { s += SKY[nb + dC[j]]; l += BLK[nb + dC[j]]; cnt++; }
                  a = 3 - o1 - o2 - oc;
                }
                sk[k] = (s * 4 / cnt + 0.5) | 0;
                bl[k] = Math.max(glow, (l * 4 / cnt + 0.5) | 0);
                ao[k] = a;
              }
              const tex = TEXF[id * 6 + f];
              const shade = FACES[f].shade;
              // Pick the quad's diagonal so shading looks the same in every direction.
              const rot = (ao[0] * 20 + sk[0] + bl[0] + ao[2] * 20 + sk[2] + bl[2]) <
                          (ao[1] * 20 + sk[1] + bl[1] + ao[3] * 20 + sk[3] + bl[3]) ? 1 : 0;
              let buf = blend ? tb : ob, n = blend ? tn : on;
              if (n + 8 > buf.length) { buf = grow(buf); if (blend) tb = buf; else ob = buf; }
              for (let k = 0; k < 4; k++) {
                const kk = (k + rot) & 3, j = f * 4 + kk;
                buf[n++] = CC.packA((x + cX[j]) * 16, (y + cY[j]) * 16 - (cY[j] ? lowered : 0), (z + cZ[j]) * 16, shade);
                buf[n++] = CC.packB(cU[j], cV[j], tex, sk[kk], bl[kk], ao[kk]);
              }
              if (blend) tn = n; else on = n;
            }
          }
        }
      }
      renderer.upload(chunk, ob, on, tb, tn);
      chunk.dirty = false;
    },
  };
})();
