import type { GameResult, PlayerLine } from "@bearing/domain";
import { useAtlas } from "~/data/world/atlas";
import { Go } from "~/parts/go";
import { Champ } from "~/parts/marks/champion";
import type { SideView } from "~/view/side";
import { thousands } from "~/view/words";
import { netWorths } from "./momentum";

/**
 * A game of Dota 2 as OpenDota records it: each side's five, the richest first, with the hero
 * they played, their net worth and their kills, deaths and assists; beneath them the heroes each
 * side banned. Dota's positions are not in the record, so players are not set against one
 * another position by position as League's lanes are.
 */
export function DotaBoard({ game, sides }: { game: GameResult; sides: SideView[] }) {
  const atlas = useAtlas();
  const { draft, lines } = game;
  if (!draft && !lines?.length) return null;
  const of = (side: number) =>
    (lines ?? []).filter((l) => l.side === side).sort((x, y) => (y.gold ?? 0) - (x.gold ?? 0));
  const [left, right] = [of(0), of(1)];
  const rows = Math.max(left.length, right.length, lines?.length ? 0 : 5);
  const worth = netWorths(game);
  const half = (line: PlayerLine | undefined, side: number, row: number) => {
    const name = line?.champion ?? draft?.picks[side]?.[row]?.name;
    const hero = name ? (draft?.picks[side]?.find((c) => c.name === name) ?? { name }) : undefined;
    const who = (line?.playerId ? atlas.player(line.playerId)?.handle : undefined) ?? line?.handle;
    return (
      <span className="bx-mp-sbh" data-side={side}>
        {hero ? (
          <Champ champion={hero} patch={undefined} game="dota2" />
        ) : (
          <span className="bx-champ" />
        )}
        {line ? (
          <>
            {line.playerId ? (
              <Go to={{ kind: "player", id: line.playerId }} className="bx-mp-sbn">
                {who ?? hero?.name}
              </Go>
            ) : (
              <span className="bx-mp-sbn">{who ?? hero?.name}</span>
            )}
            {worth ? <span className="bx-mp-sbg">{thousands(line.gold ?? 0)}</span> : null}
            <span className="bx-mp-sbk">
              <b>{line.kills}</b>–{line.deaths}–{line.assists}
            </span>
          </>
        ) : (
          <span className="bx-mp-sbn">{hero?.name}</span>
        )}
      </span>
    );
  };
  // Over the five of each side: which side of the map it played, and what the figures are.
  const team = (side: number) =>
    game.firstSide === undefined ? "" : game.firstSide === side ? "Radiant" : "Dire";
  return (
    <div className="bx-mp-x bx-mp-sb" data-game="dota2">
      {lines?.length ? (
        <div className="bx-mp-sbr bx-mp-sbt">
          {[0, 1].map((side) => [
            side ? <span key="mid" /> : null,
            <span key={side} className="bx-mp-sbh" data-side={side}>
              <span className="bx-mp-sbn">
                {sides[side]?.label}
                <small>{team(side)}</small>
              </span>
              {worth ? <small className="bx-mp-sbg">Net worth</small> : null}
              <small className="bx-mp-sbk">K–D–A</small>
            </span>,
          ])}
        </div>
      ) : null}
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="bx-mp-sbr">
          {half(left[row], 0, row)}
          <span />
          {half(right[row], 1, row)}
        </div>
      ))}
      {draft?.bans.some((b) => b.length) ? (
        <div className="bx-mp-sbr bx-mp-sbb">
          {[0, 1].flatMap((side) => [
            side ? <span key="mid" /> : null,
            <span key={side} className="bx-mp-sbh" data-side={side}>
              {(draft.bans[side] ?? []).map((c) => (
                <Champ key={c.name} champion={c} patch={undefined} game="dota2" size={20} out />
              ))}
            </span>,
          ])}
        </div>
      ) : null}
    </div>
  );
}
