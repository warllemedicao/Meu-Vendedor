export type FlowCast = {name: string; referenceImagePath?: string; visual?: string; referenceImagePrompt?: string};
export function orderedFlowCast(names: string[], roster: FlowCast[], requireImages = false) {
  if (!names.length || names.length > 3 || new Set(names).size !== names.length)
    throw new Error("Selecione de um a três personagens distintos na cena.");
  const paths = new Set<string>();
  return names.map(name => {
    const matches = roster.filter(ch => ch.name === name);
    if (matches.length !== 1) throw new Error("Os personagens da cena não correspondem à ficha salva.");
    const ch = matches[0];
    const path = ch.referenceImagePath;
    if (requireImages && !path) throw new Error("Adicione a imagem de " + name + " antes de gerar.");
    if (path && paths.has(path)) throw new Error("Dois personagens usam a mesma referência visual.");
    if (path) paths.add(path);
    return ch;
  });
}
export function flowMapping(names: string[]) {
  return names.map((name,index) => "Imagem " + (index+1) + " anexada = " + name.trim()).join("; ");
}
