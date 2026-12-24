import { describe, expect, it } from 'vitest'
import { wgslLayout } from './wgslLayout'

/*
 * wgslLayout is the second opinion every hand-packed uniform in the Lab is checked against, so the
 * one thing it may never do is pass over a member it cannot read: the struct would be laid out
 * without it and agree with a table that was missing it too.
 */
describe('wgslLayout reads every member or refuses', () => {
  it('lays a struct out by WGSL’s own rules, its last member read with or without a comma', () => {
    const src = `struct T {\n  a: u32,\n  b: vec3f, // a comment, with a comma\n  /* and, here, another */ c: f32,\n  d: vec2f\n}`
    expect(wgslLayout(src, 'T')).toEqual({
      offsets: { a: 0, b: 16, c: 28, d: 32 },
      bytes: 48,
      names: ['a', 'b', 'c', 'd'],
    })
  })
  it('throws on an array member, rather than laying out the rest as if it were not there', () => {
    /* measured on 29 Nov 2026 before this: `tail` at 8, where WGSL puts it at 544 */
    const src = `struct Trial {\n  dust: u32,\n  ghostCount: u32,\n  ghosts: array<vec4f, 33>,\n  tail: f32,\n}`
    expect(() => wgslLayout(src, 'Trial')).toThrow(/cannot read/)
  })
  it('throws on an attribute it does not apply, and on a type it does not know', () => {
    expect(() => wgslLayout('struct A {\n  @align(16) x: f32,\n}', 'A')).toThrow(/cannot read/)
    expect(() => wgslLayout('struct B {\n  x: mat3x3f,\n}', 'B')).toThrow(/does not know/)
    expect(() => wgslLayout('struct C {\n  x: f32,\n}', 'D')).toThrow(/no struct D/)
  })
})
