/**
 * 新运行库入口（前端契约第 1、7 节）。
 * 过渡期注册为 HOST.KamiRuntimeNext，与旧运行库（HOST.KamiRuntime）并存；新系统全部落地后改回 KamiRuntime。
 */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import * as DS from '../ds';
import { DS_CSS } from '../ds/styles';
import { StyleHub } from '../skin-engine/sheets';
import { composeSkin, DEFAULT_SETTINGS, type ComposeOptions, type ComposedSkin, type SkinSettings } from '../skin-engine/compose';
import { resolveScheme, auditScheme } from '../skin-engine/tokens';
import { validateManifest, type SkinManifest } from '../skin-engine/package';
import { createLayer, type Layer } from '../surfaces/layer';
import { MessageMounts, mountSurface, nthTag, type MessageMountOptions } from '../surfaces/messages';
import { ChatFrontend, type ChatFrontendOptions } from '../message/tavern';
import { upsertSceneStateInRaw } from '../message/scene-clock';
import { MsgResume } from '../message/msg-resume';
import { MsgPart } from '../message/view';
import { FALLBACK_SKIN } from './fallback-skin';
import { Fracture } from '../fx/fracture';
import { Motifs, MOTIF_IDS } from '../fx/motifs';
import { Ambient } from '../fx/ambient';
import { WeatherFx, publishSceneWeather } from '../fx/weather';
import { loadFonts, probeImage, type LoadState } from './remote';
import { SkinManager } from '../skin-engine/manager';
import { DisplayPanel, SkinChoices } from '../panels/display-panel';
import { PresetPanel } from '../panels/preset-panel';
import { GuidePanel } from '../panels/guide-panel';
import { WorldPanel } from '../panels/world-settings';
import { ToolboxPanel, ManualSearchDialog, UpdateAskDialog, UpdateProgressDialog, MergeReviewDialog } from '../panels/toolbox-panel';
import { MigrateDialog } from '../panels/migrate-dialog';
import { GuardPanel } from '../panels/guard-panel';

export const VERSION = '2.0.0-alpha.1';

export interface Runtime {
  version: string;
  React: typeof React; ReactDOM: typeof ReactDOM; ReactDOMClient: typeof ReactDOMClient;
  ds: typeof DS;
  /** 当前文档的样式表中心 */
  hub(doc?: Document): StyleHub;
  /** 宿主浮层（每个文档一个） */
  layer(doc?: Document): Layer;
  /** 应用皮肤：合成样式、写渲染面属性、广播 kami:skin-changed */
  /** 应用皮肤：合成样式、写渲染面属性、广播 kami:skin-changed。外链字体与外链图片在后台加载，不阻塞（6.6） */
  applySkin(m: SkinManifest, settings?: Partial<SkinSettings>, opts?: ComposeOptions): ComposedSkin;
  /** 当前皮肤外链资源的加载结果（测试与排障用） */
  remote(): Promise<{ fonts: Record<string, LoadState>; assets: Record<string, 'remote' | 'fallback'> }>;
  current(): ComposedSkin;
  messages(o: Omit<MessageMountOptions, 'hub' | 'doc' | 'attrs'> & { doc?: Document }): MessageMounts;
  /** 酒馆聊天前端：每条 AI 回复由我们渲染（正文 / 思维链 / 搜索资料 / 行动选项），见 message/tavern.tsx */
  chatFrontend(o: Omit<ChatFrontendOptions, 'hub' | 'doc' | 'attrs' | 'icons' | 'onRoot'> & { doc?: Document }): ChatFrontend;
  /** 独立消息表面挂载（供消息前端关闭时仍保持 Shadow DOM + 皮肤同步） */
  mountSurface(el: Element, render: () => React.ReactNode, opts?: { doc?: Document; colors?: () => 'skin' | 'tavern' }): { update(): void; stop(): void };
  /** 原地更新消息原文中的 <scene_state> JSON 块 */
  upsertSceneStateInRaw: typeof upsertSceneStateInRaw;
  /** 皮肤管理器（设置按皮肤分别保存，变化交给 applySkin）；由「🧪 显示」脚本实例化 */
  SkinManager: typeof SkinManager;
  /** 现成的面板（脚本用 React.createElement 挂到 layer() 上） */
  panels: { DisplayPanel: typeof DisplayPanel; SkinChoices: typeof SkinChoices; WorldPanel: typeof WorldPanel; ToolboxPanel: typeof ToolboxPanel; PresetPanel: typeof PresetPanel; GuidePanel: typeof GuidePanel; GuardPanel: typeof GuardPanel; ManualSearchDialog: typeof ManualSearchDialog; UpdateAskDialog: typeof UpdateAskDialog; UpdateProgressDialog: typeof UpdateProgressDialog; MergeReviewDialog: typeof MergeReviewDialog; MigrateDialog: typeof MigrateDialog; MsgResume: typeof MsgResume; MsgPart: typeof MsgPart };
  engine: { resolveScheme: typeof resolveScheme; auditScheme: typeof auditScheme; validateManifest: typeof validateManifest; composeSkin: typeof composeSkin; nthTag: typeof nthTag };
  dispose(): void;
}

export function createRuntime(host: Window & typeof globalThis): Runtime {
  const doc0 = host.document;
  const hubs = new Map<Document, StyleHub>();
  const layers = new Map<Document, Layer>();
  const mounts = new Set<{ refreshAttrs(): void; stop(): void }>();
  const systemDark = (): boolean => { try { return host.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { return true; } };
  let composed: ComposedSkin = composeSkin(FALLBACK_SKIN, DEFAULT_SETTINGS, { systemDark: systemDark() });
  let manifest: SkinManifest = FALLBACK_SKIN;
  /* 动效模块：皮肤声明了 modules，且（皮肤定义了同名特效时）特效开关打开 */
  const moduleOn = (id: string): boolean => {
    if (!(manifest.modules || []).includes(id)) { return false; }
    const hasToggle = (manifest.effects || []).some((f) => f.id === id);
    return !hasToggle || composed.attrs['data-k-effects']!.split(' ').includes(id);
  };
  const effects = new Set<() => void>();
  const motion = (): 'full' | 'calm' | 'off' => composed.attrs['data-k-motion'] as 'full' | 'calm' | 'off';
  function enabledModules() {
    const active = motion() !== 'off';
    return { fracture:active && moduleOn('fracture'), motifs:active && MOTIF_IDS.some(moduleOn),
      ambient:active && moduleOn('ambient') };
  }
  let enabled = enabledModules();
  const weathers = new Set<WeatherFx>();
  const streams = new Map<ChatFrontend, () => boolean>();
  /* 皮肤给组件的映射表：emoji → 图标（契约 6.7），外加「风格文案」槽位（契约第 11 节，键前缀 flavor:） */
  const skinStrings = (): Record<string, string> => {
    const out: Record<string, string> = { ...(manifest.icons || {}) };
    for (const [k, v] of Object.entries(manifest.flavor || {})) { out['flavor:' + k] = v; }
    return out;
  };
  /* 消息渲染面（.mes_text / 思维链宿主 / 行动选项宿主 / 图片卡……）共用的挂载：只建皮肤自己的碎光、纹样、环境层。
     ⚠️ 全屏天气绝不能放这里：onRoot 会被每个消息渲染面各调一次，天气层挂进楼层后会跟着楼层高度被拉伸、且与整屏层重复。 */
  const onSurfaceRoot = (root: ShadowRoot): (() => void) => {
    let fx: Fracture | undefined, mf: Motifs | undefined, amb: Ambient | undefined;
    const sync = () => {
      if (enabled.fracture) fx ??= new Fracture(root, { enabled: () => moduleOn('fracture'), motion });
      else if (fx) { fx.dispose(); fx = undefined; }
      if (enabled.motifs) mf ??= new Motifs(root, { enabled: moduleOn, motion });
      else if (mf) { mf.dispose(); mf = undefined; }
      if (enabled.ambient) {
        if (amb) amb.refresh();
        else amb = new Ambient(root, { enabled: () => moduleOn('ambient'), motion });
      } else if (amb) { amb.dispose(); amb = undefined; }
    };
    effects.add(sync);
    sync();
    return () => { effects.delete(sync); fx?.dispose(); mf?.dispose(); amb?.dispose(); };
  };
  /* 只给唯一的整面浮层 <kami-layer> 用：皮肤自己的三层 + 全屏天气（全场只有这一份 canvas；在面板/弹窗下面、酒馆界面上面） */
  const onLayerRoot = (root: ShadowRoot): (() => void) => {
    const offSurface = onSurfaceRoot(root);
    const wx = new WeatherFx(root, { motion, generating() {
      for (const check of streams.values()) {
        try { if (check()) return true; } catch { /* detached host */ }
      }
      return false;
    } });
    weathers.add(wx);
    return () => { wx.dispose(); weathers.delete(wx); offSurface(); };
  };
  let revision = 0;
  let remoteStatus: Promise<{ fonts: Record<string, LoadState>; assets: Record<string, 'remote' | 'fallback'> }> = Promise.resolve({ fonts: {}, assets: {} });

  const hub = (doc: Document = doc0): StyleHub => {
    let h = hubs.get(doc);
    if (!h) { h = new StyleHub(doc); h.setDesignSystem(DS_CSS); h.setSkin(composed.css); hubs.set(doc, h); }
    return h;
  };

  const wrapMount = <T extends { refreshAttrs(): void; stop(): void }>(inst: T): T => {
    const origStop = inst.stop.bind(inst);
    inst.stop = () => {
      mounts.delete(inst);
      if (inst instanceof ChatFrontend) streams.delete(inst);
      origStop();
    };
    return inst;
  };
  /* 销毁后置 true：阻断"僵尸实例"重新建图层 */
  let dead = false;
  /* 空壳图层：旧实例在运行库销毁后再要图层时拿到它，open/close 全部无效，不会碰到 DOM */
  const deadLayer = (doc: Document): Layer => {
    let l = layers.get(doc);
    if (l) { return l; }
    const host = doc.createElement('div');
    const stub: Layer = {
      host, shadow: host.attachShadow({ mode: 'open' }), root: host, portal: host,
      open: () => (): void => undefined, close: (): void => undefined, ids: (): string[] => [],
      setAttrs: (): void => undefined, refresh: (): void => undefined, dispose: (): void => undefined,
    };
    layers.set(doc, stub);
    return stub;
  };
  const rt: Runtime = {
    version: VERSION, React, ReactDOM, ReactDOMClient, ds: DS,
    hub,
    layer(doc = doc0) {
      let l = layers.get(doc);
      /* ⚠️ 2026-11-18 实机：预设重新导入时旧运行库被 dispose，但旧脚本实例还活着并继续调 layer()，
         于是 createLayer 又把新运行库刚建好的图层删掉重建 —— 用户看到的面板挂在已销毁的 React 树上，
         点不动（「我已阅读勾不上」）。销毁之后一律不再新建图层。 */
      if (dead) { return l || deadLayer(doc); }
      if (!l || !l.host.isConnected) { l = createLayer(doc, hub(doc), composed.attrs, onLayerRoot, skinStrings); layers.set(doc, l); }
      return l;
    },
    applySkin(m, settings = {}, opts = {}) {
      const previous = composed, prevManifest = manifest;
      const errs = validateManifest(m);
      if (errs.length) { throw new Error('皮肤清单不合法：' + errs.join('；')); }
      composed = composeSkin(m, { ...DEFAULT_SETTINGS, ...settings }, { systemDark: systemDark(), ...opts });
      manifest = m;
      const changed = (key: string) => previous.attrs[key] !== composed.attrs[key];
      const newSkin = m !== prevManifest || changed('data-k-skin');
      const iconsChanged = newSkin && (m.icons !== prevManifest.icons || m.flavor !== prevManifest.flavor);
      const fxChanged = newSkin || changed('data-k-effects') || changed('data-k-motion');
      const attrsChanged = newSkin || Object.keys(composed.attrs).some(changed);
      if (fxChanged) enabled = enabledModules();
      /* 外链资源：字体后台注册；图片先用包内兜底（opts.assetUrls），外链能加载再换上去 */
      const rev = revision + 1;
      const fontsP = loadFonts(doc0, m.fonts || []);
      const remoteAssets = Object.entries(m.assets || {}).filter(([, a]) => !!a.url) as Array<[string, { url: string }]>;
      const assetsP = Promise.all(remoteAssets.map(async ([name, a]) => [name, (await probeImage(doc0, a.url)) ? 'remote' : 'fallback'] as const)).then((xs) => {
        const ok = xs.filter(([, v]) => v === 'remote');
        if (ok.length && revision === rev) {   /* 期间没有换过皮肤，才把外链图换上去 */
          const urls = { ...(opts.assetUrls || {}) };
          for (const [name] of ok) { urls[name] = (m.assets as Record<string, { url: string }>)[name]!.url; }
          composed = composeSkin(m, { ...DEFAULT_SETTINGS, ...settings }, { systemDark: systemDark(), ...opts, assetUrls: urls });
          for (const h of hubs.values()) { h.setSkin(composed.css); }
        }
        return Object.fromEntries(xs) as Record<string, 'remote' | 'fallback'>;
      });
      remoteStatus = Promise.all([fontsP, assetsP]).then(([fonts, assets]) => ({ fonts, assets }));
      for (const h of hubs.values()) { h.setSkin(composed.css); }
      if (attrsChanged) for (const l of layers.values()) {
        l.setAttrs(composed.attrs);
        if (iconsChanged || changed('data-k-settings-layout')) l.refresh();
      }
      // Light-DOM message CSS still needs the new token sheet after parameter-only changes.
      if (attrsChanged || previous.css !== composed.css) for (const mm of mounts) mm.refreshAttrs();
      if (fxChanged) for (const sync of effects) sync();
      if (fxChanged || changed('data-k-scheme') || changed('data-k-mode')) {
        for (const w of weathers) w.refresh();
      }
      revision++;
      if (composed.corrections.length) { try { host.console.warn('[运行库] 皮肤 ' + m.id + ' 有 ' + composed.corrections.length + ' 处自动校正', composed.corrections); } catch (e) { /* 无控制台 */ } }
      try { doc0.dispatchEvent(new host.CustomEvent('kami:skin-changed', { detail: { revision, skin: m.id, mode: composed.mode } })); } catch (e) { /* 旧浏览器 */ }
      return composed;
    },
    current: () => composed,
    remote: () => remoteStatus,
    messages(o) {
      const doc = o.doc || doc0;
      const mm = wrapMount(new MessageMounts({ ...o, doc, hub: hub(doc), attrs: () => composed.attrs, onRoot: onSurfaceRoot, icons: skinStrings }));
      mounts.add(mm);
      return mm;
    },
    chatFrontend(o) {
      const doc = o.doc || doc0;
      const cf = wrapMount(new ChatFrontend({ ...o, doc, hub: hub(doc), attrs: () => composed.attrs, onRoot: onSurfaceRoot, icons: skinStrings, dialogPortal: () => rt.layer(doc).portal, onSceneWeather: (s) => { publishSceneWeather(doc, s); if (s) { try { rt.layer(doc); } catch (e) { /* 图层起不来时只影响天气展示 */ } } } }));
      mounts.add(cf);
      streams.set(cf, () => o.generating());
      return cf;
    },
    mountSurface(el, render, opts = {}) {
      const doc = opts.doc || doc0;
      const colorsOf = opts.colors || (() => 'skin' as const);
      const m = mountSurface(el, { doc, hub: hub(doc), attrs: () => composed.attrs, onRoot: onSurfaceRoot, icons: skinStrings });
      const surface = m.shadow.querySelector('[data-k-surface]');
      const applyAttrs = (): void => {
        if (surface) {
          for (const [n, v] of Object.entries(composed.attrs)) { surface.setAttribute(n, v); }
          surface.setAttribute('data-k-colors', colorsOf());
        }
      };
      applyAttrs();
      m.render(render());
      const entry = {
        refreshAttrs() {
          applyAttrs();
          m.render(render());
        },
        stop() {
          mounts.delete(entry);
          try { m.root.unmount(); } catch (e) { /* 已卸载 */ }
          if (m.off) { m.off(); }
          m.detach();
        }
      };
      mounts.add(entry);
      return {
        update() { applyAttrs(); m.render(render()); },
        stop() { entry.stop(); }
      };
    },
    SkinManager,
    upsertSceneStateInRaw,
    panels: { DisplayPanel, SkinChoices, PresetPanel, GuidePanel, GuardPanel, WorldPanel, ToolboxPanel, ManualSearchDialog, UpdateAskDialog, UpdateProgressDialog, MergeReviewDialog, MigrateDialog, MsgResume, MsgPart },
    engine: { resolveScheme, auditScheme, validateManifest, composeSkin, nthTag },
    dispose() {
      if (dead) { return; }
      dead = true;
      for (const mm of Array.from(mounts)) { mm.stop(); }
      for (const w of Array.from(weathers)) { try { w.dispose(); } catch (e) { /* 已释放 */ } }
      for (const l of layers.values()) { l.dispose(); }
      mounts.clear(); effects.clear(); weathers.clear(); layers.clear(); hubs.clear();
    }
  };
  return rt;
}

/* 作为 IIFE 加载时：注册到宿主窗口（沿 window 链找酒馆主页面，同源才能拿到；避免逃出酒馆嵌进外层仪表盘） */
declare const window: Window & typeof globalThis;
if (typeof window !== 'undefined') {
  const looksLikeTavern = (w: Window): boolean => {
    try {
      const d = w.document;
      if (!d) { return false; }
      return !!(d.getElementById('send_textarea') || d.getElementById('chat') || d.querySelector('.mes_text') || d.querySelector('#sheld'));
    } catch (e) { return false; }
  };
  let host: Window & typeof globalThis = window;
  while (host.parent && host.parent !== host) {
    try {
      if (!host.parent.document) { break; }
      if (looksLikeTavern(host) && !looksLikeTavern(host.parent)) { break; }
      host = host.parent as Window & typeof globalThis;
    } catch (e) { break; } /* 跨域就停在这一层 */
  }
  const g = host as unknown as { KamiRuntimeNext?: Runtime };
  if (g.KamiRuntimeNext) { try { g.KamiRuntimeNext.dispose(); } catch (e) { /* 旧实例已坏 */ } }
  const rt = createRuntime(host);
  g.KamiRuntimeNext = rt;
  try { host.document.documentElement.setAttribute('data-kami-runtime-next', VERSION); } catch (e) { /* 无文档 */ }
  try {
    window.addEventListener('pagehide', (ev: PageTransitionEvent) => {
      if (ev && ev.persisted) { return; }
      if (g.KamiRuntimeNext === rt) {
        try { rt.dispose(); } catch (e) { /* ignore */ }
        delete g.KamiRuntimeNext;
        try { host.document.documentElement.removeAttribute('data-kami-runtime-next'); } catch (e) { /* ignore */ }
      }
    });
  } catch (e) { /* 无事件监听 */ }
  /* 注册完广播一声（以前由旧运行库 KamiRuntime 发；工具箱等脚本听它，不用一直轮询） */
  try { const ev = host.document.createEvent('Event'); ev.initEvent('kami-runtime-ready', true, true); host.document.dispatchEvent(ev); } catch (e) { /* 无文档 */ }
}
