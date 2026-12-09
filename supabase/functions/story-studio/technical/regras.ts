// Technical limits only. Flow/Dreamina caps and speech rates are internal estimates.
export type Platform="youtube-create"|"google-flow"|"dreamina";
export const limits={"youtube-create":900,"google-flow":1600,dreamina:1200} as const;
export function clipSeconds(platform:Platform,seconds?:number){return platform==="google-flow"&&[4,6,8,10].includes(seconds??0)?seconds!:platform==="google-flow"?8:10;}
export function speechBudget(platform:Platform,seconds:number,slow:boolean,turns:number){return Math.max(1,Math.floor((seconds-1-Math.max(0,turns-1)*0.5)*(slow?1.7:2.5)));}
export function validPlatform(v:unknown):v is Platform{return v==="youtube-create"||v==="google-flow"||v==="dreamina";}
