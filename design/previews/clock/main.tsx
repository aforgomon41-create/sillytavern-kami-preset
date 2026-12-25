import * as React from 'react';
import { createRuntime } from '../../../src/frontend/runtime/index';
import type { SkinEntry } from '../../../src/frontend/skin-engine/manager';
import { DS_CSS } from '../../../src/frontend/ds/styles';
import { SceneClock } from '../../../src/frontend/message/SceneClock';
import { parseSceneClockFromRaw, SCENE_WEATHER_GROUPS, SCENE_CLOCK_PROMPT_ID } from '../../../src/frontend/message/scene-clock';
import skinsJson from '../../../.cache/frontend/skins.json';
import clockCss from './clock.css';

const SKINS = skinsJson as unknown as SkinEntry[];
const rt = createRuntime(window);
const q = new URLSearchParams(location.search);

function initialSkin(): string {
  const id = q.get('skin') || '';
  return SKINS.some((e) => e.manifest.id === id) ? id : 'horizon';
}
function initialScheme(skinId: string): 'light' | 'dark' {
  const s = q.get('scheme');
  if (s === 'light' || s === 'dark') { return s; }
  const e = SKINS.find((x) => x.manifest.id === skinId);
  return e && e.manifest.defaultScheme === 'dark' ? 'dark' : 'light';
}

function applySkin(skinId: string, scheme: 'light' | 'dark'): void {
  const entry = SKINS.find((e) => e.manifest.id === skinId) || SKINS[0]!;
  rt.applySkin(entry.manifest, { scheme, density: 'cozy', motion: 'full', fontScale: 1 }, entry.css ? { skinCss: entry.css, ...(entry.assetUrls ? { assetUrls: entry.assetUrls } : {}) } : {});
}

const SAMPLES = [
  { id: 'sun', label: '晴昼', raw: '<out_body><introduction><!-- 奈亚子做前锋了~ -->\n<scene_state>{"历法":"公历","年":2026,"月":9,"日":14,"星期":"周一","节日":"","时":12,"分":30,"区域":"东海之滨","地点":"观潮台 · 东侧露台","天气":"晴","温度":29}</scene_state></introduction><content>\u3000\u3000天幕干净得没有一丝云，海面反射着细碎的光。风从东边吹过来，带着晒暖的盐味。</content></out_body>' },
  { id: 'rain', label: '小雨 · 平安夜', raw: '<out_body><introduction><scene_state>{"历法":"公历","年":2026,"月":12,"日":24,"星期":"周四","节日":"平安夜","时":22,"分":47,"区域":"老城区","地点":"旧校舍 · 二楼走廊","天气":"小雨","温度":14}</scene_state></introduction><content>\u3000\u3000走廊尽头的声控灯闪了两下，终于还是暗了下去。窗外的雨丝斜斜划过玻璃，把操场上的路灯揉成一团模糊的暖黄。</content></out_body>' },
  { id: 'ancient', label: '古风 · 风雪', raw: '<out_body><introduction><scene_state>{"历法":"农历","年":"景和三年","月":"冬月","日":"廿三","星期":"休沐日","节日":"冬至","时":"戌时","分":"三刻","区域":"北境 · 朔州","地点":"悦来客栈 · 天字号房","天气":"风雪大作","温度":"零下八度"}</scene_state></introduction><content>\u3000\u3000窗纸被风顶得微微鼓起，又落回去。店小二应声退下，桌上那盏油灯的灯芯轻轻一爆。</content></out_body>' },
  { id: 'fantasy', label: '奇幻 · 浓雾', raw: '<out_body><introduction><scene_state>{"历法":"帝国历","年":1024,"月":"霜月","日":17,"星期":"火之日","节日":"点灯节","时":"子夜钟响后","分":"","区域":"下城区","地点":"旧钟楼 · 齿轮室","天气":"浓雾","温度":"微寒"}</scene_state></introduction><content>\u3000\u3000黄铜齿轮在头顶缓慢咬合，雾从百叶窗的缝隙里渗进来，混着灯油和冷铁的气味。</content></out_body>' },
  { id: 'aurora', label: '天象 · 极光', raw: '<out_body><introduction><scene_state>{"历法":"公历","年":2027,"月":3,"日":2,"星期":"周三","节日":"","时":0,"分":12,"区域":"极北冰原","地点":"冰湖营地","天气":"极光","温度":-24}</scene_state></introduction><content>\u3000\u3000绿色的光带在天幕上缓慢展开，冰面映出细碎的光。</content></out_body>' },
  { id: 'other', label: '兜底 · 其他现象', raw: '<out_body><introduction><scene_state>{"历法":"星穹历","年":407,"月":"雾月","日":9,"星期":"","节日":"","时":18,"分":"","区域":"碎星带","地点":"第 7 号观测站","天气":"其他：荧光孢子雨","温度":"微凉"}</scene_state></introduction><content>\u3000\u3000舷窗外飘起细碎的光点，像一场不会落地的雪。</content></out_body>' },
  { id: 'sparse', label: '缺字段 · 只记钟点', raw: '<out_body><introduction><scene_state>{"历法":"公历","年":2026,"月":12,"日":23,"时":22,"天气":"小雨"}</scene_state></introduction><content>\u3000\u3000夜色沉下来，走廊里只剩雨声。</content></out_body>' },
  { id: 'dateonly', label: '缺时刻 · 只记日期', raw: '<out_body><introduction><scene_state>{"历法":"公历","年":2026,"月":12,"日":23,"星期":"周三","区域":"老城区","地点":"旧图书馆 · 阅览室","天气":"阴","温度":9}</scene_state></introduction><content>\u3000\u3000午后的云压得很低，阅览室里只亮着几盏旧台灯。</content></out_body>' },
  { id: 'metaonly', label: '极简 · 只有天气地点', raw: '<out_body><introduction><scene_state>{"区域":"渡口","地点":"老渡口 · 候船亭","天气":"微风","温度":18}</scene_state></introduction><content>\u3000\u3000江面很平，风从芦苇荡里穿过来，带着潮湿的水汽。</content></out_body>' },
  { id: 'long', label: '长文本压力', raw: '<out_body><introduction><scene_state>{"历法":"天穹星历 · 第三纪元修订","年":"星陨一千零二十四年","月":"霜降之月","日":"第二十七日","星期":"空寂之日","节日":"双月同辉祭","时":"子夜钟声敲响之后","分":"第二刻","区域":"艾瑟兰大陆 · 北境冰原 · 灰烬关隘","地点":"断誓塔地下的旧观星台 · 西侧回廊尽头","天气":"风雪交加，能见度极低","温度":"零下二十一度"}</scene_state></introduction><content>\u3000\u3000星图上的银线已经黯淡，风雪从残破的穹顶落进来。</content></out_body>' }
].map((s) => ({ ...s, data: parseSceneClockFromRaw(s.raw) }));

function App(): React.JSX.Element {
  const [skinId, setSkinId] = React.useState(initialSkin);
  const [scheme, setScheme] = React.useState<'light' | 'dark'>(() => initialScheme(initialSkin()));
  const [layout, setLayout] = React.useState<'embed' | 'fallback'>(() => q.get('layout') === 'fallback' ? 'fallback' : 'embed');
  const [width, setWidth] = React.useState<'desktop' | 'mobile'>(() => q.get('width') === 'mobile' ? 'mobile' : 'desktop');
  const [sampleId, setSampleId] = React.useState(() => SAMPLES.some((s) => s.id === q.get('sample')) ? q.get('sample')! : 'rain');
  const [taskEnabled, setTaskEnabled] = React.useState(true);
  const entry = SKINS.find((e) => e.manifest.id === skinId) || SKINS[0]!;
  const sample = SAMPLES.find((s) => s.id === sampleId) || SAMPLES[1]!;

  React.useEffect(() => {
    applySkin(skinId, scheme);
    document.title = '场景时计（方案 5）· ' + entry.manifest.name;
  }, [skinId, scheme, entry.manifest.name]);

  const groups: Array<{ name: string; items: SkinEntry[] }> = [];
  for (const e of SKINS) {
    const name = e.manifest.series?.name || '默认';
    let g = groups.find((x) => x.name === name);
    if (!g) { g = { name, items: [] }; groups.push(g); }
    g.items.push(e);
  }

  return (
    <div className="pv" data-k-level="bg">
      <style>{DS_CSS}</style>
      <style>{clockCss}</style>
      <div className="pv-bar" data-k-level="surface-1">
        <div className="pv-brand"><span className="pv-dot" /><b>场景时计</b><span>方案 5 · 书眉编目 · 双行居中（正式组件同源预览）</span></div>
        <label>皮肤 <select value={skinId} onChange={(e) => { const id = e.target.value; setSkinId(id); const s = SKINS.find((x) => x.manifest.id === id); setScheme(s && s.manifest.defaultScheme === 'dark' ? 'dark' : 'light'); }}>
          {groups.map((g) => <optgroup key={g.name} label={g.name}>{g.items.map((it) => <option key={it.manifest.id} value={it.manifest.id}>{it.manifest.name}</option>)}</optgroup>)}
        </select></label>
        <div className="pv-seg"><button data-on={scheme === 'light'} onClick={() => setScheme('light')}>浅色</button><button data-on={scheme === 'dark'} onClick={() => setScheme('dark')}>深色</button></div>
        <div className="pv-seg"><button data-on={layout === 'embed'} onClick={() => setLayout('embed')}>正文内嵌</button><button data-on={layout === 'fallback'} onClick={() => setLayout('fallback')}>关闭兜底</button></div>
        <div className="pv-seg"><button data-on={width === 'desktop'} onClick={() => setWidth('desktop')}>桌面</button><button data-on={width === 'mobile'} onClick={() => setWidth('mobile')}>手机</button></div>
        <div className="pv-seg"><button data-on={taskEnabled} onClick={() => setTaskEnabled(!taskEnabled)}>条目{taskEnabled ? '开启' : '关闭'}</button></div>
      </div>
      <div className="pv-main">
        <div className="pv-samples">
          {SAMPLES.map((s) => <button key={s.id} data-on={sampleId === s.id} onClick={() => setSampleId(s.id)}>{s.label}</button>)}
        </div>
        <div className="pv-chat" data-width={width}>
          <div className="pv-ai">
            <div className="pv-avatar">奈</div>
            <div className="pv-ai-body">
              <div className="pv-name">奈亚子</div>
              {layout === 'embed' ? (
                <div className="pv-body-head"><span>{(sample.raw.split('<content>')[1] || '').split('</content>')[0]?.length || 0} 字</span><span className="pv-muted">看原文 · 复制正文</span></div>
              ) : null}
              {taskEnabled && sample.data ? <SceneClock fields={sample.data} /> : null}
              <p className="pv-prose">{(sample.raw.split('<content>')[1] || '').split('</content>')[0]}</p>
            </div>
          </div>
        </div>
        <h3 className="pv-h3">全部样张横向对比</h3>
        <div className="pv-grid">
          {SAMPLES.map((s) => (
            <div key={s.id} className="pv-card">
              <div className="pv-card-title">{s.label}</div>
              {s.data ? <SceneClock fields={s.data} /> : null}
            </div>
          ))}
        </div>
        <div className="pv-foot">预设条目：{SCENE_CLOCK_PROMPT_ID}（{taskEnabled ? '当前模拟开启' : '当前模拟关闭，时计隐藏'}）· 天气标准词表共 {SCENE_WEATHER_GROUPS.length} 组 {SCENE_WEATHER_GROUPS.reduce((n, g) => n + g.words.length, 0)} 词，兜底「其他 / 其他：现象名」。</div>
      </div>
    </div>
  );
}

rt.layer().open('clock-preview', <App />);
document.getElementById('boot')?.remove();