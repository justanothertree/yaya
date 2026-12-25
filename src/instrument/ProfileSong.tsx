import { useRef, useState, useSyncExternalStore } from 'react'
import { toSong } from '../audio/songFile'
import { putSongOnProfile } from '../profile/putOnProfile'
import { writerFor } from '../profile/pageWriterLive'
import { getSupabaseClient } from '../finance/client'
import { previewMember, PREVIEW_ME } from '../dev/previewMember'
import { loopState as benchNow } from '../audio/looper'
import { NameRow } from './NameRow'
import { setSongName, songName, subscribeSongName } from './songName'

/** the member at the keys, asked at the press; null when there is nobody signed in to ask for */
async function pressedBy(): Promise<string | null> {
  if (import.meta.env.DEV && previewMember) return PREVIEW_ME.id
  try {
    return (await getSupabaseClient().auth.getSession()).data.session?.user.id ?? null
  } catch {
    return null
  }
}

/**
 * 🎵 Put it on my profile, in 📁 Songs. Evan, 21 Nov 2026: "yes to a 'Put it on my profile'
 * button (notes only, nothing new on the server)".
 *
 * The song goes into the first song block on your page, in place of one of the same name, or at
 * the end of its list, or into a new song block (profile/newBlock.withSong).
 *
 * ⚠️ THE NAME IS ASKED EVERY TIME, offered as the one the song was kept under. The kept name
 * belongs to whichever song was last kept or opened, and the bench may have moved on to another
 * since; used silently, it would replace that other song on the page. And replacing a song
 * already on the page is asked about too, because a shared name is not always the same song.
 *
 * ⚠️ NOTES ONLY, AND THE LINE AFTERWARDS SAYS SO. A profile song block plays the parts on the
 * visitor's own synth, every part all the way through at one level (songPlayer.ts reads neither
 * a part's level nor its arrangement), and the words and recordings are sound made in this room.
 * A visitor hearing less than you do would otherwise be reported as a bug.
 *
 * Not offered to somebody signed out or without a profile: there is no page to put it on.
 *
 * ⚠️ WHOSE ACCOUNT IT IS IS TAKEN WHEN THE BUTTON IS PRESSED, before the name is asked, and not
 * again at Save: the box can stay open while you sign in as somebody else in another tab, and an
 * answer given after that must write nothing (profile/putOnProfile.ts).
 *
 * ⚠️ AND THIS TAB HEARING OF IT TAKES ALL OF THIS WITH IT, the box and the line under it. There is
 * nobody for a moment between two members (useMe.ts), and what follows is mounted only while there
 * is somebody: kept, the next member read "Added …" about a page that is not theirs. Your own
 * handle changing is not that, and leaves a name half typed where it is.
 */
type Props = {
  loop: ReturnType<typeof benchNow>
  username: string | null
  /** the room's own yes-or-no, which lets go of every sounding note first */
  confirmIt: (question: string) => boolean
}
export function ProfileSong({ username, ...rest }: Props) {
  return username ? <PutIt {...rest} username={username} /> : null
}

function PutIt({ loop, username, confirmIt }: Props & { username: string }) {
  const kept = useSyncExternalStore(subscribeSongName, songName, songName)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  /** the page's name as the writer last proved it, for "Open it" */
  const [pageName, setPageName] = useState<string | null>(null)
  /** whose press opened the box */
  const by = useRef<Promise<string | null>>(Promise.resolve(null))
  const notes = loop.layers.some((l) => l.events.some((e) => e.on))

  const put = async (name: string): Promise<boolean> => {
    /* what the bench is at Save, so a song opened while it saves is not renamed */
    const keptThen = songName()
    const benchThen = benchNow().layers
    setBusy(true)
    setSaid(null)
    try {
      /* ⚠️ ASKED AGAIN ONLY IF THE PRESS FOUND NOBODY: a session that could not be refreshed reads
         as none, and the box, still open once you are signed in, could never have saved */
      const uid0 = (await by.current) ?? (await (by.current = pressedBy()))
      if (!uid0) {
        setSaid({ ok: false, text: 'Sign in again to put it on your page.' })
        return false
      }
      const writer = writerFor(uid0)
      const r = await putSongOnProfile({
        writer,
        uid0,
        name: username,
        song: toSong(name, loop.bpm, loop.bars, loop.layers),
        confirm: (as) => confirmIt(`Replace “${as}” on your page with this?`),
      })
      setPageName(writer.known()?.name ?? username)
      if (r.ok) {
        if (r.name !== keptThen && songName() === keptThen && benchNow().layers === benchThen)
          setSongName(r.name)
        setSaid({
          ok: true,
          text: `${r.how === 'updated' ? 'Updated' : 'Added'} “${r.name}”. Visitors hear the notes alone: no words, recordings, levels or arrangement.`,
        })
      } else setSaid({ ok: false, text: r.say })
      return r.ok
    } catch {
      setSaid({ ok: false, text: 'Your page did not save. Try again.' })
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="inst-profile-song">
      <NameRow
        title="Put this song's notes in a song block on your profile"
        label="Name on your page"
        offered={kept ?? ''}
        disabled={!notes}
        busy={busy}
        busyWords="Putting it on your page…"
        onOpen={() => {
          setSaid(null)
          const now = (by.current = pressedBy())
          /* said at the press, not after a name has been typed */
          void now.then((uid) => {
            if (!uid && by.current === now)
              setSaid({ ok: false, text: 'Sign in again to put it on your page.' })
          })
        }}
        onSave={put}
        /* a disabled button says why, where a phone can see it. Not `inst-note`, which is hidden on
           a phone held sideways, and so was every word below about how a save went */
        beside={
          !notes && <span className="muted inst-send-say">Play or draw some notes first.</span>
        }
      >
        🎵 Put it on my profile
      </NameRow>
      {/* ⚠️ always mounted, so a reader hears it change rather than a region arriving full */}
      <p className="muted inst-send-say inst-profile-said" role="status">
        {said && (
          <>
            {said.text}
            {said.ok && (
              <>
                {' '}
                <a href={`#profile?u=${encodeURIComponent(pageName ?? username)}`}>Open it</a>
              </>
            )}
          </>
        )}
      </p>
    </div>
  )
}
