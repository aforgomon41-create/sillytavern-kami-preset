/**
 * 「场景时计」预览前端（审阅用，尚未接入正式预设与消息前端）。
 * - 真实皮肤：直接读打包好的全部 38 套皮肤（.cache/frontend/skins.json），可切皮肤与浅/深配色；
 * - 两种挂载：正文前端开启时嵌在正文头部下方 / 正文前端关闭时作为兜底挂在正文上方；
 * - 8 组场景样张：公历与农历、数字钟点与时辰、缺字段、只有日期、只有地点天气、长文本与全空；
 * - 数据模型：`<scene_state>{...}</scene_state>` JSON（12 个字段），全部允许字符串、数字、空值或缺失。
 */
import * as React from 'react';
import { createRuntime } from '../../../src/frontend/runtime/index';
import type { SkinEntry } from '../../../src/frontend/skin-engine/manager';
import skinsJson from '../../../.cache/frontend/skins.json';
import { SCENES } from './samples';
import { SceneClock, normalizeScene } from './SceneClock';
import clockCss from './clock.css';

const SKINS = skinsJson as unknown as SkinEntry[];
const rt = createRuntime(window);
const q = new URLSearchParams(location.search);
type Layout = 'embed' | 'fallback';
type Width = 'desktop' | 'mobile';
const DEFAULT_SKIN = 'horizon';

function initialSkin(): string {
  const id = q.get('skin') || '';
  return SKINS.some((e) => e.manifest.id === id) ? id : DEFAULT_SKIN;
}
function initialScheme(skinId: string): 'light' | 'dark' {
  const s = q.get('scheme');
  if (s === 'light' || s === 'dark') { return s; }
  const e = SKINS.find((x) => x.manifest.id === skinId);
  return e && e.manifest.defaultScheme === 'dark' ? 'dark' : 'light';
}

interface SkinGroup { name: string; items: SkinEntry[] }
function skinGroups(): SkinGroup[] {
  const out: SkinGroup[] = [];
  for (const e of SKINS) {
    const name = e.manifest.series?.name || '默认';
    let g = out.find((x) => x.name === name);
    if (!g) { g = { name, items: [] }; out.push(g); }
    g.items.push(e);
  }
  return out;
}
const GROUPS = skinGroups();

function applySkin(skinId: string, scheme: 'light' | 'dark'): void {
  const entry = SKINS.find((e) => e.manifest.id === skinId) || SKINS[0]!;
  rt.applySkin(entry.manifest, { scheme, density: 'cozy', motion: 'full', fontScale: 1 }, { skinCss: entry.css, assetUrls: entry.assetUrls });
}

function CodeIcon(): React.JSX.Element {
  return <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 4 2.6 8 6 12M10 4l3.4 4L10 12" /></svg>;
}
function CopyIcon(): React.JSX.Element {
  return <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="7" height="7" rx="1.3" /><path d="M3.5 10V4.2c0-.7.5-1.2 1.2-1.2H10" /></svg>;
}

function App(): React.JSX.Element {
  const [skinId, setSkinId] = React.useState(initialSkin);
  const [scheme, setScheme] = React.useState<'light' | 'dark'>(() => initialScheme(initialSkin()));
  const [layout, setLayout] = React.useState<Layout>(() => (q.get('layout') === 'fallback' ? 'fallback' : 'embed'));
  const [width, setWidth] = React.useState<Width>(() => (q.get('width') === 'mobile' ? 'mobile' : 'desktop'));
  const [sampleId, setSampleId] = React.useState(() => (SCENES.some((s) => s.id === q.get('sample')) ? q.get('sample')! : SCENES[0]!.id));
  const entry = SKINS.find((e) => e.manifest.id === skinId) || SKINS[0]!;
  const sample = SCENES.find((s) => s.id === sampleId) || SCENES[0]!;
  const hasClock = !!normalizeScene(sample.data);

  React.useEffect(() => {
    applySkin(skinId, scheme);
    document.title = '场景时计 · ' + entry.manifest.name + ' · 预览';
  }, [skinId, scheme, entry.manifest.name]);

  React.useEffect(() => {
    try {
      const p = new URLSearchParams();
      p.set('skin', skinId); p.set('scheme', scheme); p.set('layout', layout);
      if (width === 'mobile') { p.set('width', 'mobile'); }
      p.set('sample', sampleId);
      history.replaceState(null, '', '?' + p.toString());
    } catch (e) { /* file:// 或旧浏览器 */ }
  }, [skinId, scheme, layout, width, sampleId]);

  const changeSkin = (id: string): void => {
    setSkinId(id);
    const next = SKINS.find((e) => e.manifest.id === id);
    setScheme(next && next.manifest.defaultScheme === 'dark' ? 'dark' : 'light');
  };
  const pickSample = (id: string, scrollTop: boolean): void => {
    setSampleId(id);
    if (scrollTop) {
      try {
        const host = document.querySelector('kami-layer') as HTMLElement | null;
        host?.shadowRoot?.querySelector<HTMLElement>('.pv')?.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (e) { /* 忽略 */ }
    }
  };

  return (
    <div className="pv" data-k-level="bg">
      <style>{clockCss}</style>
      <div className="pv-bar" data-k-level="surface-1">
        <div className="pv-bar-in">
          <div className="pv-brand">
            <span className="pv-brand-dot" aria-hidden="true" />
            <span className="pv-brand-title">场景时计</span>
            <span className="pv-brand-sub">预览稿</span>
          </div>
          <div className="pv-group">
            <span className="pv-lab">皮肤</span>
            <span className="pv-selectwrap">
              <select className="pv-select" aria-label="皮肤" value={skinId} onChange={(e) => changeSkin(e.target.value)}>
                {GROUPS.map((g) => (
                  <optgroup key={g.name} label={g.name}>
                    {g.items.map((it) => <option key={it.manifest.id} value={it.manifest.id}>{it.manifest.name} · {it.manifest.id}</option>)}
                  </optgroup>
                ))}
              </select>
            </span>
          </div>
          <div className="pv-group">
            <span className="pv-lab">配色</span>
            <div className="pv-seg" role="group" aria-label="配色">
              <button type="button" data-on={scheme === 'light' ? '1' : '0'} aria-pressed={scheme === 'light'} onClick={() => setScheme('light')}>浅色</button>
              <button type="button" data-on={scheme === 'dark' ? '1' : '0'} aria-pressed={scheme === 'dark'} onClick={() => setScheme('dark')}>深色</button>
            </div>
          </div>
          <div className="pv-group">
            <span className="pv-lab">正文前端</span>
            <div className="pv-seg" role="group" aria-label="正文前端">
              <button type="button" data-on={layout === 'embed' ? '1' : '0'} aria-pressed={layout === 'embed'} onClick={() => setLayout('embed')}>开启 · 内嵌</button>
              <button type="button" data-on={layout === 'fallback' ? '1' : '0'} aria-pressed={layout === 'fallback'} onClick={() => setLayout('fallback')}>关闭 · 兜底</button>
            </div>
          </div>
          <div className="pv-group">
            <span className="pv-lab">宽度</span>
            <div className="pv-seg" role="group" aria-label="宽度">
              <button type="button" data-on={width === 'desktop' ? '1' : '0'} aria-pressed={width === 'desktop'} onClick={() => setWidth('desktop')}>桌面</button>
              <button type="button" data-on={width === 'mobile' ? '1' : '0'} aria-pressed={width === 'mobile'} onClick={() => setWidth('mobile')}>手机</button>
            </div>
          </div>
          <div className="pv-group">
            <span className="pv-lab">场景</span>
            <span className="pv-selectwrap">
              <select className="pv-select" aria-label="场景" value={sampleId} onChange={(e) => pickSample(e.target.value, false)}>
                {SCENES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </span>
          </div>
        </div>
      </div>

      <div className="pv-main">
        <div className="pv-note">
          <span className="pv-note-dot" aria-hidden="true" />
          {layout === 'embed' ? (
            <><b>正文前端 · 开启</b><span>时计像题记一样融在正文开头，取自本楼自己的 introduction JSON</span></>
          ) : (
            <><b>正文前端 · 关闭</b><span>同一题记作为兜底，独立浮在正文上方；没有卡片底和边框</span></>
          )}
        </div>

        <div className="pv-chat" data-width={width}>
          <div className="pv-user">{sample.user}</div>
          <div className="pv-ai">
            <div className="pv-avatar" aria-hidden="true">奈</div>
            <div className="pv-ai-body">
              <div className="pv-name-row"><span className="pv-name">奈亚子</span><span className="pv-ai-role">AI 回复</span></div>
              {layout === 'embed' ? (
                <div className="pv-body">
                  <div className="pv-body-head" aria-hidden="true">
                    <span className="pv-count">{sample.prose.join('').length} 字</span>
                    <span className="pv-tools"><span className="pv-tool"><CodeIcon />看原文</span><span className="pv-tool"><CopyIcon />复制</span></span>
                  </div>
                  <SceneClock data={sample.data} />
                  <div className="pv-prose">{sample.prose.map((p, i) => <p key={i}>{p}</p>)}</div>
                </div>
              ) : (
                <div className="pv-body pv-body--fallback">
                  <SceneClock data={sample.data} />
                  <div className="pv-prose">{sample.prose.map((p, i) => <p key={i}>{p}</p>)}</div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="pv-gallery">
          <div className="pv-gallery-head">
            <h2 className="pv-gallery-title">字段样张</h2>
            <span className="pv-gallery-sub">点击任意样张切换上方对话；三种画面语言随历法与时刻切换，无卡片底，直接融进背景。</span>
          </div>
          <div className="pv-fields"><b>12 个字段</b>：历法 · 年 · 月 · 日 · 星期 · 节日 · 时 · 分 · 区域 · 地点 · 天气 · 温度；均可为空或字符串，数字也可直接写。</div>
          <div className="pv-grid">
            {SCENES.map((s) => {
              const ok = !!normalizeScene(s.data);
              return (
                <div key={s.id} role="button" tabIndex={0} className="pv-spec" aria-pressed={sampleId === s.id} onClick={() => pickSample(s.id, true)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickSample(s.id, true); } }}>
                  <span className="pv-spec-label"><span className="pv-spec-name">{s.name}</span><span className="pv-spec-tag">{s.tag}</span></span>
                  {ok ? <SceneClock data={s.data} /> : (
                    <span className="pv-empty"><b>全字段为空 · 不渲染</b><span>{s.note}</span></span>
                  )}
                </div>
              );
            })}
          </div>
          <details className="pv-json">
            <summary>查看当前样张的 <b>introduction JSON</b>（{hasClock ? '12 字段 · 部分可空' : '全部为空'}）</summary>
            <pre>{JSON.stringify(sample.data, null, 2)}</pre>
          </details>
          <div className="pv-foot">预览稿 · 尚未接入正式预设与消息前端。真实接入时，这段 JSON 写在每条 AI 回复的 &lt;introduction&gt; 里，由前端直接解析本楼原文；不经过 SOLVE。时计本身不画卡片底，直接融进所在消息或皮肤的底色、纹理与环境光。</div>
        </div>
      </div>
    </div>
  );
}

rt.layer().open('clock-preview', <App />);
document.getElementById('boot')?.remove();
