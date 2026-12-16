/*
 * Rendering pipeline.
 *
 * Styles draw the station with Canvas2D into four low-resolution layers (world pixels):
 *   alb   - albedo with alpha (transparent = background shows through)
 *   light - light map in light units / 2 (opaque; 128 = neutral)
 *   emit  - emissive color (opaque black base; added after lighting and fed to bloom)
 *   norm  - optional normal map (128,128,128 = "no directional light")
 * WebGL2 then composites: procedural background + albedo * quantized/dithered light + emissive,
 * dual-filter bloom, optional crepuscular rays and lens flare, grading, and a crisp integer upscale
 * with sub-pixel camera offset.
 */
(function () {
  'use strict';

  const SS = (window.SS = window.SS || {});
  const log = SS.log.child('pipeline');
  const S = SS.Shaders;

  const BLOOM_LEVELS = 5;

  class Pipeline {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = null;
      this.mode = 'none';
      this.bw = 0;
      this.bh = 0;
      this.layers = null;
      this.programs = {};
      this.targets = null;
      this.contextLost = false;
      this.frame = 0;
    }

    init() {
      const gl = this.canvas.getContext('webgl2', {
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      });
      if (!gl) {
        log.warn('webgl2-unavailable', { fallback: 'canvas2d' });
        this.mode = 'canvas2d';
        this.ctx2d = this.canvas.getContext('2d');
        return true;
      }
      this.gl = gl;
      this.mode = 'webgl2';
      this.canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.contextLost = true;
        log.error('context-lost', { frame: this.frame });
      });
      this.canvas.addEventListener('webglcontextrestored', () => {
        log.info('context-restored', { frame: this.frame });
        try {
          this.setupGL();
          this.allocTargets();
          this.contextLost = false;
        } catch (err) {
          log.error('context-restore-failed', { message: err.message, stack: err.stack });
        }
      });
      this.setupGL();
      return true;
    }

    setupGL() {
      const gl = this.gl;
      this.floatTargets = !!gl.getExtension('EXT_color_buffer_float');
      gl.getExtension('OES_texture_float_linear');
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      log.info('webgl-ready', {
        renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        floatTargets: this.floatTargets,
        maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      });

      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.vao = vao;
      this.vbo = buf;

      this.programs = {};
      for (const [id, bg] of Object.entries(S.BACKGROUNDS)) {
        this.programs['composite:' + id] = this.makeProgram('composite:' + id, S.VERT, S.COMPOSITE_HEAD + bg + S.COMPOSITE_MAIN);
      }
      this.programs.bright = this.makeProgram('bright', S.VERT, S.BRIGHT);
      this.programs.down = this.makeProgram('down', S.VERT, S.DOWN);
      this.programs.up = this.makeProgram('up', S.VERT, S.UP);
      this.programs.rays = this.makeProgram('rays', S.VERT, S.GODRAYS);
      this.programs.final = this.makeProgram('final', S.VERT, S.FINAL);

      this.layerTex = {};
      for (const name of ['alb', 'light', 'emit', 'norm']) this.layerTex[name] = this.makeTexture(1, 1, false, gl.LINEAR);
      this.blackTex = this.makeTexture(1, 1, false, gl.LINEAR);
      this.texSizes = {};
      this.targets = null;
    }

    makeProgram(name, vs, fs) {
      const gl = this.gl;
      const compile = (type, src) => {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          const info = gl.getShaderInfoLog(sh);
          log.error('shader-compile-failed', { program: name, info });
          throw new Error(`Shader ${name} failed: ${info}`);
        }
        return sh;
      };
      const t0 = performance.now();
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(p, 0, 'aPos');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        const info = gl.getProgramInfoLog(p);
        log.error('program-link-failed', { program: name, info });
        throw new Error(`Program ${name} failed: ${info}`);
      }
      const uniforms = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const u = gl.getActiveUniform(p, i);
        const key = u.name.replace(/\[0\]$/, '');
        uniforms[key] = gl.getUniformLocation(p, u.name);
      }
      log.info('program-built', { program: name, ms: Math.round(performance.now() - t0) });
      return { p, u: uniforms, name };
    }

    makeTexture(w, h, float, filter) {
      const gl = this.gl;
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return t;
    }

    makeTarget(w, h) {
      const gl = this.gl;
      w = Math.max(1, w);
      h = Math.max(1, h);
      const tex = this.makeTexture(w, h, this.floatTargets, gl.LINEAR);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        log.error('framebuffer-incomplete', { status, w, h, float: this.floatTargets });
        if (this.floatTargets) {
          this.floatTargets = false;
          gl.deleteFramebuffer(fb);
          gl.deleteTexture(tex);
          return this.makeTarget(w, h);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { tex, fb, w, h };
    }

    freeTargets() {
      if (!this.targets || !this.gl) return;
      const gl = this.gl;
      const all = [this.targets.comp, this.targets.rays, ...this.targets.down, ...this.targets.up];
      for (const t of all) {
        if (!t) continue;
        gl.deleteFramebuffer(t.fb);
        gl.deleteTexture(t.tex);
      }
      this.targets = null;
    }

    allocTargets() {
      if (this.mode !== 'webgl2') return;
      this.freeTargets();
      const down = [];
      let w = Math.ceil(this.bw / 2);
      let h = Math.ceil(this.bh / 2);
      for (let i = 0; i < BLOOM_LEVELS; i++) {
        down.push(this.makeTarget(w, h));
        w = Math.max(1, Math.ceil(w / 2));
        h = Math.max(1, Math.ceil(h / 2));
      }
      const up = [];
      for (let i = 0; i < BLOOM_LEVELS - 1; i++) up.push(this.makeTarget(down[i].w, down[i].h));
      this.targets = {
        comp: this.makeTarget(this.bw, this.bh),
        rays: this.makeTarget(Math.ceil(this.bw / 2), Math.ceil(this.bh / 2)),
        down,
        up,
      };
      this.texSizes = {};
    }

    /* Sizes the screen canvas and the low-res layers. scale = screen pixels per world pixel. */
    resize(screenW, screenH, scale) {
      this.screenW = screenW;
      this.screenH = screenH;
      this.scale = scale;
      if (this.canvas.width !== screenW || this.canvas.height !== screenH) {
        this.canvas.width = screenW;
        this.canvas.height = screenH;
      }
      const bw = Math.ceil(screenW / scale) + 1;
      const bh = Math.ceil(screenH / scale) + 1;
      if (bw === this.bw && bh === this.bh && this.layers) return;
      this.bw = bw;
      this.bh = bh;
      this.layers = {
        alb: SS.makeCanvas(bw, bh, false),
        light: SS.makeCanvas(bw, bh, true),
        emit: SS.makeCanvas(bw, bh, true),
        norm: SS.makeCanvas(bw, bh, true),
      };
      this.allocTargets();
      log.info('resize', { screenW, screenH, scale, bw, bh });
    }

    /*
     * Prepares the layers for a frame. view.ox/oy are the integer world coords of buffer pixel (0,0).
     * After this call each layer context is translated so styles draw in world coordinates.
     */
    beginFrame(view, ambient, useNormals) {
      const L = this.layers;
      for (const k of ['alb', 'light', 'emit', 'norm']) L[k].ctx.setTransform(1, 0, 0, 1, 0, 0);
      L.alb.ctx.clearRect(0, 0, this.bw, this.bh);
      L.light.ctx.fillStyle = SS.util.lightCss(ambient[0], ambient[1], ambient[2]);
      L.light.ctx.fillRect(0, 0, this.bw, this.bh);
      L.emit.ctx.fillStyle = '#000';
      L.emit.ctx.fillRect(0, 0, this.bw, this.bh);
      if (useNormals) {
        L.norm.ctx.fillStyle = SS.util.NORMAL_NONE;
        L.norm.ctx.fillRect(0, 0, this.bw, this.bh);
      }
      for (const k of ['alb', 'light', 'emit', 'norm']) {
        const c = L[k].ctx;
        c.setTransform(1, 0, 0, 1, -view.ox, -view.oy);
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.imageSmoothingEnabled = false;
      }
      this.view = view;
    }

    upload(name, canvas, premultiply) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.layerTex[name]);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      const size = this.texSizes[name];
      if (size && size[0] === canvas.width && size[1] === canvas.height) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
        this.texSizes[name] = [canvas.width, canvas.height];
      }
    }

    bindTarget(t) {
      const gl = this.gl;
      if (t) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
        gl.viewport(0, 0, t.w, t.h);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.screenW, this.screenH);
      }
    }

    tex(unit, t, prog, name) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      if (prog.u[name]) gl.uniform1i(prog.u[name], unit);
    }

    draw() {
      this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
    }

    /* Composites the frame. post = style post-processing settings; styleId selects the background shader. */
    render(styleId, post, time) {
      this.frame += 1;
      if (this.mode === 'canvas2d') return this.renderFallback();
      if (this.contextLost || !this.targets) return;
      const gl = this.gl;
      const L = this.layers;
      const T = this.targets;
      const v = this.view;

      this.upload('alb', L.alb.canvas, true);
      this.upload('light', L.light.canvas, false);
      this.upload('emit', L.emit.canvas, false);
      if (post.useNormals) this.upload('norm', L.norm.canvas, false);

      gl.bindVertexArray(this.vao);
      gl.disable(gl.BLEND);

      // 1. Composite.
      const cp = this.programs['composite:' + styleId];
      this.bindTarget(T.comp);
      gl.useProgram(cp.p);
      this.tex(0, this.layerTex.alb, cp, 'uAlb');
      this.tex(1, this.layerTex.light, cp, 'uLight');
      this.tex(2, this.layerTex.emit, cp, 'uEmit');
      this.tex(3, this.layerTex.norm, cp, 'uNorm');
      const u = cp.u;
      gl.uniform2f(u.uRes, this.bw, this.bh);
      if (u.uOrigin) gl.uniform2f(u.uOrigin, v.ox, v.oy);
      if (u.uCam) gl.uniform2f(u.uCam, v.cx, v.cy);
      gl.uniform1f(u.uTime, time);
      gl.uniform1f(u.uLightSteps, post.lightSteps);
      gl.uniform1f(u.uDitherW, post.ditherW);
      gl.uniform1f(u.uEmitGain, post.emitGain);
      gl.uniform1f(u.uUseNormals, post.useNormals ? 1 : 0);
      gl.uniform3fv(u.uSunDir, normalize3(post.sunDir || [0, 0, 1]));
      gl.uniform3fv(u.uSunCol, post.sunCol || [0, 0, 0]);
      gl.uniform3fv(u.uFillDir, normalize3(post.fillDir || [0, 1, 0]));
      gl.uniform3fv(u.uFillCol, post.fillCol || [0, 0, 0]);
      gl.uniform1f(u.uSpec, post.spec || 0);
      if (u.uP) gl.uniform4fv(u.uP, post.params || new Float32Array(120));
      this.draw();

      // 2. Bloom: bright pass then dual-filter down/up chain.
      const bp = this.programs.bright;
      this.bindTarget(T.down[0]);
      gl.useProgram(bp.p);
      this.tex(0, T.comp.tex, bp, 'uSrc');
      this.tex(1, this.layerTex.emit, bp, 'uEmit');
      gl.uniform2f(bp.u.uSrcRes, T.comp.w, T.comp.h);
      gl.uniform2f(bp.u.uDstRes, T.down[0].w, T.down[0].h);
      gl.uniform1f(bp.u.uThreshold, post.bloom.threshold);
      gl.uniform1f(bp.u.uEmitBoost, post.bloom.emitBoost);
      this.draw();

      const dp = this.programs.down;
      gl.useProgram(dp.p);
      for (let i = 1; i < BLOOM_LEVELS; i++) {
        this.bindTarget(T.down[i]);
        this.tex(0, T.down[i - 1].tex, dp, 'uSrc');
        gl.uniform2f(dp.u.uSrcRes, T.down[i - 1].w, T.down[i - 1].h);
        gl.uniform2f(dp.u.uDstRes, T.down[i].w, T.down[i].h);
        this.draw();
      }
      const upP = this.programs.up;
      gl.useProgram(upP.p);
      let src = T.down[BLOOM_LEVELS - 1];
      for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
        this.bindTarget(T.up[i]);
        this.tex(0, src.tex, upP, 'uSrc');
        this.tex(1, T.down[i].tex, upP, 'uAdd');
        gl.uniform2f(upP.u.uSrcRes, src.w, src.h);
        gl.uniform2f(upP.u.uDstRes, T.up[i].w, T.up[i].h);
        gl.uniform1f(upP.u.uAddWeight, 1.0);
        this.draw();
        src = T.up[i];
      }

      // 3. Crepuscular rays.
      const rays = post.rays;
      let raysTex = this.blackTex;
      if (rays && rays.strength > 0.001) {
        const rp = this.programs.rays;
        this.bindTarget(T.rays);
        gl.useProgram(rp.p);
        this.tex(0, T.comp.tex, rp, 'uComp');
        gl.uniform2f(rp.u.uDstRes, T.rays.w, T.rays.h);
        gl.uniform2f(rp.u.uLightUv, rays.pos[0] / this.bw, rays.pos[1] / this.bh);
        gl.uniform1f(rp.u.uDecay, rays.decay);
        gl.uniform1f(rp.u.uThreshold, rays.threshold);
        this.draw();
        raysTex = T.rays.tex;
      }

      // 4. Final upscale + grading to screen.
      const fp = this.programs.final;
      this.bindTarget(null);
      gl.useProgram(fp.p);
      this.tex(0, T.comp.tex, fp, 'uComp');
      this.tex(1, src.tex, fp, 'uBloom');
      this.tex(2, raysTex, fp, 'uRays');
      const g = post.grade;
      gl.uniform2f(fp.u.uScreen, this.screenW, this.screenH);
      gl.uniform2f(fp.u.uBufRes, this.bw, this.bh);
      gl.uniform1f(fp.u.uScale, this.scale);
      gl.uniform2f(fp.u.uFrac, v.fx, v.fy);
      gl.uniform1f(fp.u.uBloomStrength, post.bloom.strength);
      gl.uniform1f(fp.u.uRaysStrength, rays ? rays.strength : 0);
      gl.uniform3fv(fp.u.uRaysTint, (rays && rays.tint) || [1, 1, 1]);
      gl.uniform1f(fp.u.uExposure, g.exposure);
      gl.uniform1f(fp.u.uContrast, g.contrast);
      gl.uniform1f(fp.u.uSat, g.sat);
      gl.uniform3fv(fp.u.uLift, g.lift);
      gl.uniform3fv(fp.u.uGain, g.gain);
      gl.uniform1f(fp.u.uVignette, g.vignette);
      gl.uniform1f(fp.u.uGrain, g.grain);
      gl.uniform1f(fp.u.uTime, time);
      const fl = post.flare;
      gl.uniform3f(fp.u.uFlare, fl ? fl.pos[0] : 0, fl ? fl.pos[1] : 0, fl ? fl.strength : 0);
      gl.uniform3fv(fp.u.uFlareTint, (fl && fl.tint) || [1, 0.8, 0.5]);
      this.draw();
    }

    /* Degraded path without WebGL2: multiply light, add emissive, crisp upscale. No procedural sky. */
    renderFallback() {
      const L = this.layers;
      const out = this.ctx2d;
      const tmp = this.fallbackTmp || (this.fallbackTmp = SS.makeCanvas(this.bw, this.bh, true));
      if (tmp.canvas.width !== this.bw || tmp.canvas.height !== this.bh) {
        tmp.canvas.width = this.bw;
        tmp.canvas.height = this.bh;
      }
      const c = tmp.ctx;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      const grad = c.createLinearGradient(0, 0, 0, this.bh);
      grad.addColorStop(0, '#05050f');
      grad.addColorStop(1, '#140c24');
      c.fillStyle = grad;
      c.fillRect(0, 0, this.bw, this.bh);
      const lit = this.fallbackLit || (this.fallbackLit = SS.makeCanvas(this.bw, this.bh, false));
      if (lit.canvas.width !== this.bw || lit.canvas.height !== this.bh) {
        lit.canvas.width = this.bw;
        lit.canvas.height = this.bh;
      }
      const lc = lit.ctx;
      lc.globalCompositeOperation = 'source-over';
      lc.clearRect(0, 0, this.bw, this.bh);
      lc.drawImage(L.alb.canvas, 0, 0);
      lc.globalCompositeOperation = 'multiply';
      lc.drawImage(L.light.canvas, 0, 0);
      // Light buffer stores units / 2, so double the lit result.
      lc.globalCompositeOperation = 'lighter';
      lc.drawImage(lit.canvas, 0, 0);
      lc.globalCompositeOperation = 'destination-in';
      lc.drawImage(L.alb.canvas, 0, 0);
      c.drawImage(lit.canvas, 0, 0);
      c.globalCompositeOperation = 'lighter';
      c.drawImage(L.emit.canvas, 0, 0);
      out.imageSmoothingEnabled = false;
      out.setTransform(1, 0, 0, 1, 0, 0);
      out.drawImage(tmp.canvas, -this.view.fx * this.scale, -this.view.fy * this.scale, this.bw * this.scale, this.bh * this.scale);
    }
  }

  function normalize3(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  SS.Pipeline = Pipeline;
})();
