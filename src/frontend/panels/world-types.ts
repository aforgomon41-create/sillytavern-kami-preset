import type { ImageGenBridge, ImageDbBridge } from './toolbox-types';
import type { WorldThreadItem, WorldThreadsApi } from '../message/msg-threads';

export type CharacterTier = '玩家角色' | '核心' | '主要配角' | '次要配角' | '边缘' | '龙套';
export type CharacterAvailability = 'active' | 'busy' | 'incapacitated' | 'away' | 'exited' | 'deceased';
export type AttachmentStyle = '' | '安全型' | '焦虑型' | '回避型' | '恐惧矛盾型';
export type KnowledgeType = '确认' | '听闻' | '推测' | '误信';
export type IntimacyInjectMode = 'auto' | 'always' | 'off';

export interface CharacterPersonality {
  H?: number | null; E?: number | null; X?: number | null;
  A?: number | null; C?: number | null; O?: number | null;
  attachment?: AttachmentStyle;
  surface?: string; values?: string; defense?: string; speech?: string;
}

export interface CharacterIntimacy {
  attitude?: string; anatomy?: string; style?: string;
  kinks?: string; boundaries?: string; progression?: string;
}

export interface CharacterRelationEntry {
  role?: string; attitude?: string; bond?: string; intimacy?: string;
}

export interface CharacterKnowledgeEntry {
  content: string; source: string; type: KnowledgeType;
}

export interface CharacterSecretEntry {
  content: string; exposed: boolean; knownBy: string[];
}

export interface CharacterMemoryEntry {
  summary: string; impact: string; floor: number;
}

export interface CharacterSysMeta {
  createdFloor: number; lastSeenFloor: number; updatedFloor: number;
}

export interface WorldCharacter {
  id: string; name: string; aliases?: string[];
  tier?: CharacterTier | string; role?: string; faction?: string;
  gender?: string; age?: string; appearance?: string; background?: string; publicPersona?: string;
  present?: boolean; availability?: CharacterAvailability;
  location?: string; attire?: string; condition?: string; mood?: string;
  action?: string; motivation?: string; plan?: string;
  personality?: CharacterPersonality;
  intimacy?: CharacterIntimacy;
  relations?: Record<string, CharacterRelationEntry>;
  knowledge?: Record<string, CharacterKnowledgeEntry>;
  secrets?: Record<string, CharacterSecretEntry>;
  memories?: Record<string, CharacterMemoryEntry>;
  _sys?: CharacterSysMeta;
  avatar?: string;
}
export type WorldEvent = WorldThreadItem & {scope:string;links:string[]};
export interface WorldStory {floor:number;ids:string[];place:string;text:string}
export interface WorldSettings {
  mode:'hero'|'mask'|'all'; display:'closed'|'open'|'hidden';
  events:number; actors:number; length:number; frequency:number; weatherFrequency:number; affinity:number;
  growth:number; avoid:number; cooldown:number; weights:number[]; directions:string[];
  intensity:number[][]; debug:boolean;
  allowHeroModelWrite:boolean;
  intimacyInject:IntimacyInjectMode;
  recentActiveWindow:number;
}
export interface WorldData {
  scene?:string;chatId:string;ready:boolean;error:string;archive:boolean;world:boolean;
  characters:WorldCharacter[];events:WorldEvent[];stories:WorldStory[];
  settings:WorldSettings;debug:Record<string,unknown>;
}
export type PreviewApi = Pick<ImageGenBridge,'getPreviewState'|'subscribePreview'|'selectPreviewReroll'|'cancelPreview'|'uploadPreviewImage'|'deletePreviewReroll'> & {
  db: Pick<ImageDbBridge,'download'> | null;
};
export type ArtFrame = 'avatar'|'bust'|'full'|'scene';
export type ArtGroup = 'expression'|'pose'|'background';
export type ArtPreset = {group:ArtGroup;id:string;name:string;tags:string};
export type ImageTarget = 'overview'|'wardrobe';
export interface ArchiveArt extends PreviewApi {
  key(chatId:string,id:string,frame:ArtFrame|'expression'):string;
  subject(chatId:string,id:string,outfit?:string,frame?:ArtFrame,picks?:Record<ArtGroup,string> & {look?:string|undefined;detail?:string|undefined}):{prompt:string;shotUc:string;uc:string;original:string;removed:string[];hasLook:boolean;outfits:{value:string;label:string}[]}|null;
  presets():ArtPreset[];
  savePreset(group:ArtGroup,name:string,tags:string,id?:string):ArtPreset;
  deletePreset(id:string):void;
  problem():string;
  generate(opts:{chatId:string;id:string;frame:ArtFrame;look:string;detail:string;shotUc:string|null;outfit:string;expression:string;pose:string;background:string}):Promise<unknown>;
}
export interface WorldApi extends WorldThreadsApi {
  art?: ArchiveArt|null;
  openWorld?:(target:{id?:string;page?:string})=>void;
  flags?:()=>{archive:boolean;world:boolean};
  openImage?:(target:ImageTarget)=>void;
  snapshot(includeHistory?:boolean):WorldData;
  messageInfo(floor:number,latest:boolean):Pick<WorldData,'world'|'archive'|'characters'|'events'|'stories'|'chatId'> & Pick<WorldSettings,'display'|'mode'>;
  saveCharacter(id:string,patch:Partial<WorldCharacter>):Promise<void>;
  upsert(id:string,data:Partial<WorldEvent>):Promise<unknown>;
  jump(floor:number):void;
  configure(patch:Partial<WorldSettings>):void;
  storiesAt(floor:number):WorldStory[];
}
