'use strict';
// WebGL2 renderer: sky, terrain chunks, clouds, water, and the block highlight.
// Everything is drawn relative to the camera so far-away coordinates stay precise.
(function () {
  const TERRAIN_VS = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in uint aA;
layout(location=1) in uint aB;
uniform mat4 uMVP;
uniform vec3 uOrigin;
out vec3 vUV; out vec2 vLight; out float vShade; out float vDist;
const float SHADE[4] = float[4](1.0, 0.8, 0.65, 0.5);
void main() {
  vec3 p = vec3(float(aA & 511u), float((aA >> 9u) & 4095u), float((aA >> 21u) & 511u)) / 16.0 + uOrigin;
  vUV = vec3(float(aB & 31u) / 16.0, float((aB >> 5u) & 31u) / 16.0, float((aB >> 10u) & 255u));
  vLight = vec2(float((aB >> 18u) & 63u), float((aB >> 24u) & 63u)) / 60.0;
  vShade = SHADE[int((aA >> 30u) & 3u)] * (0.52 + 0.16 * float((aB >> 30u) & 3u));
  vDist = length(p);
  gl_Position = uMVP * vec4(p, 1.0);
}`;
  const TERRAIN_FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec3 vUV; in vec2 vLight; in float vShade; in float vDist;
uniform sampler2DArray uTex;
uniform float uDay, uAlphaTest, uMin;
uniform vec3 uFog;
uniform vec2 uFogRange;
out vec4 o;
void main() {
  vec4 t = texture(uTex, vUV);
  if (t.a < uAlphaTest) discard;
  float sky = vLight.x * uDay, lamp = vLight.y;
  float l = max(sky, lamp);
  float bright = uMin + (1.0 - uMin) * pow(0.8, 15.0 * (1.0 - l));
  vec3 warm = mix(vec3(1.0), vec3(1.0, 0.88, 0.7), clamp(lamp - sky, 0.0, 1.0) * 0.7);
  vec3 c = t.rgb * bright * vShade * warm;
  o = vec4(mix(c, uFog, smoothstep(uFogRange.x, uFogRange.y, vDist)), t.a);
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
uniform vec3 uTop, uHorizon, uSun;
uniform float uNight;
out vec4 o;
void main() {
  vec3 d = normalize(uCam * vec3(vNdc * uTan, -1.0));
  float h = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uHorizon, uTop, pow(h, 0.45));
  if (d.y < 0.0) c = mix(uHorizon, uHorizon * 0.55, clamp(-d.y * 3.0, 0.0, 1.0));
  float s = dot(d, uSun);
  c += vec3(1.0, 0.8, 0.5) * pow(max(s, 0.0), 32.0) * 0.3 * (1.0 - uNight);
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
  o = vec4(uColor, a * 0.85);
}`;
  const LINE_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uMVP;
uniform vec3 uOrigin;
void main() { gl_Position = uMVP * vec4(aPos * 1.006 - 0.003 + uOrigin, 1.0); }`;
  const LINE_FS = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(0.0, 0.0, 0.0, 0.75); }`;

  CC.Renderer = class {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('This browser does not support WebGL2, which CloneCraft needs.');
      this.terrain = this.program(TERRAIN_VS, TERRAIN_FS, ['uMVP', 'uOrigin', 'uTex', 'uDay', 'uAlphaTest', 'uFog', 'uFogRange', 'uMin']);
      this.sky = this.program(SKY_VS, SKY_FS, ['uCam', 'uTan', 'uTop', 'uHorizon', 'uSun', 'uNight']);
      this.cloud = this.program(CLOUD_VS, CLOUD_FS, ['uMVP', 'uY', 'uCam', 'uColor', 'uTime']);
      this.line = this.program(LINE_VS, LINE_FS, ['uMVP', 'uOrigin']);
      this.emptyVao = gl.createVertexArray();
      this.ibo = gl.createBuffer();
      this.iboQuads = 0;
      this.visible = [];
      this.drawn = 0;

      // All block textures live in one texture array: one layer per tile.
      const S = CC.TILE_SIZE;
      this.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, S, S, CC.tileCount, 0, gl.RGBA, gl.UNSIGNED_BYTE, CC.tilePixels());
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, 2);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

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
      for (let s = 0; s < 5; s++) {
        const v = new Uint32Array(6 * 4 * 2);
        let n = 0;
        CC.FACES.forEach(f => f.c.forEach((c, k) => {
          v[n++] = CC.packA(c[0] * 16, c[1] * 16, c[2] * 16, 0);
          v[n++] = CC.packB(k === 1 || k === 2 ? 16 : 0, k < 2 ? 16 : 0, CC.TILE['crack' + s], 60, 60, 3);
        }));
        this.cracks.push(this.makeMesh(v, n));
      }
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
      const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    }

    // cam: {x,y,z,yaw,pitch,fov}   env: colours, fog and time (built in game.js)
    // target: {x,y,z} of the highlighted block or null   crack: -1 or stage 0-4
    render(world, cam, env, target, crack) {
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

      // --- solid terrain, near to far ---
      const T = this.terrain;
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
      gl.useProgram(T.p);
      gl.uniformMatrix4fv(T.u.uMVP, false, mvp32);
      gl.uniform1i(T.u.uTex, 0);
      gl.uniform1f(T.u.uDay, env.day);
      gl.uniform3fv(T.u.uFog, env.fog);
      gl.uniform2f(T.u.uFogRange, env.fogNear, env.fogFar);
      gl.uniform1f(T.u.uAlphaTest, 0.35);
      gl.uniform1f(T.u.uMin, env.minLight);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
      for (const c of vis) {
        if (!c.mesh.solid) continue;
        gl.uniform3f(T.u.uOrigin, c.ox, -cam.y, c.oz);
        gl.bindVertexArray(c.mesh.solid.vao);
        gl.drawElements(gl.TRIANGLES, c.mesh.solid.count, gl.UNSIGNED_INT, 0);
      }

      // --- clouds ---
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

      // --- water and ice, far to near ---
      gl.depthMask(true);
      gl.useProgram(T.p);
      gl.uniform1f(T.u.uAlphaTest, 0.01);
      for (let i = vis.length - 1; i >= 0; i--) {
        const c = vis[i];
        if (!c.mesh.clear) continue;
        gl.uniform3f(T.u.uOrigin, c.ox, -cam.y, c.oz);
        gl.bindVertexArray(c.mesh.clear.vao);
        gl.drawElements(gl.TRIANGLES, c.mesh.clear.count, gl.UNSIGNED_INT, 0);
      }

      // --- highlighted block + break animation ---
      if (target) {
        const tx = target.x - cam.x, ty = target.y - cam.y, tz = target.z - cam.z;
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-1, -2);
        if (crack >= 0) {
          gl.uniform1f(T.u.uDay, 1);
          gl.uniform2f(T.u.uFogRange, 1e6, 2e6);
          gl.uniform3f(T.u.uOrigin, tx, ty, tz);
          gl.bindVertexArray(this.cracks[Math.min(4, crack)].vao);
          gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_INT, 0);
        }
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.useProgram(this.line.p);
        gl.uniformMatrix4fv(this.line.u.uMVP, false, mvp32);
        gl.uniform3f(this.line.u.uOrigin, tx, ty, tz);
        gl.bindVertexArray(this.lineVao);
        gl.drawArrays(gl.LINES, 0, 24);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    }
  };
})();
