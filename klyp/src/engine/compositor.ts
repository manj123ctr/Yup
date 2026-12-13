// WebGL compositor. Draws evaluated layers (see scene.ts) onto a canvas with
// per-layer colour grading, filters, chroma key, blur and stylised effects.
// The exact same class renders the preview and every exported frame.

import type { ColorAdjust } from '../types/project';
import type { Layer } from './scene';
import { filterById, IDENTITY_MAT } from './catalog';
import { renderText } from './textRenderer';
import { hexToRgb } from '../lib/util';

export type SourceImage = TexImageSource;

export interface LayerSource {
  image: SourceImage;
  width: number;
  height: number;
  /** Texture cache key. */
  key: string;
  /** Re-upload every frame (video). */
  dynamic: boolean;
  /** Source has no new frame: reuse the cached texture if there is one, never upload. */
  keepOnly?: boolean;
}

export type SourceResolver = (layer: Layer) => LayerSource | null;

const VS = `
attribute vec2 aPos;
uniform mat3 uXform;
varying vec2 vUv;
void main() {
  vec3 p = uXform * vec3(aPos, 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
  vUv = aPos;
}`;

const FS_MAIN = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform vec2 uLayerPx;
uniform float uOpacity;
uniform vec4 uOverlay;
uniform float uBrightness, uContrast, uSaturation, uExposure, uTemp, uTint, uHighlights, uShadows;
uniform float uVignette, uGrain, uSharpen, uLift;
uniform mat3 uMat; uniform vec3 uMatOff; uniform float uMatMix;
uniform float uChroma; uniform vec2 uKey; uniform float uSimilarity, uSmoothness, uSpill;
uniform float uRgbSplit, uGlitch, uPixelate, uMirror, uTime;

float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
vec2 cbcr(vec3 c) { return vec2(-0.1687*c.r - 0.3313*c.g + 0.5*c.b, 0.5*c.r - 0.4187*c.g - 0.0813*c.b); }

void main() {
  vec2 uv = vUv;
  if (uMirror > 0.5 && uv.x > 0.5) uv.x = 1.0 - uv.x;
  if (uGlitch > 0.0) {
    float band = floor(uv.y * 22.0);
    float r = rand(vec2(band, floor(uTime * 12.0)));
    if (r > 1.0 - uGlitch * 0.45) uv.x += (rand(vec2(band, floor(uTime * 24.0))) - 0.5) * 0.14 * uGlitch;
  }
  if (uPixelate > 0.0) {
    float blocks = mix(140.0, 12.0, uPixelate);
    vec2 cells = vec2(blocks, max(1.0, blocks * uLayerPx.y / max(uLayerPx.x, 1.0)));
    uv = (floor(uv * cells) + 0.5) / cells;
  }
  vec4 c = texture2D(uTex, uv);
  if (uRgbSplit > 0.0) {
    c.r = texture2D(uTex, uv + vec2(uRgbSplit, 0.0)).r;
    c.b = texture2D(uTex, uv - vec2(uRgbSplit, 0.0)).b;
  }
  if (uSharpen > 0.0) {
    vec3 n = texture2D(uTex, uv + vec2(0.0, uTexel.y)).rgb + texture2D(uTex, uv - vec2(0.0, uTexel.y)).rgb
           + texture2D(uTex, uv + vec2(uTexel.x, 0.0)).rgb + texture2D(uTex, uv - vec2(uTexel.x, 0.0)).rgb;
    c.rgb = c.rgb + uSharpen * 1.2 * (4.0 * c.rgb - n);
  }
  float a = c.a;
  vec3 col = c.rgb;

  if (uChroma > 0.5) {
    float d = distance(cbcr(col), uKey);
    float base = d - uSimilarity;
    a *= pow(clamp(base / uSmoothness, 0.0, 1.0), 1.5);
    float spillVal = pow(clamp(base / uSpill, 0.0, 1.0), 1.5);
    float desat = clamp(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
    col = mix(vec3(desat), col, spillVal);
  }

  col *= pow(2.0, uExposure);
  col.r *= 1.0 + uTemp * 0.22 + uTint * 0.06;
  col.b *= 1.0 - uTemp * 0.22 + uTint * 0.06;
  col.g *= 1.0 - uTint * 0.16;
  col += uBrightness * 0.3;
  col = (col - 0.5) * (1.0 + uContrast) + 0.5;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col += uShadows * 0.3 * (1.0 - smoothstep(0.0, 0.55, l));
  col += uHighlights * 0.3 * smoothstep(0.45, 1.0, l);
  l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, 1.0 + uSaturation);
  col = mix(col, uMat * col + uMatOff, uMatMix);
  col = col * (1.0 - uLift) + uLift;
  if (uVignette > 0.0) {
    float vd = distance(vUv, vec2(0.5)) * 1.4142;
    col *= 1.0 - uVignette * 0.85 * smoothstep(0.3, 1.0, vd);
  }
  if (uGrain > 0.0) col += (rand(vUv * uLayerPx + fract(uTime * 7.13)) - 0.5) * uGrain * 0.2;
  col = mix(col, uOverlay.rgb, uOverlay.a);
  col = clamp(col, 0.0, 1.0);
  float o = a * uOpacity;
  gl_FragColor = vec4(col * o, o);
}`;

const FS_BLUR = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
void main() {
  vec4 s = texture2D(uTex, vUv) * 0.1964825501511404;
  s += texture2D(uTex, vUv + uDir * 1.411764705882353) * 0.2969069646728344;
  s += texture2D(uTex, vUv - uDir * 1.411764705882353) * 0.2969069646728344;
  s += texture2D(uTex, vUv + uDir * 3.2941176470588234) * 0.09447039785044732;
  s += texture2D(uTex, vUv - uDir * 3.2941176470588234) * 0.09447039785044732;
  s += texture2D(uTex, vUv + uDir * 5.176470588235294) * 0.010381362401148057;
  s += texture2D(uTex, vUv - uDir * 5.176470588235294) * 0.010381362401148057;
  gl_FragColor = s;
}`;

// Plain copy used when downsampling a source into the blur buffers.
const FS_COPY = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
void main() { gl_FragColor = texture2D(uTex, vUv); }`;

type GL = WebGLRenderingContext | WebGL2RenderingContext;

interface Program {
  prog: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
  aPos: number;
}

interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

/** Geometry of a layer in canvas-fraction space (used for drawing and hit testing). */
export interface LayerGeometry {
  cx: number; // px
  cy: number;
  w: number;
  h: number;
  rot: number; // radians
}

export function layerGeometry(layer: Layer, srcW: number, srcH: number, W: number, H: number, isText: boolean): LayerGeometry {
  let bw: number;
  let bh: number;
  if (isText) {
    bw = srcW;
    bh = srcH;
  } else {
    const s = layer.cover ? Math.max(W / srcW, H / srcH) : Math.min(W / srcW, H / srcH);
    bw = srcW * s;
    bh = srcH * s;
  }
  const t = layer.transform;
  return {
    cx: W / 2 + t.x * W,
    cy: H / 2 + t.y * H,
    w: bw * t.scale,
    h: bh * t.scale,
    rot: (t.rotation * Math.PI) / 180,
  };
}

export function effectiveColor(layer: Layer) {
  const c = layer.clip;
  const f = filterById(c.filter.id);
  const k = c.filter.intensity;
  const col: ColorAdjust & { lift: number } = { ...c.color, lift: 0 };
  if (f.adjust) {
    for (const [key, v] of Object.entries(f.adjust)) {
      (col as unknown as Record<string, number>)[key] = ((col as unknown as Record<string, number>)[key] ?? 0) + (v as number) * k;
    }
  }
  return { col, mat: f.mat ?? IDENTITY_MAT, matMix: f.mat ? k : 0 };
}

export class Compositor {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private gl!: GL;
  private main!: Program;
  private blur!: Program;
  private copy!: Program;
  private quad!: WebGLBuffer;
  private textures = new Map<string, { tex: WebGLTexture; w: number; h: number; stamp: number; src?: unknown }>();
  private targets: Target[] = [];
  private frame = 0;
  lost = false;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.canvas = canvas;
    this.init();
    if ('addEventListener' in canvas) {
      canvas.addEventListener('webglcontextlost', (e) => {
        if (this.destroyed) return;
        e.preventDefault();
        this.lost = true;
      });
      canvas.addEventListener('webglcontextrestored', () => {
        if (this.destroyed) return;
        this.textures.clear();
        this.targets = [];
        this.init();
        this.lost = false;
      });
    }
  }

  private init() {
    const opts: WebGLContextAttributes = { alpha: false, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' };
    const gl = (this.canvas.getContext('webgl2', opts) || this.canvas.getContext('webgl', opts)) as GL | null;
    if (!gl) throw new Error('WebGL is not available on this device.');
    this.gl = gl;
    this.main = this.program(VS, FS_MAIN);
    this.blur = this.program(VS, FS_BLUR);
    this.copy = this.program(VS, FS_COPY);
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  private program(vs: string, fs: string): Program {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(prog));
    const u: Record<string, WebGLUniformLocation | null> = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog, i)!;
      u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(prog, info.name);
    }
    return { prog, u, aPos: gl.getAttribLocation(prog, 'aPos') };
  }

  resize(w: number, h: number) {
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  private newTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private texFor(src: LayerSource) {
    const gl = this.gl;
    let e = this.textures.get(src.key);
    if (src.keepOnly) {
      if (!e || !e.w) return null;
      e.stamp = this.frame;
      return e;
    }
    const needsUpload = !e || src.dynamic || e.src !== src.image;
    if (!e) {
      e = { tex: this.newTexture(), w: 0, h: 0, stamp: 0 };
      this.textures.set(src.key, e);
    }
    e.stamp = this.frame;
    gl.bindTexture(gl.TEXTURE_2D, e.tex);
    if (needsUpload) {
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src.image);
        e.w = src.width;
        e.h = src.height;
        e.src = src.image;
      } catch {
        return null; // e.g. video not ready
      }
    }
    return e;
  }

  private target(i: number, w: number, h: number): Target {
    const gl = this.gl;
    let t = this.targets[i];
    if (!t) {
      const tex = this.newTexture();
      const fb = gl.createFramebuffer()!;
      t = { fb, tex, w: 0, h: 0 };
      this.targets[i] = t;
    }
    if (t.w !== w || t.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
      t.w = w;
      t.h = h;
    }
    return t;
  }

  private bindQuad(p: Program) {
    const gl = this.gl;
    gl.useProgram(p.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(p.aPos);
    gl.vertexAttribPointer(p.aPos, 2, gl.FLOAT, false, 0, 0);
  }

  private static FULL = new Float32Array([2, 0, 0, 0, 2, 0, -1, -1, 1]);

  /** Blur a texture via two separable passes at reduced resolution. Returns the blurred texture. */
  private blurTexture(tex: WebGLTexture, dispW: number, dispH: number, sigmaPx: number): WebGLTexture {
    const gl = this.gl;
    const scale = Math.min(1, 3 / Math.max(sigmaPx, 0.5));
    const w = Math.max(2, Math.min(2048, Math.round(dispW * scale)));
    const h = Math.max(2, Math.min(2048, Math.round(dispH * scale)));
    const passes = Math.min(3, Math.max(1, Math.ceil(sigmaPx * scale / 3)));
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    const a = this.target(0, w, h);
    const b = this.target(1, w, h);
    gl.viewport(0, 0, w, h);
    // downsample
    this.bindQuad(this.copy);
    gl.uniformMatrix3fv(this.copy.u.uXform, false, Compositor.FULL);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(this.copy.u.uTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.bindQuad(this.blur);
    gl.uniformMatrix3fv(this.blur.u.uXform, false, Compositor.FULL);
    gl.uniform1i(this.blur.u.uTex, 0);
    for (let i = 0; i < passes; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
      gl.bindTexture(gl.TEXTURE_2D, a.tex);
      gl.uniform2f(this.blur.u.uDir, 1 / w, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb);
      gl.bindTexture(gl.TEXTURE_2D, b.tex);
      gl.uniform2f(this.blur.u.uDir, 0, 1 / h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return a.tex;
  }

  render(layers: Layer[], resolve: SourceResolver, background: string, time = 0) {
    if (this.lost || this.destroyed) return;
    const gl = this.gl;
    this.frame++;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const short = Math.min(W, H);
    const [br, bg, bb] = hexToRgb(background);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(br, bg, bb, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    for (const layer of layers) {
      const isText = layer.clip.kind === 'text';
      let src: LayerSource | null;
      if (isText) {
        const r = renderText(layer.clip.text!, short, layer.reveal);
        src = { image: r.canvas as TexImageSource, width: r.width, height: r.height, key: 'text:' + layer.clip.id, dynamic: false };
      } else src = resolve(layer);
      if (!src || src.width < 1 || src.height < 1) continue;
      const tex = this.texFor(src);
      if (!tex) continue;
      const g = layerGeometry(layer, src.width, src.height, W, H, isText);
      if (g.w < 0.5 || g.h < 0.5) continue;

      let drawTex = tex.tex;
      const sigma = layer.blur * short;
      if (sigma > 0.4) drawTex = this.blurTexture(tex.tex, Math.min(g.w, W * 1.5), Math.min(g.h, H * 1.5), sigma);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (layer.clipRect) {
        gl.enable(gl.SCISSOR_TEST);
        const x0 = Math.round(layer.clipRect[0] * W);
        gl.scissor(x0, 0, Math.max(0, Math.round(layer.clipRect[1] * W) - x0), H);
      } else gl.disable(gl.SCISSOR_TEST);

      const p = this.main;
      this.bindQuad(p);
      const cos = Math.cos(g.rot);
      const sin = Math.sin(g.rot);
      const a = cos * g.w,
        b = -sin * g.h,
        c = g.cx - 0.5 * cos * g.w + 0.5 * sin * g.h;
      const d = sin * g.w,
        e = cos * g.h,
        f = g.cy - 0.5 * sin * g.w - 0.5 * cos * g.h;
      gl.uniformMatrix3fv(p.u.uXform, false, new Float32Array([(2 * a) / W, (-2 * d) / H, 0, (2 * b) / W, (-2 * e) / H, 0, (2 * c) / W - 1, 1 - (2 * f) / H, 1]));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, drawTex);
      gl.uniform1i(p.u.uTex, 0);
      gl.uniform2f(p.u.uTexel, 1 / src.width, 1 / src.height);
      gl.uniform2f(p.u.uLayerPx, g.w, g.h);
      gl.uniform1f(p.u.uOpacity, Math.max(0, Math.min(1, layer.opacity)));
      gl.uniform4f(p.u.uOverlay, layer.overlay[0], layer.overlay[1], layer.overlay[2], layer.overlay[3]);
      const { col, mat, matMix } = isText ? { col: null, mat: IDENTITY_MAT, matMix: 0 } : effectiveColor(layer);
      gl.uniform1f(p.u.uBrightness, col?.brightness ?? 0);
      gl.uniform1f(p.u.uContrast, col?.contrast ?? 0);
      gl.uniform1f(p.u.uSaturation, col?.saturation ?? 0);
      gl.uniform1f(p.u.uExposure, col?.exposure ?? 0);
      gl.uniform1f(p.u.uTemp, col?.temperature ?? 0);
      gl.uniform1f(p.u.uTint, col?.tint ?? 0);
      gl.uniform1f(p.u.uHighlights, col?.highlights ?? 0);
      gl.uniform1f(p.u.uShadows, col?.shadows ?? 0);
      gl.uniform1f(p.u.uVignette, Math.max(0, col?.vignette ?? 0));
      gl.uniform1f(p.u.uGrain, Math.max(0, col?.grain ?? 0));
      gl.uniform1f(p.u.uSharpen, sigma > 0.4 ? 0 : Math.max(0, col?.sharpen ?? 0));
      gl.uniform1f(p.u.uLift, Math.max(0, col?.lift ?? 0));
      gl.uniformMatrix3fv(p.u.uMat, false, new Float32Array([mat[0], mat[4], mat[8], mat[1], mat[5], mat[9], mat[2], mat[6], mat[10]]));
      gl.uniform3f(p.u.uMatOff, mat[3], mat[7], mat[11]);
      gl.uniform1f(p.u.uMatMix, matMix);
      const ck = layer.clip.chroma;
      if (!isText && ck.enabled) {
        const [kr, kg, kb] = hexToRgb(ck.color);
        gl.uniform1f(p.u.uChroma, 1);
        gl.uniform2f(p.u.uKey, -0.1687 * kr - 0.3313 * kg + 0.5 * kb, 0.5 * kr - 0.4187 * kg - 0.0813 * kb);
        gl.uniform1f(p.u.uSimilarity, ck.similarity * 0.4);
        gl.uniform1f(p.u.uSmoothness, ck.smoothness * 0.3 + 0.002);
        gl.uniform1f(p.u.uSpill, ck.spill * 0.3 + 0.002);
      } else gl.uniform1f(p.u.uChroma, 0);
      gl.uniform1f(p.u.uRgbSplit, layer.rgbSplit * (W / g.w));
      gl.uniform1f(p.u.uGlitch, layer.glitch);
      gl.uniform1f(p.u.uPixelate, layer.pixelate);
      gl.uniform1f(p.u.uMirror, layer.mirror ? 1 : 0);
      gl.uniform1f(p.u.uTime, layer.time || time);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.SCISSOR_TEST);

    // Evict textures unused for a while.
    if (this.frame % 120 === 0) {
      for (const [k, v] of this.textures) {
        if (this.frame - v.stamp > 240) {
          gl.deleteTexture(v.tex);
          this.textures.delete(k);
        }
      }
    }
  }

  dropTexture(key: string) {
    const e = this.textures.get(key);
    if (e) {
      this.gl.deleteTexture(e.tex);
      this.textures.delete(key);
    }
  }

  /**
   * @param loseContext  also drop the GL context. Pass false for a canvas that stays in the
   *                     DOM and may get a new Compositor — a lost context can't be reacquired.
   */
  destroy(loseContext = true) {
    this.destroyed = true;
    for (const p of [this.main, this.blur, this.copy]) this.gl.deleteProgram(p.prog);
    this.gl.deleteBuffer(this.quad);
    for (const v of this.textures.values()) this.gl.deleteTexture(v.tex);
    this.textures.clear();
    for (const t of this.targets) {
      this.gl.deleteTexture(t.tex);
      this.gl.deleteFramebuffer(t.fb);
    }
    this.targets = [];
    if (loseContext) (this.gl.getExtension('WEBGL_lose_context') as { loseContext(): void } | null)?.loseContext();
  }
}
