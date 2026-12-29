import * as React from 'react';
import { Button, Field, IconButton, ICONS, Select, TextArea, TextField } from '../ds';
import type { ArchiveArt, ArtFrame, ArtGroup, ArtPreset } from './world-types';

const groups:ArtGroup[] = ['expression','pose','background'];
const labels = {expression:'表情',pose:'姿势动作',background:'背景'};
const expressions = {
  '浅笑':'soft smile, relaxed eyes, closed mouth',
  '开怀':'laughing, closed eyes, open mouth, happy',
  '羞涩':'blush, shy smile, looking away',
  '惊讶':'surprised, raised eyebrows, wide eyes, parted lips',
  '沉思':'thoughtful, lowered gaze, slightly furrowed brows',
  '不悦':'annoyed, frown, narrowed eyes',
  '愤怒':'angry, glaring, clenched teeth',
  '难过':'sad, watery eyes, trembling lips',
  '冷淡':'expressionless, half-closed eyes, closed mouth',
  '俏皮':'playful smile, one eye closed, wink',
  '自信':'smirk, raised eyebrow, confident expression',
  '困倦':'sleepy, droopy eyes, yawning'
};
const head = {
  '正面直视':'facing viewer, looking at viewer',
  '侧颜':'profile, looking to the side',
  '回眸':'looking back, over shoulder',
  '微微歪头':'head tilt, looking at viewer',
  '低头垂眸':'head down, looking down',
  '仰望':'head up, looking up',
  '风吹发梢':'windswept hair, looking afar'
};
const upper = {
  '抱臂':'crossed arms, shoulders back',
  '托腮':'chin rest, hand on cheek',
  '挥手':'waving, open hand',
  '整理头发':'hand in hair, adjusting hair',
  '手捧书本':'holding book, reading, looking down',
  '撑伞':'holding umbrella, looking ahead'
};
const body = {
  '自然站立':'standing, relaxed posture, arms at sides',
  '坐在长椅上':'sitting on bench, legs crossed, relaxed posture',
  '倚墙':'leaning against wall, one knee bent',
  '向前走':'walking, mid-stride, swinging arms',
  '奔跑':'running, dynamic pose, motion blur',
  '旋身':'spinning, dynamic pose, flowing clothes'
};
const backgrounds = {
  '纯色影棚':'simple background, solid background, studio lighting',
  '柔光虚化':'bokeh, blurry background, soft light',
  '临窗晨光':'indoors, window, morning sunlight, soft shadows',
  '午后教室':'classroom, desks, window light, afternoon',
  '图书馆':'library, bookshelves, warm light, dust particles',
  '雨夜街道':'night, rain, neon lights, wet pavement, reflections',
  '海边落日':'beach, ocean, sunset, golden hour, rim light',
  '林间斑驳':'forest, sunbeam, dappled sunlight, leaves',
  '雪中庭院':'courtyard, snowfall, winter, overcast',
  '星空':'night sky, stars, moonlight, outdoors',
  '古城长街':'old town, cobblestone street, lanterns, twilight'
};

function choices(frame:ArtFrame,group:ArtGroup):ArtPreset[] {
  const poses = frame==='avatar' ? head : frame==='bust' ? {...head,...upper} : {...body,...upper,...head};
  const items = group==='expression' ? expressions : group==='background' ? backgrounds : poses;
  return Object.entries(items).map(([name,tags])=>({group,name,tags,id:'builtin-'+name}));
}
export type ArtOptions = {
  uc?:string|null; ucOff?:boolean; outfit?:string; looks?:Record<string,string>; detail?:string;
  expression?:ArtPreset;pose?:ArtPreset;background?:ArtPreset;
};
export type ArtDraft = {chatId:string;id:string;frame:ArtFrame;options:Partial<Record<ArtFrame,ArtOptions>>};
// 仅在从图鉴跳转时暂存一份，返回同一人物后清除，不写入聊天、设置或提示词。
const pending = new WeakMap<ArchiveArt,ArtDraft>();
export function resumeArt(api:ArchiveArt|null|undefined,chatId:string,id?:string) {
  const saved=api && pending.get(api);
  return saved && saved.chatId===chatId && (!id || saved.id===id) ? saved : undefined;
}
export function stashArt(api:ArchiveArt,draft:ArtDraft) { pending.set(api,draft); }
export function clearArt(api:ArchiveArt) { pending.delete(api); }

export function ArtSelectors({api,frame,options,outfits,change}:{
  api:ArchiveArt;frame:ArtFrame;options:ArtOptions;outfits:{value:string;label:string}[];
  change:(patch:ArtOptions)=>void;
}) {
  const [editing,setEditing]=React.useState<ArtGroup|null>(null);
  const [error,setError]=React.useState('');
  const [remove,setRemove]=React.useState(false);
  const saved=api.presets();
  const all=(g:ArtGroup)=>[...saved.filter(p=>p.group===g),...choices(frame,g)];
  const row=editing && options[editing];
  const original=saved.find(r=>r.id===row?.id);
  const update=(group:ArtGroup,item?:ArtPreset)=>{
    setError('');setRemove(false);
    change({[group]:item});
  };
  const edit=(g:ArtGroup|null)=>{setEditing(g);setRemove(false);setError('');};
  const save=(g:ArtGroup,id?:string)=>{
    try {
      const item=api.savePreset(g,row?.name || '',row?.tags || '',id);
      update(g,item);edit(null);
    }catch(e){setError(e instanceof Error?e.message:String(e));}
  };
  const Pen=ICONS['pen'];
  return <>
    <div className="kwa-controls">
      <div>
        <small>服装</small>
        <Select size="sm" aria-label="配图服装" value={options.outfit || 'current'} onValueChange={outfit=>change({outfit})}
          options={[{value:'current',label:'当前穿搭'},{value:'manual',label:'自填服装'},...outfits]}/>
      </div>
      {groups.map(g=>{
        const active=options[g], list=all(g);
        const changed=active && !list.some(p=>p.id===active.id && active.tags===p.tags && active.name===p.name);
        return <div key={g}>
          <small>{labels[g]}</small>
          <div className="kwa-choice">
            <Select aria-label={'配图'+labels[g]} size="sm" value={changed?'draft':active?.id || 'auto'}
              options={[{value:'auto',label:'默认'},...(changed?[{value:'draft',label:'临时自定义'}]:[]),
                ...list.map(p=>({value:p.id,label:p.id.startsWith('art-')?'我的 · '+p.name:p.name})),
                {value:'new',label:'自定义…'}]}
              onValueChange={v=>{
                if(v==='draft')return;
                if(v==='new'){update(g,{group:g,id:'draft',name:'',tags:''});edit(g);return;}
                update(g,list.find(p=>p.id===v)); if(editing!==g)edit(null);
              }}/>
            <IconButton size="sm" variant="ghost" label={'编辑'+labels[g]+'标签'} onClick={()=>edit(editing===g?null:g)}>
              {Pen?<Pen width={14} height={14}/>:'改'}
            </IconButton>
          </div>
        </div>;
      })}
    </div>
    {editing && <div className="kwa-tag-edit">
      <Field label={labels[editing]+'标签'}>
        <TextArea rows={2} aria-label={labels[editing]+'标签'} value={row?.tags || ''} placeholder="英文标签，用逗号分隔"
          onChange={e=>update(editing,{group:editing,id:row?.id || 'draft',name:row?.name || '',tags:e.target.value})}/>
      </Field>
      <TextField aria-label="组合名称" placeholder="组合名称（保存时填写）" value={row?.name || ''}
        onChange={e=>update(editing,{group:editing,id:row?.id || 'draft',name:e.target.value,tags:row?.tags || ''})}/>
      <div className="kwa-line">
        <Button size="sm" variant="ghost" onClick={()=>edit(null)}>仅本次</Button>
        <Button size="sm" disabled={!row?.tags.trim()||!row.name.trim()} onClick={()=>save(editing)}>另存为</Button>
        {original && <>
          <Button size="sm" disabled={!row?.tags.trim()||!row.name.trim()} onClick={()=>save(editing,original.id)}>更新</Button>
          <Button size="sm" variant="danger" onClick={()=>{
            if(!remove){setRemove(true);return;}
            api.deletePreset(original.id);update(editing);edit(null);
          }}>{remove?'确认删除':'删除'}</Button>
        </>}
      </div>
      {error && <small role="alert">{error}</small>}
    </div>}
  </>;
}
