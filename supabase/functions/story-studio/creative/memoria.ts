export type Fact = { text: string; episodeId: string };
export type Episode = { id: string; parentId: string | null; story: string; approved: boolean; facts: Fact[] };
export function collectMemory(episodes: readonly Episode[], parentId: string, relevantFactIds?: readonly string[]) {
  const byId = new Map(episodes.map(e => [e.id, e]));
  const seen = new Set<string>();
  const chain: Episode[] = [];
  let id: string | null = parentId;
  while (id) {
    if (seen.has(id)) throw new Error("story_memory_cycle");
    seen.add(id);
    const episode = byId.get(id);
    if (!episode || !episode.approved) throw new Error("story_memory_missing_or_unapproved");
    chain.push(episode);
    id = episode.parentId;
  }
  const recent = chain.slice(0,3).reverse().map(e => ({id:e.id,story:e.story}));
  const older = chain.slice(3).reverse();
  const facts = older.flatMap(e => e.facts.filter(f => f.episodeId === e.id && f.text.trim() && (!relevantFactIds || relevantFactIds.includes(e.id))));
  return {recent, facts};
}
