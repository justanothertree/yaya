// The draw half of Lenia: joined after lenia-types.wgsl. Each pixel reads the field where it falls,
// smoothly between cells, and colours it through the palette's four stops.

@group(0) @binding(0) var<uniform> L: Lenia;
@group(0) @binding(1) var<storage, read> field: array<f32>;

@vertex
fn cover(@builtin(vertex_index) v: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((v << 1u) & 2u), f32(v & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

fn cell(x: i32, y: i32) -> f32 {
  let c = i32(L.cols);
  let r = i32(L.rows);
  return field[u32((y + r) % r) * L.cols + u32((x + c) % c)];
}

// the field at a point in cells, between cell centres, wrapping like the field does
fn at(g: vec2f) -> f32 {
  let f = g - 0.5;
  let i = vec2i(floor(f));
  let t = fract(f);
  return mix(
    mix(cell(i.x, i.y), cell(i.x + 1, i.y), t.x),
    mix(cell(i.x, i.y + 1), cell(i.x + 1, i.y + 1), t.x),
    t.y,
  );
}

// ⚠️ MIRRORED BY `shade` IN lenia.ts: straight lines between the stops, flat past the ends. The
// palette test asks lenia.ts for its contrast, so the two must be the same function, and the
// browser check reads a painted pixel back against it.
fn ramp(v: f32) -> vec3f {
  if (v <= L.c1.w) {
    return mix(L.c0.rgb, L.c1.rgb, clamp((v - L.c0.w) / max(L.c1.w - L.c0.w, 1e-6), 0.0, 1.0));
  }
  if (v <= L.c2.w) {
    return mix(L.c1.rgb, L.c2.rgb, (v - L.c1.w) / max(L.c2.w - L.c1.w, 1e-6));
  }
  return mix(L.c2.rgb, L.c3.rgb, clamp((v - L.c2.w) / max(L.c3.w - L.c2.w, 1e-6), 0.0, 1.0));
}

@fragment
fn shade(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let g = p.xy / L.view * vec2f(f32(L.cols), f32(L.rows));
  return vec4f(ramp(clamp(at(g), 0.0, 1.0)), 1.0);
}
