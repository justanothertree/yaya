// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Person } from '../types'
import { todayISO } from '../dates'

/**
 * The Log, from a keyboard and to a screen reader: what each control is called, which person is
 * chosen, and whether a column's 🗑 can be reached without a mouse.
 *
 * ⚠️ THE STORE PAINTS A SAVE AT ONCE, as the real one does, so deleting a column redraws the sheet
 * and "where focus went afterwards" is asked of the sheet as it then is.
 */
const board = vi.hoisted(() => {
  let state = { people: [], logs: [], movies: [], watchlist: [] } as unknown as CircuitState
  const subs = new Set<() => void>()
  return {
    get: () => state,
    set(next: CircuitState) {
      state = next
      for (const f of subs) f()
    },
    subscribe(f: () => void) {
      subs.add(f)
      return () => void subs.delete(f)
    },
  }
})
const { savePerson, said } = vi.hoisted(() => ({
  savePerson: vi.fn(async (p: Person) => {
    const s = board.get()
    board.set({ ...s, people: s.people.map((x) => (x.id === p.id ? p : x)) })
  }),
  said: vi.fn(),
}))
vi.mock('../store', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    useCircuit: () => useSyncExternalStore(board.subscribe, board.get),
    circuitStore: { savePerson, saveLog: async () => undefined, deleteLog: async () => undefined },
  }
})
vi.mock('../toast', () => ({ showToast: said }))
/* no Supabase: the signed-out sandbox, where every board can be changed */
vi.mock('../../finance/client', () => ({ getSupabaseClientOrNull: () => null }))
/* the photograph on a day is not this file's subject, and signed out it is never drawn */
vi.mock('../../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../picture', () => ({ setLogPicture: async () => null }))

const { Log } = await import('./Log')

const person = (id: string, name: string): Person => ({
  id,
  name,
  color: '#7c6af7',
  goal: 100,
  exercises: [
    { id: `${id}-push`, name: 'Pushups', unit: 'reps', mult: 1, cat: 'arms', col: 0, row: 0 },
    { id: `${id}-plank`, name: 'Plank', unit: 'min', mult: 10, cat: 'core', col: 0, row: 1 },
    { id: `${id}-run`, name: 'Run', unit: 'mi', mult: 32, cat: 'run', col: 1, row: 0 },
  ],
  colLabels: ['Body', 'Cardio'],
})
const ana = () => board.get().people.find((p) => p.id === 'ana')!
const button = (name: string | RegExp) => screen.getByRole('button', { name })
/** open a column's name for renaming, the way Enter on its heading does */
const rename = (column: string) => fireEvent.click(button(`Rename the ${column} column`))
const bin = () => screen.queryByRole('button', { name: 'Delete this column' })
/**
 * Move focus the way Tab does: the element that had it blurs TO the one that takes it.
 * ⚠️ INSIDE act, or React has not drawn what the blur caused by the next line — and a 🗑 that the
 * blur removed is still found, which passes the very bug this file is for.
 */
const tabTo = (el: HTMLElement) => act(() => el.focus())

beforeEach(() => {
  board.set({
    people: [person('ana', 'Ana'), person('bo', 'Bo')],
    logs: [],
    movies: [],
    watchlist: [],
  })
  savePerson.mockClear()
  said.mockClear()
})
afterEach(cleanup)

describe('an imported day', () => {
  /* a number typed on a linked person's day is saved beside the total, because the server has no way
     to take it off. The page said the total would go */
  it('says what a number typed on it does, which depends on whose day it is', () => {
    const total = (who: string) => ({
      id: `l-${who}`,
      personId: who,
      date: todayISO(),
      entries: [
        { eid: '__total__', val: 90 },
        { eid: `${who}-push`, val: 5 },
      ],
    })
    board.set({
      ...board.get(),
      people: [{ ...person('ana', 'Ana'), ownerUserId: 'user-1' }, person('bo', 'Bo')],
      logs: [total('ana'), total('bo')],
    })
    render(<Log />)
    const line = () => screen.getByText(/Imported total/).textContent
    expect(line()).toBe(
      '📊 Imported total: 90 pts — no per-exercise breakdown. Numbers typed below are added to it.',
    )
    fireEvent.click(button('Bo'))
    expect(line()).toBe(
      '📊 Imported total: 90 pts — no per-exercise breakdown. Entering values below will replace it.',
    )
  })
})

describe('what a screen reader is told', () => {
  it('names each number box for its exercise, not for how to drag it', () => {
    render(<Log />)
    expect(screen.getByRole('spinbutton', { name: 'Pushups, reps' })).toBeTruthy()
    expect(screen.getByRole('spinbutton', { name: 'Plank, min' })).toBeTruthy()
    expect(screen.getByRole('spinbutton', { name: 'Run, mi' })).toBeTruthy()
    /* the hint is still there for a mouse, as the description */
    expect(screen.getByRole('spinbutton', { name: 'Run, mi' }).getAttribute('title')).toBe(
      'Drag up/down or scroll to adjust',
    )
  })

  it('says whose day it is, and says so again when another name is tapped', () => {
    render(<Log />)
    expect(screen.getByRole('button', { name: 'Ana', pressed: true })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Bo', pressed: false })).toBeTruthy()
    fireEvent.click(button('Bo'))
    expect(screen.getByRole('button', { name: 'Ana', pressed: false })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Bo', pressed: true })).toBeTruthy()
  })

  it('names the date box', () => {
    render(<Log />)
    expect((screen.getByLabelText('Day') as HTMLInputElement).value).toBe(todayISO())
  })

  it('names every field in Edit exercise by the caption over it', () => {
    render(<Log />)
    fireEvent.click(screen.getAllByTitle('Edit exercise')[0])
    const dialog = within(screen.getByRole('dialog', { name: 'Edit exercise' }))
    expect((dialog.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
      'Pushups',
    )
    expect((dialog.getByRole('spinbutton', { name: 'Multiplier' }) as HTMLInputElement).value).toBe(
      '1',
    )
    expect((dialog.getByLabelText('Unit') as HTMLInputElement).value).toBe('reps')
    expect(
      (dialog.getByRole('combobox', { name: 'Category (sets the dot color)' }) as HTMLSelectElement)
        .value,
    ).toBe('arms')
    expect(dialog.getByLabelText('Tags').getAttribute('placeholder')).toBe('+ tag')
  })
})

describe('deleting a column from the keyboard', () => {
  it('keeps the 🗑 there when Tab moves onto it from the column’s name', () => {
    render(<Log />)
    rename('Cardio')
    tabTo(bin()!)
    expect(bin()).toBeTruthy()
    expect(document.activeElement).toBe(bin())
  })

  it('deletes the column, and leaves focus on the column its exercises joined', () => {
    render(<Log />)
    rename('Cardio')
    tabTo(bin()!)
    fireEvent.click(bin()!)
    expect(ana().colLabels).toEqual(['Body'])
    expect(ana().exercises.map((e) => `${e.name} ${e.col}:${e.row}`)).toEqual([
      'Pushups 0:0',
      'Plank 0:1',
      'Run 0:2',
    ])
    expect(said).toHaveBeenCalledWith('Column removed — its exercises are in Body now')
    expect(document.activeElement).toBe(button('Rename the Body column'))
  })

  it('does the same for the first column, whose neighbour takes its place', () => {
    render(<Log />)
    rename('Body')
    tabTo(bin()!)
    fireEvent.click(bin()!)
    expect(ana().colLabels).toEqual(['Cardio'])
    expect(document.activeElement).toBe(button('Rename the Cardio column'))
  })

  it('closes the name again once focus leaves both it and the 🗑', () => {
    render(<Log />)
    rename('Cardio')
    tabTo(bin()!)
    tabTo(button('＋ Column'))
    expect(bin()).toBeNull()
    expect(button('Rename the Cardio column')).toBeTruthy()
    expect(savePerson).not.toHaveBeenCalled()
  })
})

describe('renaming a column, as it worked before', () => {
  it('closes when focus goes anywhere else from the name', () => {
    render(<Log />)
    rename('Cardio')
    tabTo(button('＋ Column'))
    expect(bin()).toBeNull()
    expect(button('Rename the Cardio column')).toBeTruthy()
  })

  it('closes on Enter, and puts you back on the heading you opened it from', () => {
    render(<Log />)
    rename('Cardio')
    fireEvent.keyDown(screen.getByDisplayValue('Cardio'), { key: 'Enter' })
    expect(bin()).toBeNull()
    expect(document.activeElement).toBe(button('Rename the Cardio column'))
  })

  it('calls a column left with no name Column', () => {
    render(<Log />)
    rename('Cardio')
    fireEvent.change(screen.getByDisplayValue('Cardio'), { target: { value: ' ' } })
    tabTo(button('＋ Column'))
    expect(ana().colLabels).toEqual(['Body', 'Column'])
  })

  it('deletes on a click of the 🗑 with focus still in the name, and moves focus nowhere', () => {
    render(<Log />)
    rename('Cardio')
    const name = screen.getByDisplayValue('Cardio')
    expect(document.activeElement).toBe(name)
    /* a mouse never focuses the 🗑: its mousedown is prevented so the name keeps focus */
    fireEvent.click(bin()!)
    expect(ana().colLabels).toEqual(['Body'])
    expect(document.activeElement).toBe(document.body)
  })
})
