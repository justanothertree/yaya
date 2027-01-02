// Who the ratings are listed for. Pure: it is handed the board and asks for nothing.
import { itemsInGroup, peopleInGroup } from '../groupFilter'
import type { CircuitState, Movie, Person } from '../types'

/** The signed-in viewer: their account, and the name to show where no person row has one. */
export type You = { id: string; name: string }

/** as much of a title as it takes: its circuit, and its ratings by account */
type Title = Pick<Movie, 'groupId' | 'ratings'>

/**
 * Whether a title you have been sent is one for you, by your account.
 *
 * ⚠️ AN ADMIN IS SENT EVERYBODY'S. The policy on titles ends `or is_admin()` and the one on ratings does
 * not, so a title somebody kept to themselves was on the site owner's board by name, with a Rate
 * button the server refuses. One in no circuit is its maker's, and anybody's who has rated it, which
 * is the rule the ratings go by (`movie_visible`). Not drawing it does not stop it being sent: that is
 * the policy's to change, see OPEN-DECISIONS §113.
 *
 * Not knowing who made it is no reason to hide it: it was just added, or is from a board this device
 * kept before that was read.
 */
export function isForYou(title: Title & Pick<Movie, 'createdBy'>, me: string): boolean {
  if (title.groupId || title.createdBy === undefined) return true
  return title.createdBy === me || me in title.ratings
}

/**
 * Whether a title's ratings have not been sent to you, whatever there are: it is in a circuit you are not
 * in, you did not add it and you have not rated it.
 *
 * ⚠️ ONLY AN ADMIN IS SENT SUCH A TITLE, and "Nobody has rated it yet" was said of all of them. Nor may
 * they rate it: the server takes a rating only on a title that is theirs to see. Until the circuits are
 * known nothing is said to be somebody else's.
 */
export function ratingsUnseen(
  title: Title & Pick<Movie, 'createdBy'>,
  me: string,
  { groups, groupsLoaded }: Pick<CircuitState, 'groups' | 'groupsLoaded'>,
): boolean {
  if (!groupsLoaded || !title.groupId || groups?.some((g) => g.id === title.groupId)) return false
  return title.createdBy !== me && !(me in title.ratings)
}

/**
 * The people of a circuit, by the id their ratings are kept under.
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
 *
 * ⚠️ WHICH IS EVERYBODY WHOSE BOARD YOU CAN SEE, so signed in it is where names are looked up and
 * never a list to draw: see `listed`.
 */
function ratersIn(people: Person[], group?: string | null): Person[] {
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
function withYou(others: Person[], people: Person[], you: You): Person[] {
  const mine = ratersIn(people).find((p) => p.id === you.id) ?? standIn(you.id, you.name, '#7c6af7')
  return [mine, ...others.filter((p) => p.id !== you.id)]
}

/**
 * Signed in, for these titles: you, the people of the circuits they are in, and anybody else who has
 * rated one.
 *
 * ⚠️ NOT EVERYBODY YOU CAN SEE. That was the list, and it is who has a fitness board open to you: all
 * members' boards, and the ones open to anybody. So a title in no circuit was offered to people you
 * have nothing to do with, "0 of 9 rated", and the stats averaged them in.
 *
 * ⚠️ AND A RATING IS LISTED WITH NO NAME TO PUT TO IT. Its person row can be out of your sight, or
 * never have been made. Dropped, as it was, its score still counted in the board's average, beside
 * columns that did not add up to it. The name is somebody else's to show, so it says only what they
 * are.
 */
function listed(people: Person[], titles: Title[], you: You): Person[] {
  const known = ratersIn(people)
  const circle = new Set<string>()
  for (const g of new Set(titles.map((t) => t.groupId)))
    if (g) for (const p of ratersIn(people, g)) circle.add(p.id)
  const rated = new Set(titles.flatMap((t) => Object.keys(t.ratings)))
  const nameless = new Set(rated)
  for (const p of known) nameless.delete(p.id)
  return withYou(
    [
      ...known.filter((p) => circle.has(p.id)),
      ...known.filter((p) => !circle.has(p.id) && rated.has(p.id)),
      ...[...nameless].map((id) => standIn(id, 'A member', '#8a8f9c')),
    ],
    people,
    you,
  )
}

/** Who one title lists, with a score or without: its dialog, and "1 of 3 rated". */
export function ratersOf(people: Person[], title: Title, you: You | null): Person[] {
  if (you) return listed(people, [title], you)
  /* the demo board has no circuits and no accounts, so on it everybody is everybody's company */
  const circle = ratersIn(people, title.groupId)
  return [
    ...circle,
    ...ratersIn(people).filter((p) => p.id in title.ratings && !circle.some((c) => c.id === p.id)),
  ]
}

/** Who a board of titles lists, in the circuit being looked at, or in all of them with none. */
export function ratersOver(
  people: Person[],
  titles: Title[],
  you: You | null,
  viewGroup = '',
): Person[] {
  return you ? listed(people, itemsInGroup(titles, viewGroup), you) : ratersIn(people, viewGroup)
}
