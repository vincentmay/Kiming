import type { GameResult, PlayerLine } from "@bearing/domain";
import { useAtlas } from "~/data/world/atlas";
import { Go } from "~/parts/go";
import { Champ, Role } from "~/parts/marks/champion";
import type { SideView } from "~/view/side";
import { thousands } from "~/view/words";
import { POSITION_ORDER } from "~/view/position";

/** How much of a League game the line shows: thirty-six minutes, or more once a game runs long. */
export function lolSpan(game: GameResult): number {
  return Math.max(36 * 60, (game.clock ?? 0) * 1.04);
}

const lane = (line: PlayerLine) => {
  const at = POSITION_ORDER.indexOf((line.role ?? "").toLowerCase());
  return at < 0 ? POSITION_ORDER.length : at;
};

/**
 * A game of League of Legends as it was played: lane against lane, each player with the
 * champion they took and their kills, deaths and assists, and beneath them what each side
 * denied the other.
 */
export function Scoreboard({ game, sides }: { game: GameResult; sides: SideView[] }) {
  const atlas = useAtlas();
  // A line that names a player without saying who they are is matched to the side's own
  // people by that name, so that it still leads to their page.
  const idOf = (line: PlayerLine) => {
    if (line.playerId) return line.playerId;
    const team = sides[line.side]?.id;
    const name = line.handle?.toLowerCase();
    return team && name
      ? atlas.roster(team).find((r) => r.player.handle.toLowerCase() === name)?.player.id
      : undefined;
  };
  const { draft, lines } = game;
  if (!draft && !lines?.length) return null;
  const patch = draft?.patch;
  const of = (side: number) =>
    (lines ?? []).filter((l) => l.side === side).sort((x, y) => lane(x) - lane(y));
  const [left, right] = [of(0), of(1)];
  const rows = Math.max(left.length, right.length, lines?.length ? 0 : 5);
  const half = (line: PlayerLine | undefined, side: number, row: number) => {
    const name = line?.champion ?? draft?.picks[side]?.[row]?.name;
    const champion = name
      ? (draft?.picks[side]?.find((c) => c.name === name) ?? { name })
      : undefined;
    const id = line ? idOf(line) : undefined;
    const who = (id ? atlas.player(id)?.handle : undefined) ?? line?.handle;
    return (
      <span className="bx-mp-sbh" data-side={side}>
        {champion ? <Champ champion={champion} patch={patch} /> : <span className="bx-champ" />}
        {line ? (
          <>
            {id ? (
              <Go to={{ kind: "player", id }} className="bx-mp-sbn">
                {who ?? champion?.name}
              </Go>
            ) : (
              <span className="bx-mp-sbn">{who ?? champion?.name}</span>
            )}
            {line.gold !== undefined ? (
              <span className="bx-mp-sbg">{thousands(line.gold)}</span>
            ) : null}
            <span className="bx-mp-sbk">
              <b>{line.kills}</b>–{line.deaths}–{line.assists}
            </span>
          </>
        ) : (
          <span className="bx-mp-sbn">{champion?.name}</span>
        )}
      </span>
    );
  };
  return (
    <div className="bx-mp-x bx-mp-sb">
      {lines?.length ? (
        <div className="bx-mp-sbr bx-mp-sbt">
          {[0, 1].map((side) => [
            side ? <span key="mid" /> : null,
            <span key={side} className="bx-mp-sbh" data-side={side}>
              <span className="bx-mp-sbn">{sides[side]?.label}</span>
              {lines.some((l) => l.gold !== undefined) ? (
                <small className="bx-mp-sbg">Gold</small>
              ) : null}
              <small className="bx-mp-sbk">K–D–A</small>
            </span>,
          ])}
        </div>
      ) : null}
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="bx-mp-sbr">
          {half(left[row], 0, row)}
          <Role role={left[row]?.role ?? right[row]?.role ?? POSITION_ORDER[row]} bare />
          {half(right[row], 1, row)}
        </div>
      ))}
      {draft?.bans.some((b) => b.length) ? (
        <div className="bx-mp-sbr bx-mp-sbb">
          {[0, 1].flatMap((side) => [
            side ? <span key="mid" /> : null,
            <span key={side} className="bx-mp-sbh" data-side={side}>
              {(draft.bans[side] ?? []).map((c) => (
                <Champ key={c.name} champion={c} patch={patch} size={20} out />
              ))}
            </span>,
          ])}
        </div>
      ) : null}
    </div>
  );
}
