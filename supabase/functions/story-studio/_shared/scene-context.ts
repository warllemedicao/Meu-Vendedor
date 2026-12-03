/** Planning-only character descriptions. Never overwrite the saved visual bible. */
export function characterIdentityForPlanning(value: string): string {
  return value
    .replace(/\b(?:standing|sitting|posed|photographed|pictured)\s+(?:inside|in|at|against|within)\b[^.!?]*(?:[.!?]|$)/gi, "")
    .replace(/\b(?:set|situated|located)\s+(?:inside|in|at|against|within)\b[^.!?]*(?:[.!?]|$)/gi, "")
    .replace(/\b(?:background|backdrop|cenário|ambiente)\s*(?:is|shows|depicts|:|de|com)\s*[^.!?]*(?:[.!?]|$)/gi, "")
    .replace(/\s+/g, " ").trim();
}

/** Reject a background taken only from character references, not from the story brief. */
export function settingLeakedFromReference(
  setting: string, title: string, synopsis: string, visualDescriptions: string[],
): boolean {
  const brief = (title + " " + synopsis).toLocaleLowerCase("pt-BR");
  const placeTerms = [
    /laborat[oó]ri[oa]|laborator(?:y|ies)/i,
    /\b(?:desert|deserto|faroeste|western)\b/i,
    /\b(?:forest|floresta|selva|jungle)\b/i,
    /\b(?:spaceship|nave espacial)\b/i,
  ];
  return placeTerms.some(pattern =>
    pattern.test(setting) && !pattern.test(brief) &&
    visualDescriptions.some(visual => pattern.test(visual)));
}
