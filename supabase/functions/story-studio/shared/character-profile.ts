// Shared, deterministic character profile. No model calls or visual inference.
export const personalityOptions=["Engraçado","Atrapalhado","Humilde","Sério","Protetor","Carinhoso","Bravo","Astuto","Ingênuo","Corajoso","Curioso","Irônico","Tímido","Desconfiado","Impulsivo","Misterioso","Inteligente","Paciente","Teimoso","Generoso","Ambicioso","Reservado","Sensível","Confiante"];
export const expressionOptions=["Espontâneo","Irônico","Formal","Informal","Reservado","Dramático","Sarcástico","Direto","Exagerado","Gentil","Reflexivo","Popular"];
export const narrativeOptions=["Flexível","Protagonista","Antagonista","Alívio cômico","Mediador","Conselheiro","Provocador","Companheiro","Personagem misterioso"];
// Portuguese labels and compact English descriptors for video prompts.
export const voiceOptions={
 type:{"Masculina adulta":"adult male","Masculina jovem":"young male","Masculina idosa":"older male","Feminina adulta":"adult female","Feminina jovem":"young female","Feminina idosa":"older female","Infantil":"childlike"},
 pitch:{"Muito grave":"very low","Grave":"low","Médio-grave":"mid-low","Médio":"mid","Médio-agudo":"mid-high","Agudo":"high"},
 timbre:{"Natural":"natural","Levemente rouco":"slightly husky","Rouco":"raspy","Aveludado":"velvety","Nasal":"nasal","Cristalino":"clear","Encorpado":"full","Suave":"soft"},
 accent:{"Brasileiro neutro":"neutral BR","Mineiro rural":"rural Minas","Mineiro urbano":"urban Minas","Nordestino":"Northeastern BR","Goiano":"Goiás","Paulista":"São Paulo","Carioca":"Rio","Gaúcho":"southern BR"},
 rhythm:{"Lento":"slow","Moderado":"moderate","Rápido":"fast","Hesitante":"hesitant","Cadenciado":"measured","Ágil":"nimble"},
 tone:{"Brincalhão":"playful","Autoritário":"authoritative","Alegre":"cheerful","Maternal":"maternal","Calmo":"calm","Tímido":"shy","Rústico":"rustic","Gentil":"gentle","Misterioso":"mysterious","Jovial":"youthful","Sarcástico":"sarcastic"}
} as const;
export type VoiceKey=keyof typeof voiceOptions;
export type CharacterProfile={visualIdentity?:string;personality:string[];expression:string;narrative:string;notes:string;voice:Record<VoiceKey,string>};
const object=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const allowed=(value:unknown,options:readonly string[])=>typeof value==="string"&&options.includes(value)?value:"";
export function normalizeCharacterProfile(value:unknown):CharacterProfile{
 const p=object(value),v=object(p.voice);
 return {...(typeof p.visualIdentity==="string"&&p.visualIdentity.trim()?{visualIdentity:p.visualIdentity.trim().replace(/\s+/g," ").slice(0,100)}:{}),personality:Array.isArray(p.personality)?[...new Set(p.personality.filter((x):x is string=>typeof x==="string"&&personalityOptions.includes(x)))].slice(0,6):[],expression:allowed(p.expression,expressionOptions),narrative:allowed(p.narrative,narrativeOptions),notes:typeof p.notes==="string"?p.notes.trim().slice(0,300):"",voice:Object.fromEntries(Object.keys(voiceOptions).map(k=>[k,allowed(v[k],Object.keys(voiceOptions[k as VoiceKey]))])) as Record<VoiceKey,string>};
}
export function profileVoice(value:unknown,english=false):string{
 const p=normalizeCharacterProfile(value);
 return (Object.keys(voiceOptions) as VoiceKey[]).map(k=>english?(voiceOptions[k] as Record<string,string>)[p.voice[k]]:p.voice[k]).filter(Boolean).join(", ");
}
export function literaryProfile(value:unknown){
 const p=normalizeCharacterProfile(value);
 const speech=[p.expression,p.voice.accent,p.voice.rhythm,p.voice.tone].filter(Boolean).join(", ");
 return { ...(p.personality.length?{personality:p.personality}:{}),...(speech?{expression:speech}:{}),...(p.narrative&&p.narrative!=="Flexível"?{preferredFunction:p.narrative}:{}),...(p.notes?{notes:p.notes}:{}) };
}
export function voiceDirections(dialogue:{speaker:string;text:string}[],cast:{name:string;profile?:unknown}[],english=true):string{
 const names=[...new Set(dialogue.map(d=>d.speaker))];
 const parts=names.flatMap(name=>{const c=cast.find(ch=>ch.name===name);const voice=profileVoice(c?.profile,english);return voice?[name+" ("+voice+")"]:[];});
 return parts.length?(english?"Voices: ":"Vozes: ")+parts.join("; ")+".":"";
}
// Never truncate approved dialogue or action. If voice instructions cannot fit, return a clear error.
export function addVoiceDirections(text:string,direction:string,maximum:number):string{
 if(!direction)return text;
 const result=text.trim()+" "+direction;
 if(result.length>maximum)throw new Error("Prompt com identidade vocal excede "+maximum+" caracteres. Reduza a descrição da cena sem cortar falas.");
 return result;
}
