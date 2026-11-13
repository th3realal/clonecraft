'use strict';
// WebGL2 renderer: sky, terrain chunks, clouds, water, the block highlight and
// the block held in the player's hand. Everything is drawn relative to the
// camera so far-away coordinates stay precise.
(function () {
  const TERRAIN_VS = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in uint aA;
layout(location=1) in uint aB;
uniform mat4 uMVP, uModel;
uniform vec3 uOrigin;
uniform float uTime, uWaterLayer;
out vec3 vUV; out vec2 vLight; out float vShade; out vec3 vPos; out float vWater;
const float SHADE[4] = float[4](1.0, 0.8, 0.65, 0.5);
void main() {
  vec3 p = vec3(float(aA & 511u), float((aA >> 9u) & 4095u), float((aA >> 21u) & 511u)) / 16.0;
  vec2 uv = vec2(float(aB & 31u), float((aB >> 5u) & 31u)) / 16.0;
  float layer = float((aB >> 10u) & 255u);
  vWater = layer == uWaterLayer ? 1.0 : 0.0;
  if (vWater > 0.5) {
    // Gentle waves on the surface. The wave repeats every 8 blocks so chunks line up.
    if (fract(p.y) > 0.01) p.y += sin(p.x * 0.7854 + uTime * 1.4) * cos(p.z * 0.7854 + uTime * 1.1) * 0.045;
  }
  vUV = vec3(uv, layer);
  vLight = vec2(float((aB >> 18u) & 63u), float((aB >> 24u) & 63u)) / 60.0;
  vShade = SHADE[int((aA >> 30u) & 3u)] * (0.52 + 0.16 * float((aB >> 30u) & 3u));
  vPos = (uModel * vec4(p, 1.0)).xyz + uOrigin;
  gl_Position = uMVP * vec4(vPos, 1.0);
}`;
  const TERRAIN_FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec3 vUV; in vec2 vLight; in float vShade; in vec3 vPos; in float vWater;
uniform sampler2DArray uTex;
uniform float uAlphaTest, uMin, uSpec, uHurt, uFlash;
uniform vec3 uSkyColor, uFog, uGlow, uSun;
uniform vec2 uFogRange, uLightScale;
out vec4 o;
void main() {
  vec4 t = texture(uTex, vUV);
  if (t.a < uAlphaTest) discard;
  // Sunlight takes the colour of the sky; lamps add a warm glow on top.
  float sky = pow(0.8, 15.0 * (1.0 - vLight.x * uLightScale.x));
  float lamp = max(0.0, pow(0.8, 15.0 * (1.0 - vLight.y * uLightScale.y)) - 0.036);
  vec3 light = min(max(uSkyColor * sky, vec3(uMin)) + vec3(1.0, 0.8, 0.55) * lamp, vec3(1.15));
  vec3 c = t.rgb * light * vShade;
  c = mix(c, vec3(0.85, 0.08, 0.05) * max(0.35, light.r), uHurt * 0.6);   // mobs flash red when hit
  c = mix(c, vec3(1.0), uFlash * 0.6);                                   // and white just before exploding
  float dist = length(vPos), a = t.a;
  vec3 dir = vPos / max(dist, 0.001);
  if (vWater > 0.5) {
    // Water reflects more sky at shallow angles and glints under the sun.
    float fres = pow(1.0 - abs(dir.y), 3.0);
    c = mix(c, uFog * 0.92, fres * 0.6);
    c += vec3(1.0, 0.95, 0.8) * pow(max(dot(reflect(dir, vec3(0.0, 1.0, 0.0)), uSun), 0.0), 180.0) * uSpec;
    a = mix(0.6, 0.93, fres);
  }
  c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, 1.1);
  vec3 fog = uFog + uGlow * pow(max(dot(dir, uSun), 0.0), 8.0);
  o = vec4(mix(c, fog, smoothstep(uFogRange.x, uFogRange.y, dist)), a);
}`;
  const SKY_VS = `#version 300 es
out vec2 vNdc;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vNdc = p;
  gl_Position = vec4(p, 1.0, 1.0);
}`;
  const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat3 uCam;
uniform vec2 uTan;
uniform vec3 uTop, uHorizon, uSun, uGlow;
uniform float uNight;
out vec4 o;
void main() {
  vec3 d = normalize(uCam * vec3(vNdc * uTan, -1.0));
  float h = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uHorizon, uTop, pow(h, 0.45));
  if (d.y < 0.0) c = mix(uHorizon, uHorizon * 0.55, clamp(-d.y * 3.0, 0.0, 1.0));
  float s = dot(d, uSun);
  c += uGlow * pow(max(s, 0.0), 8.0) * (1.0 - 0.7 * h);
  c += vec3(1.0, 0.8, 0.5) * pow(max(s, 0.0), 48.0) * 0.35 * (1.0 - uNight);
  c = mix(c, vec3(1.0, 0.96, 0.82), smoothstep(0.9982, 0.9988, s));
  float m = dot(d, -uSun);
  c = mix(c, vec3(0.84, 0.87, 0.94), smoothstep(0.9990, 0.9993, m));
  if (uNight > 0.0 && d.y > 0.0) {
    vec3 q = floor(d * 160.0);
    float r = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    c += vec3(step(0.9972, r)) * uNight * smoothstep(0.0, 0.2, d.y) * 0.8;
  }
  o = vec4(c, 1.0);
}`;
  const CLOUD_VS = `#version 300 es
precision highp float;
uniform mat4 uMVP;
uniform float uY;
uniform vec2 uCam;
out vec2 vWorld; out vec2 vOff;
void main() {
  vec2 p = (vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0) * 640.0;
  vOff = p;
  vWorld = p + uCam;
  gl_Position = uMVP * vec4(p.x, uY, p.y, 1.0);
}`;
  const CLOUD_FS = `#version 300 es
precision highp float;
in vec2 vWorld; in vec2 vOff;
uniform vec3 uColor;
uniform float uTime;
out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 cell = floor((vWorld + vec2(uTime * 1.5, 0.0)) / 12.0);
  float n = vnoise(cell / 7.0) * 0.65 + vnoise(cell / 2.5) * 0.35;
  float a = step(0.57, n) * (1.0 - smoothstep(260.0, 620.0, length(vOff)));
  if (a < 0.01) discard;
  o = vec4(uColor * (0.9 + 0.1 * smoothstep(0.57, 0.7, n)), a * 0.85);
}`;
  const LINE_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uMVP;
uniform vec3 uOrigin;
void main() { gl_Position = uMVP * vec4(aPos * 1.006 - 0.003 + uOrigin, 1.0); }`;
  const LINE_FS = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(0.0, 0.0, 0.0, 0.7); }`;

  CC.Renderer = class {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('This browser does not support WebGL2, which CloneCraft needs.');
      this.terrain = this.program(TERRAIN_VS, TERRAIN_FS, ['uMVP', 'uModel', 'uHurt', 'uFlash', 'uOrigin', 'uTex', 'uTime', 'uWaterLayer', 'uAlphaTest', 'uMin', 'uSpec',
        'uSkyColor', 'uFog', 'uGlow', 'uSun', 'uFogRange', 'uLightScale']);
      this.sky = this.program(SKY_VS, SKY_FS, ['uCam', 'uTan', 'uTop', 'uHorizon', 'uSun', 'uGlow', 'uNight']);
      this.cloud = this.program(CLOUD_VS, CLOUD_FS, ['uMVP', 'uY', 'uCam', 'uColor', 'uTime']);
      this.line = this.program(LINE_VS, LINE_FS, ['uMVP', 'uOrigin']);
      this.emptyVao = gl.createVertexArray();
      this.ibo = gl.createBuffer();
      this.iboQuads = 0;
      this.visible = [];
      this.drawn = 0;
      this.scale = 1; this.calls = 0; this.quads = 0;            // Options > Video > Render Scale
      this.handMeshes = new Map();
      this.boxes = new Map();
      this.IDENT = new Float32Array(CC.mat4.identity());

      // All block textures live in one texture array: one layer per tile.
      const S = CC.TILE_SIZE;
      this.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, S, S, CC.tileCount, 0, gl.RGBA, gl.UNSIGNED_BYTE, CC.tilePixels());
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      // Crisp pixels up close, smooth and shimmer-free in the distance.
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, 3);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));

      // Wireframe cube for the block the player is pointing at.
      const e = [];
      const corners = [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1], [0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]];
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) e.push(...corners[a], ...corners[b]);
      this.lineVao = gl.createVertexArray();
      gl.bindVertexArray(this.lineVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(e), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      // One cube mesh per break-animation stage.
      this.cracks = [];
      for (let s = 0; s < 5; s++) this.cracks.push(this.cubeMesh(() => CC.TILE['crack' + s], 60, 60));
    }

    // A single unit cube in the terrain vertex format. tex(face) picks each face's tile.
    cubeMesh(tex, sky, lamp) {
      const v = new Uint32Array(6 * 4 * 2);
      let n = 0;
      CC.FACES.forEach((f, fi) => f.c.forEach((c, k) => {
        v[n++] = CC.packA(c[0] * 16, c[1] * 16, c[2] * 16, f.shade);
        v[n++] = CC.packB(k === 1 || k === 2 ? 16 : 0, k < 2 ? 16 : 0, tex(fi), sky, lamp, 3);
      }));
      return this.makeMesh(v, n);
    }

    // The little block shown in the player's hand (cached per block type).
    handMesh(id) {
      let m = this.handMeshes.get(id);
      if (m) return m;
      const lamp = id < 256 ? CC.EMIT[id] * 4 : 0;
      if (CC.isFlat(id)) {                              // items, plants, torches, doors: one flat card, both sides
        const t = CC.flatTile(id), v = new Uint32Array(16);
        const quad = [[0, 0, 0, 16], [16, 0, 16, 16], [16, 16, 16, 0], [0, 16, 0, 0]];
        let n = 0;
        for (const order of [[0, 1, 2, 3], [3, 2, 1, 0]]) for (const k of order) {
          v[n++] = CC.packA(quad[k][0], quad[k][1], 8, 0);
          v[n++] = CC.packB(quad[k][2], quad[k][3], t, 60, lamp, 3);
        }
        m = this.makeMesh(v, n);
      } else {
        m = this.cubeMesh(f => CC.TEXF[id * 6 + f], 60, lamp);
      }
      this.handMeshes.set(id, m);
      return m;
    }

    // A w x h x d box (sizes in 1/16 block). tiles: 6 tile indexes, faces +x -x +y -y +z -z.
    boxMesh(key, w, h, d, tiles) {
      let m = this.boxes.get(key);
      if (m) return m;
      const v = new Uint32Array(6 * 4 * 2);
      let n = 0;
      CC.FACES.forEach((f, fi) => f.c.forEach((c, k) => {
        v[n++] = CC.packA(c[0] * w, c[1] * h, c[2] * d, f.shade);
        v[n++] = CC.packB(k === 1 || k === 2 ? 16 : 0, k < 2 ? 16 : 0, tiles[fi], 60, 60, 3);
      }));
      m = this.makeMesh(v, n);
      this.boxes.set(key, m);
      return m;
    }

    program(vs, fs, uniforms) {
      const gl = this.gl;
      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader error: ' + gl.getShaderInfoLog(s));
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Shader link error: ' + gl.getProgramInfoLog(p));
      const u = {};
      for (const name of uniforms) u[name] = gl.getUniformLocation(p, name);
      return { p, u };
    }

    // Every quad uses the same index pattern, so all meshes share one index buffer.
    ensureIndices(quads) {
      if (quads <= this.iboQuads) return;
      const gl = this.gl;
      const n = Math.max(quads, this.iboQuads * 2, 16384);
      const idx = new Uint32Array(n * 6);
      for (let q = 0; q < n; q++) {
        const v = q * 4, i = q * 6;
        idx[i] = v; idx[i + 1] = v + 1; idx[i + 2] = v + 2; idx[i + 3] = v; idx[i + 4] = v + 2; idx[i + 5] = v + 3;
      }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      this.iboQuads = n;
    }

    makeMesh(buf, n) {
      const gl = this.gl, quads = n / 8;
      this.ensureIndices(quads);
      const vao = gl.createVertexArray(), vbo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, buf.subarray(0, n), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 8, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 8, 4);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      gl.bindVertexArray(null);
      return { vao, vbo, count: quads * 6 };
    }

    upload(chunk, ob, on, tb, tn) {
      this.free(chunk);
      chunk.mesh = { solid: on ? this.makeMesh(ob, on) : null, clear: tn ? this.makeMesh(tb, tn) : null };
    }

    free(chunk) {
      if (!chunk.mesh) return;
      for (const m of [chunk.mesh.solid, chunk.mesh.clear]) {
        if (m) { this.gl.deleteVertexArray(m.vao); this.gl.deleteBuffer(m.vbo); }
      }
      chunk.mesh = null;
    }

    resize() {
      const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2) * this.scale;
      const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    }

    // cam: {x,y,z,yaw,pitch,fov}   env: colours, fog and time (built in game.js)
    // target: {x,y,z} of the highlighted block or null   crack: -1 or stage 0-4
    // hand: null or {id, swing 0-1, bob, light 0-1} for the block held in view
    // scene: list of { mesh, model (camera-relative matrix), light [sky, lamp] 0-1, hurt 0-1 } for mobs and items
    render(world, cam, env, target, crack, hand, scene) {
      const gl = this.gl, M = CC.mat4;
      this.resize();
      const w = this.canvas.width, h = this.canvas.height;
      gl.viewport(0, 0, w, h);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const fovy = cam.fov * Math.PI / 180, tan = Math.tan(fovy / 2);
      const mvp = M.mul(M.perspective(fovy, w / h, 0.08, 1400), M.mul(M.rotX(-cam.pitch), M.rotY(-cam.yaw)));
      const mvp32 = new Float32Array(mvp);

      // --- sky ---
      const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      gl.useProgram(this.sky.p);
      gl.uniformMatrix3fv(this.sky.u.uCam, false, [cy, 0, -sy, sp * sy, cp, sp * cy, cp * sy, -sp, cp * cy]);
      gl.uniform2f(this.sky.u.uTan, tan * w / h, tan);
      gl.uniform3fv(this.sky.u.uTop, env.skyTop);
      gl.uniform3fv(this.sky.u.uHorizon, env.fog);
      gl.uniform3fv(this.sky.u.uSun, env.sun);
      gl.uniform3fv(this.sky.u.uGlow, env.glow);
      gl.uniform1f(this.sky.u.uNight, env.night);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // --- which chunks are on screen? ---
      const vis = this.visible;
      vis.length = 0;
      for (const c of world.chunks.values()) {
        if (!c.mesh) continue;
        const ox = c.cx * 16 - cam.x, oy = -cam.y, oz = c.cz * 16 - cam.z;
        let out = 63;   // one bit per frustum plane; stays set if every corner is outside it
        for (let k = 0; k < 8 && out; k++) {
          const x = ox + (k & 1 ? 16 : 0), y = oy + (k & 2 ? c.maxY + 1 : 0), z = oz + (k & 4 ? 16 : 0);
          const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
          const cY = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
          const cz = mvp[2] * x + mvp[6] * y + mvp[10] * z + mvp[14];
          const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
          out &= (cx < -cw ? 1 : 0) | (cx > cw ? 2 : 0) | (cY < -cw ? 4 : 0) | (cY > cw ? 8 : 0) | (cz < -cw ? 16 : 0) | (cz > cw ? 32 : 0);
        }
        if (out) continue;
        c.ox = ox; c.oz = oz;
        c.dist = (ox + 8) * (ox + 8) + (oz + 8) * (oz + 8);
        vis.push(c);
      }
      vis.sort((a, b) => a.dist - b.dist);
      this.drawn = vis.length;
      this.calls = 2; this.quads = 0;        // counted for the F3 profiler

      // --- solid terrain, near to far. Back faces are skipped (never visible). ---
      const T = this.terrain;
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.useProgram(T.p);
      gl.uniformMatrix4fv(T.u.uMVP, false, mvp32);
      gl.uniformMatrix4fv(T.u.uModel, false, this.IDENT);
      gl.uniform1f(T.u.uHurt, 0);
      gl.uniform1f(T.u.uFlash, 0);
      gl.uniform1i(T.u.uTex, 0);
      gl.uniform1f(T.u.uTime, env.seconds % 3600);
      gl.uniform1f(T.u.uWaterLayer, CC.TILE.water);
      gl.uniform3fv(T.u.uSkyColor, env.skyColor);
      gl.uniform3fv(T.u.uFog, env.fog);
      gl.uniform3fv(T.u.uGlow, env.underwater ? [0, 0, 0] : env.glow);
      gl.uniform3fv(T.u.uSun, env.sun);
      gl.uniform1f(T.u.uSpec, env.spec);
      gl.uniform2f(T.u.uFogRange, env.fogNear, env.fogFar);
      gl.uniform2f(T.u.uLightScale, 1, 1);
      gl.uniform1f(T.u.uAlphaTest, 0.35);
      gl.uniform1f(T.u.uMin, env.minLight);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
      for (const c of vis) {
        if (!c.mesh.solid) continue;
        gl.uniform3f(T.u.uOrigin, c.ox, -cam.y, c.oz);
        gl.bindVertexArray(c.mesh.solid.vao);
        gl.drawElements(gl.TRIANGLES, c.mesh.solid.count, gl.UNSIGNED_INT, 0);
        this.calls++; this.quads += c.mesh.solid.count / 6;
      }

      // --- mobs and dropped items ---
      if (scene && scene.length) {
        gl.uniform3f(T.u.uOrigin, 0, 0, 0);
        for (const e of scene) {
          gl.uniformMatrix4fv(T.u.uModel, false, e.model);
          gl.uniform2f(T.u.uLightScale, e.light[0], e.light[1]);
          gl.uniform1f(T.u.uHurt, e.hurt || 0);
          gl.uniform1f(T.u.uFlash, e.flash || 0);
          gl.bindVertexArray(e.mesh.vao);
          gl.drawElements(gl.TRIANGLES, e.mesh.count, gl.UNSIGNED_INT, 0);
          this.calls++; this.quads += e.mesh.count / 6;
        }
        gl.uniformMatrix4fv(T.u.uModel, false, this.IDENT);
        gl.uniform2f(T.u.uLightScale, 1, 1);
        gl.uniform1f(T.u.uHurt, 0);
        gl.uniform1f(T.u.uFlash, 0);
      }

      // --- clouds ---
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      if (!env.underwater && env.clouds) {
        gl.useProgram(this.cloud.p);
        gl.uniformMatrix4fv(this.cloud.u.uMVP, false, mvp32);
        gl.uniform1f(this.cloud.u.uY, 132.5 - cam.y);
        gl.uniform2f(this.cloud.u.uCam, cam.x % 16384, cam.z % 16384);
        gl.uniform3fv(this.cloud.u.uColor, env.cloud);
        gl.uniform1f(this.cloud.u.uTime, env.seconds);
        gl.bindVertexArray(this.emptyVao);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      // --- water and ice, far to near (both sides drawn so it shows from below) ---
      gl.depthMask(true);
      gl.useProgram(T.p);
      gl.uniform1f(T.u.uAlphaTest, 0.01);
      for (let i = vis.length - 1; i >= 0; i--) {
        const c = vis[i];
        if (!c.mesh.clear) continue;
        gl.uniform3f(T.u.uOrigin, c.ox, -cam.y, c.oz);
        gl.bindVertexArray(c.mesh.clear.vao);
        gl.drawElements(gl.TRIANGLES, c.mesh.clear.count, gl.UNSIGNED_INT, 0);
        this.calls++; this.quads += c.mesh.clear.count / 6;
      }

      // --- highlighted block + break animation ---
      gl.uniform2f(T.u.uFogRange, 1e6, 2e6);
      gl.uniform1f(T.u.uWaterLayer, -1);
      if (target) {
        const tx = target.x - cam.x, ty = target.y - cam.y, tz = target.z - cam.z;
        if (crack >= 0) {
          gl.enable(gl.POLYGON_OFFSET_FILL);
          gl.polygonOffset(-1, -2);
          gl.uniform3f(T.u.uSkyColor, 1, 1, 1);
          gl.uniform3f(T.u.uOrigin, tx, ty, tz);
          gl.bindVertexArray(this.cracks[Math.min(4, crack)].vao);
          gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_INT, 0);
          gl.disable(gl.POLYGON_OFFSET_FILL);
        }
        gl.useProgram(this.line.p);
        gl.uniformMatrix4fv(this.line.u.uMVP, false, mvp32);
        gl.uniform3f(this.line.u.uOrigin, tx, ty, tz);
        gl.bindVertexArray(this.lineVao);
        gl.drawArrays(gl.LINES, 0, 24);
      }

      // --- the block in the player's hand, drawn on top of the world ---
      if (hand) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.disable(gl.BLEND);
        gl.enable(gl.CULL_FACE);
        const s = Math.sin(hand.swing * Math.PI), id = hand.id;
        const flat = !!id && CC.isFlat(id);
        const eat = hand.eat ? Math.min(1, hand.eat * 4) : 0, chew = hand.eat ? Math.abs(Math.sin(hand.eat * 30)) * 0.04 : 0;
        let m = M.perspective(1.05, w / h, 0.05, 10);
        m = M.mul(m, M.translate(0.62 - eat * 0.5, -0.58 + hand.bob - s * 0.12 + eat * 0.25 - chew, -1.25 - s * 0.25 + eat * 0.2));
        let mesh;
        if (!id) {                                   // empty hand: the player's arm
          m = M.mul(M.perspective(1.05, w / h, 0.05, 10), M.translate(0.62, -0.64 + hand.bob - s * 0.1, -0.8 - s * 0.25));
          m = M.mul(m, M.rotY(0.3 + s * 0.35));
          m = M.mul(m, M.rotX(-1.2 + s * 0.45));
          m = M.mul(m, M.translate(-0.125, 0, -0.125));
          const t = CC.TILE.skin;
          mesh = this.boxMesh('arm', 4, 12, 4, [t, t, t, t, t, t]);
        } else if (flat) {
          const tool = id >= 256 && CC.ITEMS[id].tool, draw = hand.draw || 0;
          if (hand.block) m = M.mul(m, M.translate(-0.42 * hand.block, 0.22 * hand.block, 0.3 * hand.block));   // shield raised in front
          if (draw) m = M.mul(m, M.translate(-0.45 * Math.min(1, draw * 3), 0.12, 0.25 * draw + Math.sin(draw * 40) * 0.004 * draw));
          m = M.mul(m, M.rotY(-1.2 - eat * 0.3 + (draw ? 0.9 : 0) + (hand.block || 0) * 1.1));
          m = M.mul(m, M.rotZ(tool ? -0.15 - s * 0.9 : 0.15 - s * 0.6));
          m = M.mul(m, M.scale(tool ? 0.62 : 0.5));
          m = M.mul(m, M.translate(-0.5, -0.25, -0.5));
          mesh = this.handMesh(id);
        } else {
          m = M.mul(m, M.rotY(0.72));
          m = M.mul(m, M.rotX(-0.12 - s * 0.7));
          m = M.mul(m, M.scale(0.42));
          m = M.mul(m, M.translate(-0.5, -0.5, -0.5));
          mesh = this.handMesh(id);
        }
        gl.useProgram(T.p);
        gl.uniformMatrix4fv(T.u.uMVP, false, new Float32Array(m));
        gl.uniform3f(T.u.uOrigin, 0, 0, 0);
        gl.uniform3fv(T.u.uSkyColor, env.skyColor);
        gl.uniform2f(T.u.uLightScale, hand.light, 1);
        gl.uniform1f(T.u.uAlphaTest, 0.35);
        gl.bindVertexArray(mesh.vao);
        gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
    }
  };
})();
