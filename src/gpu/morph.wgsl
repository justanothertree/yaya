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
// and a fourth for one look: splat + pool, then field + liquid, GLIDE IN LIQUID (morphLook.ts).
// Every other look is a branch on M.look inside the entry points above, and SOFT's branch is the
// code this file ran before there was a choice — and the stage was read back opening on the same
// bytes (38h). What each look draws is scripts/morph-looks-readback.mjs's to check, since nothing
// in vitest runs this file: run it before changing anything a look is made of.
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
  look: u32, // LOOK_CODE: SOFT, CLEAN, NEON or LIQUID below
}

@group(0) @binding(0) var<uniform> M: Morph;
@group(0) @binding(1) var<storage, read> points: array<Point>;
@group(0) @binding(2) var lin: sampler;
// every keyframe's field, one layer each, chosen per step by M.layerA and M.layerB
@group(0) @binding(3) var fields: texture_2d_array<f32>;
// GLIDE IN LIQUID: every segment's share of the pool, added up (splat, pool), read by liquid
@group(0) @binding(4) var puddle: texture_2d<f32>;

// morph.ts's FAR: further than anything in the square is from anything else in it
const FAR = 4.0;
// morph.ts's POINTS: how many points each side of a step takes in the buffer, drawn or not
const POINTS = 256u;
// the glow round the ink: how bright at the ink's edge (the ink is 1), and how far out, in drawing
// units, it has faded to nothing. Nothing reaches past REACH, so a segment's quad stops there.
const GLOW = 0.3;
const REACH = 0.06;

// the looks (LOOK_CODE in morph.ts)
const SOFT = 0u;
const CLEAN = 1u;
const NEON = 2u;
const LIQUID = 3u;

// NEON: the halo, NEON_GLOW of the ink at its edge (SOFT's glow is GLOW) and fading out at
// NEON_REACH (SOFT's at REACH) — twice as bright and nearly three times as far — and the core,
// white over most of the ink but its rim: NEON_WHITE of the way to white once NEON_CORE inside
const NEON_GLOW = 0.65;
const NEON_REACH = 0.16;
const NEON_CORE = 0.03;
const NEON_WHITE = 0.85;

// LIQUID: the pool's numbers, from morphLook.ts (morph.test.ts reads them from here): a stroke's
// share reaches LIQUID_SPREAD pens from its line, a lone stroke's edge reads LIQUID_EDGE, its line
// is carried on LIQUID_EXTEND reaches past each end, and a tap is LIQUID_DOT of the kernel at its
// spot. The pool is POOL texels across 2·POOL_SPAN drawing units.
const LIQUID_SPREAD = 3.0;
const LIQUID_EDGE = 0.7945979;
const LIQUID_EXTEND = 0.6081164;
const LIQUID_DOT = 1.005663;
const POOL_SPAN = 1.5;
const POOL_TEXEL = 0.005859375; // 2·POOL_SPAN / POOL
const FIELD_TEXEL = 0.0078125; // 2 / FIELD (morphEngine.ts): a melt field's texel
// the light on a liquid: from the top left and in front (y is down here), the half-way vector
// between it and the eye for the highlight, how much is lit with no light on it, and how tight
// and how bright the highlight is. BEAD is how far in from its edge a liquid is flat on top.
const LIGHT = vec3f(-0.48, -0.6, 0.64);
const HALF = vec3f(-0.26503, -0.3313, 0.90554);
const AMBIENT = 0.45;
const SHINE = 32.0;
const SHINE_K = 0.85;
const BEAD = 0.04;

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

// How far past the ink's edge the look on show lights anything, in drawing units: a segment's
// quad stops there. CLEAN lights nothing past it but its anti-aliased pixel.
fn glowReach() -> f32 {
  if (M.look == CLEAN) {
    return 0.0;
  }
  if (M.look == NEON) {
    return NEON_REACH;
  }
  return REACH;
}

// The colour a spot `d` from the ink's edge is in the look on show, `ink` of the way in.
// ⚠️ SOFT IS colour · (shade · ink), BRACKETED AS IT ALWAYS WAS — as insurance, not as the proof.
// What shows the stage opens on the bytes it did before the looks is reading it back (38h). Here,
// on SwiftShader, (colour · shade) · ink read back identical too, over all 66 frames: at the
// opening the ink is exactly 1, and a last bit mid-step is lost in the 8-bit canvas. Another GPU
// may round differently, so the brackets stay — and the readback is what to trust.
fn paint(d: f32, ink: f32) -> vec3f {
  if (M.look == CLEAN) {
    return M.colour.rgb * (clamp(0.5 - d / M.px, 0.0, 1.0) * ink);
  }
  if (M.look == NEON) {
    let edge = clamp(0.5 - d / M.px, 0.0, 1.0);
    let core = mix(M.colour.rgb, vec3f(1.0), NEON_WHITE * smoothstep(0.0, NEON_CORE, -d));
    let g = 1.0 - clamp(d / NEON_REACH, 0.0, 1.0);
    // max, as everywhere here: the halo never brightens the core
    return max(core * edge, M.colour.rgb * (NEON_GLOW * g * g)) * ink;
  }
  return M.colour.rgb * (shade(d) * ink);
}

// LIQUID: a spot `d` from the edge of a liquid (negative inside) whose way out is `away` (any
// length), lit as a bead — curved down to its edge, flat once BEAD in — by one light and its
// highlight. Anti-aliased at the edge as the ink is in every look.
fn bead(d: f32, away: vec2f) -> vec3f {
  let edge = clamp(0.5 - d / M.px, 0.0, 1.0);
  let tilt = 2.0 * (1.0 - clamp(-d / BEAD, 0.0, 1.0));
  let o = away * inverseSqrt(max(dot(away, away), 1e-24));
  let n = normalize(vec3f(o * tilt, 1.0));
  let lit = AMBIENT + (1.0 - AMBIENT) * max(dot(n, LIGHT), 0.0);
  let shine = SHINE_K * pow(max(dot(n, HALF), 0.0), SHINE);
  return (M.colour.rgb * lit + vec3f(shine)) * edge;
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
fn meltAt(p: vec2f) -> f32 {
  return mix(fieldAt(M.layerA, p), fieldAt(M.layerB, p), M.t) - M.bulge * hump(M.t);
}

// MELT IN LIQUID is the melt's own shape, lit as a liquid: its way out is the field's slope, three
// field texels either side — one drew every crease of the mixed field (where its nearest stroke
// changes) as a hard fold in the light, and three soften them to a ridge. (A field is a distance,
// so two strokes side by side do not merge here as they do in Glide — morphLook.ts.)
@fragment
fn melt(v: Cover) -> @location(0) vec4f {
  let p = vec2f(v.c.x / M.scale.x, -v.c.y / M.scale.y);
  let d = meltAt(p);
  let ink = clamp(mix(M.inkA, M.inkB, M.t), 0.0, 1.0);
  if (M.look == LIQUID) {
    // past the anti-aliased pixel a bead is nothing, whatever its slope — and the slope is four
    // more melts, so it is only asked for where it can show
    if (d >= 0.5 * M.px) {
      return vec4f(0.0, 0.0, 0.0, 1.0);
    }
    let e = vec2f(3.0 * FIELD_TEXEL, 0.0);
    let away = vec2f(meltAt(p + e) - meltAt(p - e), meltAt(p + e.yx) - meltAt(p - e.yx));
    return vec4f(bead(d, away) * ink, 1.0);
  }
  return vec4f(paint(d, ink), 1.0);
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
  let e = r + glowReach() + M.px;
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
  return vec4f(paint(to_segment(s.q, s.a, s.b) - s.r, s.ink), 1.0);
}

/* ---------------------------------------------------------------------- glide in liquid -- */

struct Drop {
  @builtin(position) clip: vec4f,
  // this spot, in drawing units
  @location(0) q: vec2f,
  // the segment and how far its share reaches — the same at every corner
  @location(1) @interpolate(flat) a: vec2f,
  @location(2) @interpolate(flat) b: vec2f,
  @location(3) @interpolate(flat) spread: f32,
  @location(4) @interpolate(flat) ink: f32,
  // reaches the line is carried on past a and past b, and how much of a tap's dot sits at a
  @location(5) @interpolate(flat) ends: vec3f,
}

// how far the pen lifts after point k of the step on show, at its t: 1 at a stroke's last point
fn lifts(a0: u32, b0: u32, k: u32) -> f32 {
  return 1.0 - clamp(mix(points[a0 + k].down, points[b0 + k].down, M.t), 0.0, 1.0);
}

// point k of the step on show, at its t
fn at(a0: u32, b0: u32, k: u32) -> vec2f {
  return mix(points[a0 + k].p, points[b0 + k].p, M.t);
}

// What the end of a stroke at point k gets, `r` its pen: how far its line is carried on (x, a
// share of LIQUID_EXTEND) and how much of a dot it is (y, a share of LIQUID_DOT). An end on its own
// is carried on in full. An end that meets the stroke's other end is not: a loop's line runs on
// through the join and needs no end, and a tap — both ends one spot, and no length — is a dot.
// ⚠️ WITHOUT THIS, EVERY LOOP HAS A LUMP: a closed square's start and end are one spot, and each
// carried on past it, on a line that never stopped, swelled it to more than twice its width (the
// opening square, 22 Dec 2026). Walks the stroke from k, forwards from a start or backwards from
// an end, to the point where the pen lifts; smooth in both, so a stroke that opens, closes or
// grows from a tap as it morphs changes gradually. morphLook.ts's `loose`, the same walk.
fn loose(a0: u32, b0: u32, k: u32, forwards: bool, r: f32) -> vec2f {
  var j = k;
  var len = 0.0;
  for (var walked = 0u; walked < POINTS; walked++) {
    if (forwards) {
      if (j + 1u >= M.n || lifts(a0, b0, j) >= 0.5) {
        break;
      }
      len += distance(at(a0, b0, j), at(a0, b0, j + 1u));
      j++;
    } else {
      if (j == 0u || lifts(a0, b0, j - 1u) >= 0.5) {
        break;
      }
      len += distance(at(a0, b0, j), at(a0, b0, j - 1u));
      j--;
    }
  }
  let met = 1.0 - smoothstep(0.0, r, distance(at(a0, b0, k), at(a0, b0, j)));
  return vec2f(1.0 - met, met * (1.0 - smoothstep(0.0, r, len)));
}

// SPLAT: segment i of the glide frame — the same a, b, pen and ink as `segment` — as a box round
// everywhere its share of the pool reaches, in the pool's own square (y flipped once, here).
@vertex
fn splat(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Drop {
  let a0 = 2u * M.step * POINTS;
  let b0 = a0 + POINTS;
  let j = min(i + 1u, M.n - 1u);
  let pa = points[a0 + i];
  let pb = points[b0 + i];
  let a = mix(pa.p, pb.p, M.t);
  let b = mix(points[a0 + j].p, points[b0 + j].p, M.t);
  let r = max(0.0, mix(pa.radius, pb.radius, M.t));
  // ⚠️ THE PEN'S OWN FADE, NOT THE DRAWING'S. A segment that is ink on one side only shares less
  // as it fades, so a bridge between strokes thins and parts as a liquid does. A whole drawing
  // fading to an empty pad is `liquid`'s to dim instead: a pool times its fade drops below 1
  // everywhere once the fade is under 0.75, and Glide in Liquid went blank from a quarter of the
  // way to an empty pad while every other look, and Melt in Liquid, still showed it at half ink.
  let ink = clamp(mix(pa.down, pb.down, M.t), 0.0, 1.0);

  var o: Drop;
  if (ink <= 0.0 || r <= 0.0) {
    o.clip = vec4f(2.0, 2.0, 0.0, 1.0);
    return o;
  }
  // where a stroke starts — the first point, or the one after the pen lifted — its line is carried
  // on back past a, or it is a tap's dot; where it ends, carried on past b. In the middle of a
  // stroke neither, and at a loop's join neither (loose).
  var start = 1.0;
  if (i > 0u) {
    start = lifts(a0, b0, i - 1u);
  }
  var first = vec2f(0.0);
  if (start > 0.0) {
    first = start * loose(a0, b0, i, true, r);
  }
  let end = lifts(a0, b0, j);
  var last = vec2f(0.0);
  if (end > 0.0) {
    last = end * loose(a0, b0, j, false, r);
  }
  let spread = r * LIQUID_SPREAD;
  let before = first.x * LIQUID_EXTEND;
  let after = last.x * LIQUID_EXTEND;
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[v];
  let ab = b - a;
  let len = length(ab);
  let along = select(vec2f(1.0, 0.0), ab / len, len > 1e-6);
  let across = vec2f(-along.y, along.x);
  let e = spread + POOL_TEXEL;
  // the box reaches past a and b as far as the line is carried on, and a reach and a texel more
  let ends = select(a - along * (before * spread), b + along * (after * spread), corner.x > 0.0);
  let q = ends + (along * corner.x + across * corner.y) * e;
  o.clip = vec4f(q.x / POOL_SPAN, -q.y / POOL_SPAN, 0.0, 1.0);
  o.q = q;
  o.a = a;
  o.b = b;
  o.spread = spread;
  o.ink = ink;
  o.ends = vec3f(before, after, first.y);
  return o;
}

// ∫₀ˣ (c − s²)² ds: the kernel (1 − u²)² summed along a line, at c = 1 − (the distance from it)²
fn summed(c: f32, x: f32) -> f32 {
  let x2 = x * x;
  return x * (c * c - (2.0 / 3.0) * c * x2 + x2 * x2 / 5.0);
}

// POOL: this segment's share at this spot, ADDED to every other segment's by the pipeline's blend.
// ⚠️ SUMMED ALONG THE SEGMENT EXACTLY, NOT TAKEN AT ITS NEAREST POINT: a stroke is cut into however
// many of the 256 points its length earns, and a share per point would make a stroke drawn beside
// a long one (fewer points) thinner than the same stroke alone. Summed, a line is the same pool
// however it was cut — liquidAt in morphLook.ts, the same sum. A segment of no length runs across;
// it only matters to a tap, which is carried on neither way. 1 is the edge.
@fragment
fn pool(s: Drop) -> @location(0) vec4f {
  let w = (s.q - s.a) / s.spread;
  let len = length(s.b - s.a) / s.spread;
  let u = select(vec2f(1.0, 0.0), (s.b - s.a) / (len * s.spread), len > 1e-6);
  let s0 = dot(w, u);
  let c = 1.0 - max(dot(w, w) - s0 * s0, 0.0);
  var f = 0.0;
  if (c > 0.0) {
    let lo = max(-s0 - s.ends.x, -sqrt(c));
    let hi = min(len - s0 + s.ends.y, sqrt(c));
    if (hi > lo) {
      f = summed(c, hi) - summed(c, lo);
    }
  }
  let k = max(1.0 - dot(w, w), 0.0);
  f += s.ends.z * LIQUID_DOT * k * k;
  return vec4f(f * s.ink / LIQUID_EDGE, 0.0, 0.0, 1.0);
}

fn puddleAt(p: vec2f) -> f32 {
  return textureSampleLevel(puddle, lin, (p / POOL_SPAN + 1.0) * 0.5, 0.0).r;
}

// LIQUID: inked wherever the pool reaches 1. How far a spot is from that edge is the pool's
// shortfall over its slope — exact at the edge, which is where the anti-aliasing needs it — and
// the slope, a texel either side, is the way in, so the way out is the other way.
@fragment
fn liquid(v: Cover) -> @location(0) vec4f {
  let p = vec2f(v.c.x / M.scale.x, -v.c.y / M.scale.y);
  // ⚠️ A SPOT NO STROKE REACHES IS NO LIQUID, and asks nothing more. This pass covers the pool's
  // whole square (the engine cuts it to that), where the ink in every other look covers only
  // itself, and most of the square is far from any stroke: one read there, not five. Where the
  // pool is 0 its slope is a kernel's last whisper, so the edge is pixels away and the bead below
  // would be 0 too — the same bytes, read back (38m).
  if (puddleAt(p) <= 0.0) {
    return vec4f(0.0, 0.0, 0.0, 1.0);
  }
  let e = vec2f(POOL_TEXEL, 0.0);
  let slope = vec2f(puddleAt(p + e) - puddleAt(p - e), puddleAt(p + e.yx) - puddleAt(p - e.yx)) /
    (2.0 * POOL_TEXEL);
  let d = (1.0 - puddleAt(p)) / max(length(slope), 1e-3);
  // the drawing's own fade, as in every look: its colour, never its shape (splat)
  return vec4f(bead(d, -slope) * clamp(mix(M.inkA, M.inkB, M.t), 0.0, 1.0), 1.0);
}
