'use strict';
// Shader effects for Options > Video > Shaders. With shaders on, the world is drawn into an
// off-screen HDR image (colours brighter than white are kept), then this file adds bloom
// around bright lights, sun rays, tone mapping, a slight vignette and anti-aliasing.
// It also owns the sun's shadow map, which renderer.js draws into.
(function () {
  const V = '#version 300 es\nprecision highp float;\n';
  const QUAD_VS = `#version 300 es
out vec2 vUV;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  // Average 4x4 pixels and keep only what is brighter than uThresh (0 = keep everything).
  const DOWN_FS = V + `in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThresh;
out vec4 o;
void main() {
  vec3 c = texture(uSrc, vUV + uTexel * vec2(-0.5, -0.5)).rgb + texture(uSrc, vUV + uTexel * vec2(0.5, -0.5)).rgb
         + texture(uSrc, vUV + uTexel * vec2(-0.5, 0.5)).rgb + texture(uSrc, vUV + uTexel * vec2(0.5, 0.5)).rgb;
  c = min(c * 0.25, vec3(30.0));
  float l = max(c.r, max(c.g, c.b));
  o = vec4(c * max(l - uThresh, 0.0) / max(l, 1e-4), 1.0);
}`;

  const BLUR_FS = V + `in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uDir;
out vec4 o;
const float W[5] = float[5](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
void main() {
  vec3 c = texture(uSrc, vUV).rgb * W[0];
  for (int i = 1; i < 5; i++) c += (texture(uSrc, vUV + uDir * float(i)).rgb + texture(uSrc, vUV - uDir * float(i)).rgb) * W[i];
  o = vec4(c, 1.0);
}`;

  // Sun rays: walk from each pixel toward the sun, counting open sky along the way.
  const RAYS_FS = V + `in vec2 vUV;
uniform sampler2D uDepth;
uniform vec2 uSun;
uniform float uAspect;
out vec4 o;
void main() {
  vec2 uv = vUV, d = (uSun - vUV) / 32.0;
  float acc = 0.0, decay = 1.0;
  for (int i = 0; i < 32; i++) {
    uv += d;
    float open = texture(uDepth, uv).r > 0.999999 ? 1.0 : 0.0;
    acc += open * decay * max(0.0, 1.0 - length((uv - uSun) * vec2(uAspect, 1.0)) * 1.8);
    decay *= 0.965;
  }
  o = vec4(acc / 32.0, 0.0, 0.0, 1.0);
}`;

  const COMPOSITE_FS = V + `in vec2 vUV;
uniform sampler2D uScene, uBloomA, uBloomB, uRays;
uniform float uExposure, uBloom, uRayK, uUnder, uTime, uSat;
uniform vec3 uRayCol;
out vec4 o;
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec2 uv = vUV;
  if (uUnder > 0.5) uv += vec2(sin(uv.y * 26.0 + uTime * 2.1), cos(uv.x * 22.0 + uTime * 1.7)) * 0.0022;   // wobble under water
  vec3 c = texture(uScene, uv).rgb;
  c += (texture(uBloomA, uv).rgb * 0.5 + texture(uBloomB, uv).rgb) * uBloom;
  c += uRayCol * texture(uRays, uv).r * uRayK;
  c = aces(c * uExposure);
  c = pow(c, vec3(1.0 / 2.2));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(mix(vec3(l), c, uSat), 0.0, 1.0);
  vec2 q = vUV - 0.5;
  c *= 1.0 - 0.32 * pow(clamp(length(q) * 1.25, 0.0, 1.0), 2.4);    // darker corners
  o = vec4(c, 1.0);
}`;

  // FXAA: smooths jagged edges by blending along them.
  const FXAA_FS = V + `in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
out vec4 o;
void main() {
  const vec3 W = vec3(0.299, 0.587, 0.114);
  vec3 nw = texture(uSrc, vUV + vec2(-1.0, -1.0) * uTexel).rgb, ne = texture(uSrc, vUV + vec2(1.0, -1.0) * uTexel).rgb;
  vec3 sw = texture(uSrc, vUV + vec2(-1.0, 1.0) * uTexel).rgb, se = texture(uSrc, vUV + vec2(1.0, 1.0) * uTexel).rgb;
  vec3 m = texture(uSrc, vUV).rgb;
  float lNW = dot(nw, W), lNE = dot(ne, W), lSW = dot(sw, W), lSE = dot(se, W), lM = dot(m, W);
  float lo = min(lM, min(min(lNW, lNE), min(lSW, lSE))), hi = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (hi - lo < max(0.06, hi * 0.15)) { o = vec4(m, 1.0); return; }   // no edge here
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float reduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * uTexel;
  vec3 a = 0.5 * (texture(uSrc, vUV - dir / 6.0).rgb + texture(uSrc, vUV + dir / 6.0).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture(uSrc, vUV - dir * 0.5).rgb + texture(uSrc, vUV + dir * 0.5).rgb);
  float lb = dot(b, W);
  o = vec4(lb < lo || lb > hi ? a : b, 1.0);
}`;

  CC.FX = class {
    constructor(r) {
      const gl = this.gl = r.gl;
      this.r = r;
      this.hdr = !!gl.getExtension('EXT_color_buffer_float');
      this.down = r.program(QUAD_VS, DOWN_FS);
      this.blur = r.program(QUAD_VS, BLUR_FS);
      this.rays = r.program(QUAD_VS, RAYS_FS);
      this.comp = r.program(QUAD_VS, COMPOSITE_FS);
      this.fxaa = r.program(QUAD_VS, FXAA_FS);
      this.w = this.h = 0;
      this.shadowSize = 0;
      this.shadowTex = null;
      this.ensureShadow(1);
    }

    tex(w, h, kind, filter) {
      const gl = this.gl, t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      if (kind === 'depth') gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      else if (kind === 'hdr' && this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }

    fbo(color, depth) {
      const gl = this.gl, f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      if (color) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
      else { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
      if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) throw new Error('Shader effects are not supported on this graphics card');
      return f;
    }

    // (Re)create the off-screen images when the window size changes.
    ensure(w, h) {
      if (w === this.w && h === this.h) return;
      const gl = this.gl;
      for (const t of this.texs || []) gl.deleteTexture(t);
      for (const f of this.fbos || []) gl.deleteFramebuffer(f);
      this.w = w; this.h = h;
      const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1), qw = Math.max(1, w >> 2), qh = Math.max(1, h >> 2);
      const L = gl.LINEAR, N = gl.NEAREST;
      this.sceneTex = this.tex(w, h, 'hdr', L); this.depthTex = this.tex(w, h, 'depth', N);
      this.copyTex = this.tex(w, h, 'hdr', L); this.copyDepth = this.tex(w, h, 'depth', N);
      this.a = this.tex(hw, hh, 'hdr', L); this.b = this.tex(hw, hh, 'hdr', L);
      this.c = this.tex(qw, qh, 'hdr', L); this.d = this.tex(qw, qh, 'hdr', L);
      this.rayTex = this.tex(qw, qh, 'ldr', L);
      this.ldr = this.tex(w, h, 'ldr', L);
      this.sceneFbo = this.fbo(this.sceneTex, this.depthTex);
      this.copyFbo = this.fbo(this.copyTex, this.copyDepth);
      this.aF = this.fbo(this.a); this.bF = this.fbo(this.b); this.cF = this.fbo(this.c); this.dF = this.fbo(this.d);
      this.rayF = this.fbo(this.rayTex); this.ldrF = this.fbo(this.ldr);
      this.texs = [this.sceneTex, this.depthTex, this.copyTex, this.copyDepth, this.a, this.b, this.c, this.d, this.rayTex, this.ldr];
      this.fbos = [this.sceneFbo, this.copyFbo, this.aF, this.bF, this.cF, this.dF, this.rayF, this.ldrF];
      this.sizes = { half: [hw, hh], quarter: [qw, qh] };
    }

    // The sun's depth map. Sampling it with a "shadow" sampler gives smooth edges for free.
    ensureShadow(size) {
      if (size === this.shadowSize) return;
      const gl = this.gl;
      if (this.shadowTex) { gl.deleteTexture(this.shadowTex); gl.deleteFramebuffer(this.shadowFbo); }
      this.shadowSize = size;
      this.shadowTex = this.tex(size, size, 'depth', gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      this.shadowFbo = this.fbo(null, this.shadowTex);
    }

    // Snapshot of the solid world, so water can show what's beneath it.
    copyScene() {
      const gl = this.gl;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.sceneFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.copyFbo);
      gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    }

    pass(prog, target, size, tex, set) {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, 0, size[0], size[1]);
      gl.useProgram(prog.p);
      tex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
      set(prog.u);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.r.calls++;
    }

    // o: { sunUV: [u, v] or null, rays 0-1, rayCol, underwater, time, bloom, exposure }
    finish(o) {
      const gl = this.gl, w = this.w, h = this.h, H = this.sizes.half, Q = this.sizes.quarter;
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.depthMask(false);
      gl.bindVertexArray(this.r.emptyVao);
      // Bloom: bright parts at half size, blurred; then a wider blur at quarter size.
      this.pass(this.down, this.aF, H, [this.sceneTex], u => { gl.uniform1i(u.uSrc, 0); gl.uniform2f(u.uTexel, 1 / w, 1 / h); gl.uniform1f(u.uThresh, 1.0); });
      this.pass(this.blur, this.bF, H, [this.a], u => { gl.uniform1i(u.uSrc, 0); gl.uniform2f(u.uDir, 1 / H[0], 0); });
      this.pass(this.blur, this.aF, H, [this.b], u => { gl.uniform1i(u.uSrc, 0); gl.uniform2f(u.uDir, 0, 1 / H[1]); });
      this.pass(this.down, this.cF, Q, [this.a], u => { gl.uniform1i(u.uSrc, 0); gl.uniform2f(u.uTexel, 1 / H[0], 1 / H[1]); gl.uniform1f(u.uThresh, 0); });
      this.pass(this.blur, this.dF, Q, [this.c], u => { gl.uniform1i(u.uSrc, 0); gl.uniform2f(u.uDir, 1.5 / Q[0], 0); });
      this.pass(this.blur, this.cF, Q, [this.d], u => { gl.uniform1i(u.uSrc, 0); gl.uniform2f(u.uDir, 0, 1.5 / Q[1]); });
      const rays = o.sunUV && o.rays > 0.01;
      if (rays) this.pass(this.rays, this.rayF, Q, [this.copyDepth], u => { gl.uniform1i(u.uDepth, 0); gl.uniform2f(u.uSun, o.sunUV[0], o.sunUV[1]); gl.uniform1f(u.uAspect, w / h); });
      this.pass(this.comp, o.aa ? this.ldrF : null, [w, h], [this.sceneTex, this.a, this.c, this.rayTex], u => {
        gl.uniform1i(u.uScene, 0); gl.uniform1i(u.uBloomA, 1); gl.uniform1i(u.uBloomB, 2); gl.uniform1i(u.uRays, 3);
        gl.uniform1f(u.uExposure, o.exposure); gl.uniform1f(u.uBloom, o.bloom); gl.uniform1f(u.uRayK, rays ? o.rays : 0);
        gl.uniform3fv(u.uRayCol, o.rayCol); gl.uniform1f(u.uUnder, o.underwater ? 1 : 0); gl.uniform1f(u.uTime, o.time % 3600);
        gl.uniform1f(u.uSat, 0.95);
      });
      if (o.aa) this.pass(this.fxaa, null, [w, h], [this.ldr], u => { gl.uniform1i(u.uSrc, 0); gl.uniform2f(u.uTexel, 1 / w, 1 / h); });
      gl.activeTexture(gl.TEXTURE0);
      gl.depthMask(true);
    }
  };
})();
