/**
 * A GPUDevice for asking an engine about its READBACKS, which are the part of an engine that
 * waits — and so the part where the world can change underneath it.
 *
 * Every call answers with something that answers every call, except buffers: those are real
 * bytes, and each keeps what WebGPU would make of it. Their `mapAsync` is held until the test
 * settles it, and is rejected, as WebGPU rejects it, when the buffer is unmapped or destroyed
 * first or when the device itself is destroyed (which is what LabStage does when somebody leaves
 * the toy). The range `getMappedRange()` hands back is DETACHED on unmap or destroy, as a real one
 * is, so an engine that reads its bytes after letting the buffer go reads nothing — the double
 * does not quietly forgive what the browser would not.
 *
 * Shaders, pipelines, encoders and passes are not modelled at all: nothing here draws.
 */

export type FakeBuffer = {
  readonly label: string
  readonly size: number
  /** the buffer's contents, for a test to fill in before it settles a map */
  readonly bytes: ArrayBuffer
  destroyed: boolean
  /** answer the map that is waiting: a yes, or the rejection a lost device gives */
  settle(ok: boolean): void
}

/** the usage and mode flags an engine reads at module scope; the values do not matter here */
export function gpuGlobals() {
  const g = globalThis as Record<string, unknown>
  const flags = new Proxy({}, { get: () => 1 })
  g.GPUBufferUsage = flags
  g.GPUTextureUsage = flags
  g.GPUShaderStage = flags
  g.GPUMapMode = { READ: 1, WRITE: 2 }
}

const abort = (why: string) => new DOMException(why, 'AbortError')

export function fakeDevice() {
  const buffers: FakeBuffer[] = []
  const waiting = new Set<(e: Error) => void>()
  /** anything at all: a function, an object, whatever is asked of it — and never a thenable */
  const any = (): unknown =>
    new Proxy(() => {}, {
      get: (_t, k) => (k === 'then' ? undefined : any()),
      apply: () => any(),
    })

  const createBuffer = ({ label = '', size }: { label?: string; size: number }) => {
    let bytes = new ArrayBuffer(size)
    let mapped = false
    let fail: ((e: Error) => void) | null = null
    let pass: (() => void) | null = null
    const letGo = (why: string) => {
      fail?.(abort(why))
      if (mapped) bytes = structuredClone(bytes, { transfer: [bytes] }) // detaches the old range
      mapped = false
    }
    const b = {
      label,
      size,
      get bytes() {
        return bytes
      },
      destroyed: false,
      settle(ok: boolean) {
        if (ok) pass?.()
        else fail?.(new DOMException('The device was lost.', 'OperationError'))
      },
      mapAsync: () =>
        new Promise<void>((resolve, reject) => {
          const done = () => {
            waiting.delete(reject)
            fail = pass = null
          }
          pass = () => {
            done()
            mapped = true
            resolve()
          }
          fail = (e) => {
            done()
            reject(e)
          }
          waiting.add(fail)
        }),
      getMappedRange: () => {
        if (!mapped) throw new DOMException('The buffer is not mapped.', 'OperationError')
        return bytes
      },
      unmap: () => letGo('Buffer was unmapped before mapping was resolved.'),
      destroy: () => {
        b.destroyed = true
        letGo('Buffer was destroyed before mapping was resolved.')
      },
    }
    buffers.push(b)
    return b
  }

  const device = new Proxy(
    {
      createBuffer,
      createComputePipelineAsync: async () => ({ getBindGroupLayout: () => ({}) }),
      createRenderPipelineAsync: async () => ({ getBindGroupLayout: () => ({}) }),
      destroy: () => {
        for (const reject of [...waiting]) reject(abort('Device was destroyed.'))
      },
    },
    { get: (t, k) => (k in t ? t[k as keyof typeof t] : k === 'then' ? undefined : any()) },
  ) as unknown as GPUDevice

  /** what an engine draws to, standing in for the canvas's context */
  const context = { getCurrentTexture: () => any() as GPUTexture }
  return { device, context, buffers }
}
