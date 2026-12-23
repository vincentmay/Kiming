import type {
  Competitor,
  Discipline,
  Match,
  Organization,
  Ranking,
  Tournament,
} from "@bearing/domain";
import { DAY, HOUR } from "@bearing/domain/days";
import { CLUB_ORGS } from "@bearing/domain/seasons";
import type { QueryCtx } from "../../_generated/server";
import { rowOf } from "../rows";

/** Three hours: a match still marked as to come this long after its time is taken as delayed. */
export const LATE = 3 * HOUR;

/** How far ahead a team's next match is looked for. */
const AHEAD = 21 * DAY;

const STAFF = /coach|manager|analyst/i;

/** League's positions, top to support: how its line-ups are written. */
const POSITIONS = ["top", "jun", "jng", "mid", "bot", "adc", "sup"];

/** The matches of tiers S to B still to come in the three weeks after `now`, in order. A row is
 * small, its games not played yet; the bound is for a chess open whose boards are all set. */
export async function matchesAhead(ctx: QueryCtx, now: number): Promise<Match[]> {
  const rows = await ctx.db
    .query("matches")
    .withIndex("by_minor_and_live_and_at", (q) =>
      q
        .eq("minor", undefined)
        .eq("live", false)
        .gte("at", now - LATE)
        .lt("at", now + AHEAD),
    )
    .take(1500);
  return rows.map((r) => r.doc as Match).filter((m) => m.status === "scheduled" && !m.withdrawn);
}

export type Rating = {
  team: string;
  game: string;
  name: string;
  rating: number;
  rank?: number;
  league?: string;
};

/**
 * Reads the store for the cards, each thing once. `now` is passed in, rounded, rather than read
 * from the clock, so that a card asked for twice in a few minutes is the same card.
 */
export class Reader {
  private kept = new Map<string, Promise<unknown>>();
  constructor(
    readonly ctx: QueryCtx,
    readonly now: number,
    /** The matches ahead of the one page this reads for, where they are known. */
    private readonly known?: Match[],
  ) {}

  private once<T>(key: string, read: () => Promise<T>): Promise<T> {
    let found = this.kept.get(key) as Promise<T> | undefined;
    if (!found) {
      found = read();
      this.kept.set(key, found);
    }
    return found;
  }

  competitor(id: string): Promise<Competitor | undefined> {
    return this.once(`c:${id}`, async () => {
      const row = await rowOf(this.ctx, "competitors", id);
      return row?.doc as Competitor | undefined;
    });
  }

  tournament(id: string): Promise<Tournament | undefined> {
    return this.once(`t:${id}`, async () => {
      const row = await rowOf(this.ctx, "tournaments", id);
      return row?.doc as Tournament | undefined;
    });
  }

  match(id: string): Promise<Match | undefined> {
    return this.once(`m:${id}`, async () => {
      const row = await rowOf(this.ctx, "matches", id);
      return row?.doc as Match | undefined;
    });
  }

  /** The games, a handful of rows. */
  disciplines(): Promise<Discipline[]> {
    return this.once("d", async () =>
      (await this.ctx.db.query("disciplines").take(20)).map((d) => d.doc as Discipline),
    );
  }

  async discipline(id: string): Promise<Discipline | undefined> {
    return (await this.disciplines()).find((d) => d.id === id);
  }

  /** Kiming's rating of a team, where it has one. */
  rating(team: string): Promise<Rating | null> {
    return this.once(`r:${team}`, () =>
      this.ctx.db
        .query("ratings")
        .withIndex("by_team", (q) => q.eq("team", team))
        .first(),
    );
  }

  /** A league's name, by PandaScore's id: "LCK". */
  league(key: string): Promise<string | undefined> {
    return this.once(`l:${key}`, async () => {
      const row = await rowOf(this.ctx, "leagues", key);
      return row?.name;
    });
  }

  /** A team's region as Valve's standings name it: "europe". */
  region(team: string): Promise<string | undefined> {
    return this.once(`g:${team}`, async () => {
      const row = await this.ctx.db
        .query("regions")
        .withIndex("by_team", (q) => q.eq("team", team))
        .first();
      return row?.region;
    });
  }

  /** A team's series of this calendar year, as Kiming's ratings count them. */
  record(team: string): Promise<{ season: string; played: number; won: number } | null> {
    const season = String(new Date(this.now).getUTCFullYear());
    return this.once(`s:${team}`, async () => {
      const row = await this.ctx.db
        .query("ratingSeasons")
        .withIndex("by_team_and_season", (q) => q.eq("team", team).eq("season", season))
        .first();
      return row && row.played > 0 ? { season, played: row.played, won: row.won } : null;
    });
  }

  /** The team a player is on now, where the store knows. */
  teamNow(player: string): Promise<string | undefined> {
    return this.once(`p:${player}`, async () => {
      const stints = await this.ctx.db
        .query("stints")
        .withIndex("by_doc_playerId", (q) => q.eq("doc.playerId", player))
        .take(50);
      return stints.find((s) => !s.doc.to)?.doc.teamId;
    });
  }

  /** The players on a team now, staff left out, as the app's line-up lists them. */
  roster(team: string): Promise<Competitor[]> {
    return this.once(`o:${team}`, async () => {
      const stints = await this.ctx.db
        .query("stints")
        .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", team))
        .take(60);
      const out: Competitor[] = [];
      for (const s of stints) {
        if (s.doc.to || STAFF.test(s.doc.role)) continue;
        const p = await this.competitor(s.doc.playerId);
        if (p?.kind === "player") out.push(p);
      }
      // In the order of the positions where the game has them (League's), else as listed.
      const at = (p: Competitor) => {
        const role = p.kind === "player" ? (p.role ?? "").toLowerCase() : "";
        const i = POSITIONS.findIndex((x) => role.startsWith(x));
        return i < 0 ? POSITIONS.length : i;
      };
      return out.sort((x, y) => at(x) - at(y));
    });
  }

  /**
   * The matches of tiers S to B still to come in the next three weeks, in order: where a
   * team's next match is found. A few hundred small rows at most, unless whoever asks for one
   * team's card has its matches at hand already (`known`, `seo.coming`).
   */
  ahead(): Promise<Match[]> {
    if (this.known) return Promise.resolve(this.known);
    return this.once("ahead", () => matchesAhead(this.ctx, this.now));
  }

  /** The organisations the store and the season rules know by name. */
  organizations(): Promise<Organization[]> {
    return this.once("orgs", async () => {
      const own = (await this.ctx.db.query("organizations").take(200)).map((o) => o.doc);
      return [...own, ...CLUB_ORGS.filter((o) => !own.some((x) => x.id === o.id))];
    });
  }

  /** The rankings somebody else keeps. */
  rankings(): Promise<Ranking[]> {
    return this.once("rankings", async () =>
      (await this.ctx.db.query("rankings").take(100)).map((r) => r.doc as Ranking),
    );
  }

  /** The official ranking somebody else keeps for a game, where the store has one. */
  async ranking(game: string): Promise<Ranking | undefined> {
    return (await this.rankings()).find((r) => r.discipline === game && r.entries.length > 0);
  }
}
