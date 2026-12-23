import type { Atlas, Match } from "@bearing/domain";

/** Which match of its round this is: "Semifinals", or "Quarterfinal B" when a field has several heats. */
export function heat(atlas: Atlas, match: Match): string {
  const round = roundNamed(atlas, match);
  // A source's round that says nothing ("Round") gives way to the stage: "Stage 2", "Group A".
  if (!round || /^(round|opening matches|matches)$/i.test(round.name))
    return atlas.stageOf(match).name;
  if (match.sides.length <= 2 || round.matchIds.length < 2) return round.name;
  const letter = "ABCDEFGH"[round.matchIds.indexOf(match.id)] ?? "";
  return `${round.name.replace(/s$/, "")} ${letter}`;
}

/**
 * A round as a line has room for it: "Upper quarterfinals" for "Upper Bracket Quarterfinals",
 * "Lower round 3, match 1" for "Lower Bracket Round 3 Match 1".
 */
export function roundLabel(name: string): string {
  const said = name
    .replace(
      /^(upper|winners?'?|lower|losers?'?|mid|middle)\s+bracket\s+(\S)/i,
      (_, which: string, first: string) =>
        `${/^(u|w)/i.test(which) ? "Upper" : /^l/i.test(which) ? "Lower" : "Middle"} ${first.toLowerCase()}`,
    )
    .replace(/\s+match(es)?$/i, "")
    .replace(/,?\s+match\s+(\d+)$/i, ", match $1");
  return said || name;
}

/**
 * "Quarterfinal B" inside a sentence: "quarterfinal B". The letter of a heat stays a capital, and
 * so does a name written with capitals throughout ("Upper Bracket Round 1").
 */
export function inSentence(name: string): string {
  if (/\s\p{Lu}\p{Ll}/u.test(name)) return name;
  return name.slice(0, 1).toLowerCase() + name.slice(1);
}

/** The round a match is in, as the source files it, under the name a line has room for. */
export function roundNamed(atlas: Atlas, match: Match) {
  const round = atlas.roundOf(match);
  return round && { ...round, name: roundLabel(round.name) };
}
