import { WorldView } from '../panels/world-settings';
import type { WorldApi } from '../panels/world-types';
/**
 * 最新 AI 楼层「暗线时钟（narrative.threads）」轻量折叠条与管理弹窗：
 * - 平时折叠为单行细条（与思维链 / 搜索资料同一视觉体系），默认开启「暗线防剧透」遮罩；
 * - 展开后可直观拨动时钟格（-1 / +1）、逐条偷看或再次遮罩、编辑 / 结案 / 删除 / 新建暗线；
 * - 弹窗渲染至顶层浮层 <kami-layer>（dialogPortal），避免被装饰层或输入框遮挡。
 */
import * as React from 'react';
import { k, part, PortalProvider } from '../ds/index';
import { IconChevronDown } from '../ds/icons';
import { Badge, Button, Dialog, Field, IconButton, Segmented, TextArea, TextField, ICONS } from '../ds';

export interface WorldThreadItem {
  id: string;
  title: string;
  actor: string;
  status: 'active' | 'dormant' | 'resolved';
  progress: number;
  maxSteps: number;
  stage: string;
  trigger: string;
  visibility: 'known' | 'hidden';
}

export interface WorldThreadsStatus {
  phase: string;
  ready: boolean;
  dirty?: boolean;
  error: string;
}

export interface WorldThreadsApi {
  enabled(): boolean;
  solveStatus(): WorldThreadsStatus;
  list(): WorldThreadItem[];
  upsert(id: string, data: Partial<Omit<WorldThreadItem, 'id'>>): Promise<unknown>;
  step(id: string, delta: number): Promise<unknown>;
  remove(id: string): Promise<unknown>;
  subscribe(fn: () => void): () => void;
}

const HIDE_KEY = 'kami.threads.hideHidden';

function readHidePref(): boolean {
  try { return window.localStorage.getItem(HIDE_KEY) !== '0'; } catch (e) { return true; }
}
function saveHidePref(v: boolean): void {
  try { window.localStorage.setItem(HIDE_KEY, v ? '1' : '0'); } catch (e) { }
}
function makeThreadId(): string {
  return 'th_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5);
}

interface DraftThread {
  id: string;
  title: string;
  actor: string;
  status: 'active' | 'dormant' | 'resolved';
  progress: string;
  maxSteps: string;
  stage: string;
  trigger: string;
  visibility: 'known' | 'hidden';
}

function ClockPips({ progress, maxSteps }: { progress: number; maxSteps: number }): React.JSX.Element {
  const cap = Math.max(2, Math.min(8, Math.round(maxSteps || 4)));
  const cur = Math.max(0, Math.min(cap, Math.round(progress || 0)));
  const full = cur >= cap;
  return (
    <span {...part('clock')} data-full={full ? '' : undefined} aria-label={'进度 ' + cur + ' / ' + cap}>
      <span {...part('pips')} aria-hidden="true">
        {Array.from({ length: cap }, (_, i) => (
          <span key={i} {...part('pip')} data-filled={i < cur ? '' : undefined} />
        ))}
      </span>
      <span {...part('ratio')}>{cur}/{cap}</span>
    </span>
  );
}

function LegacyThreads({ api, busy = false, dialogPortal = null }: {
  api: WorldThreadsApi;
  busy?: boolean;
  dialogPortal?: HTMLElement | null;
}): React.JSX.Element {
  const [tick, setTick] = React.useState(0);
  const [open, setOpen] = React.useState(false);
  const [showInactive, setShowInactive] = React.useState(false);
  const [hideHidden, setHideHidden] = React.useState<boolean>(() => readHidePref());
  const [peeked, setPeeked] = React.useState<Record<string, boolean>>({});
  const [errMsg, setErrMsg] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [editing, setEditing] = React.useState<DraftThread | null>(null);
  const foldId = React.useId();

  React.useEffect(() => api.subscribe(() => setTick((n) => n + 1)), [api]);

  const items = React.useMemo(() => api.list(), [api, tick]);
  const sv = React.useMemo(() => api.solveStatus(), [api, tick]);
  const active = items.filter((x) => x.status === 'active');
  const inactive = items.filter((x) => x.status !== 'active');
  const hiddenCount = active.filter((x) => x.visibility === 'hidden').length;
  const fullCount = active.filter((x) => x.progress >= x.maxSteps).length;

  const Hourglass = ICONS['hourglass'];
  const Eye = ICONS['eye'];
  const EyeOff = ICONS['eye-off'];
  const Plus = ICONS['plus'];
  const Pen = ICONS['pen'];
  const Trash = ICONS['trash'];
  const Check = ICONS['check-mark'];
  const Refresh = ICONS['refresh'];

  const runAction = (fn: () => Promise<unknown>): void => {
    setErrMsg('');
    void fn().catch((err: unknown) => {
      const msg = err && (err as Error).message ? (err as Error).message : String(err);
      setErrMsg(msg);
    });
  };

  const toggleHideAll = (ev: React.MouseEvent): void => {
    ev.stopPropagation();
    const next = !hideHidden;
    setHideHidden(next);
    saveHidePref(next);
    if (next) { setPeeked({}); }
  };

  const openNew = (ev?: React.MouseEvent): void => {
    if (ev) { ev.stopPropagation(); }
    setErrMsg('');
    setEditing({
      id: '', title: '', actor: '', status: 'active',
      progress: '0', maxSteps: '4', stage: '', trigger: '', visibility: 'hidden'
    });
  };

  const openEdit = (t: WorldThreadItem): void => {
    setErrMsg('');
    setEditing({
      id: t.id, title: t.title, actor: t.actor, status: t.status,
      progress: String(t.progress), maxSteps: String(t.maxSteps),
      stage: t.stage, trigger: t.trigger, visibility: t.visibility
    });
  };

  const handleSave = (): void => {
    if (!editing || saving) { return; }
    const title = editing.title.trim();
    if (!title) { setErrMsg('请填写暗线标题'); return; }
    const maxN = Number(editing.maxSteps);
    const maxSteps = Number.isFinite(maxN) ? Math.max(2, Math.min(8, Math.round(maxN))) : 4;
    const progN = Number(editing.progress);
    const progress = Number.isFinite(progN) ? Math.max(0, Math.min(maxSteps, Math.round(progN))) : 0;
    const id = editing.id || makeThreadId();
    setSaving(true);
    setErrMsg('');
    void api.upsert(id, {
      title,
      actor: editing.actor.trim(),
      status: editing.status,
      progress,
      maxSteps,
      stage: editing.stage.trim(),
      trigger: editing.trigger.trim(),
      visibility: editing.visibility
    }).then(() => {
      setEditing(null);
      if (!open) { setOpen(true); }
    }).catch((err: unknown) => {
      setErrMsg(err && (err as Error).message ? (err as Error).message : String(err));
    }).finally(() => setSaving(false));
  };

  const summaryText = active.length ? (active.length + ' 条进行中') : '暂无暗线';

  const dialogNode = editing ? (
    <PortalProvider container={dialogPortal}>
      <Dialog clean open onOpenChange={(o) => { if (!o) { setEditing(null); } }}
        title={editing.id ? '编辑暗线' : '新建暗线'} size="md"
        footer={<>
          <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>取消</Button>
          <Button size="sm" variant="primary" busy={saving} disabled={saving || !sv.ready} onClick={handleSave}>保存</Button>
        </>}>
        <div style={{ display: 'grid', gap: 10 }}>
          {errMsg ? <p {...part('error')}>{errMsg}</p> : null}
          <Field label="标题">
            <TextField size="sm" value={editing.title} placeholder="如 旧校舍失窃案追查"
              onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
          </Field>
          <Field label="主导方">
            <TextField size="sm" value={editing.actor} placeholder="如 学生会风纪部 / 某 NPC"
              onChange={(e) => setEditing({ ...editing, actor: e.target.value })} />
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
            <Field label="明暗">
              <Segmented size="sm" label="明暗属性" value={editing.visibility}
                options={[{ value: 'hidden', label: '暗线' }, { value: 'known', label: '明线' }]}
                onValueChange={(v) => setEditing({ ...editing, visibility: v === 'known' ? 'known' : 'hidden' })} />
            </Field>
            <Field label="状态">
              <Segmented size="sm" label="暗线状态" value={editing.status}
                options={[{ value: 'active', label: '进行中' }, { value: 'dormant', label: '休眠' }, { value: 'resolved', label: '结案' }]}
                onValueChange={(v) => setEditing({ ...editing, status: (v === 'dormant' || v === 'resolved') ? v : 'active' })} />
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Field label="当前进度">
              <TextField size="sm" type="number" inputMode="numeric" value={editing.progress}
                onChange={(e) => setEditing({ ...editing, progress: e.target.value })} />
            </Field>
            <Field label="满格格数（2-8）">
              <TextField size="sm" type="number" inputMode="numeric" value={editing.maxSteps}
                onChange={(e) => setEditing({ ...editing, maxSteps: e.target.value })} />
            </Field>
          </div>
          <Field label="当前阶段">
            <TextField size="sm" value={editing.stage} placeholder="如 逼近：已锁定当晚名单"
              onChange={(e) => setEditing({ ...editing, stage: e.target.value })} />
          </Field>
          <Field label="满格触发">
            <TextArea rows={2} value={editing.trigger} placeholder="时钟满格后会自然发生什么"
              onChange={(e) => setEditing({ ...editing, trigger: e.target.value })} />
          </Field>
        </div>
      </Dialog>
    </PortalProvider>
  ) : null;

  return (
    <section {...k('msg-threads')} data-state={open ? 'open' : 'closed'} data-kami-nocopy="">
      <div {...part('head')}>
        <button type="button" {...part('toggle')} aria-expanded={open} aria-controls={foldId} onClick={() => setOpen(!open)}>
          <span {...part('icon')} aria-hidden="true">
            {Hourglass ? <Hourglass width="100%" height="100%" strokeWidth={1.75} /> : null}
          </span>
          <span {...part('title')}>暗线时钟</span>
          <span {...part('count')}>{summaryText}</span>
          {fullCount > 0 ? <Badge tone="warning">待爆发 {fullCount}</Badge> : null}
          <span {...part('chevron')} aria-hidden="true"><IconChevronDown width={16} height={16} /></span>
        </button>
        <span {...part('tools')}>
          {hiddenCount > 0 || open ? (
            <IconButton size="sm" variant="ghost" label={hideHidden ? '显示暗线详情' : '隐藏暗线防剧透'} onClick={toggleHideAll}>
              {hideHidden
                ? (EyeOff ? <EyeOff width={14} height={14} /> : null)
                : (Eye ? <Eye width={14} height={14} /> : null)}
            </IconButton>
          ) : null}
          <IconButton size="sm" variant="ghost" label="新建暗线" disabled={!sv.ready || busy} onClick={openNew}>
            {Plus ? <Plus width={14} height={14} /> : '+'}
          </IconButton>
        </span>
      </div>

      <div {...part('fold')} data-state={open ? 'open' : 'closed'} {...(open ? {} : { inert: '' as unknown as boolean, 'aria-hidden': true })}>
        <div {...part('body')} id={foldId}>
          {!sv.ready ? (
            <p {...part('note')}>{sv.error || '当前聊天 SOLVE 变量尚未就绪，暂无法编辑暗线。'}</p>
          ) : null}
          {errMsg && !editing ? <p {...part('error')}>{errMsg}</p> : null}

          {active.length ? (
            <ul {...part('list')}>
              {active.map((t, idx) => {
                const isHidden = t.visibility === 'hidden';
                const masked = isHidden && hideHidden && !peeked[t.id];
                const isFull = t.progress >= t.maxSteps;
                return (
                  <li key={t.id} {...part('item')} data-masked={masked ? '' : undefined} data-full={isFull ? '' : undefined}>
                    <div {...part('item-top')}>
                      <span {...part('item-title')}>{masked ? ('暗流 #' + (idx + 1)) : t.title}</span>
                      <Badge tone={isHidden ? 'neutral' : 'info'}>{isHidden ? '暗线' : '明线'}</Badge>
                      {!masked && isFull ? <Badge tone="warning">已满格</Badge> : null}
                      {!masked && t.actor ? <span {...part('actor')}>主导：{t.actor}</span> : null}
                    </div>
                    <div {...part('item-row')}>
                      <ClockPips progress={t.progress} maxSteps={t.maxSteps} />
                      <span {...part('item-actions')}>
                        {masked ? (
                          <IconButton size="sm" variant="ghost" label="偷看此条" onClick={() => setPeeked((p) => ({ ...p, [t.id]: true }))}>
                            {Eye ? <Eye width={13} height={13} /> : null}
                          </IconButton>
                        ) : (isHidden && hideHidden ? (
                          <IconButton size="sm" variant="ghost" label="重新遮罩" onClick={() => setPeeked((p) => { const n = { ...p }; delete n[t.id]; return n; })}>
                            {EyeOff ? <EyeOff width={13} height={13} /> : null}
                          </IconButton>
                        ) : null)}
                        <button type="button" {...part('step-btn')} aria-label="回退一格" disabled={!sv.ready || busy || t.progress <= 0}
                          onClick={() => runAction(() => api.step(t.id, -1))}>-1</button>
                        <button type="button" {...part('step-btn')} aria-label="推进一格" disabled={!sv.ready || busy || t.progress >= t.maxSteps}
                          onClick={() => runAction(() => api.step(t.id, 1))}>+1</button>
                        {!masked ? (
                          <>
                            <IconButton size="sm" variant="ghost" label="编辑" disabled={!sv.ready || busy} onClick={() => openEdit(t)}>
                              {Pen ? <Pen width={13} height={13} /> : null}
                            </IconButton>
                            <IconButton size="sm" variant="ghost" label="结案" disabled={!sv.ready || busy}
                              onClick={() => runAction(() => api.upsert(t.id, { status: 'resolved' }))}>
                              {Check ? <Check width={13} height={13} /> : null}
                            </IconButton>
                          </>
                        ) : null}
                        <IconButton size="sm" variant="ghost" label="删除" disabled={!sv.ready || busy}
                          onClick={() => runAction(() => api.remove(t.id))}>
                          {Trash ? <Trash width={13} height={13} /> : null}
                        </IconButton>
                      </span>
                    </div>
                    {!masked && (t.stage || t.trigger) ? (
                      <div {...part('item-meta')}>
                        {t.stage ? <p>现状：{t.stage}</p> : null}
                        {t.trigger ? <p>满格：{t.trigger}</p> : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p {...part('note')}>暂无在途暗线——剧情推演时会自动登记，或点右上角「+」手动埋线。</p>
          )}

          {inactive.length > 0 ? (
            <div {...part('inactive')}>
              <button type="button" {...part('inactive-toggle')} aria-expanded={showInactive} onClick={() => setShowInactive(!showInactive)}>
                <span>休眠 / 已结案（{inactive.length}）</span>
                <IconChevronDown width={14} height={14} />
              </button>
              {showInactive ? (
                <ul {...part('list')}>
                  {inactive.map((t) => (
                    <li key={t.id} {...part('item')} data-inactive="">
                      <div {...part('item-top')}>
                        <span {...part('item-title')}>{t.title}</span>
                        <Badge tone="neutral">{t.status === 'dormant' ? '休眠' : '已结案'}</Badge>
                        <ClockPips progress={t.progress} maxSteps={t.maxSteps} />
                        <span {...part('item-actions')}>
                          <IconButton size="sm" variant="ghost" label="重开" disabled={!sv.ready || busy}
                            onClick={() => runAction(() => api.upsert(t.id, { status: 'active' }))}>
                            {Refresh ? <Refresh width={13} height={13} /> : null}
                          </IconButton>
                          <IconButton size="sm" variant="ghost" label="编辑" disabled={!sv.ready || busy} onClick={() => openEdit(t)}>
                            {Pen ? <Pen width={13} height={13} /> : null}
                          </IconButton>
                          <IconButton size="sm" variant="ghost" label="删除" disabled={!sv.ready || busy}
                            onClick={() => runAction(() => api.remove(t.id))}>
                            {Trash ? <Trash width={13} height={13} /> : null}
                          </IconButton>
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {dialogNode}
    </section>
  );
}

/** 历史楼层只读本条候选。当前环境、角色入口只挂在最新楼层。 */
export function MsgThreads({api,floor=0,latest=true,busy,dialogPortal}:{
  api:WorldThreadsApi;floor?:number;latest?:boolean;busy?:boolean;dialogPortal?:HTMLElement|null
}):React.JSX.Element|null {
  if (!('snapshot' in api)) return <LegacyThreads api={api} busy={!!busy} dialogPortal={dialogPortal??null}/>;
  return <WorldFold api={api as WorldApi} floor={floor} latest={latest} busy={!!busy} portal={dialogPortal??null}/>;
}

function WorldFold({api,floor,latest,busy,portal}:{api:WorldApi;floor:number;latest:boolean;busy:boolean;portal:HTMLElement|null}) {
  const [,refresh]=React.useReducer((n:number)=>n+1,0);
  React.useEffect(()=>api.subscribe(refresh),[api]);
  const [expanded, setExpanded]=React.useState<boolean>();
  const data=api.messageInfo(floor,latest,expanded == null ? undefined : !expanded);
  const {mode,display,world,archive}=data;
  const open=expanded ?? (display==='open');
  const [peek,setPeek]=React.useState<Set<string>>(new Set());
  const [target,setTarget]=React.useState<{id?:string;page?:string}|null>(null);
  React.useEffect(()=>{setExpanded(display==='open');setPeek(new Set());setTarget(null);},[display,mode,data.chatId,floor]);
  const visit=api.openWorld || setTarget;
  const foldId=React.useId();
  const stories=busy || !world || !archive || mode==='hero' ? [] : data.stories;
  const events=data.events.filter(t=>mode!=='hero'||t.visibility==='known');
  const canOpen=latest && (world || archive);
  if(display==='hidden' || (!stories.length && !canOpen)) return null;
  const label=latest && world?'世界推演':latest && archive?'世界档案':'场外故事';
  const count=[events.length?events.length+' 件事件':'',stories.length?stories.length+' 则场外':''].filter(Boolean).join(' · ');
  const names=open ? new Map(data.characters.map(c=>[c.id,c])) : null;
  const person=(id:string)=>names?.get(id);
  const present=open && archive && latest ? data.characters.filter(c=>c.tier==='玩家角色'||(mode!=='hero'&&c.present)) : [];
  const toggle=(key:string)=>setPeek(prev=>{
    const next=new Set(prev);
    if(next.has(key))next.delete(key);else next.add(key);
    return next;
  });
  const visible=(key:string)=>mode==='all'||peek.has(key);
  const revealButton=(key:string)=><button type="button" className="kwa-link" onClick={()=>toggle(key)}>{visible(key)?'遮住':'揭示'}</button>;
  const Icon=ICONS['hourglass'];
  return <section {...k('msg-threads')} className="kwa-fold" data-state={open?'open':'closed'} data-kami-nocopy="">
    <div {...part('head')}>
      <button type="button" {...part('toggle')} style={{flexWrap:'wrap'}} aria-expanded={open} aria-controls={foldId} onClick={()=>{setExpanded(!open);setPeek(new Set());}}>
        {Icon && <span {...part('icon')}><Icon width="100%" height="100%"/></span>}
        <span {...part('title')}>{label}</span>
        {count && <span {...part('count')} style={{flexShrink:1,whiteSpace:'normal'}}>{count}</span>}
        <span {...part('chevron')}><IconChevronDown width={16} height={16}/></span>
      </button>
      {canOpen && <button type="button" className="kwa-link" disabled={busy} onClick={()=>visit({})}>档案</button>}
    </div>
    <div {...part('fold')} data-state={open?'open':'closed'} aria-hidden={!open}>
      <div {...part('body')} id={foldId}>
        {open && <div className="kwa-flow">
          {events.map(t=>{
            const key=JSON.stringify(t), guarded=t.visibility==='hidden' && mode==='mask';
            const show=!guarded || visible(key);
            return <article key={t.id}>
              <div className="kwa-line">
                <strong>{show?t.title:'主角未知的事件'}</strong>
                {guarded && revealButton(key)}
                {show && mode!=='hero' && <small>{t.progress} / {t.maxSteps}</small>}
              </div>
              {show && mode!=='hero' && <p>{t.stage || t.actor}</p>}
            </article>;
          })}
          {stories.map((story,i)=>{
            const key=JSON.stringify([i,story]);
            return <article key={key}>
              <div className="kwa-line"><strong>场外故事{stories.length>1?' · '+(i+1):''}</strong>
                {mode==='mask' && revealButton(key)}
              </div>
              {!visible(key)?<p>人物、地点与经过已隐藏</p>:<>
                <div className="kwa-cast">{story.place}
                  {story.ids.map((id,j)=>archive && person(id)?
                    <button type="button" key={j} onClick={()=>visit({id})}>{person(id)?.name}</button>:
                    <span key={j}>{id}</span>)}
                </div>
                <p>{story.text}</p>
              </>}
            </article>;
          })}
          {present.length>0 && <div className="kwa-cast">
            {present.map(c=><button type="button" key={c.id} disabled={busy} onClick={()=>visit({id:c.id})}>
              <span aria-hidden="true">{Array.from(c.name)[0]}</span>{c.tier==='玩家角色'?'我的角色':c.name}
            </button>)}
          </div>}
          {latest && world && <button type="button" className="kwa-link" disabled={busy} onClick={()=>visit({page:'events'})}>环境事件 ›</button>}
          {!events.length && !stories.length && !present.length && <p>暂无可展示的动态。</p>}
        </div>}
      </div>
    </div>
    {target!==null && <PortalProvider container={portal}>
      <Dialog clean open title="世界档案" size="lg" onOpenChange={v=>{if(!v)setTarget(null);}}>
        <WorldView api={{...api,openImage:sub=>{setTarget(null);api.openImage?.(sub);},jump:floor=>{setTarget(null);api.jump(floor);}}} {...(target.id?{initialId:target.id}:{})} {...(target.page?{initialPage:target.page}:{})}/>
      </Dialog>
    </PortalProvider>}
  </section>;
}
