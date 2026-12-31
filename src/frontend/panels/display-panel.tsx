/**
 * 显示面板（新前端；原「皮肤管理」，用户 2026-10-29 改名：**总管所有前端与显示的事情**）。
 * 皮肤部分：界面上的每一项都由皮肤包清单（skin.json）生成，面板本身不认识任何一套具体皮肤：
 *   · 皮肤列表：每套皮肤一张选择卡，缩略图按它自己的每档配色实时推导（和真正套上时同一套令牌引擎）
 *   · 配色：「跟随系统」+ 清单里的每一档（浅色 / 深色 / 额外配色的 name）
 *   · 特效：清单 effects，按 group 分组，每项一句说明
 *   · 参数：清单 params，按 group 分组；number → 滑杆（带单位），enum → 分段 / 下拉，color → 取色
 *   · 显示（对所有皮肤生效）：动效、密度、字号
 * 所有改动都交给 SkinManager（设置按皮肤分别保存、立即套用到所有渲染面），面板只是它的界面。
 * 消息部分（用户 2026-10-29 定：放这里）：角色名样式、行动选项默认展开 / 收起、点选项时填入还是发送。
 *   这些设置的存放处各不相同（酒馆全局变量 / localStorage），面板不直接碰，由调用方传读写适配器（DisplayPrefs）；没传的项显示「脚本未运行」。
 * 电脑：左边皮肤列表、右边外观 / 消息 / 特效；手机（≤1000px）：皮肤 / 外观 / 消息 / 特效与参数四个页签，左右滑动切换。
 */
import * as React from 'react';
import { Maximize2 } from 'lucide-react';
import { createPortal } from 'react-dom';
import { composeSkin, DEFAULT_SETTINGS } from '../skin-engine/compose';
import type { SkinManager, StoredSettings } from '../skin-engine/manager';
import type { ParamDef, SkinManifest } from '../skin-engine/package';
import type { OptionMode } from '../message/view';
import {
  Badge, Button, Card, ChoiceCard, Dialog, IconButton, DS_CSS, LevelProvider, ornament, usePanelLayout, useMedia, usePersistedTab, ChoiceGrid, InfoPopover, Panel, Segmented, Select, SettingGroups, SettingRow, SettingSection, useGroupedSettings, Slider, Switch, Tabs, TextField, Toast
} from '../ds';

/** 非皮肤的显示设置：每项一对读写函数，set 返回 false 表示写不进去（面板提示、不改显示） */
export interface DisplayPrefs {
  /** 角色名样式（35 号脚本的 KamiNameWrap：酒馆全局变量 kami_name_wrap） */
  nameWrap?: { modes: Array<{ id: string; label: string; demo: string }>; get: () => string; set: (id: string) => boolean };
  /** 行动选项默认收起（localStorage kami.options.folded，'1' = 收起；消息前端同一个键） */
  optionsFolded?: { get: () => boolean; set: (v: boolean) => boolean };
  /** 点行动选项时：填入 / 发送 / 组合（localStorage kami-option-mode；消息里的切换按钮改的是同一个） */
  optionMode?: { get: () => OptionMode; set: (v: OptionMode) => boolean };
  /** 发送模式下二次确认防误触（localStorage kami.options.confirmSend，'1' = 开启） */
  optionsConfirmSend?: { get: () => boolean; set: (v: boolean) => boolean };
  /** 消息前端用皮肤的字体颜色（默认开，覆盖酒馆的字体颜色设置；关 = 跟酒馆的，底色让出来。localStorage kami.msg.skincolors） */
  skinColors?: { get: () => boolean; set: (v: boolean) => boolean };
  /** 消息前端总开关（「🧪 消息前端」脚本：localStorage kami.msgfe；关掉后回到酒馆原样与旧前端） */
  chatFrontend?: { get: () => boolean; set: (v: boolean) => boolean };
  /** 消息前端分块开关（用户 2026-11-12）：正文 / 思维链 / 搜索资料 / 行动选项各自交回酒馆。localStorage kami.msgfe.parts */
  chatParts?: { get: () => Partial<Record<ChatPartId, boolean>>; set: (id: ChatPartId, v: boolean) => boolean };
  /** 全屏天气（localStorage kami.weatherfx = '0' 关，缺省开；kami.weatherfx.level = light | medium | strong，缺省 light 轻档） */
  weatherFx?: {
    get: () => { enabled: boolean; level: 'light' | 'medium' | 'strong' };
    setEnabled: (v: boolean) => boolean;
    setLevel: (v: 'light' | 'medium' | 'strong') => boolean;
  };
}

export type ChatPartId = 'body' | 'think' | 'search' | 'options';
/* 分块开关的文案：关掉后各自回到什么样 */
const CHAT_PARTS: Array<{ id: ChatPartId; label: string; off: string }> = [
  { id: 'body', label: '正文', off: '恢复酒馆排版，收起看板娘。' },
  { id: 'think', label: '思维链', off: '使用酒馆自带的思维链。' },
  { id: 'search', label: '搜索资料', off: '使用酒馆助手的旧版搜索资料。' },
  { id: 'options', label: '行动选项', off: '使用酒馆助手的旧版行动选项。' }
];

export interface DisplayPanelProps {
  manager: SkinManager;
  prefs?: DisplayPrefs;
  onClose: () => void;
  /** 窄屏判断（默认 ≤1000px，和预设设置面板一致） */
  compactQuery?: string;
  defaultSize?: { w: number; h: number };
}

const MOTION = [{ value: 'full', label: '完整' }, { value: 'calm', label: '平静' }, { value: 'off', label: '关闭' }];
const DENSITY = [{ value: 'compact', label: '紧凑' }, { value: 'cozy', label: '适中' }, { value: 'roomy', label: '宽松' }];

const schemeName = (m: SkinManifest, id: string): string => (id === 'light' ? '浅色' : id === 'dark' ? '深色' : m.schemes[id]?.name || id);
/** 配色排序：浅色、深色在前，额外配色按清单顺序 */
const schemeIds = (m: SkinManifest): string[] => ['light', 'dark', ...Object.keys(m.schemes).filter((s) => s !== 'light' && s !== 'dark')].filter((s) => m.schemes[s]);


function useManager(mgr: SkinManager): StoredSettings {
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => mgr.subscribe(() => force()), [mgr]);
  return mgr.settings;
}

/* ───────── 实时预览：用这套皮肤**真正的样式**渲染一小块真实界面 ─────────
 * 用户 2026-10-29：之前按令牌画的色条「没有把皮肤的样子展示出来」——看不到字体、纸纹、印章、圆角、阴影。
 * 现在每张皮肤卡里挂一个独立的 Shadow DOM：设计系统静态表（整个文档共用一份）+ 这套皮肤自己合成的样式表
 * （composeSkin，和真正套上时同一条路，含皮肤 CSS 与素材），里面用真组件摆标题、正文、按钮、开关和配色。
 * 预览只看不点：宿主 inert + aria-hidden + 不接收指针，点击落到外面的选择卡上。 */

const dsSheets = new WeakMap<Document, CSSStyleSheet | null>();
function dsSheetFor(doc: Document): CSSStyleSheet | null {
  if (dsSheets.has(doc)) { return dsSheets.get(doc)!; }
  let sheet: CSSStyleSheet | null = null;
  try { const W = doc.defaultView as (Window & typeof globalThis) | null; if (W && 'adoptedStyleSheets' in W.Document.prototype) { sheet = new W.CSSStyleSheet(); sheet.replaceSync(DS_CSS); } } catch (e) { sheet = null; }
  dsSheets.set(doc, sheet);
  return sheet;
}

function SkinPreview({ mgr, st, m, trial }: {
  mgr: SkinManager; st: StoredSettings; m: SkinManifest; trial?: string;
}): React.JSX.Element {
  const host = React.useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = React.useState(false);
  const expanded = trial !== undefined;
  const [mount, setMount] = React.useState<{ root: HTMLElement; setCss: (css: string) => void } | null>(null);
  // 管理器在原对象上更新配色。仅在可见预览的实际参数有变化时才重算样式。
  const global = React.useDeferredValue(st.global);
  const { scheme, effects, params } = st.perSkin[m.id] ?? {};
  const deferredParams = React.useDeferredValue(params);

  /* 进入视口附近才创建 Shadow DOM 并编译皮肤样式，避免打开面板一次性编译全部皮肤 */
  React.useEffect(() => {
    const h = host.current;
    if (!h) { return undefined; }
    const W = h.ownerDocument.defaultView as (Window & typeof globalThis) | null;
    if (!W || typeof W.IntersectionObserver !== 'function') { setVisible(true); return undefined; }
    const io = new W.IntersectionObserver((entries) => {
      setVisible(entries.some((e) => e.isIntersecting));
    }, { rootMargin: '160px' });
    io.observe(h);
    return () => io.disconnect();
  }, []);

  React.useLayoutEffect(() => {
    if (!visible) { return undefined; }
    const h = host.current!;
    const doc = h.ownerDocument;
    const sr = h.shadowRoot || h.attachShadow({ mode: 'open' });
    sr.textContent = '';
    const ds = dsSheetFor(doc);
    let setCss: (css: string) => void;
    if (ds) {
      const own = new (doc.defaultView as Window & typeof globalThis).CSSStyleSheet();
      sr.adoptedStyleSheets = [ds, own];
      setCss = (css) => own.replaceSync(css);
    } else {
      const a = doc.createElement('style'), b = doc.createElement('style');
      a.textContent = DS_CSS; sr.append(a, b);
      setCss = (css) => { b.textContent = css; };
    }
    const root = doc.createElement('div');
    root.setAttribute('data-k-surface', 'preview');
    root.setAttribute('data-k-level', 'bg');
    root.setAttribute('data-k-panorama', expanded ? 'expanded' : 'tile');
    sr.appendChild(root);
    setMount({ root, setCss });
    return () => { root.remove(); if (ds) sr.adoptedStyleSheets = []; setMount(null); };
  }, [visible, expanded]);

  const dark = useMedia('(prefers-color-scheme: dark)');
  React.useLayoutEffect(() => {
    if (!mount) { return; }
    const e = mgr.entry(m.id);
    try {
      const c = composeSkin(m, { ...DEFAULT_SETTINGS, ...global, scheme: trial ?? scheme ?? 'auto',
        ...(effects ? { effects } : {}), ...(deferredParams ? { params: deferredParams } : {}) },
        { systemDark: dark, ...(e?.css ? { skinCss: e.css } : {}), ...(e?.assetUrls ? { assetUrls: e.assetUrls } : {}) });
      mount.setCss(c.css);
      for (const [n, v] of Object.entries(c.attrs)) { mount.root.setAttribute(n, v); }
    } catch (err) { mount.setCss(''); }
  }, [mount, global, scheme, effects, deferredParams, dark, m, mgr, trial]);
  return (
    <span ref={host} aria-hidden="true" {...{ inert: '' }} data-k-preview="panorama"
      style={{ display: 'block', pointerEvents: 'none', overflow: 'hidden',
        ...(visible ? {} : { minHeight: 174, borderRadius: 6, background: 'var(--k-sunken)' }) }}>
      {mount ? createPortal(
        <LevelProvider level="bg">
          <PanoramaSample m={m} expanded={expanded} />
        </LevelProvider>, mount.root) : null}
    </span>
  );
}

/** 用实际皮肤的字体、配色和控件，标题和色样都画在同一个预览面上。 */
function PanoramaSample({ m, expanded }: { m: SkinManifest; expanded: boolean }): React.JSX.Element {
  return <>
    <span data-k-sample=""><span {...ornament('panel-art')} /></span>
    {!expanded && <strong data-k-sample-name="">{m.name}</strong>}
    <span data-k-sample-text="">「风停了。」她合上书页，抬眼看你。</span>
    {expanded && <span data-k-sample-text="">窗边的光落在纸面上。她把书推近了些，指尖停在那行小字旁。</span>}
    {!expanded && <span data-k-sample-controls="">
      <Button variant="primary" size="sm">确定</Button><Button size="sm">取消</Button>
      <Switch checked aria-label="示例开关" />
      <SchemeSwatches m={m} />
    </span>}
  </>;
}

function SchemeSwatches({ m }: { m: SkinManifest }): React.JSX.Element {
  return <span data-k-swatches="">
    {schemeIds(m).map((id) => <span key={id}>
      <i aria-hidden="true" style={{ backgroundColor: m.schemes[id]?.seeds.accent }} />{schemeName(m, id)}
    </span>)}
  </span>;
}

/** 试看的配色仅保存在弹窗内，离开时丢弃。 */
function PreviewDialog({ mgr, st, m, notify }: Ctx): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  const [scheme, setScheme] = React.useState('auto');
  const toggle = (next: boolean): void => {
    if (next) { setScheme(st.perSkin[m.id]?.scheme ?? 'auto'); }
    setOpen(next);
  };
  return <Dialog open={open} onOpenChange={toggle} clean dismissOnOutsideClick size="md" title={m.name}
    trigger={<IconButton label={'放大预览「' + m.name + '」'} size="sm"><Maximize2 width={16} height={16} /></IconButton>}
    footer={<Button variant="primary" onClick={() => {
      const undo = mgr.applyPreview(m.id, scheme);
      setOpen(false);
      if (undo) { notify('已应用「' + m.name + '」', undo); }
    }}>应用皮肤和配色</Button>}>
    <div data-k-expanded-preview="">
      <SkinPreview mgr={mgr} st={st} m={m} trial={scheme} />
      <Segmented label="试看配色" size="sm" value={scheme} onValueChange={setScheme}
        options={[{ value: 'auto', label: '跟随系统' }, ...schemeIds(m).map((id) => ({ value: id, label: schemeName(m, id) }))]} />
      {m.description ? <p>{m.description}</p> : null}
      {m.author ? <small>作者：{m.author} · v{m.version}</small> : null}
    </div>
  </Dialog>;
}

/* ───────── 小工具 ───────── */

const info = (label: string, body: React.ReactNode): React.ReactNode => <InfoPopover label={'关于「' + label + '」'}>{body}</InfoPopover>;

function groupBy<T extends { group?: string | undefined }>(list: T[], fallback: string): Array<[string, T[]]> {
  const out = new Map<string, T[]>();
  for (const x of list) { const g = x.group || fallback; if (!out.has(g)) { out.set(g, []); } out.get(g)!.push(x); }
  return Array.from(out);
}

const fmtNum = (p: Extract<ParamDef, { type: 'number' }>, v: number): string => {
  const d = (String(p.step ?? 1).split('.')[1] || '').length;
  return v.toFixed(d) + (p.unit ? ' ' + p.unit : '');
};

/** 滑杆：拖动时只更新显示，约一帧合并一次才交给管理器（重新合成皮肤），避免每个指针事件都重算令牌。
 *  用 setTimeout 而不是 requestAnimationFrame：面板代码跑在酒馆助手的隐藏 iframe 里，那里的 rAF 可能永远不触发 */
function ParamSlider({ p, value, onApply }: { p: Extract<ParamDef, { type: 'number' }>; value: number; onApply: (v: number) => void }): React.JSX.Element {
  const [v, setV] = React.useState(value);
  const timer = React.useRef(0);
  React.useEffect(() => { setV(value); }, [value]);
  React.useEffect(() => () => window.clearTimeout(timer.current), []);
  const change = (n: number): void => {
    setV(n);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onApply(n), 80);
  };
  return <Slider value={v} min={p.min} max={p.max} step={p.step ?? 1} onValueChange={change} onValueCommit={(n) => { window.clearTimeout(timer.current); onApply(n); }} format={(x) => fmtNum(p, x)} aria-label={p.name} />;
}

/* ───────── 各块 ───────── */

interface Ctx { mgr: SkinManager; st: StoredSettings; m: SkinManifest; notify: (msg: string, undo?: () => void) => void }

function SkinList({ mgr, st, notify }: Ctx): React.JSX.Element {
  const list = mgr.list();
  const [series, setSeries] = React.useState('');
  /* 按系列分组（构建按 src/skins-next/series.json 写入 manifest.series）；不属于任何系列的（默认皮肤）排最前 */
  const groups: Array<{ key: string; title: string; items: SkinManifest[] }> = [];
  for (const m of list) {
    const key = m.series ? m.series.id : '';
    let g = groups.find((x) => x.key === key);
    if (!g) { g = { key, title: m.series?.name || '皮肤', items: [] }; groups.push(g); }
    g.items.push(m);
  }
  const filters = groups.filter((g) => g.key).map((g) => ({ value: g.key, label: g.title }));
  const active = filters.some((f) => f.value === series) ? series : '';
  return (
    <>
    {filters.length > 0 && <div data-k-series-filter="" data-k-swipe="off">
      <Segmented label="皮肤系列" size="sm" value={active || '*'} onValueChange={(v) => setSeries(v === '*' ? '' : v)}
        options={[{ value: '*', label: '全部' }, ...filters]} />
    </div>}
    {groups.filter((g) => !active || g.key === active).map((g) => (
    <SettingSection key={g.key || '_'} title={g.key ? g.title + '系列' : g.title} badge={<Badge>{!g.key && groups.length > 1 ? '共 ' + list.length + ' 套' : g.items.length + ' 套'}</Badge>}>
      <ChoiceGrid min={260}>
        {g.items.map((m) => {
          return (
            <ChoiceCard key={m.id} selected={st.skin === m.id}
              title={m.name}
              onSelect={() => {
                if (st.skin === m.id) { return; }
                const prev = st.skin;
                const prevName = mgr.list().find((x) => x.id === prev)?.name || prev;
                mgr.select(m.id);
                notify('已换成「' + m.name + '」', () => { mgr.select(prev); notify('已换回「' + prevName + '」'); });
              }}
              info={<PreviewDialog mgr={mgr} st={st} m={m} notify={notify} />}>
              <SkinPreview mgr={mgr} st={st} m={m} />
            </ChoiceCard>
          );
        })}
      </ChoiceGrid>
    </SettingSection>
    ))}</>
  );
}

function Appearance({ mgr, st, m }: Ctx): React.JSX.Element {
  const scheme = st.perSkin[m.id]?.scheme || 'auto';
  const opts = [{ value: 'auto', label: '跟随系统' }, ...schemeIds(m).map((id) => ({ value: id, label: schemeName(m, id) }))];
  const [fs, setFs] = React.useState(st.global.fontScale);
  React.useEffect(() => { setFs(st.global.fontScale); }, [st.global.fontScale]);
  return (
    <>
      <SettingSection title="配色" aside={info('配色', <p>「跟随系统」在系统浅色时用浅色、深色时用深色；其他配色（例如阅读）要手动选。每套皮肤分别记住自己的选择。</p>)}>
        <Segmented label="配色" options={opts} value={scheme} onValueChange={(v) => mgr.setScheme(v)} />
      </SettingSection>
      <SettingSection title="显示" badge={<Badge>所有皮肤</Badge>}>
        <SettingRow label="动效" help="「平静」只保留淡入淡出与光，「关闭」不播任何动画（系统要求减少动态效果时也会自动关闭）"
          control={<Segmented label="动效" size="sm" options={MOTION} value={st.global.motion} onValueChange={(v) => mgr.setGlobal({ motion: v as 'full' })} />} />
        <SettingRow label="密度" help="控件高度与间距"
          control={<Segmented label="密度" size="sm" options={DENSITY} value={st.global.density} onValueChange={(v) => mgr.setGlobal({ density: v as 'cozy' })} />} />
        <SettingRow label="字号" help="面板与消息里的文字一起缩放"
          control={<span style={{ display: 'block', width: 240, maxWidth: '100%' }}><Slider value={fs} min={0.8} max={1.4} step={0.05} aria-label="字号"
            format={(v) => Math.round(v * 100) + '%'} onValueChange={setFs} onValueCommit={(v) => mgr.setGlobal({ fontScale: v })} /></span>} />
      </SettingSection>
    </>
  );
}

function ParamRow({ p, value, set }: { p: ParamDef; value: string | number; set: (v: string | number) => void }): React.JSX.Element {
  const control = p.type === 'number'
    ? <span style={{ display: 'block', width: 240, maxWidth: '100%' }}><ParamSlider p={p} value={Number(value)} onApply={set} /></span>
    : p.type === 'enum'
      ? (p.options.length <= 4
        ? <Segmented label={p.name} size="sm" options={p.options.map((o) => ({ value: o.value, label: o.name }))} value={String(value)} onValueChange={set} />
        : <Select aria-label={p.name} options={p.options.map((o) => ({ value: o.value, label: o.name }))} value={String(value)} onValueChange={set} />)
      : <span style={{ display: 'block', width: 120 }}><TextField type="color" aria-label={p.name} value={String(value)} onChange={(e) => set(e.target.value)} /></span>;
  return <SettingRow label={p.name} control={control} />;
}

function Effects({ mgr, st, m, notify }: Ctx): React.JSX.Element {
  const per = st.perSkin[m.id];
  const effects = m.effects || [];
  const params = m.params || [];
  const onSet = new Set(per?.effects ?? effects.filter((f) => f.default).map((f) => f.id));
  const pv = (p: ParamDef): string | number => (per?.params && p.id in per.params ? per.params[p.id]! : p.default);
  return (
    <>
      {groupBy<{ group?: string | undefined; kind: 'e' | 'p'; e?: typeof effects[number]; p?: ParamDef }>([
        ...effects.map((e) => ({ group: e.group, kind: 'e' as const, e })),
        ...params.map((p) => ({ group: p.group, kind: 'p' as const, p }))
      ], '其他').map(([g, list]) => (
        <SettingSection key={g} title={g}>
          {list.map((x) => x.e ? (
            <SettingRow key={'e-' + x.e.id} label={x.e.name} help={x.e.description}
              control={<Switch checked={onSet.has(x.e.id)} onCheckedChange={(v) => mgr.setEffect(x.e!.id, v)} aria-label={x.e.name} />} />
          ) : x.p ? <ParamRow key={'p-' + x.p.id} p={x.p} value={pv(x.p)} set={(v) => mgr.setParam(x.p!.id, v)} /> : null)}
        </SettingSection>
      ))}
      {!effects.length && !params.length ? <p style={{ color: 'var(--k-on-muted)' }}>这套皮肤没有可调的特效或参数。</p> : null}
      <Card title={'关于「' + m.name + '」'} meta={'v' + m.version}>
        <div style={{ display: 'grid', gap: 'var(--k-space-2)' }}>
          {m.description ? <p>{m.description}</p> : null}
          {m.author ? <p style={{ color: 'var(--k-on-muted)' }}>作者：{m.author}</p> : null}
          {m.credits ? <p style={{ color: 'var(--k-on-muted)' }}>{m.credits}</p> : null}
          <div>
            <Button variant="ghost" size="sm" disabled={!per} onClick={() => {
              const before = per ? JSON.parse(JSON.stringify(per)) as typeof per : undefined;
              mgr.resetSkin();
              notify('「' + m.name + '」已恢复默认', () => mgr.restoreSkin(m.id, before));
            }}>恢复这套皮肤的默认设置</Button>
          </div>
        </div>
      </Card>
    </>
  );
}

/* ───────── 消息（非皮肤的显示设置） ───────── */

const NAME_WRAP_NOTE = '更改角色名外面的包裹符号，切换后立刻对新生成的回复生效。';   /* 与引导同一句（design/copy/guide-copy.json nameWrapBody） */

function MessagePrefs({ prefs, notify }: { prefs: DisplayPrefs; notify: Ctx['notify'] }): React.JSX.Element {
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  const off = <span style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-sm)' }}>脚本未运行</span>;
  const write = (ok: boolean): void => { if (!ok) { notify('写不进去，设置没变。'); } force(); };
  const nw = prefs.nameWrap, of = prefs.optionsFolded, om = prefs.optionMode, oc = prefs.optionsConfirmSend, fe = prefs.chatFrontend, sc = prefs.skinColors, cp = prefs.chatParts, wf = prefs.weatherFx;
  const feOn = fe ? fe.get() : false;
  const wfS = wf ? wf.get() : { enabled: false, level: 'light' as 'light' | 'medium' | 'strong' };
  const parts = cp ? cp.get() : {};
  const cur = nw ? nw.modes.find((m) => m.id === nw.get()) : undefined;
  const grouped = useGroupedSettings();
  const rendering = (
    <>
      <SettingRow label="消息前端" help={[
        '开启后用皮肤排版回复，关闭后交给酒馆和原有插件显示。Markdown、公式和其他插件的按钮仍可用。',
        ...(cp ? CHAT_PARTS.map((x) => '关闭' + x.label + '后，' + x.off) : [])
      ].join('\n')}
        control={fe ? <Switch checked={feOn} aria-label="消息前端" onCheckedChange={(v) => write(fe.set(v))} /> : off} />
      {cp && (feOn || !grouped) ? (
        /* 只收起子项，不改子项的保存值。 */
        <div data-msg-parts="" role="group" aria-label="消息前端分块开关" style={{ paddingInlineStart: 'var(--k-space-4)', borderInlineStart: '2px solid var(--k-divider)', opacity: feOn ? 1 : 0.6 }}>
          {CHAT_PARTS.map((x) => (
            <SettingRow key={x.id} label={x.label} description={feOn && parts[x.id] === false ? x.off : undefined}
              control={<Switch checked={feOn && parts[x.id] !== false} disabled={!feOn} aria-label={'消息前端 · ' + x.label} onCheckedChange={(v) => write(cp.set(x.id, v))} />} />
          ))}
        </div>
      ) : null}
    </>
  );
  const appearance = (
    <>
      <SettingRow label="皮肤字体颜色" help="开：消息用皮肤自己的字体颜色与底色（覆盖酒馆的字体颜色设置）。关：跟酒馆的字体颜色设置，皮肤的底色也让出来。"
        control={sc ? <Switch checked={sc.get()} aria-label="皮肤字体颜色" onCheckedChange={(v) => write(sc.set(v))} /> : off} />
      <SettingRow label="全屏天气" help="按当前场景时计的天气在全屏飘雨、落雪、起雾或飞光尘（跟随最新一条有效时计）。默认开启轻档；动效档为「完整」且系统未要求减少动态时才播放。"
        control={wf ? <Switch checked={wfS.enabled} aria-label="全屏天气" onCheckedChange={(v) => write(wf.setEnabled(v))} /> : off} />
      <SettingRow label="天气强度" description={wfS.enabled ? undefined : '全屏天气已关闭，强度暂不生效'} help="轻档是默认，最克制；中档粒子更密、速度更快；强档最满。手机端粒子数与速度会自动减少。"
        control={wf ? <Segmented label="天气强度" size="sm" options={[{ value: 'light', label: '轻' }, { value: 'medium', label: '中' }, { value: 'strong', label: '强' }]} value={wfS.level} disabled={!wfS.enabled} onValueChange={(v) => write(wf.setLevel(v as 'light' | 'medium' | 'strong'))} /> : off} />
      <SettingRow label="角色名样式" description={cur ? '现在：' + cur.demo : undefined} help={NAME_WRAP_NOTE}
        control={nw ? <Segmented label="角色名样式" size="sm" options={nw.modes.map((m) => ({ value: m.id, label: m.label }))} value={nw.get()} onValueChange={(v) => write(nw.set(v))} /> : off} />
    </>
  );
  const actions = (
    <>
      <SettingRow label="行动选项默认" help="行动选项在消息里的默认状态。选项头部随时可以单独展开或收起。"
        control={of ? <Segmented label="行动选项默认" size="sm" options={[{ value: 'open', label: '展开' }, { value: 'folded', label: '收起' }]} value={of.get() ? 'folded' : 'open'} onValueChange={(v) => write(of.set(v === 'folded'))} /> : off} />
      <SettingRow label="点选项时" description={om?.get() === 'send' && oc?.get() === false ? '点按后立即发送' : undefined} help="填入：接在输入框后面；发送：直接发出；组合：多选按序拼接并可附言一句再发。消息里的切换按钮改的是同一个设置。"
        control={om ? <Segmented label="点选项时" size="sm" options={[{ value: 'fill', label: '填入' }, { value: 'send', label: '发送' }, { value: 'pick', label: '组合' }]} value={om.get()} onValueChange={(v) => write(om.set(v as OptionMode))} /> : off} />
      <SettingRow label="发送前二次确认" help="发送模式下先轻点确认，再点一次才发出去，防止手机滑动误触；组合模式天然不会误发。"
        control={oc ? <Switch checked={oc.get()} aria-label="发送前二次确认" onCheckedChange={(v) => write(oc.set(v))} /> : off} />
    </>
  );
  const scope = <Badge>所有皮肤</Badge>;
  if (!grouped) {
    return <SettingSection title="消息" badge={scope}>{rendering}{appearance}{actions}</SettingSection>;
  }
  return (
    <SettingGroups layout="message">
      <SettingSection title="消息渲染" icon="dialogue" badge={scope}>{rendering}</SettingSection>
      <SettingSection title="外观表现" icon="palette">{appearance}</SettingSection>
      <SettingSection title="行动选项" icon="list">{actions}</SettingSection>
    </SettingGroups>
  );
}

/** 标题栏的快速切换（用户 2026-10-29 要求）：不用翻列表，下拉直接换；同样可撤销 */
function QuickPick({ mgr, st, notify }: { mgr: SkinManager; st: StoredSettings; notify: Ctx['notify'] }): React.JSX.Element {
  return (
    <span style={{ display: 'block', maxWidth: '45vw' }}>
      <Select aria-label="快速切换皮肤" size="sm" value={st.skin} options={mgr.list().map((x) => ({ value: x.id, label: x.name }))}
        onValueChange={(id) => {
          if (id === st.skin) { return; }
          const prev = st.skin, prevName = mgr.list().find((x) => x.id === prev)?.name || prev, name = mgr.list().find((x) => x.id === id)?.name || id;
          mgr.select(id);
          notify('已换成「' + name + '」', () => { mgr.select(prev); notify('已换回「' + prevName + '」'); });
        }} />
    </span>
  );
}

export function DisplayPanel({ manager: mgr, prefs = {}, onClose, compactQuery = '(max-width: 1000px)', defaultSize = { w: 960, h: 760 } }: DisplayPanelProps): React.JSX.Element {
  const st = useManager(mgr);
  const [compact, setNarrow] = usePanelLayout(compactQuery, defaultSize.w);
  const m = mgr.current.manifest;
  const [toast, setToast] = React.useState<{ msg: string; undo?: () => void; n: number } | null>(null);
  const timer = React.useRef(0);
  React.useEffect(() => () => window.clearTimeout(timer.current), []);
  const notify = React.useCallback((msg: string, undo?: () => void): void => {
    setToast((t) => ({ msg, ...(undo ? { undo } : {}), n: (t?.n || 0) + 1 }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 5000);
  }, []);
  const ctx: Ctx = { mgr, st, m, notify };
  const [tab, setTab] = usePersistedTab('display', 'skins', ['skins', 'look', 'msg', 'fx']);
  const cols = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--k-gap-section)', alignContent: 'start' } as const;
  return (
    <Panel onNarrowChange={setNarrow} title="显示" actions={<QuickPick mgr={mgr} st={st} notify={notify} />} onClose={onClose} defaultSize={defaultSize}>
      <Tabs label="显示设置" sidebar={compact ? undefined : 'tabs'} swipe={compact} sticky value={tab} onValueChange={setTab} items={[
        { value: 'skins', label: '皮肤', content: <div style={cols}><SkinList {...ctx} /></div> },
        { value: 'look', label: '外观', content: <div style={cols}><Appearance {...ctx} /></div> },
        { value: 'msg', label: '消息', content: <div style={cols}><MessagePrefs prefs={prefs} notify={notify} /></div> },
        { value: 'fx', label: '特效与参数', content: <div style={cols}><Effects {...ctx} /></div> }
      ]} />
      {toast ? <Toast key={toast.n} message={toast.msg} {...(toast.undo ? { action: '撤销', onAction: () => { const u = toast.undo!; setToast(null); u(); } } : {})} onClose={() => setToast(null)} /> : null}
    </Panel>
  );
}

/** 只有皮肤列表（引导的「选皮肤」一步用）：同一套卡片与缩略图，改动同样交给管理器、立即套用 */
export function SkinChoices({ manager, notify = () => undefined }: { manager: SkinManager; notify?: (msg: string, undo?: () => void) => void }): React.JSX.Element {
  const st = useManager(manager);
  return <SkinList mgr={manager} st={st} m={manager.current.manifest} notify={notify} />;
}
