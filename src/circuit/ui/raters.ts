// Who the ratings are listed for. Pure: it is handed the board and asks for nothing.
import { peopleInGroup } from '../groupFilter'
import type { Person } from '../types'

/** The signed-in viewer: their account, and the name to show where no person row has one. */
export type You = { id: string; name: string }

/**
 * Who can rate and vote here.
 *
 * ⚠️ DERIVED FROM CIRCUIT MEMBERSHIP, never written out. This was `MV_PIDS`, five person
 * ids typed in when the crew was five people — and it decided who got a rating slot, who got a
 * vote chip in the pool, and who appeared in the stats, across six files. Everyone else was
 * invisible to the whole ratings surface, and invisible in a way that could not heal: with no
 * slot to rate in you never get a rating, and several places only showed people who already had
 * one. Measured on the live board, four of nine people were locked out, including both of the
 * members who had actually signed up and joined — and one circuit of two people had exactly one
 * participant.
 *
 * Membership was already modelled, already enforced by RLS on every verb, and already synced by
 * realtime. Only this list disagreed with it.
 *
 * An empty group means "all circuits", which is what the toolbar's picker means by it too.
 */
export function ratersIn(people: Person[], group?: string | null): Person[] {
  /**
   * ⚠️ THE ID IS THE ACCOUNT NOW, not circuit_people.id, because that is what a rating is keyed
   * by since ratings became rows. Everything downstream does `movie.ratings[rater.id]`, so
   * swapping the id here is the whole of the change — five screens carried on unedited.
   *
   * ⚠️ `?? p.id` is not defensive padding, it is the signed-out demo. Nobody in the public seed
   * has an account, so filtering to people who do would empty the board of columns for every
   * visitor. Falling back keeps the sandbox internally consistent — it writes and reads its own
   * ratings under the same key — while a real member gets a real account id.
   */
  /**
   * ⚠️ ONE ENTRY PER ACCOUNT, because two person rows can point at the same one.
   *
   * Swapping in the account id makes that collision visible: tIN had both a "Tin" row carrying 46
   * logs and a later "Ramtin" row carrying none, both with his owner_user_id — so the board drew
   * two columns with the SAME id. Duplicate React keys, `hidden` applying to both at once, and a
   * column that would not hide and multiplied when toggled.
   *
   * The account is the identity for a rating, so two rows sharing one is one rater however the
   * people table got that way. Deduped here rather than trusted not to happen, because a merged
   * account, a re-invite or a second device can all produce it again.
   *
   * The row carrying history wins: keeping the one with a real id over a generated one would be
   * arbitrary, but "the one people have actually logged against" is the row the rest of the app
   * already treats as that person.
   */
  const seen = new Map<string, Person>()
  for (const p of peopleInGroup(people, group ?? '')) {
    const keyed = p.ownerUserId ? { ...p, id: p.ownerUserId } : p
    const had = seen.get(keyed.id)
    if (!had) seen.set(keyed.id, keyed)
  }
  return [...seen.values()]
}

/** somebody with an account and no person row to draw them from */
const standIn = (id: string, name: string, color: string): Person => ({
  id,
  name,
  color,
  exercises: [],
  colLabels: [],
  ownerUserId: id,
})

/**
 * A list with you on it, first, whether or not you were.
 *
 * ⚠️ A PERSON ROW COMES WITH JOINING A CIRCUIT, AND RATING DOES NOT NEED ONE. A rating is keyed by
 * account and the server lets a title's maker rate it, but every list here was made of person rows.
 * So a member in no circuit could add a title and had no column, no card and no button to rate it.
 *
 * ⚠️ THE STAND-IN IS ONLY EVER DRAWN. Nothing saves it: no person, circuit or chat room is made for
 * somebody because they rated a film.
 */
export function withYou(listed: Person[], people: Person[], you: You | null): Person[] {
  if (!you) return listed
  const mine = ratersIn(people).find((p) => p.id === you.id) ?? standIn(you.id, you.name, '#7c6af7')
  return [mine, ...listed.filter((p) => p.id !== you.id)]
}
