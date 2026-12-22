// @vitest-environment happy-dom
/**
 * "What your GPU reports", from an adapter that says nothing about itself.
 *
 * `GPUAdapter.info` arrived in Chrome and Edge 127; WebGPU itself shipped in 113 (121 on Android),
 * and TypeScript's lib types `info` as always there. Read without a guard, the report's TypeError
 * was thrown inside the stage's start and came out as every WebGPU toy's own failure: "Something
 * went wrong setting it up: Cannot read properties of undefined (reading 'vendor')".
 *
 * The real Lab, opened on the swarm, with a navigator.gpu double whose adapter has no `info`. The
 * double's device builds nothing, so the swarm itself fails here whatever the report does — what
 * is asked is only what the report says and whether it was the report that failed the toy.
 */
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GpuLab } from './GpuLab'

beforeEach(() => {
  localStorage.clear()
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: {
      getPreferredCanvasFormat: () => 'bgra8unorm',
      requestAdapter: async () => ({
        features: new Set<string>(['timestamp-query']),
        limits: {
          maxBufferSize: 1 << 28,
          maxStorageBufferBindingSize: 1 << 27,
          maxComputeWorkgroupsPerDimension: 65535,
          maxComputeInvocationsPerWorkgroup: 256,
          maxComputeWorkgroupStorageSize: 16384,
          maxTextureDimension2D: 8192,
          maxBindGroups: 4,
        },
        requestDevice: async () => {
          const d = new EventTarget() as EventTarget & { lost: Promise<unknown>; destroy(): void }
          d.lost = new Promise(() => {})
          d.destroy = () => {}
          return d
        },
      }),
    },
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === 'webgpu' ? { configure() {}, unconfigure() {} } : null) as never)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('reports an adapter that says nothing about itself as saying nothing, and fails no toy', async () => {
  render(<GpuLab />)
  await act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
  })
  expect(document.querySelector('[aria-pressed="true"][data-toy]')?.getAttribute('data-toy')).toBe(
    'swarm',
  )
  expect(document.querySelector('.lab-veil')?.textContent ?? '').not.toMatch(/vendor/)
  const report = document.querySelector('.lab-report')
  expect(report?.querySelector('summary')?.textContent).toBe('What your GPU reports')
  const facts = Object.fromEntries(
    [...(report?.querySelectorAll('.lab-fact') ?? [])].map((f) => [
      f.querySelector('dt')?.textContent,
      f.querySelector('dd')?.textContent,
    ]),
  )
  expect(facts.Vendor).toBe('not said')
  expect(facts.Architecture).toBe('not said')
  expect(facts).not.toHaveProperty('Description')
  expect(report?.textContent).toContain('timestamp-query')
})
