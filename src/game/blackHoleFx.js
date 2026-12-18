// A ray-traced black hole drawn over the page with WebGL.
//
// Every pixel sends a ray toward the hole and follows it as gravity bends it
// (a Schwarzschild light path, in units of the horizon radius). A ray that
// falls inside the horizon is black; one that crosses the disk plane picks up
// light from a spinning accretion disk, Doppler-boosted on the side turning
// toward you and dimmed on the other. Because light bends, the far side of the
// disk shows up arched over and under the shadow, and rays that skim the
// photon sphere draw a thin bright ring. Around it a dark halo with lensed
// stars stands in for the sky the hole is bending.
//
// Only a square around each hole is shaded, at reduced resolution.

const VERT = `
attribute vec2 aPos;
uniform vec4 uBox;   // centre x, y (device px, origin bottom-left), half size
uniform vec2 uRes;
void main() {
  vec2 px = uBox.xy + aPos * uBox.z;
  gl_Position = vec4(px / uRes * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `
precision highp float;
uniform vec2 uCenter;   // device px
uniform float uRs;      // device px per horizon radius
uniform float uTime;
uniform float uGlow;    // disk brightness (opening flare, overheating)
uniform float uHalo;    // strength of the dark halo
uniform float uRoll;    // tilt of the disk on screen
uniform float uTilt;    // how far above the disk plane we look from
uniform float uSpin;    // +1 / -1: which way the disk turns
uniform float uFlash;   // collapse flash, 0..1

const float RIN = 2.4;
const float ROUT = 7.6;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

// light from the disk where the ray crosses it
vec4 disk(vec3 hp, vec3 dir) {
  float r = length(hp.xz);
  if (r < RIN || r > ROUT) return vec4(0.0);
  float ang = atan(hp.z, hp.x);
  // Kepler: the inside turns faster, which shears the gas into streaks
  float rot = ang - uSpin * uTime * 2.2 / pow(r, 1.5);
  vec2 q = vec2(cos(rot), sin(rot));
  float n = fbm(q * 2.6 + vec2(r * 1.9, -r * 0.7));
  float lanes = 0.55 + 0.45 * sin(r * 7.5 + n * 5.0);
  float gas = clamp(n * 1.25 * lanes + 0.15, 0.0, 1.0);

  float x = RIN / r;
  float profile = pow(x, 2.2) * smoothstep(RIN, RIN + 0.55, r) * (1.0 - smoothstep(ROUT - 2.8, ROUT, r));

  // Doppler beaming and gravitational redshift
  vec3 tang = uSpin * normalize(vec3(-hp.z, 0.0, hp.x));
  float beta = min(0.62, sqrt(0.5 / r));
  float gamma = 1.0 / sqrt(1.0 - beta * beta);
  float doppler = 1.0 / (gamma * (1.0 - beta * dot(tang, -dir)));
  float shift = doppler * sqrt(max(0.0, 1.0 - 1.0 / r));
  float light = profile * pow(shift, 3.2) * (0.35 + 1.4 * gas) * 2.6;

  vec3 hot = vec3(0.82, 0.9, 1.0);
  vec3 warm = vec3(1.0, 0.62, 0.3);
  vec3 col = mix(warm, hot, smoothstep(0.55, 1.35, shift));
  col = mix(col, vec3(1.0), clamp(light * 0.22, 0.0, 0.85));
  float alpha = clamp(profile * (0.45 + 0.9 * gas) * 1.6, 0.0, 0.92);
  return vec4(col * light, alpha);
}

void main() {
  vec2 p = (gl_FragCoord.xy - uCenter) / uRs;
  float cr = cos(uRoll);
  float sr = sin(uRoll);
  p = vec2(cr * p.x - sr * p.y, sr * p.x + cr * p.y);
  float dist = length(p);

  vec3 col = vec3(0.0);
  float alpha = 0.0;
  float minR = 1e3;
  vec3 dir = vec3(0.0, 0.0, 1.0);
  // where the ray lands on a sky plane behind the hole; far out, the weak-field bend (2/b) is enough
  vec2 bg = p * (1.0 - 80.0 / max(dist * dist, 1.0));

  if (dist < 10.5) {
    // the camera looks along +z from far away, raised a little above the disk
    float ct = cos(uTilt);
    float st = sin(uTilt);
    vec3 pos = vec3(p.x, p.y * ct + 30.0 * st, p.y * st - 30.0 * ct);
    vec3 vel = vec3(0.0, -st, ct);
    vec3 h = cross(pos, vel);
    float h2 = dot(h, h);
    for (int i = 0; i < 150; i++) {
      float r = length(pos);
      minR = min(minR, r);
      if (r < 1.0) {
        alpha = 1.0; // inside the horizon: nothing comes back
        break;
      }
      float dt = clamp(0.07 * r, 0.025, 1.2);
      vec3 prev = pos;
      vel += -1.5 * h2 * pos / pow(r, 5.0) * dt;
      pos += vel * dt;
      if (prev.y * pos.y < 0.0) {
        vec3 hp = mix(prev, pos, prev.y / (prev.y - pos.y));
        vec4 d = disk(hp, normalize(vel));
        col += (1.0 - alpha) * d.rgb;
        alpha += (1.0 - alpha) * d.a;
        if (alpha > 0.985) break;
      }
      if (r > 34.0 && dot(pos, vel) > 0.0) break;
    }
    dir = normalize(vel);
    // carry the bent ray on to a sky plane behind the hole (undo the camera tilt first)
    vec3 cp = vec3(pos.x, pos.y * ct + pos.z * st, -pos.y * st + pos.z * ct);
    vec3 cv = vec3(vel.x, vel.y * ct + vel.z * st, -vel.y * st + vel.z * ct);
    bg = cv.z > 0.05 ? cp.xy + cv.xy * ((40.0 - cp.z) / cv.z) : vec2(1e4);
  }

  col *= uGlow;
  // photon ring: light that skimmed the photon sphere
  float ring = exp(-pow((minR - 1.55) * 7.0, 2.0)) * step(1.0, minR);
  col += (1.0 - alpha) * vec3(1.0, 0.93, 0.84) * ring * 0.9 * uGlow;

  // the bent sky around it: a dark halo with stars smeared by the lens
  float halo = smoothstep(13.0, 2.6, dist) * uHalo;
  // small stars on that sky: near the hole they smear into arcs, as lensed light does
  vec2 sky = bg * 2.4;
  vec2 cell = floor(sky);
  float pick = step(0.9, hash(cell));
  float pointLike = smoothstep(0.16, 0.02, length(fract(sky) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.6));
  float star = pick * pointLike * (0.4 + 0.6 * hash(cell + 1.3)) * smoothstep(1.4, 3.5, dist) * halo;
  col += (1.0 - alpha) * vec3(star) * 0.9;
  alpha += (1.0 - alpha) * halo * 0.8;

  // collapse: a hot white ring rushing out
  float flashRing = exp(-pow((dist - (1.0 + uFlash * 9.0)) * 1.6, 2.0)) * (1.0 - uFlash);
  col += vec3(1.0, 0.95, 0.88) * flashRing * 1.4 * step(0.001, uFlash);
  alpha = max(alpha, flashRing * 0.6 * step(0.001, uFlash));

  col = 1.0 - exp(-col * 1.35); // soft tone curve
  gl_FragColor = vec4(col, alpha);
}`;

export function createBlackHoleFx() {
  const canvas = document.createElement('canvas');
  canvas.className = 'bh-fx';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return null;

  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader');
    return sh;
  };
  let prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
  } catch (err) {
    console.warn('black hole shader unavailable', err);
    return null;
  }
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  const u = {};
  for (const name of ['uBox', 'uRes', 'uCenter', 'uRs', 'uTime', 'uGlow', 'uHalo', 'uRoll', 'uTilt', 'uSpin', 'uFlash']) u[name] = gl.getUniformLocation(prog, name);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  document.body.appendChild(canvas);
  let shown = false;
  let lost = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });

  // The shader is costly: shade fewer pixels than the screen has, and fewer
  // still if frames start to drag on a slow graphics card.
  let quality = 0.75;
  let lastAt = 0;
  let slow = 0;
  const scale = () => Math.min(1, (window.devicePixelRatio || 1) * quality);
  const pace = () => {
    const at = performance.now();
    const gap = at - lastAt;
    lastAt = at;
    if (gap > 200 || document.hidden) return; // a pause, not a slow frame
    slow = slow * 0.9 + (gap > 26 ? 1 : 0) * 0.1;
    if (slow > 0.5 && quality > 0.36) {
      quality *= 0.8;
      slow = 0;
    }
  };

  /**
   * holes: [{ x, y (viewport CSS px), rs (CSS px per horizon radius), glow, halo, roll, tilt, spin, flash }]
   * time in seconds.
   */
  const render = (holes, time) => {
    if (lost) return false;
    if (!holes.length) {
      if (shown) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        canvas.style.display = 'none';
        shown = false;
      }
      return true;
    }
    pace();
    const k = scale();
    const w = Math.max(1, Math.round(window.innerWidth * k));
    const h = Math.max(1, Math.round(window.innerHeight * k));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (!shown) {
      canvas.style.display = 'block';
      shown = true;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(u.uRes, w, h);
    gl.uniform1f(u.uTime, time);
    for (const hole of holes) {
      const cx = hole.x * k;
      const cy = h - hole.y * k;
      const rs = Math.max(0.5, hole.rs * k);
      const half = rs * (hole.flash > 0 ? 12 : 13.5);
      gl.uniform4f(u.uBox, cx, cy, half, 0);
      gl.uniform2f(u.uCenter, cx, cy);
      gl.uniform1f(u.uRs, rs);
      gl.uniform1f(u.uGlow, hole.glow);
      gl.uniform1f(u.uHalo, hole.halo);
      gl.uniform1f(u.uRoll, hole.roll);
      gl.uniform1f(u.uTilt, hole.tilt);
      gl.uniform1f(u.uSpin, hole.spin);
      gl.uniform1f(u.uFlash, hole.flash);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    return true;
  };

  const destroy = () => {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.remove();
  };

  return { render, destroy, canvas };
}
