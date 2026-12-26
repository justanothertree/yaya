import { MINIONS_AT, type Section } from '../nav/places'
import { SAMPLE_DOES } from './sampleMinion'

/**
 * The two things the front door leads with: the minion loop, and the Lab.
 *
 * ⚠️ WHY THESE TWO ARE NOT JUST MORE ROWS IN tryThese.ts. That list is flat on purpose — every
 * demo the same weight, in two runs. But the page it produced had no way to say "start here", and
 * the two biggest things built since it was written were not on it at all: a visitor could read
 * the whole front door and never learn that a drawing can be given a skeleton and walked round a
 * park, or that there is a room of toys they can put a hand in. Those are the parts of this site
 * nobody expects a personal site to have, so they get the top of the showcase and a shape of
 * their own; everything else keeps the runs.
 *
 * ⚠️ EVERY SENTENCE HERE IS CHECKABLE AGAINST THE ROOM IT DESCRIBES, and showcase.test.ts checks
 * the ones a machine can. What a part does is the rig's own word for it (`PART_DOES`), written
 * down in sampleMinion.ts so the first download does not carry the rig, and held to the rig by
 * that test: the page cannot go on saying a wing flaps after the rig changes its mind. The map
 * maker's words — walk round, stand on, lives there — are the labels on its own stamps. The Lab's
 * toys are named only if `labDemos.tsx` still lists them.
 *
 * ⚠️ AND IT SAYS WHERE THE ACCOUNT LINE IS, ONCE, IN PLAIN WORDS. Drawing a minion and drawing a
 * map both work signed out and keep what you made in this browser. Walking into a park does not:
 * the park draws your creature on other people's screens, so it needs to know who you are. A
 * front door that promised "walk it with friends" and then met a visitor with a disabled button
 * would have told the truth about the feature and a lie about their next five minutes.
 */

/**
 * A way out of the showcase into a room.
 *
 * ⚠️ THE ROOM IS AN ID, AND THE WORD AND THE GLYPH ARE LOOKED UP. EvanCook's `DemoFoot` learned
 * this already: a link that says "Open the studio" names nothing a visitor can find again, where
 * "Open 🎨 Paint" is the nav's own word. Here the phrase before it is free — "Make a minion in" —
 * and the room's name cannot be, so the two can never drift apart.
 *
 * ⚠️ AND EVERY `say` + room IS DIFFERENT. Two links reading "Open Games" that go to different
 * places is the commonest way a list of links becomes useless to somebody who hears them read out
 * with no page around them.
 */
export type Door = {
  /** the words before the room's name */
  say: string
  room: Section
  /** the whole target — a room, and usually where in it */
  href: string
}

export type LoopStep = {
  id: 'minion' | 'park' | 'together'
  title: string
  line: string
  /** said under the line when the step has a catch worth knowing before pressing */
  note?: string
  /** what to do with the step's picture, when the picture is something you can press */
  tryIt?: string
  door: Door
}

export const LOOP: {
  eyebrow: string
  title: string
  lead: string
  steps: LoopStep[]
} = {
  eyebrow: 'Start here',
  title: 'Draw a minion. Draw it a park. Walk in together.',
  lead: 'A minion is a drawing that moves. Make one, make it somewhere to live, and take it for a walk with your friends.',
  steps: [
    {
      id: 'minion',
      title: 'Draw a minion',
      line: `Draw each part on its own layer and name it. A layer called “wing” ${SAMPLE_DOES.wing}, “tail” ${SAMPLE_DOES.tail} and “eye” ${SAMPLE_DOES.eye}.`,
      tryIt: 'Press a part to rub it out, and again to draw it back.',
      door: { say: 'Make a minion in', room: 'paint', href: '#paint?make=minion' },
    },
    {
      id: 'park',
      title: 'Draw it a park',
      line: 'A park is a map you draw. Paint the ground, then stamp your drawings onto it: things to walk round, things to stand on, and minions and bosses that live there.',
      door: { say: 'Make a map in', room: 'paint', href: '#paint?make=map' },
    },
    {
      id: 'together',
      title: 'Walk in together',
      line: 'Members walk their minions round the same park and fight a boss side by side. The boss is one of their own minions, big.',
      note: 'Walking in needs an account, and accounts are by invitation. Drawing is open to everyone.',
      door: { say: 'Open Minions in', room: 'games', href: MINIONS_AT },
    },
  ],
}

export const LAB: {
  eyebrow: string
  title: string
  lead: string
  line: string
  note: string
  /** how to play with the bubbles on this page */
  tryIt: string
  /** the same, for a visitor who asked for less motion: nothing grows or drifts for them */
  tryStill: string
  /** what the sky is a picture of, for somebody who cannot see it */
  sky: string
  /** and once every bubble is gone: "soap bubbles" beside "0 in the air" would not be true */
  skyEmpty: string
  /** the toys the copy names — each must still be an id in labDemos.tsx, see showcase.test.ts */
  named: string[]
  door: Door
} = {
  eyebrow: 'The Lab',
  title: 'A room of small things to poke at',
  lead: 'Blow soap bubbles, stir a lava lamp, ripple a pond, set off fireworks.',
  line: 'And when you would rather sit and think, there is chess, pool and a table of card games against the computer.',
  note: 'Some of the toys need a recent browser. The Lab says so when one does.',
  tryIt: 'Hold to blow a bubble, let go to send it off. Tap one to pop it.',
  tryStill: 'Tap the sky for a bubble. Tap a bubble to pop it.',
  sky: 'Soap bubbles on a dark sky, each a different colour',
  skyEmpty: 'A dark sky with no bubbles in it',
  named: ['bubbles', 'lava', 'pond', 'fireworks', 'chess', 'pool'],
  /* ⚠️ TO THE BUBBLES, WHICH ARE WHAT THEY WERE JUST PLAYING WITH. Bare `#lab` opens whichever toy
     was open last, and for somebody new that is Swarm: two million particles and a line about a
     compute pass, straight after "hold to blow a bubble" (pressed in review, 25 Dec 2026). */
  door: { say: 'Open', room: 'lab', href: '#lab?demo=bubbles' },
}
