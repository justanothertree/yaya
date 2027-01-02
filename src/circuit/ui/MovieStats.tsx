// Movies stats — group facts, per-rater average bars, and taste twins / foes.
import { useMemo } from 'react'
import { useCircuit } from '../store'
import { moviesInGroup } from '../groupFilter'
import { scoreColor, useMoviesWithRatings, useYou } from './movieMeta'
import { ratersOver } from './raters'
import { gaveScore, holdsBack } from './asSeen'
import type { Person } from '../types'
import { personInk } from '../personInk'

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)

function Fact({
  label,
  title,
  value,
  color,
}: {
  label: string
  title: string
  value?: string
  color?: string
}) {
  return (
    <div
      style={{
        background: 'var(--b1, rgba(127,127,127,0.07))',
        borderRadius: 10,
        padding: '0.6rem 0.75rem',
      }}
    >
      <div
        className="muted"
        style={{
          fontSize: '0.64rem',
          fontWeight: 700,
          letterSpacing: '0.05em',
          textTransform: 'uppercase',
        }}
      >
        {label}
      </div>
      <div
        style={{ fontWeight: 800, fontSize: '0.95rem', color: color || 'inherit', marginTop: 2 }}
      >
        {title}
      </div>
      {value && (
        <div className="muted" style={{ fontSize: '0.76rem' }}>
          {value}
        </div>
      )}
    </div>
  )
}

export function MovieStats({
  viewGroup = '',
  myName,
}: {
  viewGroup?: string
  /** your display name, for your own numbers before any person row gives you one */
  myName?: string | null
} = {}) {
  /* ⚠️ merged, for the reason in useMoviesWithRatings — the raw store list left this whole
     page empty for a signed-in member. */
  const allMovies = useMoviesWithRatings()
  const { people } = useCircuit()
  const you = useYou(myName)
  const movies = useMemo(() => moviesInGroup(allMovies, viewGroup), [allMovies, viewGroup])
  const raters = useMemo(
    () => ratersOver(people, movies, you, viewGroup),
    [people, movies, viewGroup, you],
  )

  const stats = useMemo(() => {
    // per-movie aggregate
    const movieAgg = movies
      .map((m) => {
        const scores = raters
          .map((p) => m.ratings[p.id]?.score)
          .filter((s): s is number => s != null)
        return {
          title: m.title,
          avg: scores.length ? mean(scores) : null,
          n: scores.length,
          spread: scores.length > 1 ? Math.max(...scores) - Math.min(...scores) : 0,
        }
      })
      .filter((x) => x.avg != null)

    const rated3 = movieAgg.filter((x) => x.n >= 3)
    const favorite = [...rated3].sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0))[0]
    /* a most and a least are of two that differ. One title was both, by the same number: the only one of
       theirs you had rated yet, or the first of several with the same spread */
    const bySpread = [...rated3].sort((a, b) => b.spread - a.spread)
    const differ = bySpread.length > 0 && bySpread[0].spread > bySpread[bySpread.length - 1].spread
    const divisive = differ ? bySpread[0] : undefined
    const consensus = differ ? [...rated3].sort((a, b) => a.spread - b.spread)[0] : undefined

    // per-rater
    const raterAgg = raters.map((p) => {
      const scores = movies.map((m) => m.ratings[p.id]?.score).filter((s): s is number => s != null)
      let gsum = 0,
        gc = 0
      movies.forEach((m) => {
        const mine = m.ratings[p.id]?.score
        if (mine == null) return
        const others = raters
          .filter((q) => q.id !== p.id)
          .map((q) => m.ratings[q.id]?.score)
          .filter((s): s is number => s != null)
        if (!others.length) return
        gsum += mine - mean(others)
        gc++
      })
      return {
        p,
        /* how many, which is no secret: an average and a count are two different questions */
        n: movies.filter((m) => gaveScore(m.ratings[p.id])).length,
        shown: scores.length > 0,
        avg: scores.length ? mean(scores) : 0,
        generosity: gc ? gsum / gc : 0,
        compared: gc > 0,
      }
    })

    /* ⚠️ "VS ROOM" NEEDS A ROOM. With one rater, or several who have rated nothing in common, there
       is nobody to be generous beside, and the 0 that stands for that was drawn as a fact: you were
       the most generous and the harshest, by +0.0. The same for the most prolific of nobody, or of
       one, and for the average of somebody who has given no score: 0.0 is what the worst there could
       be has given. Signed out all of it is as it was: the demo is left alone. */
    const versus = you ? raterAgg.filter((r) => r.compared) : raterAgg
    const counted = you ? raterAgg.filter((r) => r.n > 0) : raterAgg
    const mostGenerous = [...versus].sort((a, b) => b.generosity - a.generosity)[0]
    const harshest = [...versus].sort((a, b) => a.generosity - b.generosity)[0]
    const prolific =
      you && counted.length < 2 ? undefined : [...counted].sort((a, b) => b.n - a.n)[0]

    // pairwise agreement
    const pairs: { a: Person; b: Person; avgDiff: number; shared: number }[] = []
    for (let i = 0; i < raters.length; i++) {
      for (let j = i + 1; j < raters.length; j++) {
        const A = raters[i],
          B = raters[j]
        let diff = 0,
          c = 0
        movies.forEach((m) => {
          const sa = m.ratings[A.id]?.score
          const sb = m.ratings[B.id]?.score
          if (sa != null && sb != null) {
            diff += Math.abs(sa - sb)
            c++
          }
        })
        if (c >= 3) pairs.push({ a: A, b: B, avgDiff: diff / c, shared: c })
      }
    }
    const twins = [...pairs].sort((a, b) => a.avgDiff - b.avgDiff)[0]
    const foes = [...pairs].sort((a, b) => b.avgDiff - a.avgDiff)[0]

    const maxAvg = Math.max(1, ...raterAgg.map((r) => r.avg))
    return {
      favorite,
      divisive,
      consensus,
      counted,
      mostGenerous,
      harshest,
      prolific,
      twins,
      foes,
      maxAvg,
      any: movieAgg.length > 0,
    }
  }, [movies, raters, you])

  if (!movies.length) return <p className="muted">Nothing rated yet.</p>

  return (
    <div>
      {movies.some(holdsBack) && (
        <p className="muted cz-scores-wait">
          {stats.any
            ? 'Scores here are only from titles you’ve rated.'
            : 'Scores show once you’ve rated a title.'}
        </p>
      )}

      {/* fact cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(155px, 1fr))',
          gap: '0.6rem',
          marginBottom: '1.4rem',
        }}
      >
        {stats.favorite && (
          <Fact
            label="Group favorite"
            title={stats.favorite.title}
            value={`${stats.favorite.avg!.toFixed(1)} avg`}
            color={scoreColor(stats.favorite.avg)}
          />
        )}
        {stats.divisive && (
          <Fact
            label="Most divisive"
            title={stats.divisive.title}
            value={`${Math.round(stats.divisive.spread)} pt spread`}
            color={personInk('#f46b6b')}
          />
        )}
        {stats.consensus && (
          <Fact
            label="Strongest consensus"
            title={stats.consensus.title}
            value={`${Math.round(stats.consensus.spread)} pt spread`}
            color={personInk('#22cc78')}
          />
        )}
        {stats.mostGenerous && (
          <Fact
            label="Most generous"
            title={stats.mostGenerous.p.name}
            value={`+${stats.mostGenerous.generosity.toFixed(1)} vs room`}
            color={personInk(stats.mostGenerous.p.color)}
          />
        )}
        {stats.harshest && (
          <Fact
            label="Harshest critic"
            title={stats.harshest.p.name}
            value={`${stats.harshest.generosity.toFixed(1)} vs room`}
            color={personInk(stats.harshest.p.color)}
          />
        )}
        {stats.prolific && (
          <Fact
            label="Most prolific"
            title={stats.prolific.p.name}
            value={`${stats.prolific.n} rated`}
            color={personInk(stats.prolific.p.color)}
          />
        )}
        {stats.twins && (
          <Fact
            label="Taste twins"
            title={`${stats.twins.a.name} + ${stats.twins.b.name}`}
            value={`${stats.twins.avgDiff.toFixed(1)} apart · ${stats.twins.shared} shared`}
            color={personInk('#22cc78')}
          />
        )}
        {stats.foes && (
          <Fact
            label="Taste foes"
            title={`${stats.foes.a.name} vs ${stats.foes.b.name}`}
            value={`${stats.foes.avgDiff.toFixed(1)} apart · ${stats.foes.shared} shared`}
            color={personInk('#f46b6b')}
          />
        )}
      </div>

      {/* per-rater average bars */}
      {stats.counted.length > 0 ? (
        <div style={{ fontWeight: 700, opacity: 0.75, marginBottom: '0.5rem' }}>Average score</div>
      ) : (
        <p className="muted">Nobody has given a score yet.</p>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        {[...stats.counted]
          .sort((a, b) => b.avg - a.avg)
          .map((r) => (
            <div key={r.p.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span
                style={{
                  width: '4rem',
                  /* you can be here by your handle, which is one long word: it ran under the bar */
                  overflowWrap: 'anywhere',
                  fontWeight: 700,
                  color: personInk(r.p.color),
                  fontSize: '0.84rem',
                }}
              >
                {r.p.name}
              </span>
              <span
                style={{
                  flex: 1,
                  height: 14,
                  background: 'var(--b1, rgba(127,127,127,0.15))',
                  borderRadius: 6,
                  overflow: 'hidden',
                }}
              >
                <span
                  style={{
                    display: 'block',
                    height: '100%',
                    width: `${(r.avg / stats.maxAvg) * 100}%`,
                    background: r.p.color,
                    borderRadius: 6,
                  }}
                />
              </span>
              <span
                style={{ width: '4.5rem', textAlign: 'right', fontSize: '0.8rem', fontWeight: 700 }}
              >
                {/* ⚠️ not 0.0, which is what nobody having given them one looks like */}
                {r.n > 0 && !r.shown ? 'Hidden' : r.avg.toFixed(1)}
                <span className="muted" style={{ fontWeight: 400 }}>
                  {' '}
                  · {r.n}
                </span>
              </span>
            </div>
          ))}
      </div>
    </div>
  )
}
