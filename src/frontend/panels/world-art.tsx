import * as React from 'react';
import { Button, Field, IconButton, ICONS, Select, TextArea, TextField } from '../ds';
import type { ArchiveArt, ArtFrame, ArtGroup, ArtPreset } from './world-types';

import { groups,labels,choices,randomPicks,builtInCombos,pickSnapshot,compatible,type ArtOptions } from './art-options';
export { artTags, type ArtOptions } from './art-options';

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
  const [name,setName]=React.useState('');
  const [selected,setSelected]=React.useState('');
  const [deleting,setDeleting]=React.useState(false);
  const [comboError,setComboError]=React.useState('');
  const saved=api.presets();
  const favorites=api.combos().filter(c=>c.frame===frame);
  const recipes=builtInCombos(frame);
  const combo=favorites.find(c=>c.id===selected);
  const resetChoice=()=>{setSelected('');setDeleting(false);setComboError('');};
  const apply=(id:string)=>{
    const item=[...favorites,...recipes].find(c=>c.id===id);
    resetChoice();setEditing(null);setSelected(id);
    change(Object.fromEntries(groups.map(g=>[g,item?.picks[g]])));
  };
  const random=(group?:ArtGroup)=>{
    resetChoice();setEditing(null);
    change(randomPicks(frame,options,group));
  };
  const all=(g:ArtGroup)=>[...saved.filter(p=>p.group===g),...choices(frame,g)];
  const row=editing && options[editing];
  const original=saved.find(r=>r.id===row?.id);
  const update=(group:ArtGroup,item?:ArtPreset)=>{
    resetChoice();setError('');setRemove(false);
    change({[group]:item});
  };
  const edit=(g:ArtGroup|null)=>{setEditing(g);setRemove(false);setError('');};
  const save=(g:ArtGroup,id?:string)=>{
    try {
      const item=api.savePreset(g,row?.name || '',row?.tags || '',id);
      update(g,item);edit(null);
    }catch(e){setError(e instanceof Error?e.message:String(e));}
  };
  const Pen=ICONS['pen'], Dice=ICONS['dice'], Lock=ICONS['lock'];
  const locks=options.locks || {};
  return <>
    <div className="kwa-line kwa-art-actions">
      <Button size="sm" onClick={()=>random()} disabled={groups.every(g=>locks[g])}>随机组合</Button>
      <Button size="sm" variant="ghost" onClick={()=>{apply('');change({locks:{}});}}>重置选项</Button>
    </div>
    <details className="kwa-omitted kwa-combo">
      <summary>组合预设与收藏{favorites.length?' · '+favorites.length:''}</summary>
      <div className="kwa-tag-edit">
        <Select size="sm" aria-label="应用配图组合" value={selected || 'none'}
          onValueChange={id=>apply(id==='none'?'':id)}
          options={[{value:'none',label:'选择组合…'},...favorites.map(c=>({value:c.id,label:'我的 · '+c.name})),
            ...recipes.map(c=>({value:c.id,label:c.name}))]}/>
        <TextField aria-label="整套配图名称" value={name} placeholder="为这组搭配取名" onChange={e=>setName(e.target.value)}/>
        <div className="kwa-line">
          <Button size="sm" disabled={!name.trim() || !Object.keys(pickSnapshot(options)).length} onClick={()=>{
            try {
              const id=api.saveCombo(name.trim(),frame,pickSnapshot(options));
              resetChoice();setSelected(id);setName('');
            } catch(e) {setComboError(e instanceof Error?e.message:String(e));}
          }}>收藏组合</Button>
          {combo && <Button size="sm" variant="danger" onClick={()=>{
            if (!deleting) {setDeleting(true);return;}
            api.deleteCombo(combo.id);resetChoice();
          }}>{deleting?'确认删除组合':'删除组合'}</Button>}
        </div>
        <small>收藏当前取景的七项标签，跨角色可用。服装和外貌跟随人物。</small>
        {comboError && <small role="alert">{comboError}</small>}
      </div>
    </details>
    <div className="kwa-controls">
      <div>
        <small>服装</small>
        <Select size="sm" aria-label="配图服装" value={options.outfit || 'current'} onValueChange={outfit=>change({outfit})}
          options={[{value:'current',label:'当前穿搭'},{value:'plain',label:'纯外貌 · 基础穿搭'},{value:'manual',label:'自填服装'},...outfits]}/>
      </div>
      {groups.map(g=>{
        const active=options[g], list=all(g);
        const changed=active && !list.some(p=>p.id===active.id && active.tags===p.tags && active.name===p.name);
        return <div key={g}>
          <div className="kwa-line kwa-choice-head"><small>{labels[g]}</small>
            <div>
              <IconButton size="sm" variant="ghost" label={'随机'+labels[g]} disabled={!!locks[g]} onClick={()=>random(g)}>
                {Dice?<Dice width={14} height={14}/>:'换'}
              </IconButton>
              <IconButton size="sm" variant={locks[g]?'default':'ghost'} label={(locks[g]?'解锁':'锁定')+labels[g]}
                aria-pressed={!!locks[g]} onClick={()=>change({locks:{...locks,[g]:!locks[g]}})}>
                {Lock?<Lock width={13} height={13}/>: '锁'}
              </IconButton>
            </div>
          </div>
          <div className="kwa-choice">
            <Select aria-label={'配图'+labels[g]} size="sm" value={changed?'draft':active?.id || 'auto'}
              options={[{value:'auto',label:'默认'},...(changed?[{value:'draft',label:'临时自定义'}]:[]),
                ...list.map(p=>({value:p.id,label:p.id.startsWith('art-')?'我的 · '+p.name:('category' in p ? p.category+' · ':'')+p.name})),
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
    {!compatible(options) && <small role="status">所选动作、视线或光照可能冲突。可锁定想保留的项，再随机搭配。</small>}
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
