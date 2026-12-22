import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { touchOnly } from '../ui/pointerKind'
import { LabStage } from './LabStage'
import {
  BRUSHES,
  BRUSH_SIZE,
  PALETTES,
  SPECIES,
  SPEED,
  SPECIES_IDS,
  fieldFor,
  strokeDabs,
  type BrushKind,
  type Dab,
  type SpeciesId,
} from './lenia'
import { createLenia, type LeniaEngine, type LeniaInput } from './leniaEngine'
import { toCell } from './life'

type Props = {
  running: boolean
  setRunning: (r: boolean | ((r: boolean) => boolean)) => void
  onAdapter: (adapter: GPUAdapter, format: GPUTextureFormat) => void
}

const BRUSH_IDS = Object.keys(BRUSHES) as BrushKind[]

/**
 * Lenia — Bert Chan's continuous Game of Life. A field of soft values where blobs hatch from
 * painted noise and, depending on the species, swim off, pulse in place or spread into a reef.
 *
 * ⚠️ CHOOSING A SPECIES SCATTERS FRESH SEEDS FOR IT. A field grown under one rule is noise to
 * another: it mostly dies within a second or bursts into a lattice, and either way says nothing
 * about the species just picked. docs/OPEN-DECISIONS.md §40 records the call. So the wipe is
 * said aloud and in the hint, and pressing the species already chosen does nothing: Scatter is
 * the one way to re-seed on purpose.
 */
export function LeniaDemo({ running, setRunning, onAdapter }: Props) {
  const engineRef = useRef<LeniaEngine | null>(null)
  const [live, setLive] = useState(false)
  const [grid, setGrid] = useState({ cols: 0, rows: 0 })
  const [species, setSpecies] = useState<SpeciesId>('drifters')
  const [palette, setPalette] = useState(0)
  const [brush, setBrush] = useState<BrushKind>('seed')
  const [size, setSize] = useState(BRUSH_SIZE.first)
  const [speed, setSpeed] = useState(SPEED.first)
  /** what a screen reader is told when a choice changes what is on screen */
  const [note, setNote] = useState('')
  const runningRef = useRef(running)
  runningRef.current = running

  const input = useRef<LeniaInput>({ species: SPECIES.drifters, palette: 0, steps: SPEED.first })
  const i = input.current
  i.species = SPECIES[species]
  i.palette = palette
  i.steps = speed
  const brushRef = useRef(brush)
  brushRef.current = brush
  const sizeRef = useRef(size)
  sizeRef.current = size
  /** where each finger or the mouse last painted, in cells, so a drag lays a line */
  const held = useRef(new Map<number, readonly [number, number]>())

  /* ⚠️ NOTHING REACHES THE ENGINE UNLESS THE STAGE IS LIVE. Behind LabStage's veil the device has
     reported an error (and LabStage's loop has stopped feeding it) or been taken away, and a key
     or a stroke must not go on submitting work to it. The controls go with the veil; the room's
     keys and the canvas's pointer do not, so they ask here. */
  const engine = () => (live ? engineRef.current : null)

  /* a still field does not draw itself, so anything that changes it must */
  const redraw = () => {
    if (!runningRef.current) engine()?.frame(false, i)
  }

  const paintAt = (e: PointerEvent<HTMLCanvasElement>, first: boolean) => {
    const eng = engine()
    if (!eng) return
    const r = e.currentTarget.getBoundingClientRect()
    const { cols, rows } = eng.grid
    const at = toCell(e.clientX - r.left, e.clientY - r.top, r.width, r.height, cols, rows)
    const from = held.current.get(e.pointerId)
    held.current.set(e.pointerId, at)
    const radius = sizeRef.current
    const kind = brushRef.current
    const points = first || !from ? [at] : strokeDabs(from, at, Math.max(1, radius * 0.35))
    if (!points.length) return
    eng.paint(
      points.map(
        ([x, y]): Dab => ({ x, y, r: radius, kind, seed: (Math.random() * 2 ** 32) >>> 0 }),
      ),
    )
    redraw()
  }

  const act = {
    toggle: () => setRunning((r) => !r),
    step: () => {
      if (runningRef.current) return
      engine()?.stepOnce()
      redraw()
    },
    scatter: () => {
      engine()?.scatter(SPECIES[species])
      redraw()
      setNote(`Fresh seeds scattered for ${SPECIES[species].name}.`)
    },
    clear: () => {
      engine()?.clear()
      redraw()
      setNote('The field is empty.')
    },
    species: (id: SpeciesId) => {
      if (id === species) return
      setSpecies(id)
      i.species = SPECIES[id]
      engine()?.scatter(SPECIES[id])
      redraw()
      setNote(
        `${SPECIES[id].name}: the field is wiped and fresh seeds scattered. ${SPECIES[id].says}`,
      )
    },
    palette: (k: number) => {
      setPalette(k)
      i.palette = k
      redraw()
      setNote(`Colours: ${PALETTES[k].name}.`)
    },
    brush: (b: BrushKind) => {
      setBrush(b)
      setNote(`Brush: ${BRUSHES[b].name}.`)
    },
  }

  /** what a key does in the room, or null when it is not one of the room's */
  const keyAction = (k: string): (() => void) | null => {
    if (k === ' ') return act.toggle
    if (k === 'n' || k === 'arrowright') return act.step
    if (k === 'r') return act.scatter
    if (k === 'c') return act.clear
    if (k === 'b')
      return () => act.brush(BRUSH_IDS[(BRUSH_IDS.indexOf(brush) + 1) % BRUSH_IDS.length])
    if (k === 'p') return () => act.palette((palette + 1) % PALETTES.length)
    if (/^[1-9]$/.test(k) && Number(k) <= SPECIES_IDS.length)
      return () => act.species(SPECIES_IDS[Number(k) - 1])
    return null
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // a key meant for a control inside (Space on a button) is that control's
    if (e.altKey || e.ctrlKey || e.metaKey || e.target !== e.currentTarget) return
    const action = keyAction(e.key.toLowerCase())
    if (!action) return
    /* ⚠️ CLAIMED EVEN BEHIND THE VEIL, AND THEN NOTHING. The site walks its sections with the
       arrow keys unless a key was already answered (App.tsx), so a room that stopped claiming
       → when its stage broke would send somebody pressing Step off the page. But nothing is
       live to act on: a Space would flip running and LabStage's pause would draw, and a P
       would announce colours nobody can see. */
    e.preventDefault()
    if (live) action()
  }

  return (
    <div className="lab-keys" tabIndex={0} onKeyDown={onKey} aria-label="Lenia">
      <LabStage
        label="Lenia: soft glowing creatures that hatch from painted noise and swim, pulse or spread"
        running={running}
        onAdapter={onAdapter}
        onLive={setLive}
        make={async ({ device, context, format, canvas }) => {
          const g = fieldFor(canvas.clientWidth, canvas.clientHeight)
          setGrid(g)
          const eng = await createLenia(
            device,
            context,
            format,
            canvas,
            g.cols,
            g.rows,
            input.current.species,
          )
          engineRef.current = eng
          return {
            frame: (dt) => eng.frame(dt > 0, input.current),
            destroy: () => {
              eng.destroy()
              engineRef.current = null
            },
          }
        }}
        onPointerDown={(e) => paintAt(e, true)}
        onPointerMove={(e) => {
          if (held.current.has(e.pointerId)) paintAt(e, false)
        }}
        onPointerUp={(e) => {
          held.current.delete(e.pointerId)
        }}
      />

      {live && (
        <div className="lab-controls">
          <button className="btn" onClick={act.toggle}>
            {running ? '⏸ Pause' : '▶ Run'}
          </button>
          <button className="btn btn-ghost" onClick={act.step} disabled={running}>
            Step
          </button>
          <button className="btn btn-ghost" onClick={act.scatter}>
            🎲 Scatter
          </button>
          <button className="btn btn-ghost" onClick={act.clear}>
            Clear
          </button>
          <div className="lab-group" role="group" aria-label="Species">
            {SPECIES_IDS.map((id) => (
              <button
                key={id}
                className="btn btn-ghost"
                aria-pressed={species === id}
                onClick={() => act.species(id)}
              >
                {SPECIES[id].name}
              </button>
            ))}
          </div>
          <div className="lab-group" role="group" aria-label="Brush">
            {BRUSH_IDS.map((b) => (
              <button
                key={b}
                className="btn btn-ghost"
                aria-pressed={brush === b}
                onClick={() => act.brush(b)}
              >
                {BRUSHES[b].name}
              </button>
            ))}
          </div>
          <div className="lab-group" role="group" aria-label="Colour">
            {PALETTES.map((p, k) => (
              <button
                key={p.name}
                className="btn btn-ghost"
                aria-pressed={palette === k}
                onClick={() => act.palette(k)}
              >
                {p.name}
              </button>
            ))}
          </div>
          <label className="appearance-slider lab-flow">
            <span className="muted">Brush size</span>
            <input
              type="range"
              min={BRUSH_SIZE.min}
              max={BRUSH_SIZE.max}
              step={1}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
            />
            <span className="appearance-slider-val">{size}</span>
          </label>
          <label className="appearance-slider lab-flow">
            <span className="muted">Speed</span>
            <input
              type="range"
              min={SPEED.min}
              max={SPEED.max}
              step={1}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
            />
            <span className="appearance-slider-val">{speed}×</span>
          </label>
        </div>
      )}

      {live && (
        <p className="muted lab-hint">
          {BRUSHES[brush].does} {SPECIES[species].says} Picking another species starts the field
          afresh. {running ? 'Pause to step one generation at a time. ' : ''}
          {grid.cols.toLocaleString()} × {grid.rows.toLocaleString()} cells, {speed}{' '}
          {speed === 1 ? 'step' : 'steps'} a frame.
          {/* a phone has no keys to press, so it is not told about them */}
          {!touchOnly() &&
            ' Keys, once it has focus: Space runs or pauses, N steps, R scatters, C clears, 1–4 pick a species, B the brush, P the colours.'}
        </p>
      )}
      <p className="sr-only" aria-live="polite">
        {note}
      </p>
    </div>
  )
}
