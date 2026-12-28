// Lenia — Bert Chan's continuous Game of Life — what the step and the draw both read. Joined in
// front of lenia-step.wgsl and lenia-draw.wgsl by leniaEngine.ts, split for the reason Life's
// shaders are: the step writes the field and the draw may only read it.
//
// Every cell holds one number from 0 to 1. Each step a cell weighs the cells in a ring around it
// (the kernel, a list of taps worked out in lenia.ts), asks how close that weighted sum is to the
// species' sweet spot, and grows toward 1 if it is close or fades toward 0 if it is not.
//
// ⚠️ `Lenia` AND `Dab` ARE PACKED BY HAND IN lenia.ts (`LENIA`, `DAB`); lenia.test.ts lays both
// structs out from this source by WGSL's own rules and compares.

struct Lenia {
  cols: u32,
  rows: u32,
  taps: u32, // how many kernel taps the step sums
  dabs: u32, // how many brush dabs the paint pass applies
  mu: f32, // the weighted sum a cell grows best at
  sigma: f32, // how far from mu it may stray and still grow
  dt: f32, // 1 / T: how far one step moves a cell toward what its growth says
  spray: f32, // the seed brush: the chance a cell gets noise, 2 mu so the noise averages mu
  view: vec2f, // the canvas, in device pixels
  c0: vec4f, // the palette: four stops, colour in rgb and where it sits (0 to 1) in w
  c1: vec4f,
  c2: vec4f,
  c3: vec4f,
}

// a brush dab, in cells: what kind (0 seed, 1 disc, 2 erase), and the seed of a seed dab's noise
struct Dab {
  at: vec2f,
  r: f32,
  kind: u32,
  seed: u32,
}

// ⚠️ MIRRORED BY `hash32` IN lenia.ts, bit for bit: the browser check reads back a seed dab and
// compares it with the CPU's copy, which only agrees if this is the same function. Chris
// Wellons' lowbias32.
fn hash32(v: u32) -> u32 {
  var x = v;
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
