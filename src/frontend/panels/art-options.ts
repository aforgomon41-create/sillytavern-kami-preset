import { ART_CATALOG } from './art-catalog';
import type { ArtFrame, ArtGroup, ArtPicks, ArtPreset } from './world-types';

export const labels = {
  expression:'表情', pose:'姿势', action:'动作', gaze:'视线', background:'背景', camera:'镜头', lighting:'光照'
};
export const groups = Object.keys(labels) as ArtGroup[];
export type ArtOptions = Partial<Record<ArtGroup,ArtPreset|undefined>> & {
  locks?:Partial<Record<ArtGroup,boolean>>;
  uc?:string|null; ucOff?:boolean; outfit?:string; looks?:Record<string,string>; detail?:string;
};

export function artTags(options:ArtOptions) {
  return Object.fromEntries(groups.map(g=>[g,options[g]?.tags.trim() || ''])) as Record<ArtGroup,string>;
}

export function choices(frame:ArtFrame,group:ArtGroup) {
  return ART_CATALOG[group].filter(item=>!item.frames || item.frames.includes(frame))
    .map(({name,tags,category})=>({group,name,tags,category,id:'builtin-'+name}));
}

export function pickSnapshot(opts:ArtOptions):ArtPicks {
  const result:ArtPicks={};
  for (const g of groups) {
    const item=opts[g];
    if (item?.tags.trim()) result[g]=item;
  }
  return result;
}

const recipes: Array<[string,Partial<Record<ArtGroup,string>>]> = [
  ['午后少女',{expression:'浅笑',action:'托腮',gaze:'看向窗外',background:'午后教室',lighting:'午后阳光'}],
  ['冷面剑士',{expression:'冷淡',pose:'侧身站立',action:'拔剑',background:'竹林',lighting:'月光'}],
  ['雨中回眸',{expression:'惆怅',pose:'回眸',action:'撑伞',background:'雨夜街道',lighting:'霓虹灯'}],
  ['居家休息',{expression:'困倦',pose:'侧卧',action:'抱枕',background:'卧室',lighting:'暖光'}]
];
export function builtInCombos(frame:ArtFrame) {
  return recipes.map(([name,items])=>{
    const picks:ArtPicks={};
    for (const g of groups) {
      const item=items[g] && choices(frame,g).find(p=>p.name===items[g]);
      if (item) picks[g]=item;
    }
    return {id:'recipe-'+name,name,frame,picks};
  });
}

// 随机只用适合当前取景的内置选项。手写标签不参与抽取，也不强制改写。
export function compatible(opts:ArtOptions):boolean {
  const {pose,action,background,lighting,expression,gaze,camera}=artTags(opts);
  if (/standing|sitting|seated|lying|reclining|kneeling|squatting|crouching|on all fours/.test(pose) &&
      /running|walking|jumping|dancing|spinning|sprinting|skating|cycling|kicking/.test(action)) return false;
  if (/standing|walking|kneeling|leaning|sitting/.test(pose) && /swimming|floating in water|flying/.test(action)) return false;
  if (/crossed arms|arms behind|hands behind|hands on hips|hands in pockets|arms up/.test(pose) &&
      /hand|holding|waving|salute|gripping|reaching|adjusting|sword|playing|hugging|reading|clapping/.test(action)) return false;
  if (/night\b|moonlight|twilight|sunset|neon/.test(background) && /sunlight|daylight|morning|sunrise|afternoon/.test(lighting)) return false;
  if (/daytime|sunlight|morning|noon|sunrise|sunny|afternoon/.test(background) && /night|moonlight|neon|sunset/.test(lighting)) return false;
  if (/(?:^|,\s*)(?:closed eyes|eyes closed|sleeping)(?:,|$)/.test(expression+', '+action) && gaze) return false;
  if (/from behind|back to viewer/.test(camera+' '+pose) && /facing viewer|looking at viewer/.test(gaze)) return false;
  return true;
}

export function randomPicks(frame:ArtFrame,opts:ArtOptions,only?:ArtGroup,rng=Math.random) {
  const next:ArtOptions={...opts};
  const targets=groups.filter(g=>!opts.locks?.[g] && (!only || g===only));
  for (const g of targets) delete next[g];
  for (const g of targets) {
    const valid=choices(frame,g).filter(p=>p.id!==opts[g]?.id && compatible({...next,[g]:p}));
    next[g]=valid[Math.floor(rng()*valid.length)] || (only ? opts[g] : undefined);
  }
  return next;
}
