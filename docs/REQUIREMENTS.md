# Kiming: requirements

Kiming (code name Bearing) follows esports and chess: Counter-Strike 2, League of Legends,
Rocket League, chess and Trackmania. This document says what the app must do, what has been
decided, and what is still open. It was first written on 2026-11-16 as a handover for the
Bearing design, which the owner replaced on 2026-11-27 with the Kiming redesign ("Everything from
before can be thrown out"). Sections 2 to 4 and 9 to 15 were rewritten on 2026-11-30 to describe
the app as it is built now; the data and account sections still hold as first written, with
facts brought up to date.

## 0. How to read this

**What is settled and what is not.** Every requirement is marked:

- **Agreed**: decided by the owner. Do not change without asking.
- **Proposed**: my recommendation, not yet confirmed by the owner. Build it this way unless told
  otherwise, and say so when you do.
- **Open**: needs a decision from the owner before it can be built. Listed again in section 15.

**Sources of truth, in order.** If two disagree, the earlier one wins.

1. This document.
2. The running app (`apps/web/src/screens`, with its styles beside each screen and in `apps/web/src/styles`):
   the reference for look, spacing and motion.
3. `docs/BRAND-CORE.md`: who it is for, the promise, the character, the principles.
4. `docs/BRAND.md`: the earlier Bearing identity, kept for the reasoning behind dots, discs and
   motion. Where it differs from the app, the app wins.
5. The studies in `docs/research/` (ratings, history) and `docs/FORMATS.md` (how an event's format
   is read and drawn), for what they cover.

**The owner's standing rule (Agreed):** "If you want to introduce new tech, discuss it with me
first." This covers libraries, services and frameworks.

## 1. The product

**Promise (Agreed):** Everything you follow, in one clear view: what is on, what is next, where it
stands.

**Who it is for (Agreed):** someone who follows several competitive scenes at once and is tired of
piecing the picture together from wikis, league sites, social feeds and streams. It starts as a
private tool for its owner and goes public only "when it is amazing".

**The questions it answers (Agreed):**

1. What is on now? Live matches with the state of play.
2. What is next for me? A personal timeline from everything followed, in local time, including
   matches that only happen if a followed team wins first.
3. What did I miss? Results for followed things, including bad news.
4. How does this event work and where does it stand? The format in plain words, with the bracket
   or table as the centrepiece.
5. Who is this team or player? Line-up, history, form, results.

**What it is not (Agreed):** not a wiki, not a news site, not a betting product (no odds, ever),
not a social network, not a statistics lab.

**Character (Agreed):** clear, solid, alive. Calm by default; live sport is the one thing allowed
to move.

**Depth (Agreed on 2026-11-16 and 2026-11-29):** Kiming is meant to carry the depth itself, so
that nobody has to leave for HLTV or Liquipedia, wherever a source for it can be had free or for
little. The owner turned down the smaller aim ("a dumbed down version") and later asked for all
the history there is: "You should be able to get all the information about anything in this
space you would want to have." Missing data is better than wrong data: a guess is never shown as
a fact.

## 2. Scope

| Item     | Requirement                                                                                                      | Status   |
| -------- | ---------------------------------------------------------------------------------------------------------------- | -------- |
| Games    | Counter-Strike 2, League of Legends, Rocket League, chess, Trackmania                                            | Agreed   |
| Later    | Football and other sports, through the same data model                                                           | Agreed   |
| Platform | A web app that works on a phone (also installed to the iPhone home screen) and on a wide screen, with equal care | Agreed   |
| Tabs     | Live, Schedule, Rankings, Following (section 4.1)                                                                | Agreed   |
| Pages    | Match, event, season, team, player, organisation, organiser, a game's ranking, Compare, Multi-view, Settings     | Built    |
| Language | English                                                                                                          | Proposed |
| Accounts | Optional, through Clerk, with follows synced through Convex (section 8)                                          | Agreed   |
| Audience | One private user first; nothing in the design may assume that                                                    | Agreed   |

Built since version 1 and no longer "later": push alerts for followed things, calendar feeds,
broadcasts and recordings, hiding scores, Kiming's own ratings and chances. Still out of scope:
native apps, any editing of data by users, odds or betting of any kind.

## 3. Identity

The Kiming identity, as built (`apps/web/src/styles/bearing.css` for the tokens, `kiming.css`
for the design on top):

- **I1 (Agreed).** Grounds are plain black and white, in a light and a dark mode that follow the
  system unless Settings overrides it. The brand's one colour is indigo; it lives in the sky, the
  accent (Soon, Following, the first light) and the mark. Kiming's amber accent ("Sunrise") was
  removed on 2026-11-28 on the owner's word; a second brand colour needs asking.
- **I2 (Agreed).** The mark is three indigo discs, drawn with the word in
  `apps/web/src/ui/logo.tsx`; `scripts/make/icons.mjs` draws every app icon from it. A link shows a picture on the sky: of the page
  itself where one has been drawn ahead (the day's matches and their events, what accounts follow,
  each rated game's best teams, the rankings, the seasons under way), else the standing one of its
  kind of page. Nothing is drawn because somebody asks for an address
  (`apps/web/convex/share*.ts`, `packages/domain/src/share.ts`).
- **I3 (Agreed).** The top card of each page wears the sky of the viewer's hour, in both themes:
  cumulus by day, low light at dawn and dusk, stars and a violet nebula at night. Teams and
  players on the card give the sky a little of their colour, and the side that is ahead gives
  more (`apps/web/src/ui/sky/drawing.ts`, `ui/sky/nebula.ts`, `ui/sky/sky.tsx`). Shared link pictures use
  the same sky, never a flatter copy.
- **I4.** Everything else is large rounded rows and panels on the plain ground.
- **I5.** Typeface: Zalando Sans for everything. Numbers use tabular figures.
- **I6 (Agreed on 2026-11-16).** Team colour belongs to the team. A team is shown by its own mark
  and a player by their picture wherever a source has one; the mark stands on its own, with a
  plate only where it would be lost on the ground. Without a picture, a flat disc in the team's
  colour with its short name.
- **I7 (Agreed on 2026-11-16).** Glass where something floats over the page (the navigation):
  translucent, with a blur; solid where a browser cannot blur.
- **I8.** Icons are Lucide (`lucide-react`). A button says what it does in words; icon-only
  buttons are avoided (owner, 2026-11-29).
- **I9 (Agreed on 2026-11-29).** Facts stand side by side as their own items, not joined by dots
  into one line ("András Fercsák · Hungary · 26 years old" was disliked). No coloured underline
  on the active tab, no curved separators between rows, no decorative star on rows of the page's
  own subject.
- **I10 (Agreed on 2026-11-16).** No legends under drawings and no explanatory notes: a drawing
  that needs one is redrawn, and states are shown by colour and marks rather than sentences.
  Where a number needs explaining (a rating), a small (i) opens a sheet.
- **I11.** Sample and test data rotate through several teams, so no team's colour reads as the
  brand's.

## 4. Screens

Requirement IDs are for reference in reviews. Unless marked, what is listed here is built.

### 4.1 Everywhere

- **G1 (Agreed on 2026-11-29).** Four tabs: Live, Schedule, Rankings, Following. With room they
  sit in the top bar beside the mark; on a phone they move to a capsule at the bottom, within
  reach of a thumb. Each tab keeps where it was left (scroll, the day on the schedule); pressing
  the tab one is on goes back to its top, then to its start. Rankings became the fourth tab on
  2026-11-29.
- **G2 (Agreed).** Search is not a place: it opens over any page, from its button in the frame,
  with Ctrl K (Cmd K) or with "/". It finds teams, players, events, seasons, organisations and
  rankings as the viewer types, and with two names ("vitality spirit") the matches of the two; a
  chess player who is in no event is found through Lichess's list of FIDE players.
- **G3.** The frame (mark, tabs, search, account) is there from the first moment, also while the
  world is on its way; a page arrives into it with its loading shape, never a spinner alone.
  Every page has a designed state for loading, for "nothing here" and for "could not load".
- **G4 (Agreed).** Every time is in the viewer's own time zone and locale, with a relative time
  next to an absolute one ("20:30", "in 50 min").
- **G5.** Every match, team, player, organisation and event shown anywhere is a link to its own
  page, and a mark in a row travels into the page it leads to. Within one view a thing is a link
  once, and one feature has one way in: two controls that lead to the same place, or a fact said
  twice, are a fault (owner, 2026-12-22: "a big issue with redundancy").
- **G6 (Agreed on 2026-11-16).** Back leads to where the viewer came from, and says so by name; the
  page comes back as it was left, with its folds open and at its height. A page opened directly
  has nothing to go back to and shows no way back: its top card links to what it belongs to. On a
  phone the way back sits in the top bar.
- **G7 (Agreed on 2026-11-16).** Everything that can be pressed answers the pointer before it is
  pressed, and the press itself: "apple is the least standard we want to achieve". What cannot be
  pressed does not. Every control also works with the keyboard and shows where the focus is.
- **G8 (Agreed on 2026-11-29 and 2026-12-22).** Against spoilers there are two choices. **Hide
  scores** has three ways: off, what I follow (My games too), or everything. **Hide teams** goes with it (on
  unless switched off): who plays in a match that a hidden result decided is not named, only who
  could ("Vitality or NAVI", "Winner of semifinal 1"), since the pairing alone tells who won. A
  bracket's first round and the pairings of a Swiss stage stay named. The field of a cup and who
  takes part in an event are listed by name, never in the order they finished. A hidden score is revealed
  with a tap where it is drawn, that one result alone; hidden teams have a button of their own,
  "Show who plays", for that one match. While any scores are hidden, a pill in the top bar says
  so and opens the choices, which are also in Settings. What is
  hidden is taken out of the world every screen reads (`viewer/hidden-scores.ts`), so it stays hidden in
  lists, brackets, tables, places, form, earlier meetings, tallies, Compare and alerts, and only game 1's recordings
  are offered. The places of events long over, whose matches are no longer at hand, go by the same
  choice. An alert that a match begins still names its teams.
- **G9 (Agreed on 2026-11-16).** Moving between pages loads nothing again. The world is loaded
  once when the app opens and kept current; a visit that follows another draws at once from what
  the browser kept. The shared data comes from one snapshot at Cloudflare's edge, brought up to
  date every five minutes with what changed, with only the live overlay and account data as Convex
  subscriptions.
- **G10 (Agreed on 2026-11-17).** The parts of one event (its group stage, its semifinals, its
  final) are one page: choosing another changes what the page shows and keeps it scrolled where
  it was.
- **G11 (Agreed on 2026-11-16).** A country is shown with its flag. A team's people are listed in
  the order of their positions (League: top, jungle, mid, bot, support), substitutes and staff in
  lists of their own. A role is written as its word, then its sign.
- **G12 (Agreed on 2026-11-16).** Where a fact comes from, and when it was last checked, can be
  seen for every match and event as one quiet line at the foot of the page. Sources whose terms
  ask for a credit get it where their data is shown (GRID on match and event pages).
- **G13.** The account button opens a menu: who is signed in, their account, the settings, and
  signing in or out. Without accounts it leads straight to the settings.
- **G14 (Agreed on 2026-11-16).** The viewer's choices of look are kept on the device: theme,
  clock, time zone, chess board and pieces, Live's game filter.

### 4.2 Live

- **L1 (Agreed).** One match in front, on the sky card: something followed that is live, else a
  live match of My games, else the biggest live match (event tier, then how far into the event), else the viewer's next match
  (`apps/web/src/view/live.ts`, `screens/live/live.tsx`, `parts/front/front.tsx`). A few words say why it is
  in front. When it ends it stays a moment, saying so, before the next one takes its place.
- **L2 (Reworked 2026-12-07).** Under the card, "Live now": every match being played as a tile
  (a round of many chess boards or divisions is one tile, by its top board; the viewer's own and
  their games first). A press on a tile puts its match on the card: the card and its sky stay,
  only what is on it changes. Pressing the page's own choice again goes back to it; there is no
  separate way back. Then "Up next" (the next day and a half, a day at a time, the viewer's own
  of the week, the ones that matter most where there are many) and "Results". The events under way
  are on Schedule, not here as well; only when nothing is on within that day and a half does "Up
  next" begin with the events about to begin. Every row leads to its match.
- **L2b (2026-12-07).** The number on the Live tab counts only what is the viewer's own: what
  they follow and matches of My games, with a star before it (everything, without one, while
  nothing is followed), a round of many boards as one. Up next and Results give the viewer's own
  and the rest a heading and room of their own each, so that neither pushes the other out.
- **L3.** Matches that only happen for the viewer if something else goes their way are said in
  those words ("if Vitality beat Aurora").
- **L4.** Live can be narrowed to one game; the choice is kept on the device.
- **L5.** A first visit asks once what the viewer follows, offering the well-known names first
  (`screens/following/suggestions.tsx`).
- **L6 (Proposed, built 2026-12-07, reworked 2026-12-18).** Multi-view (`/watch`,
  `screens/watch/watch.tsx`): every game being played at once, or one event's (`?e=`). Ways in:
  "Multi-view" beside "Live now" and in an event page's header while two or more of its games are
  live, and on a live match's page while other games of its event are.
  - The layout follows the number of games: one fills the screen, a few share it so that all are
    in sight, many become a wall across the whole width to scroll (`screens/watch/wall.ts`). Where boards
    and matches share it, a row is as tall as its tallest tile.
  - In the view of everything, a round of chess shows its top 12 boards and the boards of anyone
    followed; the event's own view shows every board.
  - Any game can be put in focus (`f`), with the others in a rail beside it. A board opens whole,
    with clocks, engine and moves. A match is the Live page's card, and its broadcast plays in
    place of the card when the viewer asks for it.
  - Games are taken off and put back one by one, by event or by search, and "Hide finished" leaves
    only what is live; the address keeps only what differs from the usual set (`m`, `a`, `x`,
    `only`), so that a choice can be shared, and the browser's tab remembers it.
  - With nothing being played it says so, and offers what comes next, everything being played
    and the event's page.
  - It reads nothing from the store beyond what the Live page reads: the same world, whatever
    the number of games (measured 2026-12-18 against a stand-in store: the same 10 queries as
    Live, with or without `e` and `f`). Live chess is heard from Lichess, at most two rounds at a
    time; a broadcast loads only when it is pressed.

### 4.3 Schedule

- **S1 (Agreed on 2026-11-16).** The chosen day on the sky, large, with a strip of days under it
  that moves a week at a time (on a phone its arrows step a day, a swipe a week); a day with
  matches carries a mark; one press leads back to today, and so does Back from another day.
  The matches at hand go back about six weeks: before that the schedule says how far back it goes
  and leads there, and the way further back is closed.
- **S2.** Under the card, each event that plays that day: what the viewer follows first, then what
  is live, then what is still to come, then what is over. On a
  day of more than 16 matches an event shows what is live and next and folds the rest behind one
  button, so that a day of three hundred chess games stays a page; a shorter day is shown whole, and
  so are the smaller events of a past day. What was opened stays open for the browser's tab.
- **S3.** The events running that day, and those about to begin, stand beside the matches on a wide
  screen and under them, as a row to swipe, on a phone. An event whose matches are listed that day
  is not listed there again.
- **S4 (Proposed, built 2026-11-30).** A row of games narrows the schedule to one game, the marks
  under the days with it; the choice is the same one as on Live and is kept on the device.
- **S5 (Proposed, built 2026-11-30).** "Following" is not one day but everything of the viewer's
  from the chosen day on, day by day: what one person follows is a few matches a week, and a day
  picked at random has none.
- **S6 (Proposed, built 2026-11-30).** A calendar button turns the week of days into a whole
  month in the same card, the one folding into the other: a week to a row, a day to a cell
  with how many matches it holds and the marks of whoever the viewer follows that plays, and
  every event that lasts as one bar over the days it runs (a festival's sections as one; what
  the viewer follows in white; a league of months has a bar in each week it is played). A press on a day picks it, a
  press on a bar leads to the event (on a phone the bars are too thin to press, and a press
  anywhere picks the day). The month stands alone: the matches of a day come once it is
  picked. A swipe across the week moves a week on or back. The day, "Following" and the month are
  in the address, so that coming back from a match is coming back to the same view.

### 4.4 Rankings

- **R1 (Agreed on 2026-11-29, reworked on 2026-12-22).** The Rankings tab opens one game's whole
  table, the game and the table last looked at on the device, with the games as chips above it.
  There is no overview of all games: the owner turned down the page of eight small tables, and with it every figure made up
  for it ("How close the top is"). A figure in a ranking is one a fan already knows, or one that
  explains itself.
- **R1b (Agreed on 2026-11-29).** Where a game has a ranking of its own (Valve's for Counter-Strike,
  FIDE's lists for chess), it is the second choice beside Kiming's rating, named by who keeps it,
  and its place is also a column of Kiming's table. Kiming's own is always "Kiming rating", never
  "World ranking".
- **R2 (Agreed on 2026-11-29/30).** Kiming rates every game it covers, and the ratings stay
  visible while the model is improved. How it is worked out, tested and gated is in
  `docs/research/RATINGS.md`; a small (i) explains it in plain words (`parts/ratings/about.tsx`).
- **R3.** A row is place, name, the official place where there is one, the places or points moved
  (each heading says over what time), and the rating with how sure it is. The first twenty are
  shown, the rest behind one button; a link from a team's page opens the table at its row. League
  opens on its six top leagues together, each team with its league and its place among all
  leagues; one league or all of them is a press away. A team
  that cannot be placed stands under the table with the reason ("Too uncertain", "New line-up").
  A team is numbered only with a series in its game's last 90 days (CS2, Dota 2, Rocket League) or 120
  (League, Valorant, Siege); up to 180 days it stays listed, greyed, without a number. A team
  whose roster core plays elsewhere leaves the table ("Roster left → X"), a renamed team carries
  on under its new id, and a chess player is on a FIDE list only with a game in that time control
  within the year (`docs/research/RATINGS-V2.md` §5.8, §8.7).
- **R4.** The Club Championship is one tournament's table and stands on the Esports World Cup's page,
  not among the rankings (owner, 2026-12-22). What is wanted there is a ranking of organisations
  as organisations, across games; how it would be counted is open (section 15).
- **R5 (Built on 2026-12-04, from the owner's decisions on ratings v2).** Chess: per time control
  (standard, rapid, blitz) FIDE's list and Kiming's live rating, which is FIDE's made live by
  every FIDE-rated game since (of a match of many games, each one); and "Kiming overall" (classical 4/7, rapid 2/7, blitz 1/7, of
  the controls a player is active in). Online events do not count. A player inactive in a
  control for a year leaves its table, and their page says since when, the rating kept. A
  chess player's page shows FIDE's and Kiming's ratings side by side; chess chances come from
  the live ratings (`docs/research/RATINGS-V2.md` §8.8).
- **R6 (Agreed on 2026-12-04, narrowed on 2026-12-22).** Each rated game has a history page, linked
  from its ranking: who was #1 in each year, and the longest runs at #1, each dated, from the
  history as known now (`docs/research/RATINGS-V2.md` §7.5); an (i) says that past months are
  rated afresh. No greatest across games, no points
  compared across years, and no measure that only this page uses.

### 4.5 Following

- **F1.** Everything followed, as cards: teams, players, events and organisations. Each card says
  what it plays now or next, else how its last match ended, else plainly that nothing is on, and
  shows its last five results as dots.
- **F2.** Following an organisation follows each of its teams, in every game.
- **F3.** Following and unfollowing is one press on Follow, from any team, player, event or
  organisation page and from search. On the Following page a card let go of stays where it is,
  says "No longer followed" and can be taken back until the viewer leaves the page.
- **F4.** What else to follow stands on the same page, under the cards: My games as chips, then the
  well-known names first, narrowed by My games, with a way to search for others. A card leads to
  the page of the one on it; its button follows. There is no second page for it.
- **F5.** Followed things feed alerts and the account's calendar (section 4.10).
- **F6.** Two kinds of following (decided 2026-12-07). A team, a player or an organisation is
  followed with the star, and that is news: by default an alert as each match begins, its result
  (held back while Hide scores is on) and roster moves; "Starts soon" is a second alert for the
  same match and is switched on per follow or in Settings. An event, also starred, alerts as each
  of its matches begins. A game is added to **My games** (a check chip with the game's mark, no
  star, no bell), and that is interest: its matches, events and results come first, its chip leads
  the game rows, and it sends no alerts and is not in a new calendar. Any single match can be
  asked for on its page with **Notify me** (as it begins, and its result).

### 4.6 Match

- **M1.** The heading on the sky card: both sides with their marks, the score, the status in words.
  A match that has not started shows its start and each side's form.
- **M2.** Every map or game of the series, the one being played first, each in the form its game
  allows (section 5). Where nothing is known of the inside of the games, they are not listed a
  second time.
- **M3 (Agreed on 2026-11-16).** How the two sides have done against each other before, years back,
  with event, day and score (`meetings`).
- **M4.** Kiming's chance for each side, only where the rating is sure enough to say it
  (`docs/research/RATINGS.md` §5), never as odds.
- **M5.** Where it can be watched, in every language the source lists, and, once it is over, the
  recording of each game where one exists (never a channel). A player opens only on a tap, and
  keeps playing in a dock while the viewer browses. Details in `docs/DATA-SOURCES.md`.
- **M6 (Agreed on 2026-11-16).** League: lane against lane, each player with their champion and
  their kills, deaths and assists, what each side banned, the gold lead minute by minute under the
  objectives, and each player's line while the game is played.
- **M7 (Agreed on 2026-11-16 and 17).** Chess: the board in Kiming's style at the head of the page,
  with the moves beside it (on a phone as one strip under it); every piece moved, never replaced; pieces that can be moved by the
  viewer, starting a line of their own; an engine judging every position (Lichess's stored
  judgement where it has one, Stockfish 19 in the browser where not) as a bar, a line and a curve
  with marks on the moves; both clocks; players with face, flag, title and rating; the opening;
  the board can be turned. A game being played is live, move for move with Lichess. A match of
  several games is written out the way chess writes a match. Four boards and three sets of pieces,
  chosen in Settings.
- **M8.** Where the match sits in its event, and what winning it leads to.

### 4.7 Event and season

- **E1 (Agreed on 2026-11-28).** Each stage is drawn for its format, read from its matches, never
  as a flat list where the matches show a structure: Swiss as a grid by record, brackets single
  and double, groups, round robin tables, a cup's heats, a chess open as pairings. It is always
  clear who goes through, who is out, and how the stage progressed; one team can be followed
  through every stage. How each format is found and drawn is in `docs/FORMATS.md`.
  A match's plate in a bracket opens the match, whole; pointing at a team draws its way out
  within that stage. Who is followed through the whole event is picked from a row of the field's
  marks under the event's card (press again to let go): a card then shows every stage that one
  played side by side, each with its matches there, whom they were against and how they went,
  and what became of it in the stage (Proposed, built 2026-11-30). A bracket opens where the
  event is: on the round being played, and once it is over on its final.
- **E2 (Agreed on 2026-11-17).** An event played as matches (the same two players meeting game
  after game) is shown as its matches. What a game counts for is the organiser's.
- **E3.** Chess events show the organiser's own standings with its tie-breaks, and team
  competitions the teams' table; the organiser's site, official standings and rules are linked.
  Of an open of which only some boards are broadcast, a table made from those would be false: it
  lists only the players whose every game was shown, without places, and says so.
- **E4.** Dates, place, prize, final places and prize by place where known, who takes part, the
  event's mark. The final places go on through the earlier stages, as far down as the matches tell
  them. Places are not listed again where a table or bracket on the page already says them.
- **E5.** A season (a League split, the Counter-Strike Majors, the Esports World Cup, chess's
  Candidates cycle and World Cup) has its own page: its steps in order with the one being played
  lit, its table with what each place earns, and each region's slots. Choosing a step changes the
  matches, the table and the slots with it. A Major's season page gives way to the event's own
  page once the event has begun. An event shows where it sits in its season, and a team its own
  way through it. With hidden scores a season names no winners, places or table.

### 4.8 Team, player and organisation

- **O1 (Built 2026-12-07, owner: "whatever is best").** Organiser (PGL, ESL, BLAST, Riot Games…):
  one page per brand, as Liquipedia keeps them, each naming its owner (ESL: ESL FACEIT Group). Every
  event of theirs Kiming has, across games and years, live and next first; who won each; how many
  events since which year; who won most often (a qualifier is not a title); where it is based, since
  when, its site. An event may have several organisers (The International 2025: Valve and PGL).
  No source names organisers, so the list is Kiming's own (`packages/domain/src/organizers.ts`),
  each rule with where it was checked; an event no rule covers has none rather than a guess.
- **T1.** Team: mark, name, game, region; its organisation and the organisation's other teams; what
  is live and next; its events, each with its place and its matches folded under it, in one list
  with the results; its Kiming rating with its history back to its first series (as it stood
  then), the places it held and what its last series did to it; maps where the game has them.
- **T2 (Agreed on 2026-11-29).** Rosters as they stand, in the game's order of positions, with
  substitutes and staff apart. For League, each player's contract end and the moves announced in
  the last six months, each with its source; for other games, what their sources give, and no
  contract. A date is said as what it is: "joined" only where a source dates the join, "first
  match" where it is only the first match on record (the owner, 2026-11-29: a first match shown
  as "joined 2026" for Faker was misinformation).
- **T3.** Who played when: a team's line-ups through the years as a timeline, from Leaguepedia for
  League and Valve's files for Counter-Strike.
- **P1.** Player: name, handle, country, role or title, picture with credit, rating where the game
  has one; the current team; the career as dated stretches (League from Leaguepedia); events
  and matches in one list, as on a team's page. Where few matches name the player, the team's
  events and results follow, under the team's name.
- **P2 (Agreed 2026-12-04, PLAYER-RATINGS.md §7.2, RATINGS-V2.md decision 11).** League and Dota 2
  players: "How they played", never a rating, a rank or one number. Each measure (kill
  participation; share of team gold, Dota 2 net worth; share of team damage; deaths per 10
  minutes; against the opponent in the same role, gold and CS a minute, Dota 2 net worth and last
  hits a minute and gold, experience and last hits at 10 minutes) as the player's own figure and
  a band of percentiles ("52nd–89th") among the players of the same role at the same level (League:
  Tier S–A or Tier B events; Dota 2: professional events) with 30 maps or more over the last 12
  months. The band is the percentile give or take how far players typically move in a year. Shown
  from 30 maps in the role and level, with the count of maps; below that only the count. A line
  under it says that statistics carry their team; the source (Leaguepedia, OpenDota) is named.
  Worked out once a day (`performanceNode.recompute`) from `perfMaps`; the history is loaded with
  `scripts/performance/history.ts`.
- **O1.** Organisation: its teams in every game, each with where it stands and what it is doing;
  chess players the organisation has signed; its place in each Club Championship.
  Teams are linked to an organisation by the name they play under (`seasons.linkOrgs`), since no
  source says which teams an organisation fields.

### 4.9 Compare

- **C1.** Two of a kind side by side: two teams or two players of one game, or two organisations
  across games. What they did against each other first, as far back as Kiming has it, then what
  each is on its own, the same figures for both, row by row, counted from the same day. Chess is
  counted in wins with the draws beside, each game once although two sources record many of them.
  Every figure is counted from what Kiming has; where it has nothing, nothing is drawn. Either side
  can be changed or swapped in place, and the address keeps the pair. Reached from a Compare button on a top card, or from two teams about to meet.

### 4.10 Settings

- **SE1.** Alerts on this device (push, for what is followed, with one set of defaults for teams,
  players and organisations and one for events, as F6; never a result kept hidden), the look (system, light or dark), Hide scores, time (clock and time zone), the
  account's private calendar feed, the chess board and pieces, and where the data comes from.
  Calendar feeds also exist per team, player and event.

## 5. How a score is drawn, by game

**Agreed** as a principle ("that very much depends on the situation"); the split below was shown in
the Bearing prototype and not contested. The forms live on in the Kiming design.

| Game              | Small: a card or a row                                | Full: the match page                                              |
| ----------------- | ----------------------------------------------------- | ----------------------------------------------------------------- |
| Counter-Strike 2  | Every round of the live map, in two rows of twelve    | The same per map, plus rounds above and below a line for momentum |
| League of Legends | One dot per game; kills and the clock as numbers      | Objectives on the game clock, above and below a line, by size     |
| Rocket League     | Goals of the live game as the score; one dot per game | Goals on the five-minute clock; earlier games with goals in order |
| Chess             | One dot per game; a draw is one dot shared by both    | A row per player; the move count of the game in progress          |
| Trackmania        | One dot per round, in the colour of whoever won it    | A row per driver; the places the followed driver took             |

Dot states: won (filled with the winner's colour), being played (an outline that breathes, one
per match), to come (a pale outline, left out once the match is over).

**Data (closed on 2026-11-16):** `GameResult` carries `events` (each Rocket League goal and
League objective with its second on the game clock), `clock` (seconds played) and, for a
Trackmania cup, `cup.rounds` (the finishing order of every round). The sample world fills all
three. On real data, Counter-Strike rounds have no free source (section 14).

## 6. Motion and interaction

All **Agreed**. Timings are in `docs/BRAND.md`.

- **A1.** Live is shown by position (first on the page), a dot that sends out a ring, and one open
  dot. Decoration stays still unless motion is asked for: a moving sky stalls presses on machines
  without a graphics card (owner, 2026-11-28: "Site is pretty laggy").
- **A2.** When something is won, its dot lands with a small overshoot and the open dot moves on.
- **A3.** When a score changes, the new number rises into place.
- **A4.** When a match ends, it says so, then the next one takes its place.
- **A5.** Pressing a card or a row gives a slight press-in. The navigation marker slides.
- **A6.** With reduced motion set on the device, every loop stops and changes happen at once.
  Nothing depends on motion to be understood.
- **A7.** The owner called interaction and live behaviour "crucial". Do not judge a screen from a
  still image; show it working.

## 7. Data

- **D1 (Agreed).** One canonical model for every game, in `packages/domain/src/model.ts`. Source
  formats never reach the screens.
- **D2 (Agreed).** A generated sample world (`packages/domain/src/sample`) drives development and
  the screenshot checks. Keep it: it shows every state at once.
- **D2a (Proposed).** The sample world is played forward so that live behaviour can be seen:
  `advance` in `packages/domain/src/sample/play.ts` is a pure function from one world to the next
  (a round is won, a goal goes in, a match ends, the winner moves on in the bracket). It runs
  faster than real time.
- **D3 (Agreed).** Unknown stays unknown. Nothing is guessed, and any generated sentence is derived
  strictly from match state.
- **D4.** Real data arrives through one adapter per source, each mapping into the model with
  provenance. The screens only ever read Kiming's own store. What each source gives, lacks and
  allows is in `docs/DATA-SOURCES.md`.
- **D5 (Agreed on 2026-11-16).** Real data, from the best source for each game. The owner: "We
  should make use of all the information we can get and have, the best stuff." Running today:
  Lichess broadcasts for chess; PandaScore's free plan for Counter-Strike 2, League of Legends
  and Rocket League; for League also the feed behind lolesports.com, Leaguepedia and Riot's
  official data through GRID; for Counter-Strike also Valve's ranking files and Wikipedia for the
  Majors; for Rocket League also start.gg and ballchasing.com; for Trackmania Nadeo's own
  services (since 2026-11-29).
- **D5d (Agreed on 2026-11-16, restated 2026-11-28).** No paid data plans, unless something no
  free source has is "really reasonable", at about the price of a streaming subscription. The
  owner on PandaScore's prices: "I will absolutely NOT pay 1000€ per game per month".
- **D5h (Agreed on 2026-11-16).** A source that can be reached but has not allowed it is not
  built on. That is BLAST's own API (Rocket League in full) and bo3.gg's (Counter-Strike maps,
  rounds, player lines): the owner asks each in writing first.
- **D5e (Proposed).** The lolesports feed is unofficial: Riot publishes no terms for it, neither
  allowing nor forbidding. It is used for a non-commercial Kiming, named as a source on the
  match page, and is one deployment variable (`LOLESPORTS_KEY`) away from being off.
- **D5a (Proposed).** A deployment is on sample data or on real data, never a mixture. `npx convex
  run sample:useLive` switches to real data and `sample:reset` back. Production is on real data.
- **D5b (Proposed).** Where a source does not say something, the model leaves it out and the
  screens draw less: a map of which only the winner is known is one row saying who won; a team
  without a known colour is drawn in ink; a line-up without join dates says "first match", not
  "joined".
- **D5c (Agreed on 2026-11-28).** Nothing is removed once it is over: "this maybe could go too?".
  Screens read the last sixty days at once, and older events, teams and players by the page that
  shows them. The plan for all earlier history is `docs/research/HISTORY-PLAN.md`.
- **D5j (Agreed on 2026-11-28).** Stay within free plans by how things are built, not by leaving
  data out: no new per-minute jobs, unchanged work skipped by fingerprint, only what changed
  written, sources asked one request at a time with backoff. Every new job states its calls,
  reads and requests a day against the limits.
- **D6.** Freshness: a live match is at most 30 seconds behind its source while anyone has Kiming
  open (from a minute after the first of them opens it) or an alert waits on it, and at most five
  minutes while nobody does: asked every half minute around the clock, the live sources alone read
  more than Convex's free plan allows in a month (8 December 2026). Schedules at most an hour. Every match and event shows when its source was last checked, and says so in words when
  a match still open has gone three hours without its source answering. A daily health report
  lists what is stuck, late, missing, or where two sources disagree.
- **D7 (Agreed).** Licensing decides what can go public. Most sources in use are free only for
  non-commercial use. Team marks and player pictures are shown from the addresses the sources give
  for them; nobody has licensed them to Kiming, which is a thing to settle before Kiming earns
  money.
- **D8 (Agreed on 2026-11-16).** The code is open source under AGPL-3.0. The owner would like
  Kiming to earn money one day; on that day the free plans end and paid agreements are needed, so
  earning is a later decision with a known cost, and nothing is built for it now.

## 8. Accounts, sync and the backend

**Agreed** on 2026-11-16. The owner raised both ("we should probably go for clerk no?", "Would
convex make sense?"), I recommended Convex now and Clerk later, and the owner decided on both now:
"convex and clerk, since we can just make it ready for production anyway". Build this part to
production standard, not as a demo.

- **K1 (Agreed). Backend: Convex.** It fits this product for three reasons. Queries are live, so a score
  that changes on the server reaches every open screen without extra plumbing. Its scheduled and
  cron functions can run the source adapters of section 7. It is TypeScript end to end and has an
  adapter for TanStack Query, which this app already uses. Costs to accept: the data model and
  queries are Convex's own and not SQL; the TanStack Query adapter is documented as beta; and at
  public scale the bill follows function calls, which a live product makes many of. The backend is
  open source and can be self-hosted, which limits the lock-in.
- **K2 (Agreed). Accounts: Clerk.** Sign-up, sign-in and the user profile go through Clerk, joined
  to Convex through Clerk's documented Convex integration. Clerk's screens are restyled to the
  Kiming identity; the default look does not fit.
- **K3.** The app stays fully usable without an account: follows are then kept on the device,
  behind the small interface they already have (`apps/web/src/viewer/follows.ts`). Signing in adds
  sync; it is never a wall in front of the content.
- **K4.** Follows made on the device before signing in are carried into the account on first
  sign-in, and from then on are the same on every device.
- **K5.** Keys and secrets for Convex and Clerk never go into the repository. `.env` files are
  ignored; the variables that are needed are described in `apps/web/.env.example`. The owner
  creates projects and supplies keys: ask for them, do not invent placeholders that look real.
- **K6.** No tracking, no advertising identifiers, no selling of data. An account holds an email
  address, the list of follows and the devices that take alerts, nothing else.

## 9. Later

Proposed, in no fixed order: the history of every game back to its start
(`docs/research/HISTORY-PLAN.md`), the gaps of section 14, a daily digest, football.

## 10. Quality

- **Y1.** Works from 320 px to 1920 px with no sideways scrolling. Verified at 390 and 1440.
  Desktop gets the same care as the phone (owner, 2026-11-29).
- **Y2.** Text contrast of at least 4.5 to 1 in both modes. A team's colour is never the only
  carrier of meaning: dots have labels, discs have names.
- **Y3.** Everything can be reached and operated by keyboard; anything without words has a name
  for screen readers.
- **Y4.** First screen usable in under two seconds on a mid-range phone on a normal connection.
- **Y5.** `vp check` (format, lint, types) and `vp run -r test` pass before anything is called
  done.
- **Y6.** Every screen is looked at in a real browser, in light and dark, at phone and wide width,
  before it is shown to the owner. `scripts/check/app-shots.mjs` does this on the sample;
  `scripts/check/site-*.mjs` check the public site (see the README).
- **Y7.** Diagrams and drawings are checked against their own guides before they are shown.
- **Y8 (Agreed on 2026-11-29).** Any model (rating, chance, ranking) is studied before it is
  built: literature, a fixed evaluation protocol, a backtest with intervals, limitations, written
  in `docs/research/`. Only what the study supports is shown.

## 11. Technology

| Area          | Requirement                                                                        | Status |
| ------------- | ---------------------------------------------------------------------------------- | ------ |
| Packages      | pnpm workspace; Vite+ (`vp`) for dev, build, check and test                        | Agreed |
| Interface     | React 19, TanStack Router (file routes), TanStack Query                            | Agreed |
| Styling       | Plain CSS scoped to `.bx`: shared in `styles/`, the rest beside its part or screen | Agreed |
| Icons         | `lucide-react`                                                                     | Agreed |
| Chess         | `chessops` for the rules and written games; `stockfish` (19, in a worker)          | Agreed |
| Font          | `@fontsource-variable/zalando-sans`                                                | Agreed |
| Link pictures | `satori` and `@resvg/resvg-wasm`, in the backend (owner: "Sure, if free")          | Agreed |
| Alerts        | Web Push with the app's own code, no package                                       | Agreed |
| Backend       | Convex (section 8)                                                                 | Agreed |
| Accounts      | Clerk (section 8)                                                                  | Agreed |
| Hosting       | Cloudflare Pages (project `bearing`) at `kiming.vincentmay.com`                    | Agreed |
| Licence       | AGPL-3.0, public at github.com/vincentmay/bearing                                  | Agreed |

Anything not in this table needs the owner's agreement first.

## 12. Where things are

How to run, check and deploy is in the README. The code:

- `packages/domain`: the canonical model, what is derived from it (format reader, ratings and
  chances in `src/predict`, seasons), the sample world, and one mapper per source in
  `src/sources`.
- `apps/web/src`: `screens/<name>` for each page and `parts/<name>` for what several pages show,
  each with its CSS; under them `ui` (building blocks), `view` (what a screen needs, worked out),
  `data` (where the world comes from) and `viewer` (account, follows, hidden scores, settings).
- `apps/web/convex`: the backend: the store, one job per source, health and repair, ratings,
  alerts, calendars, shared pictures, and the edge snapshot (`lib/world/snapshot.ts`) with what changed since
  it was put together (`changes.ts`).
- `apps/web/functions`: the Pages Functions: the snapshot, and the pages written out for search
  engines and link previews.

## 13. Decisions made by the owner

The decisions behind sections 2 to 11, with their dates, in one list:

- 2026-11-16: Convex and Clerk; open source under AGPL-3.0 at github.com/vincentmay/bearing;
  Cloudflare Pages; no paid data plans; team marks and player pictures; glass; back leads to
  where the viewer came from; no legends.
- 2026-11-27: the full Kiming redesign; "Everything from before can be thrown out."
- 2026-11-28: live at kiming.vincentmay.com, without a redirect from the old address; no amber;
  nothing removed once it is over; push alerts, calendar feeds and link pictures; stay within free
  plans by smart engineering.
- 2026-11-29: Hide scores as option A (G8); Rankings as the fourth tab (G1); research before any
  rating or prediction is built (Y8); all the history there is (section 9); the same care on
  desktop as on the phone.
- 2026-11-29/30: Kiming ratings for every game it covers, kept visible while the model is improved
  (R2).

## 14. Known gaps

What the app shows wrong or misleadingly today, and the largest gaps in depth, from the depth
review of 2026-11-29 (since removed; in git history as `docs/research/DEPTH-MATRIX.md`), checked
again against the code on 2026-11-30. Items fixed since are left out.

**Shown, but wrong or misleading:**

1. **Organisations are joined to teams by name.** `seasons.linkOrgs` links a team to an
   organisation by the name it plays under; an academy renamed or a sponsor name ("1win") can be
   missed, and two teams sharing a name stem merged. The page does not say the grouping is
   inferred.
2. **One team under two names.** PandaScore and Valve's ranking name some teams differently
   ("NIP" and "Ninjas in Pyjamas", "TheMongolz" and "The MongolZ", "PVISION" and "PARIVISION");
   to a fan these read as different teams. A table of source ids (source, its id, Kiming's id,
   who decided, when) would replace matching by name.
3. **"By map" on a Counter-Strike team page is a small, biased sample.** It counts only maps with
   a name, which are Major maps from Wikipedia, and gives no sample size or period, so
   "Mirage 2–1" reads as the team's Mirage record.
4. **Line-ups outside League never end.** PandaScore's stints carry no end, so every player counts
   as still in the team until the source drops them.
5. **The organiser is blank** on every Counter-Strike, League, Rocket League and chess event
   (only Trackmania names one), while Lichess's `tour.info` and Leaguepedia's `Tournaments` have
   it.
6. **Format words may be wrong** where the source's stage shape is ambiguous: Counter-Strike
   stages read as double elimination were not checked one by one against the organisers' rules.
7. **Kiming's rating and official ranks look alike** on organisation pages ("#21 World ranking"
   beside "#50 Kiming rating"); saying what Kiming's rests on ("from 214 series") would keep it
   from reading as official.

**Largest gaps in depth, still open:**

| Gap                                                                    | Games       | Free source, where there is one                                                    |
| ---------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------- |
| Map names and scores outside the Majors                                | CS          | FACEIT Data API for FACEIT-run events (terms to read); none for ESL, BLAST, PGL    |
| Dated joins and leaves                                                 | CS, RL      | Valve's files date a first match only; start.gg line-ups per event; by hand        |
| Season statistics per player and team (KDA, damage, objectives, sides) | LoL, RL     | Computed from Leaguepedia's scoreboards and ballchasing's lines                    |
| Past winners of an event series; trophy cabinet; earnings              | all         | Placements Kiming keeps; Leaguepedia `TournamentResults`; PandaScore past events   |
| What a place leads to, on the event itself                             | all         | Season rules Kiming keeps (`packages/domain/src/seasons`); Leaguepedia `Qualified` |
| Chess player depth (birth year, rating change per event, openings)     | CH          | Lichess FIDE API; Lichess broadcast players; ECO codes in stored games             |
| Rankings for Trackmania; ranking history for every game                | TM, all     | Nadeo leaderboards; Valve's files since 2024; Kiming's own daily ratings           |
| Live Counter-Strike round score; map veto                              | CS          | None free. A live map should say its score is not available rather than show 0–0   |
| Staff history, name changes, retirements                               | LoL first   | Leaguepedia `RosterChanges`, `TeamRenames`, `PlayerRenames`, `Retirements`         |
| Head to head of players; records ("longest game", upsets)              | CH, LoL     | Kiming's own games and ratings; Leaguepedia                                        |
| "What X needs" in a group or circuit                                   | CS, LoL, CH | The format reader plus organisers' rules                                           |
| Team facts: founded, website, socials                                  | CS, LoL, RL | Leaguepedia `Teams`; Wikidata (CC0)                                                |

## 15. Open questions for the owner

1. Counter-Strike maps, rounds and player lines outside the Majors: no source is both cheap and
   clean (BALLDONTLIE declined; PandaScore Historical from 400 € a month). What is left is the
   answers to the drafted emails (HLTV, bo3.gg, PandaScore), and for Rocket League BLAST's (D5h).
2. English only, or German as well?
3. A domain of Kiming's own; until then `kiming.vincentmay.com`.
4. Before any launch that earns money: an EU trade mark check on the name "Kiming", a check of
   the mark against existing marks, and paid data agreements (D7, D8).
5. The history plan's decisions (`docs/research/HISTORY-PLAN.md` sections 7 and 8.9): Cloudflare
   R2 for the archive, a Trackmania OAuth app for drivers' names, asking FIDE about its rating
   lists.
6. Set aside for now (owner, 2026-12-22): a ranking of organisations across games (R4). First come
   the games of the Club Championship that Kiming lacks; then what a place in each is worth.
