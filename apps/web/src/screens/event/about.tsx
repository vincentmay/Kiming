import { Flag, Globe, ListOrdered, type LucideIcon, MapPin, ScrollText, Tv } from "lucide-react";
import type { Atlas } from "@bearing/domain";
import { Go } from "~/parts/go";
import { hostOf } from "./hosts";
import type { Whole } from "./whole";
import { Line } from "./yours";

/** "PGL Cluj-Napoca: Closed Qualifier 2027" is a way into "PGL Cluj-Napoca 2027". */
function qualifierFor(name: string): string | undefined {
  const m =
    /^(.*?)[\s:|–-]*\b(?:(?:open|closed|regional|online|last chance)\s+)*qualifiers?\b[\s:|–-]*(.*)$/i.exec(
      name,
    );
  const target = m ? `${m[1]} ${m[2]}`.replace(/\s+/g, " ").trim() : "";
  return target || undefined;
}

function Fact({ icon: Icon, title, sub }: { icon: LucideIcon; title: string; sub: string }) {
  return (
    <Line
      icon={
        <span className="bx-e-ico">
          <Icon size={15} aria-hidden />
        </span>
      }
      title={title}
      sub={sub}
    />
  );
}

/** A fact that leads out of Kiming. */
function Out({ href, ...said }: { href?: string } & Parameters<typeof Fact>[0]) {
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className="bx-e-lgo">
      <Fact {...said} />
    </a>
  ) : null;
}

/**
 * What else there is to know of the event: nothing its top card says already (its days, its
 * place, who runs it, the prize money).
 */
export function About({ whole, atlas, noted }: { whole: Whole; atlas: Atlas; noted: boolean }) {
  const { t, live, matches, status } = whole;
  const leadsTo = qualifierFor(t.name);
  const target = atlas.world.tournaments.find(
    (x) => x.name === leadsTo && x.discipline === t.discipline,
  );
  const stream = matches.find((m) => m.stream && m.stream.url !== "#")?.stream;
  const { standings, website, regulations } = t.links ?? {};
  return (
    <section className="bx-e-about">
      <h2 className="bx-h2">About</h2>
      <div className="bx-panel">
        {/* Not twice what the note over the drawing says, nor a result that is kept hidden. */}
        {t.blurb && !noted && !whole.kept ? <p className="bx-e-blurb">{t.blurb}</p> : null}
        {leadsTo ? (
          <Go
            to={{ kind: target ? "tournament" : "discipline", id: target?.id ?? "" }}
            className="bx-e-lgo"
          >
            <Fact icon={Flag} title={leadsTo} sub="What this qualifier leads to" />
          </Go>
        ) : null}
        {/* The city is on the top card: here the hall it is played in, where one is known. */}
        {t.location?.venue ? <Fact icon={MapPin} title={t.location.venue} sub="Venue" /> : null}
        <Out
          href={standings}
          icon={ListOrdered}
          title="Official standings"
          sub={hostOf(standings ?? "")}
        />
        <Out href={website} icon={Globe} title={hostOf(website ?? "")} sub="The organiser's site" />
        <Out href={regulations} icon={ScrollText} title="Rules" sub={hostOf(regulations ?? "")} />
        {/* While it is played the top card has the broadcast; after it there is none. */}
        {stream && !live.length && status !== "completed" ? (
          <Out href={stream.url} icon={Tv} title={stream.label} sub="Where to watch" />
        ) : null}
      </div>
    </section>
  );
}
