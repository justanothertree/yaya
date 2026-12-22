// The compute half of Lenia: joined after lenia-types.wgsl. Two entry points share one layout —
// `paint` puts the brush's dabs into the field in place, and `grow` runs one step from one field
// into the other.

@group(0) @binding(0) var<uniform> L: Lenia;
@group(0) @binding(1) var<storage, read> src: array<f32>;
@group(0) @binding(2) var<storage, read_write> dst: array<f32>;
// the kernel: dx, dy (whole cells), and the weight in z; the weights sum to 1
@group(0) @binding(3) var<storage, read> taps: array<vec4f>;
@group(0) @binding(4) var<storage, read> dabs: array<Dab>;

// ⚠️ ONE WRAP, NOT A MODULO: a tap reaches at most the species' radius, and lenia.ts never makes a
// field narrower than twice the widest radius, so x + dx is at most one field away either side.
// `%` on a negative i32 keeps its sign in WGSL, so the modulo would need a second correction anyway.
fn wrap(v: i32, n: i32) -> i32 {
  return select(select(v, v - n, v >= n), v + n, v < 0);
}

// growth: +1 where the weighted sum is mu exactly, falling away to -1 either side
fn growth(u: f32) -> f32 {
  let d = u - L.mu;
  return 2.0 * exp(-(d * d) / (2.0 * L.sigma * L.sigma)) - 1.0;
}

@compute @workgroup_size(8, 8)
fn grow(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= L.cols || id.y >= L.rows) {
    return;
  }
  let c = i32(L.cols);
  let r = i32(L.rows);
  let x = i32(id.x);
  let y = i32(id.y);
  var u = 0.0;
  for (var i = 0u; i < L.taps; i++) {
    let t = taps[i];
    let tx = wrap(x + i32(t.x), c);
    let ty = wrap(y + i32(t.y), r);
    u += t.z * src[u32(ty) * L.cols + u32(tx)];
  }
  let here = id.y * L.cols + id.x;
  dst[here] = clamp(src[here] + L.dt * growth(u), 0.0, 1.0);
}

// how much of a dab reaches a point q of its radius out: all of it for the inner half, easing to
// nothing at the rim
fn falloff(q: f32) -> f32 {
  return 1.0 - smoothstep(0.5, 1.0, q);
}

// ⚠️ IN PLACE, AND IT MAY BE: a dab reads and writes only its own cell, so no thread sees another's
// write. It binds the field it paints as `dst`; `src` is the other field, and is not read.
@compute @workgroup_size(8, 8)
fn paint(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= L.cols || id.y >= L.rows) {
    return;
  }
  let here = id.y * L.cols + id.x;
  let size = vec2f(f32(L.cols), f32(L.rows));
  var a = dst[here];
  for (var i = 0u; i < L.dabs; i++) {
    let d = dabs[i];
    // the nearest way round the field to the dab's centre, so a dab at an edge spills across it
    var off = vec2f(f32(id.x), f32(id.y)) + 0.5 - d.at;
    off -= size * floor(off / size + 0.5);
    let q = length(off) / d.r;
    if (q >= 1.0) {
      continue;
    }
    let s = falloff(q);
    if (d.kind == 0u) {
      // fresh noise: a cell is sprayed with chance `spray`, and then with any value up to 1
      let h = hash32(here * 0x9e3779b9u + hash32(d.seed));
      let hit = f32(h & 0xffffu) / 65536.0 < L.spray;
      let v = select(0.0, f32(h >> 16u) / 65536.0, hit);
      a = mix(a, v, s);
    } else if (d.kind == 1u) {
      a = max(a, s);
    } else {
      a = a * (1.0 - s);
    }
  }
  dst[here] = a;
}
