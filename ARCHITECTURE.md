# How It Works

## The core idea in plain language

Every run type has a **cadence** (how fast your feet turn over, in steps per minute).
Every song has a **BPM** (beats per minute). If those two numbers line up, the song's
beat naturally syncs with your footstrike — that's the whole trick. Everything else in
this project exists to (1) get those two numbers, (2) get them *for you specifically*
rather than generic averages, and (3) score every candidate song on more than tempo
alone, so a playlist feels like one consistent vibe instead of a grab-bag of whatever
happened to be numerically close.

## Where each number comes from

```mermaid
flowchart TB
    subgraph spotify["Spotify"]
        SLIB["Your library:\nliked songs + playlists"]
        TOPART["Your top artists\n(/me/top/artists)"]
    end

    subgraph strava["Strava"]
        SACT["Your runs:\ncadence, pace, distance,\nyour own workout tags"]
    end

    subgraph bpmsources["BPM + mood sources"]
        RECCO["ReccoBeats API\n(tempo, energy, valence,\ndanceability, acousticness,\nspeechiness — keyless)"]
        GSB["GetSongBPM API\n(optional fallback)"]
    end

    ITUNES["iTunes Search API\n(genre — keyless;\nSpotify removed its own\nartist-genres field)"]

    CACHE[("Local cache\nbpm-cache.sqlite\n(never expires)")]

    SLIB -->|track IDs| RESOLVER["BPM/mood resolver"]
    RESOLVER --> CACHE
    RESOLVER -->|cache miss| RECCO
    RESOLVER -->|still missing| GSB
    RECCO --> RESOLVER
    GSB --> RESOLVER
    RESOLVER --> ITUNES
    ITUNES --> CACHE

    TOPART --> ITUNES
    ITUNES --> PERSONA["Listener persona:\ntop artists + top genres"]

    SACT --> CLASSIFY["Run-type classifier\n(easy / long / tempo / intervals)"]
    CLASSIFY --> PROFILE["Runner profile:\nyour actual cadence + pace\nper run type"]

    RESOLVER --> LIBFILE[("library-with-bpm.json\ntrack + bpm + mood + genre")]

    LIBFILE --> SCORER["Scorer: weighted score per track\ncadence fit 30% · mood fit 25%\ngenre match 30% · persona 15%"]
    PROFILE -->|personalised cadence target| SCORER
    PERSONA -->|artist affinity + top genres| SCORER

    SCORER --> PLAYLIST["Spotify playlist\n(created or updated)"]
```

## Step by step

**1. Getting your songs' BPM + mood.** Spotify killed its own BPM endpoint in late 2024,
so we ask [ReccoBeats](https://reccobeats.com) instead — give it a Spotify track ID, it
returns tempo, energy, valence, danceability, acousticness, and speechiness, for free,
no API key. Every answer is cached forever in `bpm-cache.sqlite`, because these numbers
never change for a given recording.

**2. Getting a genre label.** Spotify has removed the `genres` field from its own
Artist API entirely (confirmed empty on both the single-artist and top-artists
endpoints — not a Development Mode restriction, it's just gone from the platform). The
substitute is the free, keyless [iTunes Search API](https://itunes.apple.com/search),
which still returns a real genre string per track (`Bollywood`, `Dance`, `Hip-Hop/Rap`,
etc.) — cached forever, same pattern as BPM.

**3. Getting your actual cadence.** Rather than assuming "everyone's easy pace is
164spm," we pull your last 12 weeks of Strava runs and bucket them into easy / long /
tempo / intervals — using *your* workout tags on Strava when you've set them, and
otherwise your own pace relative to your own median. We average cadence within each
bucket — that becomes your personal target, replacing generic defaults.

**4. Getting your listener persona.** `/me/top/artists` still works in Development
Mode even though the genres field is gone, so we pull your top 50 artists and look up
each one's genre via iTunes — giving a real "you mostly listen to X, Y, Z" summary, plus
an artist-familiarity signal used in scoring below.

**5. Matching cadence.** A 164 BPM song matches a 164 spm cadence directly. A 92 BPM
song also legitimately matches a 184 spm cadence — most people naturally strike the
ground on every beat *or* every other beat, so `bpm × 2` counts too. (We used to also
check `bpm ÷ 2`; removed it after checking real data — it would only ever fire for a
raw detected tempo above ~320 BPM, which essentially never happens, so it wasn't doing
anything.)

**6. Scoring, not just filtering.** This replaced an earlier "hard filter + shuffle"
approach after real testing showed its limit: two ~92 BPM tracks (a mellow Bollywood
song and a Rudimental dance-pop anthem) both cleared every energy/valence/danceability/
acousticness bound individually, yet didn't belong in the same playlist — audio features
alone can't reliably tell "aggressive workout banger" from "euphoric feel-good song."
Every cadence+mood-eligible track now gets a weighted score instead:

| Factor | Weight | What it measures |
|---|---|---|
| Cadence fit | 30% | how close to the *center* of your target range (not just "in range") |
| Mood fit | 25% | distance from the eligible pool's own energy/valence/danceability/acousticness/speechiness centroid |
| Genre match | 30% | does this track's genre match the *dominant* genre among eligible tracks for this run (by available duration) |
| Persona affinity | 15% | is this artist in your own top-50 most-listened artists |

Tracks are ranked by this score (with light random jitter so repeat generations vary),
then the highest-scoring ones fill the playlist up to the target duration. The dominant
-genre step is the real fix for mixed vibes: instead of every genre that numerically
qualifies getting an equal shot, the playlist pulls toward whichever genre has the most
usable music in your library for that specific run, and everything else is heavily
(not totally) deprioritized.

**7. Building the actual playlist.** Defaults: 35 min easy, 75 min long, 30 min tempo,
25 min intervals — override with `npm run generate -- <type> <minutes>`. Re-running the
generator **updates the same named playlist** (e.g. "Easy Run (Auto)") rather than
creating a new one each time.

## What's still unused

ReccoBeats also returns instrumentalness, liveness, loudness, key, and mode
(major/minor) — not read anywhere yet. Loudness in particular could be a useful second,
coarser read on production intensity alongside energy.
