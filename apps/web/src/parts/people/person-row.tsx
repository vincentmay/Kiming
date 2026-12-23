import { type Atlas, countryName, type Player, type Stint } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import type { Form } from "~/view/form";
import { memberOf } from "~/view/side";

/**
 * A person of the team as a row: face, name and real name, what they do and since when, and
 * their form where Kiming has their games.
 */
export function PersonRow({
  atlas,
  player,
  stint,
  since,
  form,
}: {
  atlas: Atlas;
  player: Player;
  stint: Stint;
  since?: string;
  form?: Form;
}) {
  const role = stint.role || player.role;
  const meta = role || since;
  return (
    <Go to={{ kind: "player", id: player.id }} className="bx-pp-li bx-pp-person">
      <Disc side={memberOf(atlas, player.id, stint.teamId)} size={34} />
      <span>
        <b>
          {player.handle}
          {meta && player.name ? <em>{player.name}</em> : null}
        </b>
        {meta ? (
          <span className="bx-pp-meta">
            {role ? <Role role={role} /> : null}
            {since ? <small>{since}</small> : null}
          </span>
        ) : (
          <span>{player.name || countryName(player.country)}</span>
        )}
      </span>
      {form ? (
        <span
          className="bx-pp-out bx-pp-form"
          title={form.title}
          data-p={form.provisional ? "" : undefined}
        >
          <b>{form.value}</b>
          <small>{form.label}</small>
        </span>
      ) : (
        <span />
      )}
    </Go>
  );
}
