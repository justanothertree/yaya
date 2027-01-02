import { kindOf } from '../reviewKinds'
import { TAG_PRESETS, TIPS } from './movieMeta'

/**
 * What the rating dialog asks, in the words of the thing being rated.
 *
 * ⚠️ WORDS ONLY. What is saved is a number for "again" (0 is never, 3 is the most) and a letter for
 * recommend, and neither changes with the category: a film given the category Game keeps its answer
 * and reads it in a game's words.
 */
type Verb = {
  again: string
  /** for the saved 0, 1, 2 and 3, in that order */
  answers: readonly [string, string, string, string]
  recommend: string
  /** what an empty note says */
  note: string
}
export type RateWords = Verb & {
  tags: readonly string[]
  /** soundtrack, plot, cinematography: questions about something you watch */
  tips: boolean
}

const WATCH: Verb = {
  again: 'Watch it again?',
  answers: ['Never again', 'Maybe once', 'A few times', 'Forever'],
  recommend: 'Recommend watching it?',
  note: 'a line or two, no spoilers…',
}
const PLAY: Verb = {
  again: 'Play it again?',
  answers: ['Never again', 'Maybe once', 'A few times', 'Always playing it'],
  recommend: 'Recommend playing it?',
  note: 'a line or two on how it plays…',
}
const LISTEN: Verb = {
  again: 'Listen to it again?',
  answers: ['Never again', 'Maybe once', 'A few times', 'On repeat'],
  recommend: 'Recommend listening to it?',
  note: 'a line or two on how it sounds…',
}
const HAVE: Verb = {
  again: 'Have it again?',
  answers: ['Never again', 'Maybe once', 'A few times', 'Any time'],
  recommend: 'Recommend it?',
  note: 'a line or two on how it tastes…',
}
const GO: Verb = {
  again: 'Go back?',
  answers: ['Not going back', 'Maybe once', 'A few times', 'Any time'],
  recommend: 'Recommend going?',
  note: 'a line or two on the food, the place…',
}
const AGAIN: Verb = {
  again: 'Again?',
  answers: ['Never again', 'Maybe once', 'A few times', 'Any time'],
  recommend: 'Recommend it?',
  note: 'a line or two…',
}

const MOVIE: RateWords = { ...WATCH, tips: true, tags: TAG_PRESETS }
const TV: RateWords = {
  ...WATCH,
  tips: true,
  tags: [
    'binge it',
    'slow burn',
    'great cast',
    'comfort watch',
    'lost its way',
    'comedy',
    'drama',
    'crime',
    'sci-fi',
    'reality',
  ],
}
const OTHER: RateWords = {
  ...AGAIN,
  tips: false,
  tags: ['worth it', 'overrated', 'underrated', 'fun', 'relaxing', 'easy', 'hard work', 'let down'],
}

/* ⚠️ A MAP, NOT AN OBJECT: a category is whatever somebody typed, and `constructor` is a word */
const BY_KIND = new Map<string, RateWords>([
  ['movie', MOVIE],
  ['tv', TV],
  [
    'game',
    {
      ...PLAY,
      tips: false,
      tags: [
        'hard to put down',
        'relaxing',
        'tough',
        'great story',
        'great with friends',
        'quick to play',
        'great music',
        'too long',
        'buggy',
      ],
    },
  ],
  [
    'music',
    {
      ...LISTEN,
      tips: false,
      tags: [
        'banger',
        'chill',
        'upbeat',
        'sad',
        'great voice',
        'great lyrics',
        'catchy',
        'road trip',
        'skip it',
      ],
    },
  ],
  [
    'food',
    {
      ...HAVE,
      tips: false,
      tags: [
        'comfort food',
        'spicy',
        'sweet',
        'salty',
        'fresh',
        'crispy',
        'filling',
        'greasy',
        'bland',
      ],
    },
  ],
  [
    'drink',
    {
      ...HAVE,
      tips: false,
      tags: ['refreshing', 'sweet', 'too sweet', 'sour', 'bitter', 'fruity', 'fizzy', 'creamy'],
    },
  ],
  [
    'beer',
    {
      ...HAVE,
      tips: false,
      tags: ['crisp', 'hoppy', 'malty', 'smooth', 'fruity', 'sour', 'light', 'dark'],
    },
  ],
  [
    'restaurant',
    {
      ...GO,
      tips: false,
      tags: [
        'great service',
        'slow service',
        'good value',
        'pricey',
        'cozy',
        'loud',
        'big portions',
        'good for groups',
      ],
    },
  ],
])

/**
 * The words for a category, which may be one of ours or one somebody typed.
 *
 * ⚠️ WHAT THE BOARD CALLS ONE OF OURS HAS ITS WORDS, so `kindOf` is asked first. Only then the letters
 * alone: "T.V" is a category people here already use, made before there was one for TV, and it stays
 * its own on the board while being asked about as TV.
 */
export function wordsFor(kind?: string | null): RateWords {
  const { id } = kindOf(kind)
  return BY_KIND.get(id) ?? BY_KIND.get(id.toLowerCase().replace(/[^a-z]/g, '')) ?? OTHER
}

/**
 * The tips to draw: the three for something you watch, and any this rating already has.
 *
 * Babes is not offered any more: the redesign was asked to be PG. Two ratings have it, and they keep
 * it until somebody takes it off. The same goes for a film's tips once it is given another category.
 */
export function tipsFor(kind: string | null | undefined, saved: readonly string[]) {
  const asks = wordsFor(kind).tips
  return TIPS.filter((t) => (asks && t.id !== 'babes') || saved.includes(t.id))
}
