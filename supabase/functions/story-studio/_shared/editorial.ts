// Deterministic editorial checks, without API calls.
export function isUnverifiedVisual(value:string):boolean {
  return !value.trim()||/conforme imagem de referência (?:privada )?salva/i.test(value);
}
export function verifyPromptDialogue(text:string,dialogue:{speaker:string;text:string}[]):boolean {
  let cursor=0;
  for(const line of dialogue){
    const at=text.indexOf(line.text,cursor);
    if(at<0)return false;
    const label=text.slice(cursor,at).normalize("NFC").toLocaleLowerCase("pt-BR");
    if(!label.includes(line.speaker.normalize("NFC").toLocaleLowerCase("pt-BR")))return false;
    cursor=at+line.text.length;
  }
  return true;
}
