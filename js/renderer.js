'use strict';
// WebGL2 renderer: sky, terrain chunks, clouds, water, the block highlight and
// the block held in the player's hand. Everything is drawn relative to the
// camera so far-away coordinates stay precise.
//
// Each shader comes in two versions. The plain one is the classic look. The FX one
// (Options > Video > Shaders) works in real light units: sun shadows, light that
// depends on which way a face points, swaying plants, clear water that bends what's
// under it, and an HDR image that fx.js finishes with bloom, sun rays and tone mapping.
(function () {
  const HEAD = fx => '#version 300 es\n' + (fx ? '#define FX\n' : '');
  const TERRAIN_VS = `
precision highp float; precision highp int; precision highp sampler2D;
layout(location=0) in uint aA;
layout(location=1) in uint aB;
uniform mat4 uMVP, uModel;
uniform vec3 uOrigin;
uniform float uTime, uWaterLayer;
out vec3 vUV; out vec2 vLight; out float vShade; out vec3 vPos; out float vWater;
const float SHADE[4] = float[4](1.0, 0.8, 0.65, 0.5);
#ifdef FX
uniform sampler2D uMat;        // per texture layer: r = sways (0.5 leaves, 1 plants), g = glows
uniform vec3 uCamMod;          // camera position (wrapped), so swaying follows world position
uniform float uWave;
out float vAO; out vec2 vMat;
#endif
void main() {
  vec3 p = vec3(float(aA & 511u), float((aA >> 9u) & 4095u), float((aA >> 21u) & 511u)) / 16.0;
  vec2 uv = vec2(float(aB & 31u), float((aB >> 5u) & 31u)) / 16.0;
  float layer = float((aB >> 10u) & 1023u);
  vWater = layer == uWaterLayer ? 1.0 : 0.0;
  if (vWater > 0.5) {
    // Gentle waves on the surface. The wave repeats every 8 blocks so chunks line up.
    if (fract(p.y) > 0.01) p.y += sin(p.x * 0.7854 + uTime * 1.4) * cos(p.z * 0.7854 + uTime * 1.1) * 0.045;
  }
  vUV = vec3(uv, layer);
  vLight = vec2(float((aB >> 20u) & 31u), float((aB >> 25u) & 31u)) / 30.0;
  float ao = 0.52 + 0.16 * float((aB >> 30u) & 3u);
  vShade = SHADE[int((aA >> 30u) & 3u)] * ao;
  vPos = (uModel * vec4(p, 1.0)).xyz + uOrigin;
#ifdef FX
  vAO = ao;
  vMat = texelFetch(uMat, ivec2(int(layer), 0), 0).rg;
  if (uWave > 0.5 && vMat.x > 0.1) {
    // Leaves rustle as a whole; plants bend at the top and stay planted at the bottom.
    vec3 w = vPos + uCamMod;
    float k = vMat.x > 0.75 ? (uv.y < 0.01 ? 1.0 : 0.0) : 0.4;
    vPos.x += (sin(uTime * 1.9 + w.x * 0.8 + w.z * 0.5) * 0.6 + sin(uTime * 3.7 + w.z * 1.7) * 0.4) * 0.075 * k;
    vPos.z += (cos(uTime * 1.5 + w.z * 0.9 + w.x * 0.4) * 0.6 + cos(uTime * 3.1 + w.x * 1.3) * 0.4) * 0.06 * k;
    if (vMat.x < 0.75) vPos.y += sin(uTime * 2.3 + w.x * 1.1 + w.z * 1.3) * 0.025;
  }
#endif
  gl_Position = uMVP * vec4(vPos, 1.0);
}`;
  const TERRAIN_FS = `
precision highp float; precision highp sampler2DArray; precision highp sampler2D; precision highp sampler2DShadow;
in vec3 vUV; in vec2 vLight; in float vShade; in vec3 vPos; in float vWater;
uniform sampler2DArray uTex;
uniform float uAlphaTest, uMin, uSpec, uHurt, uFlash;
uniform vec3 uSkyColor, uFog, uGlow, uSun;
uniform vec2 uFogRange, uLightScale;
out vec4 o;
#ifdef FX
in float vAO; in vec2 vMat;
uniform sampler2DShadow uShadow;
uniform sampler2D uDepthCopy, uSceneCopy;
uniform mat4 uShadowMat;
uniform vec3 uLightDir, uLightCol, uSkyTop, uCamMod;
uniform float uShadowOn, uShadowTexel, uTaps, uTime, uFlatLight, uUnder;
uniform vec2 uScreen;
const vec2 DISK[8] = vec2[8](vec2(-0.613, 0.617), vec2(0.170, -0.040), vec2(-0.299, -0.792), vec2(0.645, 0.493),
                             vec2(-0.651, -0.165), vec2(0.421, -0.715), vec2(-0.095, 0.913), vec2(0.906, -0.120));
float lin(float d) { return 224.0 / (1400.08 - (d * 2.0 - 1.0) * 1399.92); }   // depth buffer -> distance (near 0.08, far 1400)
float shadowAt(vec3 n, float ndl) {
  vec4 l = uShadowMat * vec4(vPos + n * (0.02 + 0.06 * (1.0 - ndl)), 1.0);
  vec2 e = abs(l.xy - 0.5) * 2.0;
  float edge = smoothstep(0.75, 1.0, max(e.x, e.y));
  if (edge >= 1.0 || l.z >= 1.0) return 1.0;
  float s = 0.0;
  for (int i = 0; i < 8; i++) {
    if (float(i) >= uTaps) break;
    s += texture(uShadow, vec3(l.xy + DISK[i] * uShadowTexel * 1.6, l.z - 0.0004));
  }
  return mix(s / uTaps, 1.0, edge);
}
vec3 waterNormal(vec2 p) {
  // A few travelling waves, added up; their slopes give the surface normal.
  vec2 g = vec2(0.0);
  const vec2 D1 = vec2(0.8, 0.6), D2 = vec2(-0.5, 0.86), D3 = vec2(0.96, -0.28), D4 = vec2(-0.2, -0.98);
  g += D1 * cos(dot(D1, p) * 1.3 + uTime * 1.6) * 0.06;
  g += D2 * cos(dot(D2, p) * 2.1 + uTime * 2.2) * 0.045;
  g += D3 * cos(dot(D3, p) * 3.7 + uTime * 2.9) * 0.03;
  g += D4 * cos(dot(D4, p) * 6.1 + uTime * 3.8) * 0.018;
  return normalize(vec3(-g.x, 1.0, -g.y));
}
#endif
void main() {
  vec4 t = texture(uTex, vUV);
  if (t.a < uAlphaTest) discard;
  // Sunlight takes the colour of the sky; lamps add a warm glow on top.
  float sky = pow(0.8, 15.0 * (1.0 - vLight.x * uLightScale.x));
  float lamp = max(0.0, pow(0.8, 15.0 * (1.0 - vLight.y * uLightScale.y)) - 0.036);
  float dist = length(vPos), a = t.a;
  vec3 dir = vPos / max(dist, 0.001);
#ifdef FX
  vec3 alb = pow(t.rgb, vec3(2.2));
  vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
  bool leafy = vMat.x > 0.1;
  float faceShade = vShade / vAO;
  // Direct light (sun by day, moon by night) only reaches places open to the sky, and only faces turned toward it.
  float ndl = uFlatLight > 0.5 ? faceShade * 0.4 : leafy ? 0.5 : max(dot(n, uLightDir), 0.0);
  float open = smoothstep(0.6, 0.95, vLight.x * uLightScale.x);
  float sh = 1.0;
  if (uShadowOn > 0.5 && ndl * open > 0.0) sh = shadowAt(n, ndl);
  float ao = pow(vAO, 1.5);
  vec3 amb = uSkyColor * sky * (uFlatLight > 0.5 ? faceShade : 0.72 + 0.28 * n.y) * 0.45;
  vec3 direct = uLightCol * ndl * sh * open;
  vec3 torch = vec3(1.0, 0.62, 0.32) * pow(lamp, 1.5) * 1.5;
  vec3 light = max(amb * ao + direct * mix(1.0, ao, 0.35) + torch * ao, vec3(uMin) * ao);
  float bright = max(t.r, max(t.g, t.b));
  vec3 c = alb * light + alb * vMat.y * smoothstep(0.45, 0.85, bright) * 3.0;   // glowing blocks shine past white (bloom)
  c = mix(c, vec3(0.7, 0.01, 0.0) * max(0.15, light.r), uHurt * 0.6);
  c = mix(c, vec3(1.0), uFlash * 0.6);
  if (vWater > 0.5 && uUnder < 0.5 && n.y > 0.5) {               // the surface: clear, rippled, reflective
    vec3 N = waterNormal(vPos.xz + uCamMod.xz);
    float cosv = clamp(dot(-dir, N), 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
    vec3 R = reflect(dir, N);
    vec3 refl = mix(uFog, uSkyTop, pow(clamp(R.y, 0.0, 1.0), 0.45)) * (0.25 + 0.75 * sky);
    refl += uLightCol * pow(max(dot(R, uLightDir), 0.0), 500.0) * 14.0 * sh * open * uSpec;
    // What's under the water, bent by the ripples and fading to deep blue-green with depth.
    vec2 suv = gl_FragCoord.xy / uScreen, here = vec2(lin(gl_FragCoord.z));
    vec2 duv = suv + N.xz * 0.05 / (1.0 + dist * 0.08);
    float under = lin(texture(uDepthCopy, duv).r);
    if (under < here.x) { duv = suv; under = lin(texture(uDepthCopy, suv).r); }
    float thick = min(max(under - here.x, 0.0), 24.0);
    vec3 absorb = exp(-thick * vec3(0.3, 0.075, 0.05));
    vec3 deep = mix(alb, vec3(0.02, 0.09, 0.12), 0.75) * (amb + direct * 0.4 + torch) * 0.6;
    vec3 refr = texture(uSceneCopy, duv).rgb * absorb + deep * (1.0 - absorb);
    c = mix(refr, refl, F);
    a = 1.0;
  } else if (vWater > 0.5) {                                          // the sides of water, and water seen from below
    c = mix(c, uFog, 0.15);
    a = 0.7;
  }
  vec3 fog = uFog + uGlow * pow(max(dot(dir, uSun), 0.0), 8.0);
  o = vec4(mix(c, fog, smoothstep(uFogRange.x, uFogRange.y, dist)), a);
#else
  vec3 light = min(max(uSkyColor * sky, vec3(uMin)) + vec3(1.0, 0.8, 0.55) * lamp, vec3(1.15));
  vec3 c = t.rgb * light * vShade;
  c = mix(c, vec3(0.85, 0.08, 0.05) * max(0.35, light.r), uHurt * 0.6);   // mobs flash red when hit
  c = mix(c, vec3(1.0), uFlash * 0.6);                                   // and white just before exploding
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
#endif
}`;
  // The sun's view of the world, for shadows: depth only, cut-out pixels (leaves) let light through.
  const SHADOW_FS = `
precision highp float; precision highp sampler2DArray;
in vec3 vUV;
uniform sampler2DArray uTex;
out vec4 o;
void main() { if (texture(uTex, vUV).a < 0.35) discard; o = vec4(1.0); }`;
  const SKY_VS = `
out vec2 vNdc;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vNdc = p;
  gl_Position = vec4(p, 1.0, 1.0);
}`;
  const SKY_FS = `
precision highp float;
in vec2 vNdc;
uniform mat3 uCam;
uniform vec2 uTan;
uniform vec3 uTop, uHorizon, uSun, uGlow;
uniform float uNight, uSkyOn;
out vec4 o;
#ifdef FX
#define OUT(c) o = vec4(pow(c, vec3(2.2)), 1.0)
#else
#define OUT(c) o = vec4(c, 1.0)
#endif
void main() {
  vec3 d = normalize(uCam * vec3(vNdc * uTan, -1.0));
  if (uSkyOn > 1.5) {                                   // the End: a dark violet void, scattered with faint stars all round
    vec3 c = mix(uHorizon, uTop, clamp(abs(d.y) * 1.4, 0.0, 1.0));
    float n = fract(sin(dot(floor(d * 14.0), vec3(3.1, 7.7, 5.3))) * 9137.1);
    c += vec3(0.012, 0.005, 0.018) * n;
    vec3 q = floor(d * 170.0);
    float r = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    c += vec3(0.75, 0.62, 0.95) * step(0.9965, r) * (0.3 + 0.7 * fract(r * 91.0));
    OUT(c); return;
  }
  if (uSkyOn < 0.5) { OUT(mix(uHorizon, uTop, clamp(d.y * 0.5 + 0.5, 0.0, 1.0))); return; }   // the Nether: no sun, moon or stars
  float h = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uHorizon, uTop, pow(h, 0.45));
  if (d.y < 0.0) c = mix(uHorizon, uHorizon * 0.55, clamp(-d.y * 3.0, 0.0, 1.0));
  float s = dot(d, uSun);
  c += uGlow * pow(max(s, 0.0), 8.0) * (1.0 - 0.7 * h);
  c += vec3(1.0, 0.8, 0.5) * pow(max(s, 0.0), 48.0) * 0.35 * (1.0 - uNight);
  float m = dot(d, -uSun);
#ifdef FX
  // In HDR the sun and moon can be far brighter than the sky, which makes them bloom.
  vec3 hdr = pow(c, vec3(2.2));
  if (uNight > 0.0 && d.y > 0.0) {
    vec3 q = floor(d * 220.0);
    float r = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    hdr += vec3(0.8, 0.85, 1.0) * step(0.9978, r) * uNight * smoothstep(0.0, 0.25, d.y) * (0.5 + 0.5 * fract(r * 91.0));
  }
  hdr += vec3(1.0, 0.85, 0.6) * pow(max(s, 0.0), 900.0) * 3.0 * (1.0 - uNight);
  hdr = mix(hdr, vec3(14.0, 12.5, 10.0), smoothstep(0.9983, 0.9988, s));
  hdr = mix(hdr, vec3(1.6, 1.7, 1.9), smoothstep(0.9990, 0.9993, m));
  o = vec4(hdr, 1.0);
#else
  c = mix(c, vec3(1.0, 0.96, 0.82), smoothstep(0.9982, 0.9988, s));
  c = mix(c, vec3(0.84, 0.87, 0.94), smoothstep(0.9990, 0.9993, m));
  if (uNight > 0.0 && d.y > 0.0) {
    vec3 q = floor(d * 160.0);
    float r = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    c += vec3(step(0.9972, r)) * uNight * smoothstep(0.0, 0.2, d.y) * 0.8;
  }
  o = vec4(c, 1.0);
#endif
}`;
  const CLOUD_VS = `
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
  const CLOUD_FS = `
precision highp float;
in vec2 vWorld; in vec2 vOff;
uniform vec3 uColor, uSun, uGlow;
uniform float uTime, uY;
out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
#ifdef FX
  // Soft, layered clouds: darker where they're thick, lit up on the side facing the sun.
  vec2 q = (vWorld + vec2(uTime * 2.0, 0.0)) / 150.0;
  float n = 0.0, amp = 0.5;
  for (int i = 0; i < 5; i++) { n += vnoise(q) * amp; q = q * 2.07 + vec2(13.1, 7.7); amp *= 0.5; }
  float a = smoothstep(0.46, 0.68, n) * (1.0 - smoothstep(280.0, 630.0, length(vOff)));
  if (a < 0.01) discard;
  vec3 v = normalize(vec3(vOff.x, uY, vOff.y));
  float thick = smoothstep(0.5, 0.85, n);
  vec3 c = pow(uColor, vec3(2.2)) * mix(1.15, 0.6, thick);
  c += pow(uGlow, vec3(2.2)) * pow(max(dot(v, uSun), 0.0), 5.0) * 2.5 * (1.0 - thick * 0.6);
  o = vec4(c, a * 0.92);
#else
  vec2 cell = floor((vWorld + vec2(uTime * 1.5, 0.0)) / 12.0);
  float n = vnoise(cell / 7.0) * 0.65 + vnoise(cell / 2.5) * 0.35;
  float a = step(0.57, n) * (1.0 - smoothstep(260.0, 620.0, length(vOff)));
  if (a < 0.01) discard;
  o = vec4(uColor * (0.9 + 0.1 * smoothstep(0.57, 0.7, n)), a * 0.85);
#endif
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

  // Tiles that light up (bloom) and tiles that sway in the wind, for the FX shaders.
  const GLOW_TILES = { lamp: 255, torch: 255, glowstone: 200, fire: 255, portal: 40, lava: 230, furnace_front_lit: 255, fireball: 255, spark: 255, cinder_core: 200 };
  const lin3 = (c, k) => [Math.pow(c[0], 2.2) * (k || 1), Math.pow(c[1], 2.2) * (k || 1), Math.pow(c[2], 2.2) * (k || 1)];

  CC.Renderer = class {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('This browser does not support WebGL2, which CloneCraft needs.');
      this.terrain = this.program(HEAD(0) + TERRAIN_VS, HEAD(0) + TERRAIN_FS);
      this.sky = this.program(HEAD(0) + SKY_VS, HEAD(0) + SKY_FS);
      this.cloud = this.program(HEAD(0) + CLOUD_VS, HEAD(0) + CLOUD_FS);
      this.line = this.program(LINE_VS, LINE_FS);
      this.emptyVao = gl.createVertexArray();
      this.ibo = gl.createBuffer();
      this.iboQuads = 0;
      this.visible = [];
      this.drawn = 0;
      this.scale = 1; this.calls = 0; this.quads = 0;            // Options > Video > Render Scale
      this.fxMode = 'off';                                        // Options > Video > Shaders: off | fancy | ultra
      this.fx = null;
      this.handMeshes = new Map();
      this.boxes = new Map();
      this.IDENT = new Float32Array(CC.mat4.identity());
      this.shadowMat = new Float32Array(16);
      this.shadowBase = new Float32Array(16);
      this.shadowCam = null; this.frameNo = 0; this.shadowFrame = 0;
      this.mvp32 = new Float32Array(16); this.hand32 = new Float32Array(16);
      this.lightMat = new Float32Array(16);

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

      // Material table for the FX shaders: one pixel per texture layer.
      const mat = new Uint8Array(CC.tileCount * 4);
      for (let id = 1; id < 256; id++) {
        if (!CC.blockNames[id]) continue;
        const sway = CC.LEAF[id] ? 128 : CC.SHAPE[id] === 1 && id !== CC.B.FIRE ? 255 : 0;
        if (sway) for (let f = 0; f < 6; f++) mat[CC.TEXF[id * 6 + f] * 4] = sway;
      }
      for (const name in GLOW_TILES) if (CC.TILE[name] !== undefined) mat[CC.TILE[name] * 4 + 1] = GLOW_TILES[name];
      this.matTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.matTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, CC.tileCount, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, mat);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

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
      } else if (CC.MODEL[id]) {                        // stairs, slabs, fences...: their real shape
        m = this.modelMesh(CC.iconBoxes(id), f => CC.TEXF[id * 6 + f], lamp);
      } else {
        m = this.cubeMesh(f => CC.TEXF[id * 6 + f], 60, lamp);
      }
      this.handMeshes.set(id, m);
      return m;
    }

    // Several boxes (in 1/16 block, inside a unit cell) as one mesh, textured like the world draws them.
    modelMesh(boxes, tex, lamp) {
      const v = new Uint32Array(boxes.length * 48);
      let n = 0;
      for (const b of boxes) CC.FACES.forEach((f, fi) => f.c.forEach(c => {
        const px = c[0] ? b[3] : b[0], py = c[1] ? b[4] : b[1], pz = c[2] ? b[5] : b[2];
        const u = fi < 2 ? pz : px, vv = fi === 2 || fi === 3 ? pz : 16 - py;
        v[n++] = CC.packA(px, py, pz, f.shade);
        v[n++] = CC.packB(u, vv, tex(fi), 60, lamp, 3);
      }));
      return this.makeMesh(v, n);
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

    // Options > Video > Shaders. The FX shaders are only compiled the first time they're needed.
    setFx(mode) {
      if (mode !== 'off' && !this.fx) {
        try {
          this.fx = new CC.FX(this);
          this.terrainFX = this.program(HEAD(1) + TERRAIN_VS, HEAD(1) + TERRAIN_FS);
          this.shadowProg = this.program(HEAD(1) + TERRAIN_VS, HEAD(1) + SHADOW_FS);
          this.skyFX = this.program(HEAD(1) + SKY_VS, HEAD(1) + SKY_FS);
          this.cloudFX = this.program(HEAD(1) + CLOUD_VS, HEAD(1) + CLOUD_FS);
        } catch (e) {
          console.warn('Shaders unavailable:', e);
          this.fx = null; mode = 'off';
        }
      }
      this.fxMode = mode;
      return mode;
    }

    program(vs, fs) {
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
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
        u[name] = gl.getUniformLocation(p, name);
      }
      // Uniforms the compiler optimised away come back as null, which WebGL quietly ignores.
      return { p, u: new Proxy(u, { get: (o, k) => k in o ? o[k] : null }) };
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

    // True if a box (camera-relative corner, size) lies entirely outside what matrix m can see.
    outside(m, ox, oy, oz, sx, sy, sz) {
      let out = 63;   // one bit per clip plane; stays set if every corner is outside it
      for (let k = 0; k < 8 && out; k++) {
        const x = ox + (k & 1 ? sx : 0), y = oy + (k & 2 ? sy : 0), z = oz + (k & 4 ? sz : 0);
        const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
        const cY = m[1] * x + m[5] * y + m[9] * z + m[13];
        const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
        const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
        out &= (cx < -cw ? 1 : 0) | (cx > cw ? 2 : 0) | (cY < -cw ? 4 : 0) | (cY > cw ? 8 : 0) | (cz < -cw ? 16 : 0) | (cz > cw ? 32 : 0);
      }
      return out !== 0;
    }

    // The sun by day and the moon by night: which way their light travels, its colour,
    // and the matrices that map the world onto the shadow map (centred on the camera).
    lightFor(env, cam, ultra) {
      const s = env.sun, len = Math.hypot(s[0], s[1], s[2]) || 1, el = s[1] / 0.94, k = el < 0 ? -1 : 1;
      const L = [s[0] * k / len, s[1] * k / len, s[2] * k / len];
      const fade = CC.smooth(0, 0.15, Math.abs(el));
      const col = env.noSky ? [0, 0, 0] : el < 0 ? [0.045 * fade, 0.06 * fade, 0.1 * fade] : lin3(env.skyColor, 0.9 * fade);
      return { L, col, size: ultra ? 2048 : 1024, R: ultra ? 80 : 44, on: !env.noSky && fade > 0.01 };
    }

    // The matrices that map the world onto the shadow map, centred on the camera.
    shadowMatrices(light, cam) {
      const L = light.L, R = light.R, size = light.size, D = R * 1.5 + 140, texel = 2 * R / size;
      // Shadow-map axes: r and u across the map, L toward the light.
      const rl = Math.hypot(L[0], L[1]), r = [-L[1] / rl, L[0] / rl, 0];
      const u = [L[1] * r[2] - L[2] * r[1], L[2] * r[0] - L[0] * r[2], L[0] * r[1] - L[1] * r[0]];
      // Keep the map's pixel grid fixed to the world so shadow edges don't crawl as you walk.
      const ox = cam.x * r[0] + cam.y * r[1] + cam.z * r[2], oy = cam.x * u[0] + cam.y * u[1] + cam.z * u[2];
      const sx = ox - Math.floor(ox / texel) * texel, sy = oy - Math.floor(oy / texel) * texel;
      const m = this.lightMat, b = this.shadowBase;
      const rows = [[r[0] / R, r[1] / R, r[2] / R, sx / R], [u[0] / R, u[1] / R, u[2] / R, sy / R], [-L[0] / D, -L[1] / D, -L[2] / D, 0], [0, 0, 0, 1]];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        m[j * 4 + i] = rows[i][j];
        b[j * 4 + i] = i < 3 ? rows[i][j] * 0.5 + rows[3][j] * 0.5 : rows[i][j];
      }
      this.shadowCam = { x: cam.x, y: cam.y, z: cam.z, L: L.slice() };
    }

    shadowPass(world, cam, scene, light) {
      const gl = this.gl, fx = this.fx, P = this.shadowProg, m = this.lightMat, size = light.size;
      fx.ensureShadow(size);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fx.shadowFbo);
      gl.viewport(0, 0, size, size);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
      gl.useProgram(P.p);
      gl.uniformMatrix4fv(P.u.uMVP, false, m);
      gl.uniformMatrix4fv(P.u.uModel, false, this.IDENT);
      gl.uniform1f(P.u.uTime, this.time);
      gl.uniform1f(P.u.uWaterLayer, -1);
      gl.uniform1i(P.u.uTex, 0); gl.uniform1i(P.u.uMat, 1);
      gl.uniform3f(P.u.uCamMod, cam.x % 4096, cam.y, cam.z % 4096);
      gl.uniform1f(P.u.uWave, 1);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.matTex);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
      for (const c of world.chunks.values()) {
        if (!c.mesh || !c.mesh.solid) continue;
        const ox = c.cx * 16 - cam.x, oz = c.cz * 16 - cam.z;
        if (this.outside(m, ox, -cam.y, oz, 16, c.maxY + 1, 16)) continue;
        gl.uniform3f(P.u.uOrigin, ox, -cam.y, oz);
        gl.bindVertexArray(c.mesh.solid.vao);
        gl.drawElements(gl.TRIANGLES, c.mesh.solid.count, gl.UNSIGNED_INT, 0);
        this.calls++; this.quads += c.mesh.solid.count / 6;
      }
      if (scene && scene.length) {                     // mobs and items cast shadows too
        gl.uniform1f(P.u.uWave, 0);
        gl.uniform3f(P.u.uOrigin, 0, 0, 0);
        for (const e of scene) {
          gl.uniformMatrix4fv(P.u.uModel, false, e.model);
          gl.bindVertexArray(e.mesh.vao);
          gl.drawElements(gl.TRIANGLES, e.mesh.count, gl.UNSIGNED_INT, 0);
          this.calls++;
        }
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    // cam: {x,y,z,yaw,pitch,fov}   env: colours, fog and time (built in game.js)
    // target: {x,y,z} of the highlighted block or null   crack: -1 or stage 0-4
    // hand: null or {id, swing 0-1, bob, light 0-1} for the block held in view
    // scene: list of { mesh, model (camera-relative matrix), light [sky, lamp] 0-1, hurt 0-1 } for mobs and items
    render(world, cam, env, target, crack, hand, scene) {
      const gl = this.gl, M = CC.mat4;
      this.resize();
      const w = this.canvas.width, h = this.canvas.height;
      const fx = this.fxMode !== 'off' ? this.fx : null, ultra = this.fxMode === 'ultra';
      const fovy = cam.fov * Math.PI / 180, tan = Math.tan(fovy / 2);
      const mvp = M.mul(M.perspective(fovy, w / h, 0.08, 1400), M.mul(M.rotX(-cam.pitch), M.rotY(-cam.yaw)));
      const mvp32 = this.mvp32;
      mvp32.set(mvp);
      this.time = env.seconds % 3600;
      this.calls = 2; this.quads = 0;        // counted for the F3 profiler

      let light = null;
      if (fx) {
        fx.ensure(w, h);
        light = this.lightFor(env, cam, ultra);
        if (light.on) {
          // The shadow map is only redrawn every few frames (or when you move or the sun shifts);
          // in between, the last one is reused, shifted to where the camera is now.
          const c0 = this.shadowCam, every = ultra ? 2 : 3;
          this.frameNo++;
          if (!c0 || this.shadowWorld !== world || this.frameNo - this.shadowFrame >= every ||
              Math.abs(cam.x - c0.x) + Math.abs(cam.y - c0.y) + Math.abs(cam.z - c0.z) > 2 ||
              Math.abs(light.L[0] - c0.L[0]) + Math.abs(light.L[1] - c0.L[1]) > 0.003) {
            this.shadowMatrices(light, cam);
            this.shadowPass(world, cam, scene, light);
            this.shadowFrame = this.frameNo; this.shadowWorld = world;
          }
          const b = this.shadowBase, m = this.shadowMat, c = this.shadowCam, dx = cam.x - c.x, dy = cam.y - c.y, dz = cam.z - c.z;
          m.set(b);
          for (let i = 0; i < 3; i++) m[12 + i] = b[12 + i] + b[i] * dx + b[4 + i] * dy + b[8 + i] * dz;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, fx.sceneFbo);
      }
      gl.viewport(0, 0, w, h);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);

      // --- sky ---
      const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      const SK = fx ? this.skyFX : this.sky;
      gl.useProgram(SK.p);
      gl.uniformMatrix3fv(SK.u.uCam, false, [cy, 0, -sy, sp * sy, cp, sp * cy, cp * sy, -sp, cp * cy]);
      gl.uniform2f(SK.u.uTan, tan * w / h, tan);
      gl.uniform3fv(SK.u.uTop, env.skyTop);
      gl.uniform3fv(SK.u.uHorizon, env.fog);
      gl.uniform3fv(SK.u.uSun, env.sun);
      gl.uniform3fv(SK.u.uGlow, env.glow);
      gl.uniform1f(SK.u.uNight, env.night);
      gl.uniform1f(SK.u.uSkyOn, env.endSky ? 2 : env.noSky ? 0 : 1);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // --- which chunks are on screen? ---
      const vis = this.visible;
      vis.length = 0;
      for (const c of world.chunks.values()) {
        if (!c.mesh) continue;
        const ox = c.cx * 16 - cam.x, oy = -cam.y, oz = c.cz * 16 - cam.z;
        if (this.outside(mvp, ox, oy, oz, 16, c.maxY + 1, 16)) continue;
        c.ox = ox; c.oz = oz;
        c.dist = (ox + 8) * (ox + 8) + (oz + 8) * (oz + 8);
        vis.push(c);
      }
      vis.sort((a, b) => a.dist - b.dist);
      this.drawn = vis.length;

      // --- solid terrain, near to far. Back faces are skipped (never visible). ---
      const T = fx ? this.terrainFX : this.terrain;
      const skyC = fx ? lin3(env.skyColor) : env.skyColor, fogC = fx ? lin3(env.fog) : env.fog;
      const glowC = env.underwater ? [0, 0, 0] : fx ? lin3(env.glow) : env.glow;
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.useProgram(T.p);
      gl.uniformMatrix4fv(T.u.uMVP, false, mvp32);
      gl.uniformMatrix4fv(T.u.uModel, false, this.IDENT);
      gl.uniform1f(T.u.uHurt, 0);
      gl.uniform1f(T.u.uFlash, 0);
      gl.uniform1i(T.u.uTex, 0);
      gl.uniform1f(T.u.uTime, this.time);
      gl.uniform1f(T.u.uWaterLayer, CC.TILE.water);
      gl.uniform3fv(T.u.uSkyColor, skyC);
      gl.uniform3fv(T.u.uFog, fogC);
      gl.uniform3fv(T.u.uGlow, glowC);
      gl.uniform3fv(T.u.uSun, env.sun);
      gl.uniform1f(T.u.uSpec, env.spec);
      gl.uniform2f(T.u.uFogRange, env.fogNear, env.fogFar);
      gl.uniform2f(T.u.uLightScale, 1, 1);
      gl.uniform1f(T.u.uAlphaTest, 0.35);
      gl.uniform1f(T.u.uMin, fx ? Math.pow(env.minLight, 1.9) * 1.6 : env.minLight);
      if (fx) {
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.matTex);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, fx.shadowTex);
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, fx.copyDepth);
        gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, fx.copyTex);
        gl.uniform1i(T.u.uMat, 1); gl.uniform1i(T.u.uShadow, 2); gl.uniform1i(T.u.uDepthCopy, 3); gl.uniform1i(T.u.uSceneCopy, 4);
        gl.uniformMatrix4fv(T.u.uShadowMat, false, this.shadowMat);
        gl.uniform3fv(T.u.uLightDir, light.L);
        gl.uniform3fv(T.u.uLightCol, light.col);
        gl.uniform3fv(T.u.uSkyTop, lin3(env.skyTop));
        gl.uniform3f(T.u.uCamMod, cam.x % 4096, cam.y, cam.z % 4096);
        gl.uniform1f(T.u.uShadowOn, light.on ? 1 : 0);
        gl.uniform1f(T.u.uShadowTexel, 1 / light.size);
        gl.uniform1f(T.u.uTaps, ultra ? 8 : 4);
        gl.uniform1f(T.u.uFlatLight, 0);
        gl.uniform1f(T.u.uUnder, env.underwater ? 1 : 0);
        gl.uniform2f(T.u.uScreen, w, h);
        gl.uniform1f(T.u.uWave, 1);
      }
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
      if (fx) gl.uniform1f(T.u.uWave, 0);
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
      if (fx) fx.copyScene();                // water needs to see what's behind it

      // --- clouds ---
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      if (!env.underwater && env.clouds) {
        const CL = fx ? this.cloudFX : this.cloud;
        gl.useProgram(CL.p);
        gl.uniformMatrix4fv(CL.u.uMVP, false, mvp32);
        gl.uniform1f(CL.u.uY, 132.5 - cam.y);
        gl.uniform2f(CL.u.uCam, cam.x % 16384, cam.z % 16384);
        gl.uniform3fv(CL.u.uColor, env.cloud);
        gl.uniform3fv(CL.u.uSun, env.sun);
        gl.uniform3fv(CL.u.uGlow, env.glow);
        gl.uniform1f(CL.u.uTime, env.seconds);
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
        // A swing reaches in toward the crosshair and chops forward: s rises and falls over the swing,
        // r (eased) leads it so the motion starts quickly, like a real strike.
        const s = Math.sin(hand.swing * Math.PI), r = Math.sin(Math.sqrt(1 - hand.swing) * Math.PI) * (hand.swing > 0 ? 1 : 0), id = hand.id;
        const flat = !!id && CC.isFlat(id);
        const eat = hand.eat ? Math.min(1, hand.eat * 4) : 0, chew = hand.eat ? Math.abs(Math.sin(hand.eat * 30)) * 0.04 : 0;
        let m = M.perspective(1.05, w / h, 0.05, 10);
        m = M.mul(m, M.translate(0.62 - eat * 0.5 - r * 0.32, -0.58 + hand.bob + Math.sin(r * Math.PI) * 0.08 - s * 0.1 + eat * 0.25 - chew, -1.25 - s * 0.18 + eat * 0.2));
        m = M.mul(m, M.rotY(r * 0.35));                    // turn in toward the middle of the screen
        m = M.mul(m, M.rotX(-s * 1.05));                   // and chop forward and down
        let mesh;
        if (!id) {                                   // empty hand: the player's arm
          // A punch: the arm drives forward toward the crosshair.
          m = M.mul(M.perspective(1.05, w / h, 0.05, 10), M.translate(0.62 - r * 0.3, -0.64 + hand.bob + Math.sin(r * Math.PI) * 0.06, -0.8 - s * 0.35));
          m = M.mul(m, M.rotY(0.3 + r * 0.25));
          m = M.mul(m, M.rotX(-1.2 - s * 0.25));
          m = M.mul(m, M.translate(-0.125, 0, -0.125));
          const t = CC.TILE.skin;
          mesh = this.boxMesh('arm', 4, 12, 4, [t, t, t, t, t, t]);
        } else if (flat) {
          const tool = id >= 256 && CC.ITEMS[id].tool, draw = hand.draw || 0;
          if (hand.block) m = M.mul(m, M.translate(-0.42 * hand.block, 0.22 * hand.block, 0.3 * hand.block));   // shield raised in front
          if (draw) m = M.mul(m, M.translate(-0.45 * Math.min(1, draw * 3), 0.12, 0.25 * draw + Math.sin(draw * 40) * 0.004 * draw));
          // Held at an angle with the tip toward the crosshair (bows and shields have their own poses).
          const held = tool && (tool.kind === 'bow' || tool.kind === 'shield') ? -1.2 : 1.94;
          m = M.mul(m, M.rotY(held - eat * 0.3 + (draw ? 0.9 : 0) + (hand.block || 0) * 1.1));
          m = M.mul(m, M.rotZ(tool ? -0.15 : 0.15));
          m = M.mul(m, M.scale(tool ? 0.62 : 0.5));
          m = M.mul(m, M.translate(-0.5, -0.25, -0.5));
          mesh = this.handMesh(id);
        } else {
          m = M.mul(m, M.rotY(0.72));
          m = M.mul(m, M.rotX(-0.12));
          m = M.mul(m, M.scale(0.42));
          m = M.mul(m, M.translate(-0.5, -0.5, -0.5));
          mesh = this.handMesh(id);
        }
        gl.useProgram(T.p);
        this.hand32.set(m);
        gl.uniformMatrix4fv(T.u.uMVP, false, this.hand32);
        gl.uniform3f(T.u.uOrigin, 0, 0, 0);
        gl.uniform3fv(T.u.uSkyColor, skyC);
        gl.uniform2f(T.u.uLightScale, hand.light, fx ? 0.35 : 1);   // shaders: no fake torch glow on the hand at night
        gl.uniform1f(T.u.uAlphaTest, 0.35);
        if (fx) gl.uniform1f(T.u.uFlatLight, 1);
        gl.bindVertexArray(mesh.vao);
        gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
      }

      // --- shader effects: bloom, sun rays, tone mapping, anti-aliasing ---
      if (fx) {
        let sunUV = null, rays = 0;
        const sv = env.sun, el = sv[1] / 0.94;
        const cx = mvp[0] * sv[0] + mvp[4] * sv[1] + mvp[8] * sv[2], cY = mvp[1] * sv[0] + mvp[5] * sv[1] + mvp[9] * sv[2];
        const cw = mvp[3] * sv[0] + mvp[7] * sv[1] + mvp[11] * sv[2];
        if (cw > 0.05 && el > 0 && !env.noSky && !env.underwater) {
          sunUV = [cx / cw * 0.5 + 0.5, cY / cw * 0.5 + 0.5];
          const off = Math.max(Math.abs(sunUV[0] - 0.5), Math.abs(sunUV[1] - 0.5));
          rays = (1 - CC.smooth(0.55, 1.1, off)) * CC.smooth(0, 0.1, el) * (0.45 + 0.6 * Math.max(0, 1 - el * 3));
        }
        const g = lin3(env.glow), sc = lin3(env.skyColor);
        fx.finish({
          sunUV, rays, rayCol: [sc[0] * 0.5 + g[0] * 1.5, sc[1] * 0.5 + g[1] * 1.5, sc[2] * 0.5 + g[2] * 1.5],
          underwater: env.underwater, time: env.seconds, bloom: env.noSky ? 0.22 : 0.1, exposure: env.noSky ? 0.9 : 0.6, aa: true,
        });
      }
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
    }
  };
})();
