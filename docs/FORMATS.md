# How an event's format is read and drawn

Sources seldom say how a stage is played. PandaScore hands over a Swiss stage as 33 matches in
one round called "Round"; Lichess keeps one event in several broadcasts (a tie-break, four
groups, semifinals, finals) and says of a knockout only "6x 4-player Knockout". So the format is
read from the matches themselves: who met whom, in what order, at what record, and who turned up
in the stage after. The reader is `packages/domain/src/format.ts`; its tests
(`packages/domain/tests/format.test.ts`) hold the cases below.

## The shapes

Every stage of every game is one of six shapes, and each shape has one drawing.

| Shape     | What it is                                                                   | Drawn as (`apps/web/src/parts/stages`)                             |
| --------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `tree`    | Elimination: single, double, a group of four as a bracket, a match for third | `bracket/`: columns of plates joined by lines                      |
| `records` | Swiss by record: so many wins go through, so many losses go out              | `swiss.tsx`: a column a round, the matches of each record together |
| `table`   | Round robin, a league season, a Swiss counted in points                      | `standings/`: standings with every result in order as a dot        |
| `duel`    | One match between two, however many games                                    | the match itself (`parts/chess/series.tsx` for chess)              |
| `heats`   | More than two in a match, the first few go on (Trackmania's cup)             | `heat.tsx`: a column a round, a card a heat                        |
| `list`    | Rounds and pairings, where nothing more can be said                          | `pool.tsx`: the rounds, the one being played open                  |

An event is **steps** in the order they are played. A step is one **pool** or several side by
side (groups). What became of each competitor in a pool is its **fate**: through (and where
to), out, still in it, or the winner, with the place it finished in where the matches say.
The line of steps is drawn in the event's top card (`event-path.tsx`) with the number that go on
between two steps; the fates mark every drawing the same way (indigo for through, stepped back
for out).

Through and out are said with a colour and a mark, not a sentence: green with a tick or an
arrow up, red with a cross (`--go`, `--stop`; nothing else on a page is green or red). A
competitor can be picked in any drawing and is then followed through the whole event
(`way.tsx`): its stages in a line with how it did in each, and its results in the stage being
looked at; every drawing marks it while it is picked. An event's own colour, taken from its mark
(`tint.ts`), lights the sky of its top card.

## What is read, and from what

- **Swiss by record.** The matches are walked in the order they were played. Where both sides
  of nearly every match have the same record, later matches wait to be drawn and teams stop at
  a number of wins or losses, it is a Swiss. The rules (three wins, three losses) are found
  from the field and the number of matches listed. Matches not yet drawn fill the rounds in
  the order they are due, so the grid shows the places still open. Whoever has already got to a record stands there before the round is drawn: a team that has just gone 1–1 is shown at 1–1 while its opponent is not known yet.
- **A stage with nothing drawn** that lists as many matches as the Swiss before it is played
  the same way.
- **Groups.** A stage in which the competitors fall into sets that each play everyone is that
  many round-robin groups, whatever the stage is called.
- **Anything else between teams** is a table by matches won and lost, with every result in
  order. Who went through is known from the stage after.
- **A bracket** is read from its links where the source gives them. A match is in the lower
  bracket where it takes in a loser, where only lower matches feed it, or where its winner goes
  on to a lower match (RLCS starts its lower bracket with teams from the groups, in rounds that
  take in no loser, before the upper bracket's losers drop in). A match fed by both losers
  of the round before the final is the match for third place, unless its name says it is an
  elimination match: the same shape inside a group of four is the group's lower half. The
  PandaScore mapper (`sources/pandascore.ts`) names a stage's format by the same rule: a match
  for third place is no lower bracket, so eight teams with one beside their final are single
  elimination, and the match for third is a round of its own before the final.
- **A knockout with no links** (chess) is read from the pairings: whoever meets after each has
  played an earlier match came through those matches. Two matches fed by the same two are a
  final and a match for third place; several such sets are brackets that play for places
  (1st to 4th, 5th to 8th), named for where their players stood in the groups before.
- **Who won a tied match** is the side that played in the round after. A match that went to an
  armageddon is won there: by whoever wins it, and by Black if it is drawn (`winnerOf`).
- **Parts of one event.** Tournaments of one series are put in order by their dates and by
  what their names say (group, semifinal, final), and belong together where the later one is
  played by the earlier one's field. Parts with fields of their own and no such names (Masters,
  Challengers; Rapid, Blitz) are competitions side by side and each keep their own page. A
  part that only repeats its sisters ("Group Stage: Combined") is left out.
- **Who went through** is whoever is in a later step, even one further on. Whoever is in none
  is out, but only once every later step has its field.
- **A field of many.** A Trackmania cup's stages say how a field is raced (`rules.race`): a
  time attack (each driver's best time, `GameResult.times`, the fastest first) or a knockout
  (rounds on one track, the slowest out after each). Both are heats; a knockout that is the
  event's last step gives every place, and while it runs its `ranking` holds only those already
  out. A heat of more than ten shows its first eight; the match's page has everyone.
- **An open's table.** Where the organiser publishes one, its points and places stand; once the
  event is over every place is the organiser's, and the list of players under the table is left
  out, as it would say the same again. Lichess often broadcasts only the top boards: each result
  stands in its own round, and a round with no game of a player on record is a dash.
- **A stage after its last day** is over, whatever its source last said of a game: one still
  "to come" was never played, and one still "being played" two days on is one whose end the
  source never told.
- **A Lichess broadcast in rounds or as matches** is told from who meets whom in rounds next to
  each other. A broadcast that calls itself a Swiss or a round robin is played in rounds,
  whatever its boards say while a round begins on the names of the round before.
- **What a match decides** (`stakesOf`): "Round 3 of Stage 2, at 1–1", "Through to Stage 3",
  "Plays on at 1–2", "To the semifinal", "Plays for third place". Shown on the match's page.

## What is not read

Nothing is guessed. Where the matches do not show it, it is not said.

- **Chess events played by teams** (leagues, olympiads) are known only by their boards: the
  store has the players, not the teams. They stay lists of rounds. Lichess has team standings
  (`/broadcast/{id}/teams/standings`), which are not fetched yet.
- **Tie-breaks in tables.** Players level on points share a place. Lichess has the organiser's
  own order (`/broadcast/{id}/players`), which is not fetched yet.
- **Points other than one for a win** in a tournament of rounds are counted from now on
  (`sources/lichess.ts`), but events already in the store were stored without them.
- **A stage not all of whose matches are on hand** is drawn as its list of rounds.
- **What a place leads to beyond the event** (a slot at another event) is shown where the data
  carries it (`Placement.leadsTo`); no source in use says so yet. A qualifier is recognised by
  its name and says what it is a qualifier for.
