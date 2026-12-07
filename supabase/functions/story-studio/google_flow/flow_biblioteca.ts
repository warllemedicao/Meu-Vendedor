// Select only compatible optical guidance, never a new visual style or action.
export function flowCamera(action: string, count: number, speaking: boolean, approved = "") {
  const a=action.toLocaleLowerCase("pt-BR");
  if (count>1 && speaking) return "Stable medium group shot, 50mm, eye level; keep each speaker and listener distinct.";
  if (/caminh|anda\b|walk|tracking|corre\b|desloca/.test(a)) return "Smooth full-body tracking shot, 35mm; keep the entire moving body in frame.";
  if (count===1 && /surpres|assust|expressão|emotion|reaction|reação/.test(a) && !speaking) return "Stable medium close-up, 85mm, gentle push-in; preserve head-to-body connection.";
  if (/orbit|orbital|giro|drone|handheld|chicote|whip|macro|extreme close/i.test(approved)) return "Stable medium-wide shot, 50mm, continuous view of the action.";
  return approved ? approved : count>1 ? "Stable medium group shot, 50mm, consistent eye lines." : "Stable medium shot, 50mm, natural depth of field.";
}
export function flowLight(setting: string, approved = "") {
  if (approved) return approved;
  if (/noite|noturn|night/.test(setting.toLowerCase())) return "Coherent low-light exposure, soft shadows matching the setting.";
  if (/chuva|rain/.test(setting.toLowerCase())) return "Diffuse light and consistent wet-surface reflections.";
  return "Coherent ambient light and contact shadows matching the scene.";
}
