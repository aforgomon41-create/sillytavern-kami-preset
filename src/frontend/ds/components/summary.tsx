import * as React from 'react';
import {k,part} from '../hooks';
import {Card} from './composite';

export interface SummaryEntry {label:string;value:string|number|undefined}
export function InfoSummary({title,location,icon,value,description,entries=[],label}:{
  label:string;title?:React.ReactNode;location?:React.ReactNode;icon?:React.ReactNode;
  value?:React.ReactNode;description?:React.ReactNode;entries?:SummaryEntry[];
}) {
  const fields=entries.filter(f=>f.value!==undefined&&f.value!=='');
  const reading=!!icon||!!description||value===0||!!value;
  if(!title&&!location&&!reading&&!fields.length)return null;
  return <Card><div {...k('info-summary')} role="group" aria-label={label}>
    {(title||location)&&<div {...part('heading')}>
      {title&&<strong {...part('title')}>{title}</strong>}
      {location&&<div {...part('location')}>{location}</div>}
    </div>}
    {reading&&<div {...part('reading')}>
      {icon&&<span {...part('icon')}>{icon}</span>}
      {(!!value||value===0)&&<strong {...part('value')}>{value}</strong>}
      {description&&<span {...part('description')}>{description}</span>}
    </div>}
    {!!fields.length&&<dl {...part('details')}>{fields.map(f=>
      <div key={f.label} {...part('entry')}><dt {...part('term')}>{f.label}</dt><dd {...part('detail')}>{f.value}</dd></div>
    )}</dl>}
  </div></Card>;
}

export type MediaKind='bust'|'full'|'scene'|'avatar';
export interface MediaSource {src:string;frame:MediaKind;failed:()=>void}
export interface MediaPosition {x:number;y:number;zoom:number;align:'left'|'center'|'right'}
export interface MediaCoverProps {
  variant:'portrait'|'card'|'avatar'|'preview'; source?:MediaSource|undefined; position?:MediaPosition; initial?:string;
  actions?:React.ReactNode;caption?:React.ReactNode;switcher?:React.ReactNode;
  onPreview?:()=>void;previewLabel?:string;
}
/** 仅渲染媒体；选图、授权和持久化由面板负责。 */
export function MediaCover({variant,source,position,initial,actions,caption,switcher,onPreview,previewLabel}:MediaCoverProps){
  const {x=0,y=0,zoom=1,align='left'}=position||{};
  const lazy=variant==='card'||variant==='avatar';
  const image=source&&<>
    {(source.frame==='avatar'||source.frame==='full'||x!==0||y!==0)&&variant!=='avatar'&&
      <img {...part('backdrop')} alt="" src={source.src} loading={lazy?'lazy':'eager'} draggable={false}/>}
    <img {...part('image')} key={source.frame} alt="" src={source.src} decoding="async" draggable={false}
      loading={lazy?'lazy':'eager'} onError={source.failed} style={{transform:'translate('+x+'%,'+y+'%) scale('+zoom+')'}}/>
  </>;
  const Root=lazy?'span':'div';
  return <Root {...k('media-cover',{variant,kind:source?.frame||'empty'})}>
    {source?(onPreview?<button type="button" {...part('art')} aria-label={previewLabel||'查看原图'} onClick={onPreview}>{image}</button>:
      <span {...part('art')}>{image}</span>):<span {...part('initial')} aria-hidden="true">{initial}</span>}
    {variant!=='avatar'&&<span {...part('shade')} aria-hidden="true"/>}
    {caption&&<div {...part('caption')} style={{textAlign:align}}>{caption}</div>}
    {actions&&<div {...part('actions')}>{actions}</div>}
    {switcher&&<div {...part('switcher')}>{switcher}</div>}
  </Root>;
}
