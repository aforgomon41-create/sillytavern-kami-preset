import * as React from 'react';
import {Button,Dialog,ICONS,IconButton,Slider,MediaCover,Segmented,useSwipeRegion,type MediaPosition} from '../ds';
import type {ArtFrame} from './world-types';

type Crop=MediaPosition;
export type Picture={src:string;id:string;failed:()=>void;frame:ArtFrame};
const basic:Crop={x:0,y:0,zoom:1,align:'left'};
const limit=(n:number,min:number,max:number)=>Number.isFinite(n)?Math.min(max,Math.max(min,n)):min;
const names={bust:'半身像',full:'全身立绘',scene:'场景图',avatar:'头像'};
function cropKey(chat:string,id:string,p:Picture) {
  return 'kami.world.crop.'+JSON.stringify([chat,id,p.frame,p.id||'card']);
}
function load(key:string):Crop {
  try {
    const c=JSON.parse(localStorage.getItem(key)||'null');
    if(c)return {x:limit(+c.x,-40,40),y:limit(+c.y,-40,40),zoom:limit(+c.zoom,1,2.5),align:c.align==='right'||c.align==='center'?c.align:'left'};
  } catch { /* 无本机存储时仍可在本次打开期间调整 */ }
  return basic;
}
export function Thumb({pic,id,chat,face}:{pic:Picture;id:string;chat:string;face:boolean}) {
  const key=cropKey(chat,id,pic);
  const crop=React.useMemo(()=>load(key),[key]);
  return <MediaCover variant={face?'avatar':'card'} source={pic} position={crop}/>;
}
function CropEditor({pic,start,onApply,onCancel,caption,ratio}:{pic:Picture;start:Crop;onApply:(c:Crop)=>void;onCancel:()=>void;caption:React.ReactNode;ratio:number}) {
  const [c,set]=React.useState(start);
  const pointers=React.useRef(new Map<number,{x:number;y:number}>()).current;
  function measure(){
    const [a,b=a]=[...pointers.values()];
    return {x:(a!.x+b!.x)/2,y:(a!.y+b!.y)/2,d:Math.hypot(a!.x-b!.x,a!.y-b!.y)};
  }
  function move(e:React.PointerEvent<HTMLDivElement>){
    if(!pointers.has(e.pointerId))return;
    const a=measure();
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    const b=measure(),w=e.currentTarget.clientWidth,h=e.currentTarget.clientHeight;
    set(old=>({...old,x:limit(old.x+100*(b.x-a.x)/w,-40,40),y:limit(old.y+100*(b.y-a.y)/h,-40,40),
      zoom:a.d&&b.d?limit(old.zoom*b.d/a.d,1,2.5):old.zoom}));
  }
  return <Dialog open clean size="sm" title="调整构图" onOpenChange={v=>{if(!v)onCancel();}}
    footer={<><Button variant="ghost" onClick={onCancel}>取消</Button><Button onClick={()=>onApply(c)}>应用构图</Button></>}>
    <div className="kwa-crop">
      <div className="kwa-crop-preview" style={{aspectRatio:ratio,width:'min(100%,'+ratio*44+'dvh)'}}
        onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});}}
        onPointerMove={move} onLostPointerCapture={e=>pointers.delete(e.pointerId)}>
        <MediaCover variant="preview" source={pic} position={c} caption={caption}/>
      </div>
      <div className="kwa-line">拖动图片 · 双指缩放<Button variant="ghost" size="sm" onClick={()=>set(basic)}>重置</Button></div>
      <Slider aria-label="缩放" min={1} max={2.5} step={.01} format={v=>Math.round(v*100)+'%'} value={c.zoom} onValueChange={zoom=>set({...c,zoom})}/>
      <Segmented label="文字位置" size="sm" options={[{value:'left',label:'左下'},{value:'center',label:'居中'},{value:'right',label:'右下'}]}
        value={c.align} onValueChange={align=>set({...c,align:align as Crop['align']})}/>
    </div>
  </Dialog>;
}
export function Portrait({pics,name,chat,id,tools,caption,manage}:{pics:Picture[];name:string;chat:string;id:string;tools:React.ReactNode;caption:React.ReactNode;manage:((f:ArtFrame)=>void)|null}){
  const [wanted,select]=React.useState<ArtFrame>('bust');
  const pic=pics.find(p=>p.frame===wanted)||pics[0];
  const [dialog,show]=React.useState<'crop'|'zoom'|null>(null);
  const [saved,save]=React.useState<Record<string,Crop>>({});
  const key=pic?cropKey(chat,id,pic):'';
  const crop=React.useMemo(()=>saved[key]||load(key),[key,saved]);
  const head=React.useRef<HTMLElement>(null);
  useSwipeRegion(head,pics.length>1&&pic?dir=>select(pics[(pics.indexOf(pic)+dir+pics.length)%pics.length]!.frame):null);
  React.useEffect(()=>{show(null);},[key]);
  const Sliders=ICONS.sliders!,Images=ICONS.images!;
  return <header ref={head} className="kwa-cover" data-empty={!pic}>
    <MediaCover variant="portrait" source={pic} position={crop} initial={Array.from(name)[0]||''}
      caption={caption} onPreview={()=>show('zoom')} previewLabel={pic?'放大'+names[pic.frame]:'预览'}
      actions={<>{tools}
        {pic&&<IconButton label="调整构图" size="sm" variant="ghost" onClick={()=>show('crop')}><Sliders size={17}/></IconButton>}
        {manage&&(pic?<IconButton label="查看人物配图" size="sm" variant="ghost" onClick={()=>manage(pic.frame)}><Images size={17}/></IconButton>:
          <Button aria-label="添加配图" variant="ghost" size="sm" icon={<Images size={15}/>} onClick={()=>manage('avatar')}>添加配图</Button>)}
      </>}
      switcher={pics.length>1&&<Segmented label="封面图片" size="sm" options={pics.map(p=>({value:p.frame,label:names[p.frame]}))}
        value={pic!.frame} onValueChange={frame=>select(frame as ArtFrame)}/>}/>
    {pic&&dialog==='crop'&&<CropEditor key={key} start={crop} pic={pic} caption={caption}
      ratio={head.current?head.current.clientWidth/Math.max(1,head.current.clientHeight):.7}
      onApply={c=>{try{localStorage.setItem(key,JSON.stringify(c));}catch{/* 内存回退 */}save(prev=>({...prev,[key]:c}));show(null);}} onCancel={()=>show(null)}/>}
    {pic&&dialog==='zoom'&&<Dialog clean open dismissOnOutsideClick onOpenChange={v=>{if(!v)show(null);}} size="lg" title={name+' · '+names[pic.frame]}
      footer={<><Button size="sm" variant="ghost" onClick={()=>show(null)}>关闭</Button>
      {manage&&<Button size="sm" onClick={()=>{show(null);manage(pic.frame);}}>管理{names[pic.frame]}</Button>}</>}>
      <img alt={name+'的'+names[pic.frame]+'原图'} src={pic.src} style={{display:'block',width:'100%',maxHeight:'70dvh',objectFit:'contain'}}/>
    </Dialog>}
  </header>;
}
