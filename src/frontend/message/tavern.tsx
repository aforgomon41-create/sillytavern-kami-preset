/**
 * 酒馆聊天前端 v0.4：依附于消息的前端（正文 / 思维链 / 搜索资料 / 行动选项，以及以后的）**渲染逻辑统一**（用户 2026-10-30）。
 *
 * 一条管线（body-style.ts）：内容由酒馆渲染（Markdown、HTML 美化、正则与酒馆一致；公式先保护再换成 MathML）→ 内容留在页面 DOM 里
 * （插件插的节点不丢、之后的插件也找得到）→ 原地加结构标记 → 用设计系统与皮肤的内容排版。外壳（头部、折叠、按钮）在 Shadow DOM 里，
 * 内容经 slot 显示在外壳里——所以皮肤的底色、纸纹、令牌、字体颜色对四块都一样生效。
 *
 * 每一块挂在哪：
 *   · 思维链、搜索资料：.mes_text 前面各一个宿主（不在 .mes_text 里，流式重写冲不掉）；内容 = messageFormatting 的结果，放在宿主的
 *     子节点里（slot="content"）。思维链来自酒馆原生思维链（extra.reasoning，「💭 思维链」流式时搬进去的；原生块藏起，编辑 / 删除点原生按钮，
 *     酒馆编辑时让回原生块）；老楼层正文里内联的思维链、生成中正在搬的思维链也认。
 *   · 正文：**.mes_text 本身就是宿主**——Shadow DOM 里是外壳（头部 + slot），酒馆每次重写 .mes_text 的内容，外壳都还在；
 *     所以生成中、更早的楼层、生成结束是同一个外壳、同一套排版。酒馆编辑这一楼时外壳让开。
 *   · 行动选项：.mes_text 后面一个宿主，只有最新一条回复有（拍板 D）；按钮在影子树里，标题与内容经 slot 进来。
 *   · 酒馆助手渲染的 iframe（思维链 / 搜索资料 / 行动选项三种正则前端）一律藏起——由我们的这几块代替。正文里的 HTML 美化照常显示。
 * 颜色：默认用皮肤的字体颜色与底色；显示面板关掉「皮肤字体颜色」时跟酒馆的字体颜色设置、底色让出来（lock.css）。
 * stop()：标记、样式、宿主全部移除；.mes_text 的影子树去不掉，只留一个空 slot（显示与没有时一样）——酒馆、「📄 正文外壳」「💭 思维链」原样接手。
 * 原文只从聊天数据读（契约 8.3）；酒馆的控件和交互一个都不动（契约 8.4）。
 */
import * as React from 'react';
import type { StyleHub } from '../skin-engine/sheets';
import { mountSurface } from '../surfaces/messages';
import { protectMath, typesetTex } from './math';
import { EXTERNAL_IMG_SEL, TEXT_ATTR, bodyCss, isExternalImgNode, isResumeBarNode, markBody, unmarkBody } from './body-style';
import { appendReply, splitReply, takeTag, siteOf, type SearchRecord } from './parse';
import { MsgBodyShell, MsgOptions, MsgPart, MsgSearch, MsgSign, MsgThink, searchMissed, type OptionItem, type OptionMode, type OptionPickHandler, type ThinkActions } from './view';
import { MsgImageCard, type ImageSlotApi, type ImageSlotContext } from './msg-image';
import { MsgResume, type ResumeBarApi } from './msg-resume';
import { MsgThreads, type WorldThreadsApi } from './msg-threads';
import { cleanCopyText } from '../../scripts/_copy-clean.js';
import { SceneClock, type SceneClockEditorApi } from './SceneClock';
import { parseSceneClockFromRaw, buildSceneClockView, clockNight, type SceneClockFields, type SceneClockViewModel } from './scene-clock';
import type { SceneWeatherSignal } from '../fx/weather';

export interface TavernMessage {
  mes: string; isUser: boolean; isSystem?: boolean;
  /** 酒馆原生思维链（extra.reasoning） */
  reasoning?: string;
}

export interface ChatFrontendOptions {
  doc: Document;
  hub: StyleHub;
  attrs?: () => Record<string, string>;
  icons?: () => Record<string, string>;
  onRoot?: (root: ShadowRoot) => () => void;
  /** 聊天区（酒馆是 #chat） */
  chat: () => Element | null;
  /** 第 id 条消息（酒馆：SillyTavern.getContext().chat[id]） */
  getMessage: (id: number) => TavernMessage | undefined;
  /** 消息条数 */
  count: () => number;
  /** 现在是否正在生成（酒馆：停止按钮可见）；生成中的只会是最后一条 */
  generating: () => boolean;
  /** 生成中正在搬的思维链（「💭 思维链」的 KamiCot.live()）；没有在搬时返回 null */
  liveThink?: () => { diverting: boolean; text: string } | null;
  /** 酒馆的渲染（messageFormatting）：Markdown → 净化过的 HTML。拿不到时返回 null（退回内置的 Markdown） */
  format?: (md: string, o: { id: number; reasoning?: boolean }) => string | null;
  /** 用皮肤的字体颜色（默认是）；否则跟酒馆的字体颜色设置 */
  skinColors?: () => boolean;
  /** 点行动选项：填入 / 发送由调用方实现 */
  onPick: OptionPickHandler;
  /** 思维链标题里的名字 */
  thinker?: string;
  /** 行动选项默认展开？（默认读 localStorage kami.options.folded，'1' = 收起） */
  optionsOpen?: () => boolean;
  /** 发送前二次确认？（默认读 localStorage kami.options.confirmSend，'1' = 开启） */
  confirmSend?: () => boolean;
  /** 「填入 / 发送 / 组合」偏好的存取（默认 localStorage） */
  loadMode?: () => OptionMode;
  saveMode?: (m: OptionMode) => void;
  /** 分块开关（显示面板「消息前端」下面那一组，用户 2026-11-12）：哪一块交回酒馆原样显示。缺省 = 全开。
   *  正文关：.mes_text 不当宿主、不加标记（看板娘行跟着正文）；思维链关：显示酒馆原生思维链块；
   *  搜索资料 / 行动选项关：不藏酒馆助手渲染的那一块 iframe（正则前端照旧显示） */
  parts?: () => Partial<Record<MsgPartId, boolean>>;
  /** 生图脚本槽位接口（可选：HOST.KamiImageGen.slotApi()） */
  imageSlots?: () => ImageSlotApi | null;
  /** 世界暗线时钟接口（可选：HOST.KamiPostProc.threadsApi()） */
  worldThreads?: () => WorldThreadsApi | null;
  /** 「🕰️ 场景时钟」预设头部任务条目是否开启：关闭时正文内嵌与兜底都不显示，打开立即恢复 */
  sceneClockEnabled?: () => boolean;
  /** 场景时钟原地编辑回调 */
  sceneClockEditor?: (id: number) => SceneClockEditorApi | null;
  /** 当前场景天气（给全屏天气层）：最新一条有效时计里变化的 weather；没有 / 时计条目被关 / stop 时给 null */
  onSceneWeather?: (signal: SceneWeatherSignal | null) => void;
  /** 断点续写接口（可选：HOST.KamiGuard.resumeApi()） */
  resumeBar?: () => ResumeBarApi | null;
  /** 顶层浮层弹层容器（让消息内生图弹窗高于酒馆输入框/预设按钮区/装饰层） */
  dialogPortal?: () => HTMLElement | null;
}

export type MsgPartId = 'body' | 'think' | 'search' | 'options';
export const MSG_PARTS: readonly MsgPartId[] = ['body', 'think', 'search', 'options'];

interface Surface { host: HTMLElement; surface: Element | null; render: (node: React.ReactNode) => void; dispose: () => void; last: string; body: boolean; node?: React.ReactNode }
type Kind = 'think' | 'search' | 'clock' | 'threads' | 'options' | 'resume' | 'sign';

const MES_ATTR = 'data-kami-msg';
const HOST_ATTR = 'data-kami-msg-host';          /* 我们的宿主元素（.mes_text 之外的几块），值是种类 */
const BODY_ATTR = 'data-kami-msg-body';          /* .mes_text 当了正文宿主 */
const HIDE_ATTR = 'data-kami-msg-hidden';        /* 被我们代替的酒馆助手 iframe（.TH-render） */
const NATIVE_THINK = 'data-kami-msg-native-think'; /* .mes 上：原生思维链块由我们代为显示 */
const THINK_EDIT = 'data-kami-msg-think-editing';  /* .mes 上：酒馆正在编辑原生思维链（扫描时由脚本标，不用 :has——见 HOST_CSS） */
const STYLE_ID = 'kami-msg-host-style';
const LIVE_SCAN_MS = 120;
const BODY_STYLE_ID = 'kami-msg-body-style';
const OPT_FOLD_KEY = 'kami.options.folded';
const OPT_CONFIRM_KEY = 'kami.options.confirmSend';
const EDITING_THINK = '.reasoning_edit_textarea';

function hashText(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

/* 宿主文档里的一条样式：只藏 / 显我们接手的东西，外加几块的间距。不改酒馆任何外观 */
const HOST_CSS = [
  '#chat [' + HIDE_ATTR + '] { display: none !important; }',
  '#chat [data-kami-img-src-hidden] { display: none !important; }',
  '#chat [data-kami-img-host] { display: block; margin: 6px 0; text-indent: 0; }',
  /* 不用 :has(…)：聊天区每次改动浏览器都要在整楼里重查一遍，长回复流式时很重（用户 2026-11-15 报卡顿）；编辑状态由扫描时标在 .mes 上 */
  '#chat .mes[' + NATIVE_THINK + ']:not([' + THINK_EDIT + ']) .mes_reasoning_details { display: none !important; }',
  '#chat .mes[' + THINK_EDIT + '] [' + HOST_ATTR + '="think"] { display: none !important; }',
  '#chat [' + HOST_ATTR + '] { display: block; margin: 4px var(--mes-right-spacing, 0) 4px 0; text-indent: 0; }',
  /* 兜底时计直接浮在酒馆的 .mes_block 背景上（不铺底色块，避免独立卡片感与边界）：
     字色跟随酒馆正文色 SmartThemeBodyColor，保证在任何酒馆主题/皮肤配色组合下字与背景配对 */
  '#chat [' + HOST_ATTR + '="clock"] { margin: 6px var(--mes-right-spacing, 0) 4px 0; }',

  '#chat [' + HOST_ATTR + '="threads"] { margin-top: 6px; }',
  '#chat [' + HOST_ATTR + '="options"] { margin-top: 6px; }',
  '#chat [' + HOST_ATTR + '="resume"] { margin-top: 6px; }',
  /* 投射进选项按钮的 Light DOM 文字节点不拦指针：点到标题/正文/公式时命中外层原生 button（React 18 在 ShadowRoot 里才找得到 Fiber） */
  '#chat [' + HOST_ATTR + '="options"] > [slot^="o"], #chat [' + HOST_ATTR + '="options"] > [slot^="o"] * { pointer-events: none !important; user-select: none; -webkit-user-select: none; }',
  /* 看板娘行：皮肤没启用时里面是空的，不占间距 */
  '#chat [' + HOST_ATTR + '="sign"] { margin-top: 0; margin-bottom: 0; }'
].join('\n');

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const KAMI_COMP_RE = /<div class="kami-root" data-kami-comp="(think|search|options)"/;

/** 酒馆助手渲染的 iframe 前端（.TH-render）或尚未被包裹的裸 <pre> 是哪一种：
 *  看已缓存标记或保留源码里元素上的组件标记（不认样式表里的选择器——基础样式里三种都有） */
function thKind(el: Element): MsgPartId | null {
  const cached = el.getAttribute(HIDE_ATTR);
  if (cached === 'think' || cached === 'search' || cached === 'options') { return cached; }
  const code = el.matches('pre')
    ? (el.querySelector(':scope > code') || el)
    : el.querySelector(':scope > pre code, :scope > pre');
  const src = code ? code.textContent || '' : '';
  const m = KAMI_COMP_RE.exec(src);
  return m ? (m[1] as MsgPartId) : null;
}

export class ChatFrontend {
  private readonly o: ChatFrontendOptions;
  private readonly surfaces = new Map<HTMLElement, Surface>();
  private observer: MutationObserver | null = null;
  private scheduled = false;
  private timer = 0;
  private busy = false;
  /* 增量扫描：只重查有变动的楼层（长聊天里流式每个片段都全量扫一遍，100 楼要 15ms）；all = 下次全部重查 */
  private dirty = new Set<Element>();
  private touchLast = false;
  private all = true;
  private prevLatest = -2;
  private stopped = false;
  private mode: OptionMode;
  /** 内容容器上次写进去的源（没变就不重写——插件插进去的节点留着） */
  private readonly written = new WeakMap<Element, string>();
  private readonly boxMarked = new WeakMap<Element, string>();
  /** 已经标过的正文：内容没变就不再走一遍 */
  private readonly marked = new WeakMap<Element, { raw: string; first: ChildNode | null }>();
  private readonly parsed = new WeakMap<Element, { raw: string; reply: ReturnType<typeof splitReply> }>();
  private readonly clockParsed = new WeakMap<Element, { raw: string; fields: SceneClockFields | null }>();
  /** 全屏天气：按楼层缓存解析出的时计视图（按 id + 原文精确键控） */
  private readonly weatherCache = new Map<number, { raw: string; view: SceneClockViewModel | null }>();
  private lastWeatherKey = '';
  private weatherFloor = -1;
  private weatherEnd = -2;
  /** 被接管隐藏的 .TH-render 原始子节点（暂存以消除 96KB 文本与活 iframe 对第三方生图插件的污染，停止或关闭分块时无损还原） */
  private readonly stashedTh = new WeakMap<Element, Node[]>();
  /* 上次画给各渲染面的节点：皮肤图标/文案变化时只重渲染这些节点，不重扫楼层、不清渲染键 */
  private lastAttrs = '';
  private lastIcons = '';
  private lastColors = '';
  private iconsSeen = false;
  private lastBodyKey = '';
  private readonly onStorage = (e: StorageEvent): void => {
    if (e.key === OPT_FOLD_KEY || e.key === 'kami-option-mode' || e.key === 'kami.options.mode' || e.key === OPT_CONFIRM_KEY) { this.refresh(); }
  };
  /** 统计：累计挂载次数（测试与排障用） */
  mounts = 0;
  /** 统计：累计重画次数 */
  paints = 0;

  constructor(o: ChatFrontendOptions) {
    this.o = o;
    this.mode = 'fill';
    this.reloadMode();
  }

  private reloadMode(): void {
    try {
      const ls = this.o.doc.defaultView!.localStorage;
      const raw = this.o.loadMode ? this.o.loadMode() : ((ls.getItem('kami-option-mode') || ls.getItem('kami.options.mode')) as OptionMode | null);
      this.mode = raw === 'send' || raw === 'pick' ? raw : 'fill';
    } catch (e) { this.mode = 'fill'; }
  }

  private optionsOpen(): boolean {
    if (this.o.optionsOpen) { return this.o.optionsOpen(); }
    try { return this.o.doc.defaultView!.localStorage.getItem(OPT_FOLD_KEY) !== '1'; } catch (e) { return true; }
  }

  private confirmSend(): boolean {
    if (this.o.confirmSend) { return this.o.confirmSend(); }
    try { return this.o.doc.defaultView!.localStorage.getItem(OPT_CONFIRM_KEY) === '1'; } catch (e) { return false; }
  }

  private on(): Record<MsgPartId, boolean> {
    let p: Partial<Record<MsgPartId, boolean>> = {};
    try { p = this.o.parts ? this.o.parts() || {} : {}; } catch (e) { p = {}; }
    return { body: p.body !== false, think: p.think !== false, search: p.search !== false, options: p.options !== false };
  }

  private colors(): 'skin' | 'tavern' { return !this.o.skinColors || this.o.skinColors() ? 'skin' : 'tavern'; }

  start(): void {
    const chat = this.o.chat();
    if (!chat || this.observer) { return; }
    this.stopped = false;
    if (!this.o.doc.getElementById(STYLE_ID)) {
      const st = this.o.doc.createElement('style');
      st.id = STYLE_ID; st.textContent = HOST_CSS;
      this.o.doc.head.appendChild(st);
    }
    this.bodyStyle();
    const win = this.o.doc.defaultView as Window & typeof globalThis;
    this.observer = new win.MutationObserver((records) => { if (!this.busy && this.note(records)) { this.schedule(); } });
    /* 基线：start 时挂载的渲染面就是按这组属性/图标画的，第一次 refreshAttrs 只处理之后真正变掉的部分 */
    try { this.lastAttrs = JSON.stringify(this.o.attrs ? this.o.attrs() : {}); } catch (e) { this.lastAttrs = ''; }
    try { this.lastIcons = JSON.stringify(this.o.icons ? this.o.icons() : {}); } catch (e) { this.lastIcons = ''; }
    this.lastColors = this.colors();
    this.iconsSeen = true;
    this.all = true;
    this.observer.observe(chat, { childList: true, subtree: true, characterData: true });
    try { win.addEventListener('storage', this.onStorage); } catch (e) { /* 没有 storage 事件 */ }
    this.scan();
  }

  /** 内容排版样式：设计系统 + 当前皮肤里的内容规则，改写后放进宿主文档 */
  private bodyStyle(texts?: { ds: string; skin: string }): void {
    const doc = this.o.doc;
    let st = doc.getElementById(BODY_STYLE_ID);
    if (!st) { st = doc.createElement('style'); st.id = BODY_STYLE_ID; doc.head.appendChild(st); }
    const t = texts || this.o.hub.texts();
    /* 样式原文没变就不重新解析整份设计系统与皮肤（每次解析都要把成千上万条规则过一遍） */
    const key = t.ds + '\u0000' + t.skin;
    if (st.isConnected && key === this.lastBodyKey && st.textContent) { return; }
    this.lastBodyKey = key;
    st.textContent = bodyCss(doc.defaultView as Window & typeof globalThis, [t.ds, t.skin]);
  }

  /** 外部事件（生成结束、切换回复、编辑完成……）或设置变了：重画一次 */
  refresh(): void {
    if (this.stopped) { return; }
    this.reloadMode();
    const c = this.colors();
    for (const s of this.surfaces.values()) { s.last = ''; if (s.surface) { s.surface.setAttribute('data-k-colors', c); } }
    this.all = true;
    this.schedule();
  }

  /** 聊天有变动（生成开始 / 结束、切换聊天、新消息）：全部重查，但只重画内容真变了的（不像 refresh() 那样强制每块都重画——
   *  长聊天里每次生成结束都把一百多块全重画三遍，用户 2026-11-15 报卡顿时一起查出） */
  rescan(): void {
    if (this.stopped) { return; }
    this.all = true;
    this.schedule();
  }

  /** 生成开始/结束、收到新回复：只重查当前最新与原先最新的 AI 楼层。
   *  生成结束会连续来好几个事件（结束、停止、收到、300ms/1200ms 补偿），整聊天重扫没有必要；
   *  删除楼层等会移位的情况由调用方继续走 rescan()，异常时这里退回全扫。 */
  rescanRecent(): void {
    if (this.stopped) { return; }
    const chat = this.o.chat();
    if (!chat) { this.all = true; this.schedule(); return; }
    const latest = this.latestAi();
    for (const id of [latest, this.prevLatest]) {
      if (!(id >= 0)) { continue; }
      const mes = this.mesById(chat, id);
      if (mes) { this.dirty.add(mes); } else { this.all = true; }
    }
    this.schedule();
  }

  /** 某一楼的内容变了（流式片段、单条消息的编辑 / 切换回复事件）：只重查这一楼，不重画别的楼。id 省略 = 最后一楼 */
  touch(id?: number): void {
    if (this.stopped) { return; }
    const chat = this.o.chat();
    if (!chat) { return; }
    /* 没给楼层号（流式每个片段的事件）：扫描时再找最后一楼——每个片段都数一遍楼层要取一次酒馆上下文，手机上很显眼 */
    if (!(typeof id === 'number' && id >= 0)) { this.touchLast = true; this.schedule(); return; }
    const mes = this.mesById(chat, id);
    if (mes) { this.dirty.add(mes); } else { this.all = true; }
    this.schedule();
  }

  /** 仅涉及缓存按钮、第三方生图插件容器或断点续写栏（及空白文本）的 DOM 变化：不触发重扫与 markBody，避免互撕死循环 */
  private isExternalOnlyMutation(r: MutationRecord): boolean {
    const isIgnored = (n: Node | null): boolean =>
      (n?.nodeType === 1 && (n as Element).hasAttribute('data-kami-cache-rate')) || isExternalImgNode(n) || isResumeBarNode(n);
    if (isIgnored(r.target)) { return true; }
    if (r.type === 'childList' && (r.addedNodes.length > 0 || r.removedNodes.length > 0)) {
      for (const n of Array.from(r.addedNodes)) {
        if (!isIgnored(n) && !(n.nodeType === 3 && !(n.nodeValue || '').trim())) { return false; }
      }
      for (const n of Array.from(r.removedNodes)) {
        if (!isIgnored(n) && !(n.nodeType === 3 && !(n.nodeValue || '').trim())) { return false; }
      }
      return true;
    }
    return false;
  }

  /** 观察器的记录 → 变动的楼层 */
  private note(records: MutationRecord[]): boolean {
    let hit = this.all;
    for (const r of records) {
      if (this.isExternalOnlyMutation(r)) { continue; }
      const t = r.target.nodeType === 1 ? r.target as Element : r.target.parentElement;
      const body = t?.closest('.mes_text');
      if (body) { this.marked.delete(body); }
      if (this.all) { continue; }
      const mes = t && t.closest('.mes[mesid]');
      if (mes) { this.dirty.add(mes); hit = true; continue; }
      /* 直接加在 #chat 上的楼层（新消息、重载） */
      for (const n of Array.from(r.addedNodes)) {
        if (n.nodeType !== 1) { continue; }
        const el = n as Element;
        if (el.matches('.mes[mesid]')) { this.dirty.add(el); hit = true; } else { for (const m of Array.from(el.querySelectorAll('.mes[mesid]'))) { this.dirty.add(m); hit = true; } }
      }
    }
    return hit;
  }

  /** 生成中的片段改动：最多每 LIVE_SCAN_MS 扫一次。正文由酒馆直接写进 .mes_text，外壳只在字数换档时才要重画，
   *  每个片段（每秒几十个）都扫一遍纯属白占主线程，手机上滑动不跟手（用户 2026-11-15 报）。
   *  要全部重查的（生成开始 / 结束、切换聊天、开关）照旧立刻扫 */
  private schedule(): void {
    if (this.stopped) { return; }
    const win = this.o.doc.defaultView;
    const live = !this.all && !!win && this.o.generating();
    if (this.scheduled) {
      if (!live && this.timer && win) { win.clearTimeout(this.timer); this.timer = 0; Promise.resolve().then(() => this.flush()); }
      return;
    }
    this.scheduled = true;
    if (live) { this.timer = win!.setTimeout(() => { this.timer = 0; this.flush(); }, LIVE_SCAN_MS); }
    else { Promise.resolve().then(() => this.flush()); }
  }
  private flush(): void {
    if (this.stopped || !this.scheduled) { return; }
    this.scheduled = false;
    this.scan();
  }

  /** 最新一条 AI 回复的 id（只有它渲染行动选项，拍板 D） */
  /** 按楼层号找 .mes：楼层都是 #chat 的直接子元素、按顺序排，从末尾往前找（要找的几乎总是最后一楼）；
   *  不用 querySelector('.mes[mesid=…]')——长聊天里它要把整个聊天的节点过一遍，流式时每个片段一次（用户 2026-11-15 报滑动不跟手时查出） */
  private mesById(chat: Element, id: number): Element | null {
    for (let el = chat.lastElementChild; el; el = el.previousElementSibling) {
      if (!el.classList.contains('mes')) { continue; }
      const v = Number(el.getAttribute('mesid'));
      if (v === id) { return el; }
      if (v < id) { break; }
    }
    return chat.querySelector('.mes[mesid="' + id + '"]');
  }

  private latestAi(): number {
    for (let i = this.o.count() - 1; i >= 0; i--) { const m = this.o.getMessage(i); if (m && !m.isUser && !m.isSystem) { return i; } }
    return -1;
  }

  scan(): void {
    if (this.stopped) { return; }
    /* 自己改 DOM 时观察器会再叫一次：改动期间不排队（改完的状态本来就是这次扫描的结果） */
    if (this.observer) { this.note(this.observer.takeRecords()); }
    this.busy = true;
    try { this.scanNow(); } finally {
      this.busy = false;
      if (this.observer) { this.observer.takeRecords(); }
    }
  }

  private hideTh(th: Element, kd: MsgPartId): void {
    if (th.getAttribute(HIDE_ATTR) !== kd) { th.setAttribute(HIDE_ATTR, kd); }
    if (th.childNodes.length > 0) {
      const saved = this.stashedTh.get(th) || [];
      while (th.firstChild) {
        const node = th.firstChild;
        th.removeChild(node);
        saved.push(node);
      }
      this.stashedTh.set(th, saved);
    }
  }

  private restoreTh(th: Element): void {
    th.removeAttribute(HIDE_ATTR);
    const saved = this.stashedTh.get(th);
    if (saved) {
      this.stashedTh.delete(th);
      for (const n of saved) { th.appendChild(n); }
    }
  }

  private scanNow(): void {
    for (const [h, s] of this.surfaces) { if (!h.isConnected) { s.dispose(); this.surfaces.delete(h); } }
    const chat = this.o.chat();
    if (!chat) { return; }
    const latest = this.latestAi();
    const generating = this.o.generating();
    const lastId = this.o.count() - 1;
    const on = this.on();
    const clockOn = this.o.sceneClockEnabled ? this.o.sceneClockEnabled() : false;
    /* 最新一条换了（新回复、删除）：只重查原最新与当前最新——上一条的行动选项/看板娘要收掉，新回复要补最终标记；
       原来这里退回整聊天重扫，长聊天每次生成结束都会把所有楼重新过一遍。找不到旧楼层（删除/重排）时才整聊天兜底。 */
    if (latest !== this.prevLatest) {
      if (this.prevLatest >= 0) {
        const old = this.mesById(chat, this.prevLatest);
        if (old) { this.dirty.add(old); } else { this.all = true; }
      }
      this.prevLatest = latest;
      if (latest >= 0) {
        const cur = this.mesById(chat, latest);
        if (cur) { this.dirty.add(cur); } else { this.all = true; }
      }
    }
    if (this.touchLast) {
      this.touchLast = false;
      const last = this.mesById(chat, lastId);
      if (last) { this.dirty.add(last); } else { this.all = true; }
    }
    const fullScan = this.all;
    const list = this.all ? Array.from(chat.querySelectorAll('.mes[mesid]')) : Array.from(this.dirty).filter((m) => m.isConnected && chat.contains(m));
    this.all = false;
    this.dirty.clear();
    for (const mes of list) {
      const id = Number(mes.getAttribute('mesid'));
      const msg = this.o.getMessage(id);
      if (!msg || msg.isUser || msg.isSystem || mes.getAttribute('is_user') === 'true' || mes.getAttribute('is_system') === 'true') { continue; }
      const text = mes.querySelector('.mes_text') as HTMLElement | null;
      if (!text || !text.parentElement) { continue; }
      mes.setAttribute(MES_ATTR, '');
      const streaming = generating && id === lastId;
      /* 生成中的那一楼不会在编辑（酒馆生成时不让编辑）：只按 id 看一眼酒馆的编辑框，不在越来越长的正文里逐个找 textarea */
      const editing = streaming ? this.o.doc.getElementById('curEditTextarea')?.closest('.mes_text') === text : !!text.querySelector('textarea');
      /* 酒馆助手的 iframe（.TH-render）与未被包裹的裸 <pre>（如第三方插件直接调 updateMessageBlock 冲掉 .TH-render）：
         只藏我们接手的那几种（并移出子节点暂存）；关掉对应分块时无损还原显示 */
      for (const th of Array.from(text.querySelectorAll('.TH-render'))) {
        const kd = thKind(th);
        if (kd && on[kd]) { this.hideTh(th, kd); } else { this.restoreTh(th); }
      }
      for (const pre of Array.from(text.querySelectorAll('pre'))) {
        if (pre.closest('.TH-render')) { continue; }
        const kd = thKind(pre);
        if (kd && on[kd]) { this.hideTh(pre, kd); }
        else if (pre.hasAttribute(HIDE_ATTR)) { this.restoreTh(pre); }
      }
      /* 流式时也按原文键控：原文没变的重复扫描（结束后的几次补偿、别的楼触发）直接复用上次拆分结果 */
      const cached = this.parsed.get(text);
      const reply = cached && cached.raw === msg.mes ? cached.reply :
        streaming && cached ? appendReply(cached, msg.mes) : splitReply(msg.mes);
      if (reply !== cached?.reply) { this.parsed.set(text, { raw: msg.mes, reply }); }
      if (on.think) { this.think(mes, text, id, msg, streaming); } else { mes.removeAttribute(NATIVE_THINK); mes.removeAttribute(THINK_EDIT); this.dropKind(text, 'think'); }
      if (on.search) { this.search(text, id, reply.search, streaming && reply.searchPending); } else { this.dropKind(text, 'search'); }
      const clockFields = this.sceneClockFields(text, msg.mes, clockOn);
      const clockEditor = clockFields && !streaming && this.o.sceneClockEditor ? this.o.sceneClockEditor(id) : null;
      const clockPortal = clockEditor && this.o.dialogPortal ? this.o.dialogPortal() : null;
      const clockNode = clockFields && !editing ? <SceneClock fields={clockFields} mesId={id} editor={clockEditor} dialogPortal={clockPortal} /> : null;
      if (on.body) {
        this.dropKind(text, 'clock');
        this.body(text, id, msg, reply.body ? reply.body.text : '', streaming, editing, clockNode, clockFields);
      } else {
        this.unbody(text);
        if (clockNode && clockFields) { this.sceneClockFallback(text, id, clockFields, clockEditor, clockPortal); } else { this.dropKind(text, 'clock'); }
      }
      this.threads(text, id, id === latest, streaming, msg.mes);
      if (on.options) { this.options(text, id, id === latest ? reply.options : null, streaming); } else { this.dropKind(text, 'options'); }
      this.resume(text, id, id === latest && !editing);
      this.images(text, id, msg, streaming, editing);
      this.sign(text, on.body && id === latest, streaming ? 'think' : searchMissed(reply.search) ? 'oops' : 'done');
    }
    this.publishWeather(clockOn, fullScan, lastId, list);
  }

  /** 从最新一条有效时计取当前场景天气并发布给全屏天气层（只在值变化时发布；关闭时计条目 / 停止时发 null） */
  private publishWeather(clockOn: boolean, full: boolean, end: number, changed: Element[]): void {
    let next: SceneWeatherSignal | null = null;
    if (!clockOn || full || this.weatherEnd > end) {
      this.weatherEnd = -2;
      this.weatherFloor = -1;
      this.weatherCache.clear();
    }
    if (clockOn) {
      // A missing weather signal is also a valid cached result. Check only new or edited
      // messages above the last known clock, unless that clock itself was replaced.
      const candidates = new Set<number>();
      let rebuild = this.weatherEnd === -2;
      if (!rebuild) {
        for (const el of changed) {
          const id = Number(el.getAttribute('mesid'));
          if (id === this.weatherFloor) { rebuild = true; break; }
          if (id > this.weatherFloor && id <= end) candidates.add(id);
        }
        for (let id = this.weatherEnd + 1; id <= end; id++) candidates.add(id);
      }
      this.weatherEnd = end;
      const ids = rebuild ? [] : Array.from(candidates).sort((a,b)=>b-a);
      if (rebuild) this.weatherFloor = -1;
      for (let i = 0; i < (rebuild ? end + 1 : ids.length); i++) {
        const id = rebuild ? end - i : ids[i]!;
        const msg = this.o.getMessage(id);
        if (!msg || msg.isUser || msg.isSystem) { continue; }
        if (String(msg.mes || '').indexOf('scene_state') < 0) { continue; }
        let hit = this.weatherCache.get(id);
        if (!hit || hit.raw !== msg.mes) {
          const fields = parseSceneClockFromRaw(msg.mes);
          const view = fields ? buildSceneClockView(fields) : null;
          hit = { raw: msg.mes, view };
          this.weatherCache.set(id, hit);
        }
        const v = hit.view;
        if (v && v.hasWeather && v.weatherLabel) {
          this.weatherFloor = id;
          next = { kind: v.weatherKind, label: v.weatherLabel, tint: v.tint, flavor: v.flavor };
          if (v.atmosphere) {
            const month=Number(v.month.replace(/月$/,''));
            next.atmosphere=v.atmosphere;
            next.night=clockNight(v.hour);
            next.environment=v.environment || '室外';
            next.season=v.season || (month>=1 && month<=12 ? '冬春夏秋冬'[Math.floor(month/3)]! : '');
          }
          break;
        }
      }
      if (!next && !rebuild) return;
    }
    const key = next ? JSON.stringify(next) : '';
    if (key !== this.lastWeatherKey) {
      this.lastWeatherKey = key;
      this.o.onSceneWeather?.(next);
    }
  }

  /* ───── 宿主：.mes_text 外面的几块，按「思维链 → 搜索资料 → .mes_text → 第三方生图卡 → 暗线时钟 → 行动选项 → 看板娘」的顺序 ───── */
  private afterTextAnchor(text: HTMLElement): Element {
    let anchor: Element = text;
    while (anchor.nextElementSibling && anchor.nextElementSibling.matches(EXTERNAL_IMG_SEL)) {
      anchor = anchor.nextElementSibling;
    }
    return anchor;
  }
  private hostFor(text: HTMLElement, kind: Kind): HTMLElement {
    const parent = text.parentElement!;
    let host = parent.querySelector(':scope > [' + HOST_ATTR + '="' + kind + '"]') as HTMLElement | null;
    if (!host) { host = this.o.doc.createElement('div'); host.setAttribute(HOST_ATTR, kind); }
    if (kind === 'think') {
      if (host.getAttribute('data-role') !== 'message-reasoning') { host.setAttribute('data-role', 'message-reasoning'); }
      if (!host.classList.contains('thinking-block')) { host.classList.add('thinking-block'); }
    } else if (kind === 'options' || kind === 'resume') {
      if (host.getAttribute('data-role') !== 'message-actions') { host.setAttribute('data-role', 'message-actions'); }
    } else {
      if (host.getAttribute('data-role') !== 'message-metadata') { host.setAttribute('data-role', 'message-metadata'); }
    }
    if (kind === 'threads') {
      const anchor = this.afterTextAnchor(text);
      if (anchor.nextElementSibling !== host) { anchor.after(host); }
    } else if (kind === 'options') {
      const anchor = (parent.querySelector(':scope > [' + HOST_ATTR + '="threads"]') as HTMLElement | null) || this.afterTextAnchor(text);
      if (anchor.nextElementSibling !== host) { anchor.after(host); }
    } else if (kind === 'resume') {
      const anchor = (parent.querySelector(':scope > [' + HOST_ATTR + '="options"]') as HTMLElement | null)
        || (parent.querySelector(':scope > [' + HOST_ATTR + '="threads"]') as HTMLElement | null)
        || this.afterTextAnchor(text);
      if (anchor.nextElementSibling !== host) { anchor.after(host); }
    } else if (kind === 'sign') {
      const anchor = (parent.querySelector(':scope > [' + HOST_ATTR + '="resume"]') as HTMLElement | null)
        || (parent.querySelector(':scope > [' + HOST_ATTR + '="options"]') as HTMLElement | null)
        || (parent.querySelector(':scope > [' + HOST_ATTR + '="threads"]') as HTMLElement | null)
        || this.afterTextAnchor(text);
      if (anchor.nextElementSibling !== host) { anchor.after(host); }
    } else {
      const search = kind === 'think' ? parent.querySelector(':scope > [' + HOST_ATTR + '="search"]') : null;
      const anchor = search || text;
      if (host.nextElementSibling !== anchor) { anchor.before(host); }
    }
    return host;
  }
  private dropKind(text: HTMLElement, kind: Kind): void {
    const host = text.parentElement!.querySelector(':scope > [' + HOST_ATTR + '="' + kind + '"]') as HTMLElement | null;
    if (host) { this.drop(host); }
  }

  /** 统一管线：把一段 Markdown 交给酒馆渲染、写进内容容器、加标记、排公式。返回 false = 拿不到酒馆的渲染 */
  private fill(box: Element, md: string, id: number, kind: string, reasoning = false, mark = true): boolean {
    if (!this.o.format) { return false; }
    if (this.written.get(box) !== md) {
      const html = this.o.format(protectMath(md), { id, reasoning });
      if (html === null) { return false; }
      box.innerHTML = html;
      this.written.set(box, md);
    }
    box.setAttribute(TEXT_ATTR, kind);
    /* 生成中的思维链不逐片段标记（同正文，见 body()）：标签兜底样式照样生效，结束后标一次。
       内容没变、已经标过的不再标（思维链结束后正文还在流，每个片段都会扫到这一楼） */
    if (mark && this.boxMarked.get(box) !== md) {
      markBody(box);
      typesetTex(box);
      this.boxMarked.set(box, md);
    }
    return true;
  }
  /** 宿主下某个 slot 的内容容器（宿主的子节点，页面 DOM） */
  private box(host: HTMLElement, slot: string, tag = 'div'): HTMLElement {
    let b = Array.from(host.children).find((c) => c.getAttribute('slot') === slot) as HTMLElement | undefined;
    if (!b) { b = this.o.doc.createElement(tag); b.setAttribute('slot', slot); host.appendChild(b); }
    return b;
  }

  /* ───── 思维链 ───── */
  private think(mes: Element, text: HTMLElement, id: number, msg: TavernMessage, streaming: boolean): void {
    const native = (msg.reasoning || '').trim();
    let src = native;
    let live = false;
    if (!src) { const t = takeTag(msg.mes, 'nyaruko_think'); if (t && t.text.trim()) { src = t.text.trim(); live = streaming && !t.closed; } }
    if (!src && streaming && this.o.liveThink) {
      const l = this.o.liveThink();
      if (l && (l.diverting || l.text)) { src = l.text; live = l.diverting; }
    }
    /* 原生思维链（模型的 reasoning_content）在流：酒馆在 .mes 上标 data-reasoning-state="thinking"。
       以前只认正文里的思维链标签，原生的每个片段都整段重渲染、重标记、外壳按精确内容重画，
       带原生思考的模型一开始思考就卡（用户 2026-11-15，安卓 TauriTavern） */
    if (native && streaming && mes.getAttribute('data-reasoning-state') === 'thinking') { live = true; }
    const details = mes.querySelector('.mes_reasoning_details');
    if (native && details) { mes.setAttribute(NATIVE_THINK, ''); } else { mes.removeAttribute(NATIVE_THINK); }
    if (details && details.querySelector(EDITING_THINK)) { mes.setAttribute(THINK_EDIT, ''); } else { mes.removeAttribute(THINK_EDIT); }
    if (!src && !live) { this.dropKind(text, 'think'); return; }
    const host = this.hostFor(text, 'think');
    const actions: ThinkActions = {};
    if (native && details) {
      const click = (sel: string) => (): void => {
        const b = details.querySelector(sel) as HTMLElement | null;
        if (!b) { return; }
        if (sel.includes('edit')) { (details as HTMLDetailsElement).open = true; }
        b.click();
      };
      if (details.querySelector('.mes_reasoning_edit')) { actions.edit = click('.mes_reasoning_edit'); }
      if (details.querySelector('.mes_reasoning_delete')) { actions.remove = click('.mes_reasoning_delete'); }
    }
    /* 生成中思维链默认收着、内容看不见：收着时不渲染内容（每个片段都把整段交给酒馆渲染一遍，越长越慢），
       展开了才填；展开后下一个片段到来时就会填上，生成结束按完整内容填一次 */
    const sec = host.shadowRoot ? host.shadowRoot.querySelector('[data-k="msg-think"]') : null;
    /* 收起时不排版：思维链通常很长，第一次展开时由 onOpen 回调再交给统一管线；展开后照常边流边填 */
    const shut = !sec || sec.getAttribute('data-state') !== 'open';
    let slotted = false;
    if (this.o.format) { slotted = shut ? true : this.fill(this.box(host, 'content'), src, id, 'think', true, !live); }
    /* 流式时外壳不必每个片段重画（内容经 slot 显示，自己会长）：按 400 字一档；结束后按精确内容重画一次 */
    this.paint(host, 'think|' + (live ? 'live:' + Math.floor(src.length / 400) : src.length + ':' + src.slice(-48)) + '|' + live + '|' + !!actions.edit + '|' + slotted,
      <MsgPart kind="think"><MsgThink text={src} streaming={live} actions={actions} slotted={slotted} onOpen={() => { this.think(mes, text, id, msg, streaming); }} {...(this.o.thinker ? { thinker: this.o.thinker } : {})} /></MsgPart>);
  }

  /* ───── 搜索资料：事实逐条走统一管线，来源是链接 ───── */
  private search(text: HTMLElement, id: number, records: SearchRecord[], pending: boolean): void {
    if (!records.length && !pending) { this.dropKind(text, 'search'); return; }
    const host = this.hostFor(text, 'search');
    const key = JSON.stringify(records);
    const box = this.box(host, 'content');
    /* 搜索资料通常也不展开：收起时不逐条 Markdown 排版，第一次展开由 onOpen 补齐；已展开时随流式更新 */
    const sec = host.shadowRoot ? host.shadowRoot.querySelector('[data-k="msg-search"]') : null;
    const closed = !sec || sec.getAttribute('data-state') !== 'open';
    let slotted = !!this.o.format;
    if (slotted && !closed && this.written.get(box) !== key) {
      const fmt = (s: string): string => this.o.format!(protectMath(s), { id }) ?? esc(s);
      box.innerHTML = records.map((r) => {
        const num = new Map(r.sources.map((s, i) => [s.id, i + 1]));
        const scope = r.world ? '<p data-k-part="scope">范围' + (r.origin === 'native' ? '（模型自带搜索）' : '') + '：' + esc(r.world) + '</p>' : '';
        const facts = r.facts.length
          ? '<ol data-k-part="facts">' + r.facts.map((f) => '<li data-k-part="fact">' + fmt(f.text) + f.source_ids.map((sid) => '<sup data-k-part="ref">[' + (num.get(sid) ?? '?') + ']</sup>').join('') + '</li>').join('') + '</ol>'
          : '<p data-k-part="status">' + (r.status === 'not_found' ? '本次没有找到可用资料。' : r.status === 'budget_exceeded' ? '资料超过本轮长度预算，未加入新事实。' : '本次没有需要补充的新事实。') + '</p>';
        const sources = r.sources.length
          ? '<ol data-k-part="sources">' + r.sources.map((s, i) => {
            const ok = /^https?:\/\//i.test(s.url);
            const title = esc(s.title || siteOf(s.url));
            return '<li data-k-part="source" value="' + (i + 1) + '">' + (ok ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + title + '</a>' : title) + ' <span>' + esc(siteOf(s.url)) + '</span></li>';
          }).join('') + '</ol>'
          : '';
        return '<div ' + TEXT_ATTR + '="search">' + scope + facts + sources + '</div>';
      }).join('');
      this.written.set(box, key);
      for (const c of Array.from(box.children)) { markBody(c); typesetTex(c); }
    }
    if (!this.o.format) { slotted = false; box.innerHTML = ''; }
    this.paint(host, 'search|' + key.length + '|' + pending + '|' + slotted,
      <MsgPart kind="search"><MsgSearch records={records} pending={pending} slotted={slotted} onOpen={() => { this.search(text, id, records, pending); }} /></MsgPart>);
  }

  /* ───── 正文：.mes_text 本身当宿主 ───── */
  private sceneClockFields(text: HTMLElement, raw: string, clockOn: boolean): SceneClockFields | null {
    const enabled = clockOn && !!this.o.sceneClockEnabled && this.o.sceneClockEnabled();
    if (!enabled || raw.indexOf('scene_state') < 0) { this.clockParsed.delete(text); return null; }
    const cached = this.clockParsed.get(text);
    if (cached && cached.raw === raw) { return cached.fields; }
    const fields = parseSceneClockFromRaw(raw);
    this.clockParsed.set(text, { raw, fields });
    return fields;
  }

  private sceneClockFallback(text: HTMLElement, id: number, fields: SceneClockFields, editor: SceneClockEditorApi | null, portal: HTMLElement | null): void {
    const host = this.hostFor(text, 'clock');
    this.paint(host, 'clock|' + id + '|' + hashText(JSON.stringify(fields)) + '|' + (editor ? 'e' : 'r'),
      <SceneClock fields={fields} fallback mesId={id} editor={editor} dialogPortal={portal} />);
  }

  private body(text: HTMLElement, id: number, msg: TavernMessage, raw: string, streaming: boolean, editing: boolean, clockNode?: React.ReactNode, clockFields?: SceneClockFields | null): void {
    if (!text.hasAttribute(BODY_ATTR)) { text.setAttribute(BODY_ATTR, ''); }
    if (!editing) {
      if (text.getAttribute(TEXT_ATTR) !== 'body') { text.setAttribute(TEXT_ATTR, 'body'); this.marked.delete(text); }
      // 流式期间不读取整楼文字。静态楼层按原文和节点身份复用，内部改动由观察器失效。
      const marked = this.marked.get(text);
      if (streaming) { this.marked.delete(text); }
      else if (!marked || marked.raw !== msg.mes || marked.first !== text.firstChild) {
        markBody(text);
        typesetTex(text);
        this.marked.set(text, { raw: msg.mes, first: text.firstChild });
      }
    } else { text.removeAttribute(TEXT_ATTR); this.marked.delete(text); }
    const src = raw || msg.mes;
    this.paint(text, 'body|' + (streaming ? 'live:' + Math.floor(src.length / 400) : src.length + ':' + src.slice(-48)) + '|' + streaming + '|' + editing + '|c:' + (clockFields ? hashText(JSON.stringify(clockFields)) : '0') + ':' + (streaming ? 's' : 'r'),
      <MsgPart kind="body" editing={editing}><MsgBodyShell raw={src} streaming={streaming} copy={() => cleanCopyText(text)} clock={clockNode} /></MsgPart>, true);
  }

  /** 正文这一块关掉：外壳收掉（影子树只留空 slot）、标记去掉，酒馆原样显示 */
  private unbody(text: HTMLElement): void {
    const s = this.surfaces.get(text);
    if (s) { s.dispose(); this.surfaces.delete(text); }
    if (text.hasAttribute(TEXT_ATTR)) { unmarkBody(text); }
    text.removeAttribute(TEXT_ATTR); text.removeAttribute(BODY_ATTR);
    this.marked.delete(text);
  }

  /* ───── 暗线时钟（仅最新一条 AI 回复） ───── */
  private threads(text: HTMLElement, id: number, latest: boolean, streaming: boolean, raw: string): void {
    if (!latest && !/<\/offstage>/i.test(raw)) { this.dropKind(text, 'threads'); return; }
    const api = this.o.worldThreads ? this.o.worldThreads() : null;
    if (!api) { this.dropKind(text, 'threads'); return; }
    const enabled = api.enabled();
    const items = api.list();
    const hasWorld = 'snapshot' in api;
    if ((!latest && !hasWorld) || (!hasWorld && !enabled && !items.length)) { this.dropKind(text, 'threads'); return; }
    const host = this.hostFor(text, 'threads');
    const portal = this.o.dialogPortal ? this.o.dialogPortal() : null;
    this.paint(host, ['threads', id, latest, streaming, enabled, items.length, !streaming && /<offstage>/i.test(raw) ? raw : ''].join('|'),
      <MsgPart kind="threads"><MsgThreads api={api} floor={id} latest={latest} busy={streaming} dialogPortal={portal} /></MsgPart>);
  }

  /* ───── 行动选项（只有最新一条）：标题与内容逐个走统一管线 ───── */
  private options(text: HTMLElement, id: number, opts: { items: OptionItem[]; closed: boolean } | null, streaming: boolean): void {
    const pending = !!opts && streaming && !opts.closed;
    if (!opts || (!opts.items.length && !pending)) { this.dropKind(text, 'options'); return; }
    const host = this.hostFor(text, 'options');
    let slotted = !!this.o.format;
    if (slotted) {
      opts.items.forEach((it, i) => {
        const strip = (h: string): string => h.replace(/^\s*<p>([\s\S]*)<\/p>\s*$/, '$1');
        for (const [slot, md] of [['o' + i + '-label', it.title], ['o' + i + '-text', it.content]] as const) {
          const b = this.box(host, slot, 'span');
          if (this.written.get(b) !== md) {
            const h = this.o.format!(protectMath(md), { id });
            if (h === null) { slotted = false; continue; }
            b.innerHTML = strip(h);
            this.written.set(b, md);
          }
          b.setAttribute(TEXT_ATTR, 'option');
          markBody(b); typesetTex(b);
        }
      });
      /* 选项变少了：多出来的容器收掉 */
      for (const c of Array.from(host.children)) { const m = /^o(\d+)-/.exec(c.getAttribute('slot') || ''); if (m && Number(m[1]) >= opts.items.length) { c.remove(); } }
    }
    const open = this.optionsOpen();
    const confirm = this.confirmSend();
    const rawJson = JSON.stringify(opts.items);
    this.paint(host, 'options|' + rawJson.length + ':' + hashText(rawJson) + '|' + pending + '|' + streaming + '|' + this.mode + '|' + open + '|' + confirm + '|' + slotted,
      <MsgPart kind="options"><MsgOptions items={opts.items} pending={pending} busy={streaming} confirmSend={confirm} mode={this.mode} onMode={(v) => this.setMode(v)} onPick={this.o.onPick} defaultOpen={open} slotted={slotted} /></MsgPart>);
  }

  /* ───── 消息内联生图组件（双来源共存：包裹符号 image###...### 与 SOLVE imagetags） ───── */
  private restoreHidden(el: Element): void {
    if (el.hasAttribute('data-kami-img-inline-wrap')) {
      const parent = el.parentNode;
      el.replaceWith(this.o.doc.createTextNode(el.textContent || ''));
      if (parent) { parent.normalize(); }
    } else {
      el.removeAttribute('data-kami-img-src-hidden');
      el.removeAttribute('data-kami-nocopy');
    }
  }
  private stripWrapperText(s: string, openDelim: string, closeDelim: string): string {
    if (!openDelim) { return s; }
    let out = s, from = 0;
    while (from < out.length) {
      const st = out.indexOf(openDelim, from);
      if (st < 0) { break; }
      const en = closeDelim ? out.indexOf(closeDelim, st + openDelim.length) : -1;
      if (en < 0) { break; }
      out = out.slice(0, st) + out.slice(en + closeDelim.length);
      from = st;
    }
    return out;
  }
  private wrapInlineWrappers(pEl: Element, openDelim: string, closeDelim: string, keepHidden: Set<Element>): void {
    if (!openDelim || !closeDelim) { return; }
    for (const existing of Array.from(pEl.querySelectorAll('[data-kami-img-inline-wrap]'))) {
      const t = existing.textContent || '';
      if (t.startsWith(openDelim) && t.endsWith(closeDelim)) { keepHidden.add(existing); }
    }
    const segs: Array<{ node: Text; start: number; end: number }> = [];
    let joined = '';
    const walker = this.o.doc.createTreeWalker(pEl, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n as Text;
      const hiddenAnc = t.parentElement?.closest('[data-kami-img-src-hidden]');
      if (hiddenAnc && hiddenAnc !== pEl && pEl.contains(hiddenAnc)) { continue; }
      const len = (t.nodeValue || '').length;
      if (!len) { continue; }
      segs.push({ node: t, start: joined.length, end: joined.length + len });
      joined += t.nodeValue || '';
    }
    if (!joined.includes(openDelim)) { return; }
    const ranges: Array<{ start: number; end: number }> = [];
    let cursor = 0;
    while (cursor < joined.length) {
      const st = joined.indexOf(openDelim, cursor);
      if (st < 0) { break; }
      const en = joined.indexOf(closeDelim, st + openDelim.length);
      if (en < 0) { break; }
      const end = en + closeDelim.length;
      ranges.push({ start: st, end });
      cursor = end;
    }
    if (!ranges.length) { return; }
    const slices: Array<{ segIdx: number; localStart: number; localEnd: number }> = [];
    for (const r of ranges) {
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i]!;
        if (seg.end <= r.start || seg.start >= r.end) { continue; }
        const localStart = Math.max(0, r.start - seg.start);
        const localEnd = Math.min(seg.end - seg.start, r.end - seg.start);
        if (localEnd > localStart) { slices.push({ segIdx: i, localStart, localEnd }); }
      }
    }
    slices.sort((a, b) => b.segIdx - a.segIdx || b.localStart - a.localStart);
    for (const sl of slices) {
      const node = segs[sl.segIdx]!.node;
      const len = (node.nodeValue || '').length;
      if (sl.localEnd < len) { node.splitText(sl.localEnd); }
      const target = sl.localStart > 0 ? node.splitText(sl.localStart) : node;
      const span = this.o.doc.createElement('span');
      span.setAttribute('data-kami-img-src-hidden', '');
      span.setAttribute('data-kami-nocopy', '');
      span.setAttribute('data-kami-img-inline-wrap', '');
      target.replaceWith(span);
      span.appendChild(target);
      keepHidden.add(span);
    }
  }
  private dropImages(text: HTMLElement): void {
    for (const h of Array.from(text.querySelectorAll('[data-kami-img-host]'))) {
      this.drop(h as HTMLElement);
    }
    for (const el of Array.from(text.querySelectorAll('[data-kami-img-inline-wrap]'))) {
      this.restoreHidden(el);
    }
    for (const el of Array.from(text.querySelectorAll('[data-kami-img-src-hidden]'))) {
      this.restoreHidden(el);
    }
    const parent = text.parentElement;
    if (parent) {
      for (const h of Array.from(parent.querySelectorAll(':scope > [data-kami-img-host]'))) {
        this.drop(h as HTMLElement);
      }
    }
  }
  private readonly hasImgNodes = new WeakSet<Element>();
  private readonly imageOwners = new WeakMap<HTMLElement, ImageSlotApi>();
  private images(text: HTMLElement, id: number, msg: TavernMessage, streaming: boolean, editing: boolean): void {
    if (editing) {
      if (this.hasImgNodes.has(text)) { this.dropImages(text); this.hasImgNodes.delete(text); }
      return;
    }
    const api = this.o.imageSlots ? this.o.imageSlots() : null;
    if (!api || !api.enabled()) {
      if (this.hasImgNodes.has(text)) { this.dropImages(text); this.hasImgNodes.delete(text); }
      return;
    }
    const wc = api.wrapperConfig();
    const mayHaveWrapper = !!(wc.enabled && wc.openDelim && msg.mes.includes(wc.openDelim));
    const slots = api.getFloorSlots(id, msg.mes);
    if (!mayHaveWrapper && !slots.wrapperBlocks.length && !slots.postprocItems.length) {
      if (this.hasImgNodes.has(text)) { this.dropImages(text); this.hasImgNodes.delete(text); }
      return;
    }
    this.hasImgNodes.add(text);
    const keepKeys = new Set<string>();
    const keepHidden = new Set<Element>();
    const mounted = new Map<HTMLElement, ImageSlotContext>();
    let tailAnchor: Element = text;
    const closeDelim = wc.closeDelim || '###';
    const paras = Array.from(text.querySelectorAll(':scope > p, :scope > div:not([data-kami-img-host]):not(.TH-render)')).filter((el) => !el.matches(EXTERNAL_IMG_SEL));

    /* 1) 包裹符号块：纯包裹段落整段隐藏；混有正文时仅隐藏包裹文本区间，不误藏正文 */
    if (wc.enabled && wc.openDelim && slots.wrapperBlocks.length) {
      let wrapCursor = 0;
      for (const pEl of paras) {
        const txt = pEl.textContent || '';
        if (!txt.includes(wc.openDelim)) { continue; }
        /* 只匹配本段落中出现的 wrapper 槽位 */
        const matched: ImageSlotContext[] = [];
        while (wrapCursor < slots.wrapperBlocks.length) {
          const b = slots.wrapperBlocks[wrapCursor]!;
          const rawShort = b.parsed.scene.slice(0, 12);
          if (txt.includes(wc.openDelim) && (!rawShort || txt.includes(rawShort) || wrapCursor === 0 || paras.length === 1)) {
            matched.push(b); wrapCursor++;
            if (txt.split(wc.openDelim).length - 1 <= matched.length) { break; }
          } else {
            break;
          }
        }
        if (matched.length) {
          const firstTitle = (matched[0]?.title || '').trim();
          const hasProse = this.stripWrapperText(txt, wc.openDelim, closeDelim).trim().length > 0;
          if (!hasProse) {
            if (!pEl.hasAttribute('data-kami-img-src-hidden')) { pEl.setAttribute('data-kami-img-src-hidden', ''); }
            if (!pEl.hasAttribute('data-kami-nocopy')) { pEl.setAttribute('data-kami-nocopy', ''); }
            keepHidden.add(pEl);
          } else {
            this.wrapInlineWrappers(pEl, wc.openDelim, closeDelim, keepHidden);
            if (firstTitle) {
              for (const fn of Array.from(pEl.querySelectorAll('font'))) {
                const ft = (fn.textContent || '').replace(/\s+/g, ' ').trim();
                if (ft === firstTitle) {
                  if (!fn.hasAttribute('data-kami-img-src-hidden')) { fn.setAttribute('data-kami-img-src-hidden', ''); }
                  if (!fn.hasAttribute('data-kami-nocopy')) { fn.setAttribute('data-kami-nocopy', ''); }
                  keepHidden.add(fn);
                }
              }
            }
          }
          if (firstTitle) {
            const prevEl = pEl.previousElementSibling;
            if (prevEl && !prevEl.hasAttribute('data-kami-img-host')) {
              const prevTxt = (prevEl.textContent || '').replace(/\s+/g, ' ').trim();
              if (prevTxt === firstTitle && (prevEl.tagName === 'FONT' || !!prevEl.querySelector('font'))) {
                if (!prevEl.hasAttribute('data-kami-img-src-hidden')) { prevEl.setAttribute('data-kami-img-src-hidden', ''); }
                if (!prevEl.hasAttribute('data-kami-nocopy')) { prevEl.setAttribute('data-kami-nocopy', ''); }
                keepHidden.add(prevEl);
              }
            }
          }
          let anchor: Element = pEl;
          for (const sl of matched) {
            keepKeys.add(sl.slotKey);
            let h = text.querySelector('[data-kami-img-host="' + sl.slotKey.replace(/"/g, '\\"') + '"]') as HTMLElement | null;
            if (!h) {
              h = this.o.doc.createElement('div');
              h.setAttribute('data-kami-img-host', sl.slotKey);
              h.setAttribute('data-kami-nocopy', '');
              anchor.after(h);
            }
            anchor = h;
            mounted.set(h, sl);
          }
        }
      }
      /* 兜底：若酒馆 HTML 合并导致未在单段落内定位到，挂在 .mes_text 末尾；
         但若本楼已由第三方生图插件渲染卡片/按钮（如智绘姬/TSP/RBQ-Draw/绒布球替换了 image### 文本），则避让，绝不在末尾重复堆卡 */
      const hasExternalImg = !!text.querySelector(EXTERNAL_IMG_SEL) || !!(text.parentElement && text.parentElement.querySelector(':scope > .rbq-cards .rbq-card, :scope > .st-scene-trigger-inline-wrap, :scope > .rbq-sdt-card'));
      if (!hasExternalImg) {
        while (wrapCursor < slots.wrapperBlocks.length) {
          const sl = slots.wrapperBlocks[wrapCursor++]!;
          keepKeys.add(sl.slotKey);
          const parent = text.parentElement!;
          let h = parent.querySelector(':scope > [data-kami-img-host="' + sl.slotKey.replace(/"/g, '\\"') + '"]') as HTMLElement | null;
          if (!h) {
            h = this.o.doc.createElement('div');
            h.setAttribute('data-kami-img-host', sl.slotKey);
            h.setAttribute('data-kami-nocopy', '');
            tailAnchor.after(h);
          }
          tailAnchor = h;
          mounted.set(h, sl);
        }
      }
    }

    /* 2) 二次处理 SOLVE imagetags：按精确 anchor.quote -> 去标点空白归一化模糊匹配 -> anchor.p -> 文末挂接（不改原文） */
    const cleanParas = paras.filter((el) => !el.hasAttribute('data-kami-img-src-hidden'));
    const normQuote = (s: string): string => s.replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase();
    for (const sl of slots.postprocItems) {
      keepKeys.add(sl.slotKey);
      let target: Element | null = null;
      if (sl.anchor?.quote) {
        const q = sl.anchor.quote;
        target = cleanParas.find((el) => (el.textContent || '').includes(q)) || null;
        if (!target) {
          const nq = normQuote(q);
          if (nq.length >= 4) {
            target = cleanParas.find((el) => normQuote(el.textContent || '').includes(nq)) || null;
          }
        }
      }
      if (!target && sl.anchor?.p && sl.anchor.p >= 1 && cleanParas.length) {
        target = cleanParas[Math.min(cleanParas.length - 1, sl.anchor.p - 1)] || null;
      }
      const hostParent = target ? target.parentElement! : text.parentElement!;
      let h = hostParent.querySelector('[data-kami-img-host="' + sl.slotKey.replace(/"/g, '\\"') + '"]') as HTMLElement | null;
      if (!h) {
        h = this.o.doc.createElement('div');
        h.setAttribute('data-kami-img-host', sl.slotKey);
        h.setAttribute('data-kami-nocopy', '');
        if (target) { target.after(h); } else { tailAnchor.after(h); tailAnchor = h; }
      } else if (!target) {
        tailAnchor = h;
      }
      mounted.set(h, sl);
    }

    /* 还原已失效的隐藏包裹元素/段落 */
    for (const el of Array.from(text.querySelectorAll('[data-kami-img-src-hidden]'))) {
      if (!keepHidden.has(el)) { this.restoreHidden(el); }
    }
    /* 清理失效的旧插图宿主 */
    for (const h of Array.from(text.querySelectorAll('[data-kami-img-host]'))) {
      const k = h.getAttribute('data-kami-img-host') || '';
      if (!keepKeys.has(k)) { this.drop(h as HTMLElement); }
    }
    const parent = text.parentElement;
    if (parent) {
      for (const h of Array.from(parent.querySelectorAll(':scope > [data-kami-img-host]'))) {
        const k = h.getAttribute('data-kami-img-host') || '';
        if (!keepKeys.has(k)) { this.drop(h as HTMLElement); }
      }
    }
    /* 按消息内真实自上而下的视觉 DOM 顺序统一编号并渲染 */
    const ordered: HTMLElement[] = [];
    const seen = new Set<HTMLElement>();
    for (const el of Array.from(text.querySelectorAll('[data-kami-img-host]'))) {
      const he = el as HTMLElement;
      if (mounted.has(he) && !seen.has(he)) { seen.add(he); ordered.push(he); }
    }
    if (parent) {
      for (const el of Array.from(parent.querySelectorAll(':scope > [data-kami-img-host]'))) {
        const he = el as HTMLElement;
        if (mounted.has(he) && !seen.has(he)) { seen.add(he); ordered.push(he); }
      }
    }
    const total = ordered.length;
    const portal = this.o.dialogPortal ? this.o.dialogPortal() : null;
    for (let i = 0; i < total; i++) {
      const h = ordered[i]!;
      const sl = mounted.get(h)!;
      const seq = i + 1;
      // 切预设时楼号和内容可以不变，但旧服务已撤销图片地址，必须重新订阅。
      if (this.imageOwners.get(h) !== api) {
        this.imageOwners.set(h, api);
        const surface = this.surfaces.get(h);
        if (surface) surface.last = '';
      }
      this.paint(h, 'img|' + sl.slotKey + '|' + seq + '/' + total + '|' + hashText(JSON.stringify(sl)), <MsgImageCard api={api} slot={sl} seq={seq} total={total} dialogPortal={portal} />);
    }
    if (!keepKeys.size && !keepHidden.size) { this.hasImgNodes.delete(text); }
    if (!streaming) { api.maybeAutoTriggerFloor(id, slots); }
  }

  /* ───── 断点续写（仅最新 AI 楼层，随皮肤与主题同步） ───── */
  private resume(text: HTMLElement, id: number, eligible: boolean): void {
    const api = this.o.resumeBar ? this.o.resumeBar() : null;
    if (!api || !eligible) { this.dropKind(text, 'resume'); return; }
    const snap = api.snapshot(id);
    if (!snap || snap.mode === 'hidden') { this.dropKind(text, 'resume'); return; }
    const host = this.hostFor(text, 'resume');
    if (!host.hasAttribute('data-kami-nocopy')) { host.setAttribute('data-kami-nocopy', ''); }
    if (!host.hasAttribute('data-kami-resume-bar')) { host.setAttribute('data-kami-resume-bar', '1'); }
    this.paint(host, 'resume|' + snap.sig, <MsgPart kind="resume"><MsgResume api={api} mesId={id} /></MsgPart>);
  }

  /* ───── 看板娘行（只有最新一条，在行动选项之后）：装饰，皮肤不启用时是空的 ───── */
  private sign(text: HTMLElement, latest: boolean, face: 'think' | 'done' | 'oops'): void {
    if (!latest) { this.dropKind(text, 'sign'); return; }
    const host = this.hostFor(text, 'sign');
    this.paint(host, 'sign|' + face, <MsgSign face={face} />);
  }

  private paint(host: HTMLElement, key: string, node: React.ReactNode, body = false): void {
    let s = this.surfaces.get(host);
    if (!s) {
      const m = mountSurface(host, this.o);
      const surface = m.shadow.querySelector('[data-k-surface]');
      if (surface) { surface.setAttribute('data-k-colors', this.colors()); }
      s = {
        host, surface, render: m.render, last: '', body,
        dispose: () => {
          try { m.root.unmount(); } catch (e) { /* 已卸载 */ }
          if (m.off) { m.off(); }
          m.detach();
          /* .mes_text 的影子树去不掉：只留一个空 slot，显示与没有影子树时一样 */
          if (body && host.shadowRoot) { host.shadowRoot.replaceChildren(host.ownerDocument.createElement('slot')); }
        }
      };
      this.surfaces.set(host, s);
      this.mounts++;
    }
    s.node = node;
    if (s.last === key) { return; }
    s.last = key;
    this.paints++;
    s.render(node);
  }

  private drop(host: HTMLElement): void {
    const s = this.surfaces.get(host);
    if (s) { s.dispose(); this.surfaces.delete(host); }
    host.remove();
  }

  private setMode(v: OptionMode): void {
    this.mode = v;
    try {
      if (this.o.saveMode) { this.o.saveMode(v); }
      else {
        const ls = this.o.doc.defaultView!.localStorage;
        ls.setItem('kami-option-mode', v);
        if (v === 'fill' || v === 'send') { ls.setItem('kami.options.mode', v); }
      }
    } catch (e) { /* 无痕模式 */ }
    this.refresh();
  }

  /** 皮肤属性变化：同步到所有渲染面根、必要时重建内容样式。
   *  属性/配色变化只改根元素，不重排正文；图标与文案映射变化才用上次的节点重渲染各面。
   *  不再清空渲染键、不再整聊天重扫——皮肤切换通常只换令牌，消息内容与 DOM 完全没变。 */
  refreshAttrs(): void {
    if (this.stopped) { return; }
    const a = this.o.attrs ? this.o.attrs() : {};
    const c = this.colors();
    const aKey = JSON.stringify(a);
    let iconKey = '';
    try { iconKey = JSON.stringify(this.o.icons ? this.o.icons() : {}); } catch (e) { iconKey = ''; }
    const attrsChanged = aKey !== this.lastAttrs;
    const iconsChanged = !this.iconsSeen || iconKey !== this.lastIcons;
    const colorsChanged = c !== this.lastColors;
    this.lastAttrs = aKey;
    this.lastIcons = iconKey;
    this.lastColors = c;
    this.iconsSeen = true;
    if (attrsChanged || colorsChanged) {
      for (const s of this.surfaces.values()) {
        if (!s.surface) { continue; }
        if (attrsChanged) {
          for (const [n, v] of Object.entries(a)) { if (s.surface.getAttribute(n) !== v) { s.surface.setAttribute(n, v); } }
        }
        if (s.surface.getAttribute('data-k-colors') !== c) { s.surface.setAttribute('data-k-colors', c); }
      }
    }
    if (iconsChanged) {
      /* 图标映射经 React 上下文下发，只重渲染已有渲染面（同一份节点、同一渲染键）才能可靠换图标；
         不重扫楼层、不重新解析正文。单个面重渲染失败时清掉它的键，下次扫描会重建。 */
      for (const s of this.surfaces.values()) {
        if (s.node === undefined) { continue; }
        try { s.render(s.node); this.paints++; } catch (e) { s.last = ''; }
      }
    }
    this.bodyStyle();
  }

  get size(): number { return this.surfaces.size; }

  stop(): void {
    this.stopped = true;
    this.scheduled = false;
    if (this.observer) { this.observer.disconnect(); this.observer = null; }
    if (this.timer) { try { this.o.doc.defaultView!.clearTimeout(this.timer); } catch (e) { /* 已卸载 */ } this.timer = 0; this.scheduled = false; }
    try { this.o.doc.defaultView!.removeEventListener('storage', this.onStorage); } catch (e) { /* 已卸载 */ }
    for (const s of this.surfaces.values()) { s.dispose(); }
    this.surfaces.clear();
    this.lastAttrs = '';
    this.lastIcons = '';
    this.lastColors = '';
    this.iconsSeen = false;
    this.lastBodyKey = '';
    const chat = this.o.chat();
    if (chat) {
      for (const el of Array.from(chat.querySelectorAll('.mes_text[' + TEXT_ATTR + ']'))) { unmarkBody(el); }
      for (const host of Array.from(chat.querySelectorAll('[' + HOST_ATTR + ']'))) { host.remove(); }
      for (const host of Array.from(chat.querySelectorAll('[data-kami-img-host]'))) { host.remove(); }
      for (const el of Array.from(chat.querySelectorAll('[data-kami-img-src-hidden]'))) { el.removeAttribute('data-kami-img-src-hidden'); el.removeAttribute('data-kami-nocopy'); }
      for (const el of Array.from(chat.querySelectorAll('[' + HIDE_ATTR + ']'))) { this.restoreTh(el); }
      for (const el of Array.from(chat.querySelectorAll('[' + NATIVE_THINK + '], [' + MES_ATTR + '], [' + BODY_ATTR + '], [' + THINK_EDIT + ']'))) {
        el.removeAttribute(NATIVE_THINK); el.removeAttribute(MES_ATTR); el.removeAttribute(BODY_ATTR); el.removeAttribute(THINK_EDIT);
      }
    }
    for (const sid of [STYLE_ID, BODY_STYLE_ID]) { const st = this.o.doc.getElementById(sid); if (st) { st.remove(); } }
    this.weatherCache.clear();
    if (this.lastWeatherKey !== '') {
      this.lastWeatherKey = '';
      try { this.o.onSceneWeather?.(null); } catch (e) { /* 已释放 */ }
    }
  }
}
