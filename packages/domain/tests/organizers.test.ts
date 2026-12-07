import { describe, expect, it } from "vite-plus/test";
import { HOST_RULES, ORGANIZERS, hostsOf, hostsPart } from "../src/organizers.ts";

const ev = (discipline: string, series: string | undefined, start: string, name = series ?? "") =>
  ({ discipline, series, name, organizer: "", start }) as Parameters<typeof hostsOf>[0];

describe("organisers", () => {
  it("ties events to organisers by series, game and year", () => {
    expect(hostsOf(ev("cs2", "PGL Major", "2025-05-10"))).toEqual(["pgl"]);
    expect(hostsOf(ev("cs2", "IEM", "2025-07-23"))).toEqual(["esl"]);
    expect(hostsOf(ev("cs2", "ESL ESEA", "2025-01-01"))).toEqual(["esea"]);
    expect(hostsOf(ev("dota2", "The International", "2024-09-04"))).toEqual(["valve"]);
    expect(hostsOf(ev("dota2", "The International", "2025-09-04"))).toEqual(["valve", "pgl"]);
    expect(hostsOf(ev("rocket-league", "RLCS Major", "2024-03-01"))).toEqual([
      "epic-games",
      "blast",
    ]);
    expect(hostsOf(ev("rocket-league", "RLCS NA", "2021-03-01"))).toEqual([]);
    expect(hostsOf(ev("lol", "LPL", "2026-01-10"))).toEqual(["tj-sports"]);
    expect(hostsOf(ev("lol", "LCK", "2026-01-10"))).toEqual([]);
    expect(hostsOf(ev("cs2", "Baltic Blastoff", "2025-01-01"))).toEqual([]);
    expect(
      hostsOf(ev("chess", undefined, "2026-01-01", "FIDE World Junior Chess Championship")),
    ).toEqual(["fide"]);
  });

  it("reads what Trackmania's own rules said", () => {
    expect(
      hostsOf({ ...ev("trackmania", undefined, "2026-01-01", "Cup"), organizer: "Nadeo" }),
    ).toEqual(["nadeo"]);
  });

  it("comes to the same when read twice, and drops its own word when no rule holds", () => {
    const once = {
      ...ev("cs2", "PGL Major", "2025-05-10"),
      ...hostsPart(ev("cs2", "PGL Major", "2025-05-10")),
    };
    expect(once.organizer).toBe("PGL");
    expect(hostsPart(once)).toEqual({ hosts: ["pgl"], organizer: "PGL" });
    expect(
      hostsPart({ ...ev("cs2", "Other", "2025-01-01"), organizer: "PGL", hosts: ["pgl"] }),
    ).toEqual({
      organizer: "",
    });
    expect(hostsPart(ev("cs2", "Other", "2025-01-01"))).toEqual({ organizer: "" });
  });

  it("names only organisers it knows", () => {
    const ids = new Set(ORGANIZERS.map((o) => o.id));
    for (const rule of HOST_RULES) for (const id of rule.hosts) expect(ids.has(id)).toBe(true);
  });
});
