import { blockKeepEmpty } from './look'
import { songsFromConfig } from './songBlockConfig'
import type { ProfileBlock } from '../sections/ProfileBlocks'

/**
 * A block with nothing in it yet, so the canvas can say so instead of drawing a blank card —
 * and so the profile's own line under the page can tell an empty page from one with blocks on it.
 *
 * Its own module so both the editor (ProfileBlocks.tsx) and the page (Profile.tsx) ask the same
 * question: a component file that exports a function stops fast refresh working.
 */
export function isBlockEmpty(block: ProfileBlock): boolean {
  const txt = typeof block.config.text === 'string' ? block.config.text.trim() : ''
  /* ⚠️ A block kept on purpose is not unfinished, and telling its owner to "click to fill it
     in" is the editor arguing with a decision they already made. */
  if (blockKeepEmpty(block.config)) return false
  if (block.block_type === 'bio' || block.block_type === 'free') return !txt
  if (block.block_type === 'status') return !txt
  /**
   * ⚠️ songsFromConfig, NOT songFromConfig, AND THE DIFFERENCE EMPTIED A WHOLE PAGE. The
   * singular reads `config.song` alone; the plural reads that AND the `songs` array a playlist
   * is stored in. So every song block built as a playlist — which is what the picker makes now —
   * answered "yes, empty" here.
   *
   * ⚠️ AND IT DOES NOT STOP AT ONE BLOCK. ProfileBlocksView filters to the blocks that will
   * actually draw and then returns NULL when none are left, so on a page whose only visible
   * block was a playlist the entire blocks area vanished — no grid, no tabs, no empty slot, just
   * a profile with nothing on it. Found on the live site: a published page returning one public
   * song block from the server and rendering none of it, reported as "not sure the profile is
   * showing up right".
   */
  if (block.block_type === 'song') return !songsFromConfig(block.config).length
  if (block.block_type === 'art')
    return !(Array.isArray(block.config.art) && block.config.art.length)
  if (block.block_type === 'pet')
    return !(Array.isArray(block.config.pets) && block.config.pets.length)
  return false
}
