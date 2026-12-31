import * as React from 'react';
import { Button, Dialog, Field, IconButton, ICONS, Select, Spinner, TextArea } from '../ds';
import type { PreviewSlotState } from './toolbox-types';
import type { PreviewApi, ArchiveArt, ArtFrame, ImageTarget, WorldApi } from './world-types';
import { ArtSelectors, artTags, resumeArt, stashArt, clearArt, type ArtDraft, type ArtOptions } from './world-art';

/**
 * 原生文件选择按钮：直接用 <label> 包裹透明 <input type="file"> 并挂原生 DOM change 事件，
 * 避免跨 iframe document 下 React 合成 onChange 丢失或 focus 超时竞态。
 */
export function FilePickButton({ accept, disabled, variant = 'default', onFile, children }: {
  accept?: string; disabled?: boolean; variant?: 'default' | 'primary' | 'ghost';
  onFile: (file: File) => void | Promise<void>; children: React.ReactNode;
}): React.JSX.Element {
  const inpRef = React.useRef<HTMLInputElement>(null);
  const cbRef = React.useRef(onFile);
  cbRef.current = onFile;
  React.useEffect(() => {
    const el = inpRef.current;
    if (!el) { return undefined; }
    const handler = (): void => {
      const f = el.files && el.files.length ? el.files[0]! : null;
      if (!f) { return; }
      Promise.resolve(cbRef.current(f)).finally(() => {
        try { el.value = ''; } catch (e) { /* 忽略 */ }
      });
    };
    el.addEventListener('change', handler);
    return () => el.removeEventListener('change', handler);
  }, []);
  const bg = variant === 'primary' ? 'var(--k-accent)' : variant === 'ghost' ? 'transparent' : 'var(--k-control)';
  const fg = variant === 'primary' ? 'var(--k-on-accent)' : variant === 'ghost' ? 'var(--k-on)' : 'var(--k-on-control)';
  const bd = variant === 'primary' || variant === 'ghost' ? 'transparent' : 'var(--k-border-control)';
  return (
    <label data-k-filepick="" style={{
      position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
      minHeight: 'calc(var(--k-control-h) - 6px)', padding: '0 var(--k-space-3)', borderRadius: 'var(--k-r-md)',
      background: bg, color: fg, border: 'var(--k-border-w) solid ' + bd, boxSizing: 'border-box',
      fontSize: 'var(--k-fs-sm)', fontWeight: 'var(--k-fw-strong)', whiteSpace: 'nowrap',
      overflow: 'hidden', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1
    }}>
      {children}
      <input ref={inpRef} type="file" disabled={disabled} {...(accept ? { accept } : {})}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: disabled ? 'not-allowed' : 'pointer', margin: 0 }} />
    </label>
  );
}

const EMPTY_PREVIEW_STATE: PreviewSlotState = { status: 'idle', queuePos: 0, error: '', history: [], activeImageId: '', activeUrl: '' };

export function usePreviewSlot(api: PreviewApi | null, slotKey: string): PreviewSlotState {
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!slotKey || !api?.subscribePreview) { return undefined; }
    return api.subscribePreview(slotKey, () => setTick((n) => n + 1));
  }, [api, slotKey]);
  return React.useMemo(() => {
    if (!slotKey || !api?.getPreviewState) { return EMPTY_PREVIEW_STATE; }
    return api.getPreviewState(slotKey);
  }, [api, slotKey, tick]);
}

export function PreviewStrip({ api, slotKey, label, onGenerate, beforeControls, notify, disabled, generateLabel }: {
  api: PreviewApi;
  disabled?: boolean;
  generateLabel?: string;
  slotKey: string;
  label: string;
  onGenerate: () => void | Promise<unknown>;
  beforeControls?: React.ReactNode;
  notify: (m: string) => void;
}): React.JSX.Element {
  const ps = usePreviewSlot(api, slotKey);
  const [lightOpen, setLightOpen] = React.useState(false);
  const stageRef = React.useRef<HTMLDivElement>(null);
  const suppressRef = React.useRef(false);
  const busy = ps.status === 'queued' || ps.status === 'encoding' || ps.status === 'generating';
  const hasImg = !!ps.activeUrl && ps.history.length > 0;
  const activeIdx = ps.activeImageId ? ps.history.indexOf(ps.activeImageId) : -1;
  const Left = ICONS['chevron-left']; const Right = ICONS['chevron-right'];
  const Trash = ICONS['trash']; const Download = ICONS['download']; const Upload = ICONS['upload'];
  const btnText = ps.status === 'queued' ? ('排队#' + ps.queuePos)
    : ps.status === 'generating' ? '生成中…'
    : hasImg ? '重画'
    : generateLabel || '生成预览';
  const step = React.useCallback((dir: 1 | -1): void => {
    if (ps.history.length <= 1 || !api.selectPreviewReroll) { return; }
    const nextIdx = ((activeIdx >= 0 ? activeIdx : 0) + dir + ps.history.length) % ps.history.length;
    const target = ps.history[nextIdx];
    if (target) { void api.selectPreviewReroll(slotKey, target); }
  }, [ps.history, activeIdx, api, slotKey]);

  const stepRef = React.useRef(step);
  stepRef.current = step;
  React.useEffect(() => {
    const el = stageRef.current;
    if (!el || !hasImg || ps.history.length <= 1) { return undefined; }
    let sx = 0, sy = 0, dx = 0, horiz = false, tracking = false;
    const onStart = (e: TouchEvent): void => {
      e.stopPropagation();
      if (e.touches.length !== 1) { tracking = false; return; }
      const t = e.touches[0]!;
      sx = t.clientX; sy = t.clientY; dx = 0; horiz = false; tracking = true;
    };
    const onMove = (e: TouchEvent): void => {
      if (!tracking || e.touches.length !== 1) { return; }
      const t = e.touches[0]!;
      dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (!horiz && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) { horiz = true; }
      if (horiz) { e.stopPropagation(); if (e.cancelable) { e.preventDefault(); } }
    };
    const onEnd = (e: TouchEvent): void => {
      e.stopPropagation();
      if (!tracking) { return; }
      tracking = false;
      if (horiz && Math.abs(dx) >= 36) {
        suppressRef.current = true;
        window.setTimeout(() => { suppressRef.current = false; }, 280);
        stepRef.current(dx < 0 ? 1 : -1);
      }
    };
    const onCancel = (): void => { tracking = false; horiz = false; };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
    };
  }, [hasImg, ps.history.length]);

  return (
    <div className={generateLabel && hasImg ? 'kwa-art-layout' : undefined} style={{ display: 'grid', gap: 8, padding: 8, borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
      {hasImg ? (
        <div ref={stageRef} data-k-swipe="off"
          style={{ position: generateLabel ? undefined : 'relative', width: '100%', borderRadius: 'var(--k-r-md)', overflow: 'hidden', background: 'var(--k-sunken)', border: 'var(--k-border-w) solid var(--k-divider)', touchAction: 'pan-y' }}>
          <img src={ps.activeUrl} alt={label} draggable={false} title="点击放大预览"
            onClick={() => { if (!suppressRef.current) { setLightOpen(true); } }}
            style={{ display: 'block', width: '100%', height: 'auto', maxHeight: 360, minHeight: 160, objectFit: 'contain', margin: '0 auto', cursor: 'zoom-in', userSelect: 'none', WebkitUserSelect: 'none' }} />
          {ps.history.length > 1 ? (
            <span style={{ position: 'absolute', right: 8, bottom: 8, padding: '2px 8px', borderRadius: 999, background: 'var(--k-surface-3)', color: 'var(--k-on)', fontSize: 'var(--k-fs-xs)', lineHeight: 1.35, fontVariantNumeric: 'tabular-nums', opacity: 0.88, pointerEvents: 'none' }}>
              {(activeIdx + 1) + '/' + ps.history.length}
            </span>
          ) : null}
        </div>
      ) : null}
      <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
        {beforeControls}
        <div data-k-compact-row="" style={{ display: 'flex', flexWrap: generateLabel ? 'wrap' : 'nowrap', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <Button size="sm" disabled={!!disabled && !busy} variant={hasImg ? 'default' : 'primary'} onClick={() => {
            if (busy) { api.cancelPreview?.(slotKey); }
            else { void Promise.resolve(onGenerate()).catch((err) => notify(err instanceof Error ? err.message : String(err))); }
          }}>
            {busy ? <Spinner size="sm" label={btnText} /> : null}
            <span>{busy ? ('取消(' + btnText + ')') : btnText}</span>
          </Button>
          {hasImg && generateLabel && <Button size="sm" variant="ghost" onClick={()=>void api.db?.download(ps.activeImageId)}>下载</Button>}
          <FilePickButton accept="image/*" onFile={async (f) => {
            if (!api.uploadPreviewImage) { notify('当前版本暂不支持上传封面'); return; }
            try { await api.uploadPreviewImage(slotKey, f); notify('已上传预览图'); }
            catch (err) { notify('上传失败：' + (err instanceof Error ? err.message : String(err))); }
          }}>{Upload ? <Upload width={12} height={12} aria-hidden="true" /> : null} 上传</FilePickButton>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 'auto', flexShrink: 0 }}>
            {hasImg && ps.history.length > 1 ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', fontVariantNumeric: 'tabular-nums' }}>
                <IconButton size="sm" variant="ghost" label="上一张" onClick={() => step(-1)}>{Left ? <Left width={13} height={13} /> : '<'}</IconButton>
                <span>{(activeIdx + 1) + '/' + ps.history.length}</span>
                <IconButton size="sm" variant="ghost" label="下一张" onClick={() => step(1)}>{Right ? <Right width={13} height={13} /> : '>'}</IconButton>
              </span>
            ) : null}
            {hasImg ? (
              <IconButton size="sm" variant="ghost" label="删除当前预览" onClick={() => {
                void api.deletePreviewReroll?.(slotKey, ps.activeImageId)?.then(() => notify('已删除预览图'));
              }}>{Trash ? <Trash width={13} height={13} /> : '删'}</IconButton>
            ) : null}
          </span>
        </div>
        {ps.status === 'error' && ps.error ? <p role="alert" style={{color:'var(--k-danger)'}}>{ps.error}</p> : null}
      </div>

      {lightOpen && hasImg ? (
        <Dialog clean open dismissOnOutsideClick onOpenChange={(o) => { if (!o) { setLightOpen(false); } }} title={label + ' · 预览图'} size="lg"
          footer={<>
            {ps.history.length > 1 ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginRight: 'auto', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
                <IconButton size="sm" variant="ghost" label="上一张" onClick={() => step(-1)}>{Left ? <Left width={14} height={14} /> : '<'}</IconButton>
                <span>{(activeIdx + 1) + '/' + ps.history.length}</span>
                <IconButton size="sm" variant="ghost" label="下一张" onClick={() => step(1)}>{Right ? <Right width={14} height={14} /> : '>'}</IconButton>
              </span>
            ) : null}
            <Button size="sm" onClick={() => void api.db?.download(ps.activeImageId)}>{Download ? <Download width={13} height={13} aria-hidden="true" /> : null} 下载</Button>
            <Button size="sm" variant="ghost" onClick={() => setLightOpen(false)}>关闭</Button>
          </>}>
          <img src={ps.activeUrl} alt={label} style={{ width: '100%', maxHeight: '66dvh', objectFit: 'contain', borderRadius: 'var(--k-r-md)' }} />
        </Dialog>
      ) : null}
    </div>
  );
}

function Icon({ name, size = 14 }: { name: string; size?: number }): React.JSX.Element | null {
  const C = ICONS[name];
  return C ? <C width={size} height={size} strokeWidth={1.9} aria-hidden="true" /> : null;
}

const ART_FRAMES: Record<ArtFrame,[string,string,string]> = {
  avatar:['头像','正方形特写 · 选中的图片会同步到图鉴头像。','soft smile, warm light'],
  bust:['半身','用于人物页头，未设置时显示头像。','arms crossed, side lighting'],
  full:['全身','在人物封面完整展示，与「生图」的角色立绘共用。','standing, windblown hair'],
  scene:['场景','用于人物经历封面，可补充动作和环境。','walking along a pier, sunset']
};

const FRAME_ICONS:Record<ArtFrame,string> = {avatar:'image',bust:'user-check',full:'accessibility',scene:'mountain'};
function ArtTile({api,slot,label,icon,selected,choose}:{api:ArchiveArt;icon:string;slot:string;label:string;selected:boolean;choose:()=>void}) {
  const ps = usePreviewSlot(api,slot);
  const busy = ['queued','generating','encoding'].includes(ps.status);
  return <button type="button" aria-pressed={selected} onClick={choose}>
    {ps.activeUrl ? <img src={ps.activeUrl} alt=""/> : <span aria-hidden="true"><Icon name={icon} size={19}/></span>}
    <span>{label}{busy ? '…' : ''}</span>
  </button>;
}

function PreviousExpressions({api,slot}:{api:ArchiveArt;slot:string}) {
  const ps=usePreviewSlot(api,slot);
  if(!ps.activeUrl || !ps.history.length)return null;
  const index=ps.history.indexOf(ps.activeImageId);
  const select=(n:number)=>{
    const key=ps.history[(index+n+ps.history.length)%ps.history.length];
    if(key)void api.selectPreviewReroll?.(slot,key);
  };
  return <details className="kwa-omitted">
    <summary>查看旧表情图（{ps.history.length}）</summary>
    <img src={ps.activeUrl} alt="旧表情图" style={{width:'100%',maxHeight:300,objectFit:'contain'}}/>
    <div className="kwa-line">
      {ps.history.length>1 && <>
        <Button size="sm" onClick={()=>select(-1)}>上一张</Button>
        <small>{index+1} / {ps.history.length}</small>
        <Button size="sm" onClick={()=>select(1)}>下一张</Button>
      </>}
      <Button size="sm" onClick={()=>void api.db?.download(ps.activeImageId)}>下载原图</Button>
    </div>
  </details>;
}

type Favorites=NonNullable<ArchiveArt['favorites']>;

function FavoriteImage({library,imageId,full=false}:{library:Favorites;imageId:string;full?:boolean}) {
  const [url,setUrl]=React.useState<string|null>(null);
  React.useEffect(()=>{
    let active=true,src='';
    setUrl(null);
    library.read(imageId,!full).then(blob=>{
      if (!active) return;
      if (blob) src=URL.createObjectURL(blob);
      setUrl(src);
    }).catch(()=>{if(active)setUrl('');});
    return ()=>{active=false;if(src)URL.revokeObjectURL(src);};
  },[library,imageId,full]);
  return url ? <img src={url} alt={full?'选中的收藏原图':''} loading={full?'eager':'lazy'} decoding="async" onError={()=>setUrl('')}/> :
    <small>{url===null?'加载中…':'原图不可用'}</small>;
}

function FavoritePicker({library,title,apply,close}:{
  library:Favorites;title:string;apply:(imageId:string)=>Promise<void>;close:()=>void;
}) {
  const [albums,setAlbums]=React.useState<Awaited<ReturnType<Favorites['albums']>>|null>(null);
  const [album,setAlbum]=React.useState('all');
  const [selected,setSelected]=React.useState('');
  const [page,setPage]=React.useState(0);
  const [busy,setBusy]=React.useState(false);
  const [error,setError]=React.useState('');
  React.useEffect(()=>{
    let active=true;
    library.albums().then(rows=>{if(active)setAlbums(rows);}).catch(()=>{if(active)setError('无法读取收藏夹。');});
    return ()=>{active=false;};
  },[library]);
  const ids=React.useMemo(()=>Array.from(new Set((albums || []).filter(a=>album==='all'||a.id===album)
    .flatMap(a=>a.imageIds.slice().reverse()))),[albums,album]);
  const pages=Math.ceil(ids.length/12);
  const turn=(p:number)=>{setPage(p);setSelected('');setError('');};
  const confirm=async()=>{
    setBusy(true);
    try {await apply(selected);close();}
    catch(e){setError(e instanceof Error?e.message:'设置配图失败');setBusy(false);}
  };
  return <Dialog open title={'从收藏夹选图 · '+title} size="lg" onOpenChange={v=>{if(!v&&!busy)close();}}
    footer={<>
      <Button variant="ghost" disabled={busy} onClick={close}>取消</Button>
      <Button disabled={!selected||busy} onClick={()=>void confirm()}>{busy?'保存中…':'设为配图'}</Button>
    </>}>
    {albums && <Select size="sm" aria-label="选择收藏相册" value={album} disabled={busy}
      options={[{value:'all',label:'全部收藏'},...albums.map(a=>({value:a.id,label:a.name+' · '+a.imageIds.length}))]}
      onValueChange={v=>{setAlbum(v);turn(0);}}/>}
    {error && <p role="alert">{error}</p>}
    {!albums && !error && <Spinner label="读取收藏夹"/>}
    {albums && !ids.length && <p>{album==='all'?'还没有收藏图片。可在「生图 → 画廊」将图片收藏到相册。':'这个相册还没有图片。'}</p>}
    <div className="kwa-favorites">
      {ids.slice(page*12,page*12+12).map((key,i)=><button key={key} type="button" disabled={busy}
        aria-label={'收藏图 '+(page*12+i+1)} aria-pressed={selected===key}
        onClick={()=>{setSelected(key);setError('');}}>
        <FavoriteImage library={library} imageId={key}/>
      </button>)}
    </div>
    {pages>1 && <div className="kwa-line">
      <Button size="sm" disabled={busy||!page} onClick={()=>turn(page-1)}>上一页</Button>
      <small>{page+1} / {pages}</small>
      <Button size="sm" disabled={busy||page+1>=pages} onClick={()=>turn(page+1)}>下一页</Button>
    </div>}
    {selected && <div className="kwa-favorite-large"><FavoriteImage library={library} imageId={selected} full/></div>}
    <small>复制到当前配图历史，保留收藏原图，不消耗生图次数。</small>
  </Dialog>;
}

export function CharacterArt({api,chatId,id,name,initialFrame,openImage,template=false}:{
  api:ArchiveArt;chatId:string;id:string;name:string;initialFrame:ArtFrame;openImage?:WorldApi['openImage'];template?:boolean;
}) {
  const [draft,setDraft]=React.useState<ArtDraft>(()=>resumeArt(api,chatId,id) || {chatId,id,frame:initialFrame,options:{}});
  React.useEffect(()=>{if(openImage && resumeArt(api,chatId,id)) clearArt(api);},[api,openImage,chatId,id]);
  const {frame,options}=draft;
  const current=options[frame] || {};
  const change=(patch:ArtOptions)=>setDraft(prev=>({...prev,options:{...prev.options,[frame]:{...prev.options[frame],...patch}}}));
  const [notice,setNotice] = React.useState('');
  const [picking,setPicking]=React.useState(false);
  const outfit=current.outfit || 'current';
  const picks=artTags(current);
  const selected = api.subject(chatId,id,outfit,frame,{...picks,look:current.looks?.[outfit],detail:current.detail});
  const subject = selected || api.subject(chatId,id,'current',frame);
  const look = current.looks?.[outfit];
  const prompt = look ?? subject?.prompt ?? '';
  const setLook=(text?:string)=>{
    const looks={...current.looks};
    if(text===undefined)delete looks[outfit];else looks[outfit]=text;
    change({looks});
  };
  const [label,hint,example] = ART_FRAMES[frame];
  const slot = api.key(chatId,id,frame);
  const problem = !slot || !subject ? '当前聊天的角色资料尚未就绪。' : !selected ? '所选服装已移除，请重新选择。' : api.problem();
  const jump=(target:ImageTarget)=>{if(openImage){stashArt(api,draft);openImage(target);}};
  const removed=subject?.removed || [];
  return <section className="kwa-art" aria-label="人物配图">
    <div className="kwa-art-picker">
      {(Object.keys(ART_FRAMES) as ArtFrame[]).map(k=><ArtTile key={k} api={api} slot={api.key(chatId,id,k)}
        label={ART_FRAMES[k][0]} icon={FRAME_ICONS[k]} selected={frame===k} choose={()=>{setDraft({...draft,frame:k});setNotice('');}}/>)}
    </div>
    <div className="kwa-line"><small>{template?'全局模板 · 不影响聊天内配图':hint}</small>
      {api.favorites && <Button size="sm" disabled={!slot||!subject} onClick={()=>setPicking(true)}>从收藏夹选图</Button>}
      {openImage && <div className="kwa-line">
        <button type="button" className="kwa-link" onClick={()=>jump('wardrobe')}>管理衣柜</button>
        <button type="button" className="kwa-link" onClick={()=>jump('overview')}>前往生图 <Icon name="chevron-right"/></button>
      </div>}
    </div>
    {picking && api.favorites && <FavoritePicker library={api.favorites} title={name+' · '+label}
      close={()=>setPicking(false)} apply={async imageId=>{
        await api.favorites!.use(chatId,id,frame,imageId);
        setNotice('已设为'+label+'，收藏原图已保留。');
      }}/>}
    {slot && <PreviewStrip key={slot} api={api} slotKey={slot} label={name+' · '+label} notify={setNotice}
      disabled={!!problem || !prompt.trim()} generateLabel={'生成'+label}
      onGenerate={()=>{setNotice('');return api.generate({chatId,id,frame,look:prompt,detail:current.detail || '',outfit,
        ...picks,shotUc:current.ucOff ? '' : current.uc ?? null});}}
      beforeControls={<>
        <ArtSelectors key={frame} api={api} frame={frame} options={current} outfits={subject?.outfits || []} change={change}/>
        <details className="kwa-omitted" open={!subject?.prompt.trim() || outfit==='manual' || undefined}>
          <summary>补充描述与提示词编辑</summary>
        <Field label="外貌与穿搭">
          <TextArea aria-label="外貌与穿搭" rows={3} value={prompt} placeholder="例如 silver hair, blue eyes, navy coat" onChange={e=>setLook(e.target.value)}/>
        </Field>
        <div className="kwa-line"><small>{outfit==='manual' ? '请在上方补充服装标签' : subject?.hasLook ? '取自生图角色与衣柜' : '缺少视觉标签，可补充英文外貌词'} · 不改原档案</small>
          {look!==undefined && <button type="button" className="kwa-link" onClick={()=>setLook()}>恢复推荐</button>}
        </div>
        {removed.length>0 && <details className="kwa-omitted">
          <summary>{look===undefined ? '已按取景略去' : '取景建议略去'} {removed.length} 项</summary>
          <p>{removed.join(', ')}</p>
          {look!==subject?.original && <button type="button" className="kwa-link" onClick={()=>setLook(subject?.original)}>使用完整档案词</button>}
        </details>}
        <Field label="画面补充">
          <TextArea rows={2} aria-label="画面补充" value={current.detail || ''} placeholder={example} onChange={e=>change({detail:e.target.value})}/>
        </Field>
        <details className="kwa-omitted">
          <summary>取景 UC（负面词） · {current.ucOff || current.uc==='' ? '已停用' : current.uc==null ? '推荐' : '自定义'}</summary>
          <TextArea rows={3} aria-label="取景负面词" disabled={!!current.ucOff}
            value={current.uc ?? subject?.shotUc ?? ''} onChange={e=>change({uc:e.target.value})}/>
          <div className="kwa-line">
            <Button size="sm" variant="ghost" onClick={()=>change({ucOff:!current.ucOff})}>{current.ucOff?'启用取景 UC':'停用取景 UC'}</Button>
            <Button size="sm" variant="ghost" onClick={()=>change({uc:null,ucOff:false})}>恢复推荐 UC</Button>
          </div>
          <p>只调整这类配图的取景负面词，全局、画师、角色和服装的负面词仍生效。</p>
          {subject?.uc && <p>角色与服装 UC · {subject.uc}</p>}
        </details>
        </details>
        {problem && <p className="kwa-hint" role="status">{problem}</p>}
      </>}/>}
    {!template && frame==='avatar' && <PreviousExpressions api={api} slot={api.key(chatId,id,'expression')}/>}
    {notice && <p className="kwa-hint" role="status">{notice}</p>}
    <p className="kwa-hint">沿用生图连接与画师设置，生成可能计费。图片保存在本机，不写入正文。</p>
  </section>;
}
