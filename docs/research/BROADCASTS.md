# Broadcasts and recordings

Researched 2026-11-29, after the owner asked whether Kiming shows every broadcast of a match,
whether finished matches link to real recordings, and whether watching could happen inside the
app. Everything below is free and needs no new account unless it says so.

The rule that came out of it: **a "watch again" link is a recording or a page that keeps showing
the match, never a channel.** A channel shows something else by the time anyone looks. Where
there is no recording, nothing is offered.

## Per source

| Source                                          | Live broadcasts                                                                                       | Recordings (VODs)                                                                                                                                            | Used by Kiming                                                                                    |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| PandaScore (free plan)                          | `streams_list[]`: `raw_url`, `embed_url`, `language` (ISO 639-1), `main`, `official`                  | None. The match and game objects have no video field (their schema allows no other properties). A YouTube `raw_url` is one video and stays as the recording  | Every entry, as `Match.streams`; the old single `stream` is still written                         |
| lolesports (Riot's feed)                        | `getEventDetails` → `streams[]` while live (provider, parameter, locale)                              | **Yes.** `match.games[].vods[]`: provider (`youtube`, `twitch`, `afreecatv`), video id, locale, `startMillis`/`endMillis` = where the game sits in the video | Per-game `vods`, every language, from where each game begins. Live streams are left to PandaScore |
| start.gg                                        | `Set.stream { streamName, streamSource }` (TWITCH, YOUTUBE, HITBOX, STREAMME); `Tournament.streams`   | `Set.vodUrl`: whatever the organiser entered, for the whole set                                                                                              | Twitch set streams; `vodUrl` on game 1 when it is a video (not a channel)                         |
| Lichess broadcasts                              | No stream field in the public API (`/api/broadcast/...`); the site's own pinned stream is not exposed | Each game's own page (`<round url>/<game id>`) is its permanent replay                                                                                       | A game's stream is now its own page; series games carry their page as a recording                 |
| Nadeo / trackmania.io                           | Nothing                                                                                               | Nothing                                                                                                                                                      | Nothing. Cup of the Day is cast on Trackmania's channels, which no API ties to a cup              |
| GRID Open Access, Valve, Wikipedia, ballchasing | Nothing Kiming reads                                                                                  | Nothing (ballchasing has replay files, not video)                                                                                                            | Nothing                                                                                           |

Details checked on real answers:

- lolesports, Worlds 2026 final (GEN v BLG): 16 recordings per game, YouTube for most languages,
  Twitch for Hungarian, SOOP for Korean. `startMillis` is null for some (no offset known, the
  video starts at its beginning). A game that was not needed has none. The recordings appear
  some hours after the match. Same undocumented feed and key as the live data (see
  `apps/web/convex/lolesports.ts`); no terms found either way.
- PandaScore: the stored matches show what `streams_list` holds in practice: Twitch and Kick
  channels, and YouTube `watch?v=` videos (the live broadcast, which YouTube keeps as a video
  afterwards). Field definitions: the PandaScore match schema (`streams_list` items have exactly
  `embed_url`, `language`, `main`, `official`, `raw_url`; "the main stream is always official").
- start.gg: schema from the published reference (mirrored at `smashgg-schema.netlify.app`, which
  `developer.start.gg/reference` redirects to). `vodUrl` is free text: only a YouTube video,
  Twitch video or SOOP recording is accepted. Adds one object per set to the sets query, well
  under the 1,000 objects a request may hold.
- Lichess: `/api/broadcast/{tour}/{round}/{id}` answers `round`, `tour`, `study`, `games`, `photos`;
  checked on twelve live broadcasts, none had a stream or video field. The HTML pages sit behind a
  Cloudflare check for scripts, so nothing is read from them.

## APIs that would need a new credential (not added)

- **Twitch Helix** `GET /helix/videos?user_id=…&type=archive`: a channel's past broadcasts with
  `created_at` and `duration`, so a recording and its offset could be worked out for a PandaScore
  Twitch stream (match start − video start). Needs a Twitch app (client id + secret, client
  credentials flow). Free, but a new credential: the owner decides.
- **YouTube Data API v3**: `videos.list` (1 unit) would confirm a PandaScore YouTube video still
  exists and is public; `search.list` costs from a separate 100-calls-a-day bucket. 10,000 units
  a day free. Needs an API key: the owner decides.

Neither is needed for what is built: lolesports and start.gg already give recordings, and a
PandaScore YouTube video is its own recording.

## Watching inside the app

Players are put in the page only when the viewer taps; until then nothing of another site loads
and no third-party cookie is set. No credential is needed for any of them.

| Platform                    | Embed                                                                                           | Terms that matter                                                                                                                                                                                   | In Kiming                                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| YouTube                     | `https://www.youtube-nocookie.com/embed/<id>?playsinline=1&start=<s>`                           | At least 200 × 200 px; nothing laid over the player or its controls; at most one autoplaying player; the Referer must reach YouTube (no `no-referrer`)                                              | Live videos and recordings, from the game's start, inline on iPhone (`playsinline`)                         |
| Twitch                      | `https://player.twitch.tv/?channel=<name>` or `?video=v<id>&time=1h2m3s`, plus `&parent=<host>` | **At least 400 × 300 px.** `parent` must name every host the page is served from; Kiming passes `location.hostname`, so production, previews and localhost all work. Mobile browsers never autoplay | Only where the player can be 400 px wide (tablet, desktop, phone held sideways); opened on Twitch otherwise |
| Kick                        | `https://player.kick.com/<channel>` (Kick help centre; `autoplay`, `muted` options)             | None published beyond the help article                                                                                                                                                              | Live channels                                                                                               |
| SOOP, Huya, Douyu, Bilibili | No documented embed found                                                                       | —                                                                                                                                                                                                   | Opened on their own sites                                                                                   |
| Lichess                     | `lichess.org/embed/broadcast/...` exists                                                        | —                                                                                                                                                                                                   | Not used: Kiming draws the board itself; the game's page is linked                                          |

iPhone home-screen app: inline playback needs `playsinline=1` (YouTube) and the iframe's
`allow="autoplay; fullscreen; picture-in-picture; encrypted-media"`. Video never starts without a
tap on iOS, which matches "load only on tap". Checked in Chrome at iPhone 14 Pro size (YouTube
inline); not yet on a real iPhone, where Safari's tracking prevention may change how Twitch's
player behaves.

Spoilers: Kiming never fetches or shows a recording's title or picture. The embedded player
itself shows the video's title before it starts; lolesports' recordings are the day's broadcast
(the Worlds final's reads "GEN vs BLG | WORLDS 2026 | …"), which names who played but not who won. With scores
hidden, only game 1's recordings are offered, so the number of games played stays unsaid.

Headers: `apps/web/public/_headers` sets `frame-ancestors 'none'` (who may frame Kiming), not
`frame-src` (what Kiming may frame), and its `Permissions-Policy` leaves autoplay, fullscreen and
picture-in-picture alone. **No change is needed.** If a `Content-Security-Policy` with
`default-src`/`frame-src` is ever added, it must allow `https://www.youtube-nocookie.com`,
`https://player.twitch.tv` and `https://player.kick.com`. If a `Referrer-Policy: no-referrer` is
ever added, YouTube embeds stop working.

### A player that keeps going while browsing

Feasible, and built as `WatchDock` in `apps/web/src/bearing/streams.tsx`: one store says what
plays; the match's own page draws it inline, every other page draws it in a dock above the tab
bar, mounted once by the frame outside the routed pages. Limits: an iframe reloads when it moves
between the two (a recording starts again at its game's start, a live stream at live), because
reading a player's position would need YouTube's and Twitch's player scripts; YouTube's 200 px
minimum makes the dock nearly full width on a phone; Twitch's 400 px minimum means a Twitch
stream cannot be docked on a phone held upright, and stops instead.
