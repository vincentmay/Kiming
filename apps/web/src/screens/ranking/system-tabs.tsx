import { useRef } from "react";
import { Segmented } from "~/ui/segmented";
import type { System, SystemId } from "~/view/ranking/system";

/** Chess's tables by time control, in this order. */
const SPEED_TABS: { speed: NonNullable<System["speed"]>; label: string }[] = [
  { speed: "standard", label: "Classical" },
  { speed: "rapid", label: "Rapid" },
  { speed: "blitz", label: "Blitz" },
  { speed: "overall", label: "Overall" },
];

/**
 * The system a game's rankings open on: Kiming's own first (R1), which for chess is its live
 * rating of classical chess, FIDE's list beside it in the same table.
 */
export function firstSystem(systems: System[]): System | undefined {
  return (
    systems.find((s) => s.id === "kiming") ?? systems.find((s) => s.id === "live") ?? systems[0]
  );
}

/**
 * The systems of a game as tabs, where it has more than one. Chess's tables are picked by time
 * control alone, each as Kiming keeps it live, FIDE's figure a column beside it.
 */
export function SystemTabs({
  systems,
  value,
  onChange,
  keepers = false,
}: {
  systems: System[];
  value: SystemId;
  onChange: (id: SystemId) => void;
  /** Chess: also whose list it is, Kiming's live one or FIDE's own. */
  keepers?: boolean;
}) {
  // Whose list was chosen, kept over a control only one of them has ("Overall").
  const keeper = useRef<string>(undefined);
  if (systems.length < 2) return null;
  if (systems.every((s) => s.speed)) {
    const current = systems.find((s) => s.id === value) ?? systems[0]!;
    const speeds = SPEED_TABS.filter((t) => systems.some((s) => s.speed === t.speed));
    const kept = systems.filter((s) => s.speed === current.speed);
    const pickSpeed = (speed: string) => {
      const same = systems.filter((s) => s.speed === speed);
      if (kept.length > 1) keeper.current = current.keeper;
      const next = same.find((s) => s.keeper === keeper.current) ?? same[0];
      if (next) onChange(next.id);
    };
    return (
      <div className="bx-rr-seg">
        <Segmented
          label="Time control"
          value={current.speed!}
          onChange={pickSpeed}
          options={speeds.map((t) => ({ value: t.speed, label: t.label }))}
        />
        {keepers && kept.length > 1 ? (
          <Segmented
            label="Whose rating"
            value={current.id}
            onChange={onChange}
            options={[...kept]
              .sort((a, b) => Number(b.keeper === "Kiming") - Number(a.keeper === "Kiming"))
              .map((s) => ({
                value: s.id,
                label: s.keeper === "Kiming" ? "Kiming live" : "FIDE's list",
              }))}
          />
        ) : null}
      </div>
    );
  }
  return (
    <div className="bx-rr-seg">
      <Segmented
        label="Which ranking"
        value={value}
        onChange={onChange}
        options={systems.map((s) => ({ value: s.id, label: s.tab }))}
      />
    </div>
  );
}
