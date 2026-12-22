// Morph: two drawings or more, and every frame from each to the next. morph.ts is the arithmetic —
// and the filmstrip's copy of it, so what a thumbnail shows is what the stage shows. A frame is one
// STEP, from keyframe `step` to the next, and a t within it; three pairs of entry points share this
// file:
//   - field + bake, once per edit: each keyframe's ink field baked into its own layer of one
//     r16float texture array;
//   - segment + ink, GLIDE: point i of the step's A and point i of its B mixed by t, each segment
//     a capsule;
//   - field + melt, MELT: the step's two baked fields mixed by t, inked wherever the mix is below
//     zero.
//
// ⚠️ DRAWING SPACE HAS y DOWN (morph.ts): x and y from -1 to 1, (0, 0) the middle, as on a pad.
// Clip space has y up, so the one flip is here, (x·sx, −y·sy), with the scale from fitSquare.
//
// ⚠️ `Morph` AND `Point` ARE PACKED BY HAND IN morph.ts (MORPH, MORPH_POINT); morph.test.ts lays
// both out from this file, so a member moved here and not there goes red.

struct Point {
  p: vec2f, // where, in drawing units
  radius: f32, // the pen of the stroke it came from, in drawing units
  down: f32, // 1 if the segment to the next point is ink, 0 where the pen lifts
}

struct Morph {
  colour: vec4f, // the ink, alpha 1
  scale: vec2f, // clip units per drawing unit, across and down (fitSquare)
  t: f32, // eased: Overshoot takes it 0.1 past both ends
  bulge: f32, // melt's bulge for this pair (meltBulge), before hump(t)
  inkA: f32, // 1 for a drawing, 0 for an empty pad's stand-in
  inkB: f32,
  px: f32, // one backing pixel, in drawing units: how soft an edge is
  style: u32, // STYLE_CODE; the engine picks the pipeline by it, so no entry point reads it
  n: u32, // points per side this step: POINTS, or 0 when both its drawings are empty
  step: u32, // the step showing: its A is points[2·step·POINTS, +n), its B the POINTS after
  layerA: u32, // melt: the field layer this step starts from (meltLayers in morph.ts)
  layerB: u32, // and the one it ends on
}

@group(0) @binding(0) var<uniform> M: Morph;
@group(0) @binding(1) var<storage, read> points: array<Point>;
@group(0) @binding(2) var lin: sampler;
// every keyframe's field, one layer each, chosen per step by M.layerA and M.layerB
@group(0) @binding(3) var fields: texture_2d_array<f32>;

// morph.ts's FAR: further than anything in the square is from anything else in it
const FAR = 4.0;
// morph.ts's POINTS: how many points each side of a step takes in the buffer, drawn or not
const POINTS = 256u;
// the glow round the ink: how bright at the ink's edge (the ink is 1), and how far out, in drawing
// units, it has faded to nothing. Nothing reaches past REACH, so a segment's quad stops there.
const GLOW = 0.3;
const REACH = 0.06;

// distance from p to the segment a–b; a segment of no length is its point (a tap is a dot)
fn to_segment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  let h = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-12), 0.0, 1.0);
  return length(p - a - ab * h);
}

// morph.ts's hump: 0 at both ends, 1 in the middle, 0 outside them — Overshoot's extra 10% adds
// no bulge
fn hump(t: f32) -> f32 {
  let u = clamp(t, 0.0, 1.0);
  return 4.0 * u * (1.0 - u);
}

// How lit a spot `d` from the ink's edge is (negative inside): all the way inside, none a pixel
// outside — so the edge is anti-aliased at any size — and a soft glow past it that fades out at
// REACH. max, not a sum, so the glow never brightens the ink itself.
fn shade(d: f32) -> f32 {
  let edge = clamp(0.5 - d / M.px, 0.0, 1.0);
  let g = 1.0 - clamp(d / REACH, 0.0, 1.0);
  return max(edge, GLOW * g * g);
}

/* ------------------------------------------------------------------ the fields (bake, melt) -- */

struct Cover {
  @builtin(position) clip: vec4f,
  // the clip position, interpolated: at a pixel's centre it is exactly that centre
  @location(0) c: vec2f,
  // a bake's drawing: where its first point is in the buffer (the draw's first instance)
  @location(1) @interpolate(flat) firstPoint: u32,
}

// one triangle over the whole target
@vertex
fn field(@builtin(vertex_index) v: u32, @builtin(instance_index) firstPoint: u32) -> Cover {
  let p = vec2f(f32((v << 1u) & 2u), f32(v & 2u)) * 2.0 - 1.0;
  var o: Cover;
  o.clip = vec4f(p, 0.0, 1.0);
  o.c = p;
  o.firstPoint = firstPoint;
  return o;
}

// A drawing's ink field: how far each texel's centre is from its nearest pen-down segment, less
// that stroke's radius — fieldAt in morph.ts, the same sum. The target is the square itself, so
// its texel centres are the ones inkField uses: -1 + (i + ½)·2/size, rows from the top (y down).
// ⚠️ THE DRAWING IS FOUND BY THE INSTANCE, NOT THE UNIFORM: every keyframe is baked in one command
// buffer, and a uniform written before it holds one value for all of them — the step on show. A
// drawing with ink always has POINTS points; an empty pad is never baked (keySource in morph.ts).
@fragment
fn bake(v: Cover) -> @location(0) vec4f {
  let p = vec2f(v.c.x, -v.c.y);
  let base = v.firstPoint;
  var d = FAR;
  // the last point is never ink — a pen always lifts at the end — so it starts no segment
  for (var k = 0u; k + 1u < POINTS; k++) {
    let a = points[base + k];
    if (a.down == 0.0) {
      continue;
    }
    d = min(d, to_segment(p, a.p, points[base + k + 1u].p) - a.radius);
  }
  return vec4f(d, 0.0, 0.0, 1.0);
}

// A baked field anywhere on the stage. Inside the square it is the texture; outside, the edge's
// value plus the way still to go — a field grows by at most the distance moved, so a stroke along
// the pad's edge keeps its round end and does not smear sideways across the whole stage, which is
// what clamping alone would draw.
fn fieldAt(layer: u32, p: vec2f) -> f32 {
  let q = clamp(p, vec2f(-1.0), vec2f(1.0));
  return textureSampleLevel(fields, lin, (q + 1.0) * 0.5, layer, 0.0).r + length(p - q);
}

// MELT: the step's two fields mixed, less the bulge — melt() in morph.ts. An empty pad's end reads
// the other end's field (meltLayers), so it fades in place as a glide does.
// ⚠️ THE BULGE IS WHAT KEEPS THE MIDDLE OF A MELT FROM BEING EMPTY. Halfway between two thin lines
// a distance apart, both fields read about half that distance less the pen, so their mix is above
// zero everywhere and the middle frames would be blank. Taking bulge × hump(t) off fattens every
// frame between the ends just enough to bridge that gap, and does nothing at either end, so the
// first frame is still A and the last still B. meltBulge works out how much each pair needs.
@fragment
fn melt(v: Cover) -> @location(0) vec4f {
  let p = vec2f(v.c.x / M.scale.x, -v.c.y / M.scale.y);
  let d = mix(fieldAt(M.layerA, p), fieldAt(M.layerB, p), M.t) - M.bulge * hump(M.t);
  let k = shade(d) * clamp(mix(M.inkA, M.inkB, M.t), 0.0, 1.0);
  return vec4f(M.colour.rgb * k, 1.0);
}

/* ------------------------------------------------------------------------------- glide -- */

struct Seg {
  @builtin(position) clip: vec4f,
  // this spot, in drawing units
  @location(0) q: vec2f,
  // the segment, its pen and its ink — the same at every corner
  @location(1) @interpolate(flat) a: vec2f,
  @location(2) @interpolate(flat) b: vec2f,
  @location(3) @interpolate(flat) r: f32,
  @location(4) @interpolate(flat) ink: f32,
}

// GLIDE: instance i is segment i, from point i to point i + 1, both mixed t of the way from the
// step's A to its B — frameAt in morph.ts. Its six vertices are a box round the capsule, grown by
// the glow's reach and a pixel, so the fragment below has every spot it could light and few it
// could not.
@vertex
fn segment(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Seg {
  let a0 = 2u * M.step * POINTS; // this step's A; its B is the POINTS after
  let b0 = a0 + POINTS;
  let j = min(i + 1u, M.n - 1u); // the last point's segment ends where it starts
  let pa = points[a0 + i];
  let pb = points[b0 + i];
  let a = mix(pa.p, pb.p, M.t);
  let b = mix(points[a0 + j].p, points[b0 + j].p, M.t);
  // ⚠️ CLAMPED, because Overshoot's t of -0.1 or 1.1 mixes past both ends: the points should go
  // past B — that is the point of it — but a pen below no width or ink above all of it should not
  let r = max(0.0, mix(pa.radius, pb.radius, M.t));
  // a segment that is ink on one side only fades with t rather than popping in or out
  let ink = clamp(mix(pa.down, pb.down, M.t), 0.0, 1.0) * clamp(mix(M.inkA, M.inkB, M.t), 0.0, 1.0);

  var o: Seg;
  if (ink <= 0.0) {
    // nothing to draw: six corners in one spot outside the screen are no triangle at all
    o.clip = vec4f(2.0, 2.0, 0.0, 1.0);
    return o;
  }
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[v];
  let ab = b - a;
  let len = length(ab);
  let along = select(vec2f(1.0, 0.0), ab / len, len > 1e-6);
  let across = vec2f(-along.y, along.x);
  let e = r + REACH + M.px;
  let q = select(a, b, corner.x > 0.0) + (along * corner.x + across * corner.y) * e;
  o.clip = vec4f(q.x * M.scale.x, -q.y * M.scale.y, 0.0, 1.0);
  o.q = q;
  o.a = a;
  o.b = b;
  o.r = r;
  o.ink = ink;
  return o;
}

// The capsule: lit by its distance from the segment, less the pen. The pipeline blends with max,
// so where segments overlap — every joint, and a stroke crossing itself — the ink is as bright as
// one segment, never darker and never burnt to white.
@fragment
fn ink(s: Seg) -> @location(0) vec4f {
  let k = shade(to_segment(s.q, s.a, s.b) - s.r) * s.ink;
  return vec4f(M.colour.rgb * k, 1.0);
}
