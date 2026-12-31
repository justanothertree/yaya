// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, describe, it, vi } from 'vitest'
import { useDialogContract } from '../ui/dialogContract'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { profileServerDouble } from '../dev/profileServerDouble'
import { payloadOf } from '../profile/newBlock'
import { createPageWriter, type PageWriter } from '../profile/pageWriter'
import type { ProfileBlock } from './ProfileBlocks'

/**
 * Ctrl+Z in the profile editor, in a window on the canvas and as a page of its own.
 *
 * Every step back here is saved to the page, so one taken for another room's key is a change to a
 * profile that nobody made. What a key did is read off the editor's own Undo button, which says
 * what it would take back next.
 */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({ rpc: () => Promise.resolve({ data: [], error: null }) }),
  getSupabaseClientOrNull: () => null,
}))

const { ProfileBlocksEditor } = await import('./ProfileBlocks')

const PAGE: ProfileBlock[] = [
  { block_type: 'bio', size: 'medium', visibility: 'members', config: { text: 'Hello' } },
]

let writer: PageWriter
let seed: { page: ProfileBlock[]; rev: number }
beforeEach(async () => {
  const srv = profileServerDouble()
  const token = srv.member('u-ada', 'ada')
  writer = createPageWriter({
    uid: 'u-ada',
    rpc: (fn, args, t) => srv.rpc(fn, args, t),
    session: async () => ({ uid: 'u-ada', token }),
    lock: (_, fn) => fn(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (t) => window.clearTimeout(t as number),
  })
  await srv.rpc('save_my_profile_blocks', { p_blocks: payloadOf(PAGE) }, token)
  const r = await writer.load('ada')
  if ('failed' in r) throw new Error('the double would not give the page back')
  seed = { page: r.page, rev: r.rev }
  expect(seed.page).toHaveLength(1)
})
const strays: Element[] = []
afterEach(() => {
  cleanup()
  for (const el of strays.splice(0)) el.remove()
})

function Editor() {
  const [page, setPage] = useState<unknown>(undefined)
  return (
    <ProfileBlocksEditor
      writer={writer}
      seedRev={seed.rev}
      onReload={() => {}}
      page={page}
      onPage={setPage}
      initial={seed.page}
      username="ada"
      activity={[]}
      trophies={[]}
      snakeBest={null}
    />
  )
}
const inWindow = () =>
  render(
    <div data-czid="profile">
      <i data-testid="title bar" />
      <InCanvasWindow.Provider value={{ inWindow: true, paneId: 'profile' }}>
        <Editor />
      </InCanvasWindow.Provider>
    </div>,
  )
/** another room's window beside it, with a button inside */
const besideIt = () => {
  const win = document.createElement('div')
  win.setAttribute('data-czid', 'instrument')
  document.body.appendChild(win)
  strays.push(win)
  return win.appendChild(document.createElement('button'))
}

/** one step to take back, made with the editor's own button: a press in here as well */
const changeTheWidth = () => {
  const wide = screen.getAllByRole('button', { pressed: false }).find((b) => {
    return b.closest('.profile-pageshape')
  }) as HTMLElement
  press(wide)
  fireEvent.click(wide)
  expect(left()).toBe('Undo the page width')
}
/** what the Undo button says it would take back */
const left = () => screen.getByRole('button', { name: /↶ Undo/ }).getAttribute('title')
const NOTHING = 'Nothing to undo yet'

/** a press that takes the focus, and one that leaves it where it was */
const press = (el: HTMLElement) => {
  fireEvent.pointerDown(el)
  fireEvent.focusIn(el)
}
const pressOnly = (el: Element) => fireEvent.pointerDown(el)
/** true when the editor left the key alone */
const ctrlZFrom = (el: Element) => {
  let alone = false
  act(() => {
    alone = fireEvent.keyDown(el, { key: 'z', ctrlKey: true })
  })
  return alone
}

describe('in a window on the canvas', () => {
  it('leaves its page alone after a press next door that left the focus in here', () => {
    inWindow()
    const note = besideIt()
    changeTheWidth()
    pressOnly(note)
    expect(ctrlZFrom(screen.getByRole('button', { name: /↶ Undo/ }))).toBe(true)
    expect(left()).toBe('Undo the page width')
  })

  it('steps back after a press on its title bar, with the focus still next door', () => {
    inWindow()
    const pianoKey = besideIt()
    changeTheWidth()
    press(pianoKey)
    pressOnly(screen.getByTestId('title bar'))
    expect(ctrlZFrom(pianoKey)).toBe(false)
    expect(left()).toBe(NOTHING)
  })

  it('stands aside for a key somebody has already answered', () => {
    inWindow()
    changeTheWidth()
    const answered = (e: Event) => e.preventDefault()
    document.body.addEventListener('keydown', answered)
    ctrlZFrom(document.body)
    document.body.removeEventListener('keydown', answered)
    expect(left()).toBe('Undo the page width')
    ctrlZFrom(document.body)
    expect(left()).toBe(NOTHING)
  })

  /* the panel is drawn on the page itself, outside the window it belongs to */
  it('counts its settings panel as part of its window', () => {
    inWindow()
    const pianoKey = besideIt()
    changeTheWidth()
    fireEvent.click(screen.getByRole('button', { name: /^Edit / }))
    const panel = screen.getByRole('dialog')
    expect(panel.closest('.profile-inspector')?.getAttribute('data-czid')).toBe('profile')
    press(pianoKey)
    pressOnly(panel)
    expect(ctrlZFrom(document.body)).toBe(false)
    expect(left()).toBe(NOTHING)
  })
})

describe('as a page of its own', () => {
  it('answers after a press inside the editor, and not after one elsewhere on the page', () => {
    render(<Editor />)
    changeTheWidth()
    const nav = document.body.appendChild(document.createElement('button'))
    strays.push(nav)
    press(nav)
    expect(ctrlZFrom(document.body)).toBe(true)
    expect(left()).toBe('Undo the page width')
    pressOnly(document.querySelector('.profile-pageshape')!)
    expect(ctrlZFrom(document.body)).toBe(false)
    expect(left()).toBe(NOTHING)
  })

  it('takes no step back from behind a dialog, and does again once it is closed', () => {
    render(<Editor />)
    changeTheWidth()
    const box = document.createElement('div')
    const dialog = renderHook(() => useDialogContract({ current: box }, () => {}))
    pressOnly(document.querySelector('.profile-pageshape')!)
    expect(ctrlZFrom(document.body)).toBe(true)
    expect(left()).toBe('Undo the page width')
    dialog.unmount()
    /* the hands are back in here: a closing dialog moves the focus */
    pressOnly(document.querySelector('.profile-pageshape')!)
    expect(ctrlZFrom(document.body)).toBe(false)
    expect(left()).toBe(NOTHING)
  })

  it('puts no window’s name on its settings panel', () => {
    render(<Editor />)
    fireEvent.click(screen.getByRole('button', { name: /^Edit / }))
    expect(screen.getByRole('dialog').hasAttribute('data-czid')).toBe(false)
  })
})
