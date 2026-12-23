import { championKeys } from "@bearing/domain/leaguepedia";

/** Where the pictures of the champions are filed, by the game's current version. */
export async function championArt(): Promise<
  { patch: string; keys: Map<string, string> } | undefined
> {
  const versions = (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)) as string[] | null;
  const patch = Array.isArray(versions) ? versions[0] : undefined;
  if (!patch) return undefined;
  const list: unknown = await fetch(
    `https://ddragon.leagueoflegends.com/cdn/${patch}/data/en_US/champion.json`,
  )
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  return list ? { patch, keys: championKeys(list) } : undefined;
}
