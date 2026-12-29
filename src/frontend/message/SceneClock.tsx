/**
 * 场景时计组件（方案 5 · 书眉编目 · 双行居中）：
 * - 纯透明、无卡片底、无圆角容器、无背景色雾，仅上下两道极细发丝线；
 * - 第一行只放时间类：时刻 → 历法 + 年月日/星期 → 节日（历法与年月日同组紧挨，不被时刻隔开）；第二行放天气、温度与地点：天气图标 + 天气词 + 温度 ｜ 区域·地点；
 * - 两行整体居中，超宽时各行在行内居中换行；竖线放在地点组内部、紧贴地点第一行文字，不会孤悬；
 * - 所有字段按纯文本渲染，缺字段自动省略对应项与相邻分隔符；12 字段全空时组件不渲染（上层已过滤，这里再兜底）。
 */
import * as React from 'react';
import { k, part } from '../ds/hooks';
import { Button, Dialog, Field, ICONS, PortalProvider, Select, TextField } from '../ds';
import { readWeatherObject, weatherChoices } from '../../scripts/_scene-weather.js';
import { buildSceneClockView, parseSceneClockFromRaw, SCENE_CLOCK_FIELD_NAMES, type SceneClockData, type SceneClockFields, type SceneWeatherKind } from './scene-clock';

export const WeatherSvg = ({ kind }: { kind: SceneWeatherKind }): React.JSX.Element => {
  const p = {
    viewBox: '0 0 24 24', className: 'sc-icon-svg', 'aria-hidden': true as const, focusable: 'false' as const,
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const
  };
  const cloud = 'M5.2 14.5a3.8 3.8 0 0 1-.3-7.5 5.4 5.4 0 0 1 10.2-1 3.7 3.7 0 0 1 4 3.7 3.6 3.6 0 0 1-3.2 4.8';
  switch (kind) {
    case 'sun':
      return <svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.6v2M12 19.4v2M2.6 12h2M19.4 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" /></svg>;
    case 'moon':
      return <svg {...p}><path d="M19.2 14.8A7.8 7.8 0 0 1 9.2 4.8a7.9 7.9 0 1 0 10 10Z" /><path d="M17.5 4.5v3M16 6h3" strokeWidth="1.1" /></svg>;
    case 'partly':
      return <svg {...p}><circle cx="8.5" cy="8.5" r="3" /><path d="M8.5 2.5v1.3M2.5 8.5h1.3M4.3 4.3l.9.9M12.7 4.3l-.9.9" strokeWidth="1.2" /><path d="M9.2 19a3.7 3.7 0 0 1-.4-7.3 4.6 4.6 0 0 1 8.8-.4 3.8 3.8 0 0 1 1.6 7.7" /></svg>;
    case 'cloud':
      return <svg {...p}><path d="M6 18a4.2 4.2 0 0 1-.4-8.4 6 6 0 0 1 11.5-1.2A4.5 4.5 0 0 1 18 18H6Z" /></svg>;
    case 'drizzle':
      return <svg {...p}><path d={cloud} /><path d="M8 17.5l-.8 2.2M12.5 17.5l-.8 2.2M17 17.5l-.8 2.2" /></svg>;
    case 'rain':
      return <svg {...p}><path d={cloud} /><path d="M7 17l-1.3 3.6M11.5 17l-1.3 3.6M16 17l-1.3 3.6M19.5 16.8l-.9 2.6" strokeWidth="1.3" /></svg>;
    case 'downpour':
      return <svg {...p}><path d={cloud} /><path d="M6.8 16.5l-2 5.2M10.8 16.5l-2 5.2M14.8 16.5l-2 5.2M18.8 16.5l-2 5.2" strokeWidth="1.75" /></svg>;
    case 'thunder':
      return <svg {...p}><path d="M6 13.5a3.8 3.8 0 0 1-.2-7.5 5.3 5.3 0 0 1 10-1.2 3.8 3.8 0 0 1 2.5 6.8" /><path d="M13 12l-3.2 4.8h3l-1.6 4.4 4.8-6h-3l1.8-3.2Z" fill="currentColor" fillOpacity=".18" /><path d="M6.5 16.5l-.9 2.5" /></svg>;
    case 'sleet':
      return <svg {...p}><path d={cloud} /><path d="M7.5 17l-1 2.8" /><circle cx="11.8" cy="19" r="1" fill="currentColor" stroke="none" /><circle cx="16.5" cy="18.8" r="1.2" fill="currentColor" stroke="none" /><path d="M14.5 20.5l.8-1.8" strokeWidth="1.2" /></svg>;
    case 'snow':
      return <svg {...p}><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9" /><path d="M9.6 4.8L12 7.1l2.4-2.3M9.6 19.2L12 16.9l2.4 2.3" strokeWidth="1.15" /></svg>;
    case 'blizzard':
      return <svg {...p}><g transform="translate(2.5 1.5) scale(.72)"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9" strokeWidth="1.7" /></g><path d="M13 6h7M14 11.5h8M14 17h6.5" /><path d="M12 4l-2 4M19 14l-2 4" strokeWidth="1.15" /></svg>;
    case 'frost':
      return <svg {...p}><path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6" /><path d="M8 5.2l4 2.2 4-2.2M8 18.8l4-2.2 4 2.2M5 10.5v4.5M19 9v4.5" strokeWidth="1.1" /></svg>;
    case 'fog':
      return <svg {...p}><path d="M4 7.5h13M7 11h13M3 14.5h15M6 18h11" /><path d="M18.5 7.5h1.5M2.5 11H5" opacity=".55" strokeWidth="1.2" /></svg>;
    case 'haze':
      return <svg {...p}><path d="M3 8.5c3-2.2 5 2.2 8 0s5 2.2 8 0M3 13c3-2.2 5 2.2 8 0s5 2.2 8 0" /><circle cx="6" cy="18" r=".9" fill="currentColor" stroke="none" /><circle cx="12" cy="18.5" r="1" fill="currentColor" stroke="none" /><circle cx="18" cy="18" r=".8" fill="currentColor" stroke="none" /></svg>;
    case 'breeze':
      return <svg {...p}><path d="M4 9.5h11a2.8 2.8 0 1 0-2.6-3.8" /><path d="M6 14.5h9a2.6 2.6 0 1 1-2.4 3.5" /></svg>;
    case 'gale':
      return <svg {...p}><path d="M3 8h14a2.8 2.8 0 1 0-2.6-3.8" /><path d="M2 12.5h17.5a2.8 2.8 0 1 1-2.6 3.8" /><path d="M5 17h7a2.2 2.2 0 1 1-2 3" /></svg>;
    case 'cold':
      return <svg {...p}><path d="M9.5 13.5V5.5a2.5 2.5 0 0 1 5 0v8a4.2 4.2 0 1 1-5 0Z" /><path d="M12 10v7" /><circle cx="12" cy="16.5" r="1.3" fill="currentColor" stroke="none" /><path d="M18.5 4v4M16.8 5l3.4 2M16.8 7l3.4-2" strokeWidth="1.1" /></svg>;
    case 'heat':
      return <svg {...p}><path d="M9.5 13.5V5.5a2.5 2.5 0 0 1 5 0v8a4.2 4.2 0 1 1-5 0Z" /><circle cx="12" cy="16.5" r="1.4" fill="currentColor" stroke="none" /><path d="M17.5 6.5c1.6.9 1.6 1.9 0 2.8M20.5 5.5c1.8 1.1 1.8 3.1 0 4.2" strokeWidth="1.15" /></svg>;
    case 'celestial':
      return <svg {...p}><path d="M3 17a9 9 0 0 1 18 0" /><path d="M6 17a6 6 0 0 1 12 0" strokeOpacity=".55" /><path d="M18 4l.9 2.1L21 7l-2.1.9L18 10l-.9-2.1L15 7l2.1-.9Z" fill="currentColor" fillOpacity=".2" strokeWidth="1" /></svg>;
    case 'magic':
      return <svg {...p}><path d="M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z" fill="currentColor" fillOpacity=".14" /><circle cx="12" cy="12" r="9.5" strokeDasharray="1 3.2" strokeWidth="1" opacity=".6" /></svg>;
    case 'weird':
      return <svg {...p}><path d="M13.5 2.5L9 9.5l4 1.8-3.5 6.2 6-4.5-3.5-1.6 3.5-4.9" /><path d="M4.5 18.5C7.5 15.8 9.5 15 12 15s4.5.8 7.5 3.5" strokeOpacity=".5" strokeWidth="1.15" /></svg>;
    case 'toxic':
      return <svg {...p}><path d="M12 3.2L21 19.5H3L12 3.2Z" /><path d="M12 9v5.2" /><circle cx="12" cy="17" r=".95" fill="currentColor" stroke="none" /></svg>;
    case 'indoor':
      return <svg {...p}><path d="M3.5 11.5L12 4l8.5 7.5" /><path d="M6 10v9h12v-9" /><circle cx="12" cy="14.5" r="1.8" /></svg>;
    default:
      return <svg {...p}><path d="M12 2.8l1.9 7.3 7.3 1.9-7.3 1.9L12 21.2l-1.9-7.3-7.3-1.9 7.3-1.9Z" fill="currentColor" fillOpacity=".12" /><circle cx="19" cy="5" r="1.1" fill="currentColor" stroke="none" /></svg>;
  }
};

type Variant = 'clock' | 'date' | 'meta';

export interface SceneClockEditorApi {
  begin?(): void;
  save(mesId: number, fields: SceneClockFields): Promise<unknown>;
}

const SCENE_FIELD_KEYS: ReadonlyArray<readonly [typeof SCENE_CLOCK_FIELD_NAMES[number], Exclude<keyof SceneClockFields, 'atmosphere'|'environment'|'season'|'reportedWeather'>]> = [
  ['历法', 'calendar'], ['年', 'year'], ['月', 'month'], ['日', 'day'],
  ['星期', 'weekday'], ['节日', 'festival'], ['时', 'hour'], ['分', 'minute'],
  ['区域', 'region'], ['地点', 'place'], ['天气', 'weather'], ['温度', 'temperature']
];

export function SceneClock({ fields, className = '', fallback = false, mesId, editor = null, dialogPortal = null }: {
  fields: SceneClockFields | null | undefined;
  className?: string;
  fallback?: boolean;
  mesId?: number;
  editor?: SceneClockEditorApi | null;
  dialogPortal?: HTMLElement | null;
}) {
  const [editing, setEditing] = React.useState(false);
  const [details, setDetails] = React.useState(false);
  const [special, setSpecial] = React.useState('');
  const [wind, setWind] = React.useState('');
  const [draft, setDraft] = React.useState<SceneClockFields | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [errMsg, setErrMsg] = React.useState('');

  const v = fields ? buildSceneClockView(fields) : null;
  if (!v || !fields) { return null; }
  const variant: Variant = v.time ? 'clock' : (v.dateMain || v.weekday || v.calendar) ? 'date' : 'meta';
  const hasWeather = v.hasWeather;
  const hasClockDate = !!(v.time || v.dateMain || v.weekday || v.calendar || v.festival);
  const hasPlace = !!v.placeFull;
  const canEdit = !!editor && typeof mesId === 'number';
  const Pen = ICONS['pen'];

  const openEdit = (ev: React.MouseEvent): void => {
    ev.stopPropagation();
    if (!canEdit || !editor || typeof mesId !== 'number') { return; }
    editor.begin?.();
    setDetails(false);
    setSpecial(fields.atmosphere?.特殊.join('、') ?? '');
    setWind(String(fields.atmosphere?.风力 ?? 0));
    setDraft({ ...fields });
    setErrMsg('');
    setEditing(true);
  };

  const handleSave = (): void => {
    if (!draft || !editor || typeof mesId !== 'number' || saving) { return; }
    let next = draft;
    if (draft.atmosphere) {
      const tags = special.split(/[,，、]/).map(t => t.trim()).filter(Boolean);
      if (tags.length > 16 || tags.some(t => t.length > 24 || /[<>]/.test(t))) {
        setErrMsg('最多填写 16 个特殊现象，每个不超过 24 字，不能含尖括号。');
        return;
      }
      if (!/^\d+$/.test(wind) || Number(wind) > 17 || !/^[+-]?\d+(?:\.\d+)?$/.test(draft.temperature.trim()) || !Number.isFinite(Number(draft.temperature))) {
        setErrMsg('风力请填 0 到 17 的整数，气温请填摄氏度数值。');
        return;
      }
      next = { ...draft, atmosphere: { ...draft.atmosphere, 特殊: tags, 风力: Number(wind), 气温: Number(draft.temperature) } };
    }
    setSaving(true);
    setErrMsg('');
    void Promise.resolve(editor.save(mesId, next)).then(() => {
      setEditing(false);
    }).catch((err: unknown) => {
      setErrMsg(err && (err as Error).message ? (err as Error).message : String(err));
    }).finally(() => setSaving(false));
  };

  const inlineStyle = { '--sc-tint': v.tint } as React.CSSProperties;

  const dialogNode = editing && draft ? (
    <PortalProvider container={dialogPortal ?? null}>
      <Dialog clean open onOpenChange={(o) => { if (!o && !saving) { setEditing(false); } }}
        title="编辑场景时钟" size="md"
        footer={<>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => setEditing(false)}>取消</Button>
          <Button size="sm" variant="primary" busy={saving} disabled={saving} onClick={handleSave}>保存</Button>
        </>}>
        <div style={{ display: 'grid', gap: 10 }}>
          {errMsg ? <p style={{ margin: 0, fontSize: 12, color: 'var(--k-danger-text, var(--k-danger))' }} role="alert">{errMsg}</p> : null}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
            {SCENE_FIELD_KEYS.filter(([, key]) => !draft.atmosphere || (key !== 'weather' && key !== 'temperature')).map(([label, key]) => (
              <Field key={key} label={label}>
                <TextField size="sm" value={draft[key]} onChange={(e) => {
                  const val = e.target.value;
                  setDraft((prev) => (prev ? { ...prev, [key]: val } : prev));
                }} />
              </Field>
            ))}
            {draft.atmosphere ? <>
              {(['环境', '天空', '能见度', '降水', '强度'] as const).map(key => (
                <Field key={key} label={key}>
                  <Select size="sm" aria-label={key} disabled={key === '强度' && draft.atmosphere!.降水 === '无'}
                    options={weatherChoices[key].filter(v => key !== '强度' || v !== '无' || draft.atmosphere!.降水 === '无').map(value => ({ label: value, value }))}
                    value={key === '环境' ? draft.environment || '室外' : draft.atmosphere![key]}
                    onValueChange={value => setDraft(prev => !prev?.atmosphere ? prev : key === '环境'
                      ? { ...prev, environment: value }
                      : { ...prev, atmosphere: readWeatherObject({ ...prev.atmosphere, [key]: value })! })} />
                </Field>
              ))}
              <Field label="风力（级）"><TextField size="sm" inputMode="numeric" value={wind} onChange={e => setWind(e.target.value)} /></Field>
              <Field label="气温（℃）"><TextField size="sm" value={draft.temperature} onChange={e => setDraft({ ...draft, temperature: e.target.value })} /></Field>
              <Field label="特殊现象"><TextField size="sm" placeholder="雷电、阵风" value={special} onChange={e => setSpecial(e.target.value)} /></Field>
            </> : null}
          </div>
          <small>保存会改写本条回复的场景时钟，其他候选回复保持原样。</small>
        </div>
      </Dialog>
    </PortalProvider>
  ) : null;

  return (
    <div
      {...k('msg-clock', { weather: v.weatherKind, flavor: v.flavor, variant })}
      className={className || undefined}
      style={inlineStyle}
      title={v.title}
      aria-label={'场景时计：' + v.title}
      role="note"
      data-fallback={fallback ? '1' : undefined}
      data-kami-nocopy="true"
    >
      {canEdit ? (
        <button type="button" {...part('edit')} aria-label="编辑场景时钟" title="编辑场景时钟" onClick={openEdit}>
          {Pen ? <Pen width={12} height={12} strokeWidth={1.75} /> : '✎'}
        </button>
      ) : null}
      {hasClockDate ? (
        <div {...part('row')} data-row="time">
          <span {...part('datetime')}>
            {v.time ? (
              <span {...part('time')}>
                {v.time.kind === 'clock'
                  ? (<>{v.time.hh}{v.time.hasMinute ? <><span {...part('colon')} aria-hidden="true">:</span>{v.time.mm}</> : '时'}</>)
                  : (<>{v.time.main}{v.time.minor ? <span {...part('minor')}>{v.time.minor}</span> : null}</>)}
              </span>
            ) : null}
            {(v.calendar || v.dateCompact || v.dateMain || (!v.time && v.weekday)) ? (
              <span {...part('date-group')}>
                {v.calendar ? <span {...part('calendar')}>{v.calendar}</span> : null}
                {v.dateCompact && v.flavor !== 'classic' ? (
                  <span {...part('date')}>{v.dateCompact}{v.weekday ? <span {...part('weekday')}> · {v.weekday}</span> : null}</span>
                ) : v.dateMain ? (
                  <span {...part('date')}>{v.dateMain}{v.weekday ? <span {...part('weekday')}> · {v.weekday}</span> : null}</span>
                ) : (!v.time && v.weekday) ? (
                  <span {...part('weekday')}>{v.weekday}</span>
                ) : null}
              </span>
            ) : null}
            {v.festival ? <span {...part('festival')}>{v.festival}</span> : null}
          </span>
        </div>
      ) : null}

      {(hasWeather || hasPlace) ? (
        <div {...part('row')} data-row="meta">
          {hasWeather ? (
            <span {...part('weather')} {...(fields.atmosphere ? {
              role: 'button', tabIndex: 0, title: '查看气象详情', style: { cursor: 'pointer' },
              onClick: (e: React.MouseEvent) => { e.stopPropagation(); setDetails(true); },
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setDetails(true); }
              }
            } : {})}>
              <span {...part('icon')}><WeatherSvg kind={v.weatherKind} /></span>
              {v.weatherLabel ? <span {...part('condition')} title={v.weatherLabel}>{v.weatherLabel}</span> : null}
              {v.tempText ? <span {...part('temp')}>{v.tempText}</span> : null}
            </span>
          ) : null}
          {hasPlace ? (
            <span {...part('place-row')} title={v.placeFull}>
              {hasWeather ? <span {...part('sep')} aria-hidden="true">|</span> : null}
              {v.regionText ? <span {...part('region')}>{v.regionText}</span> : null}
              {v.regionText && v.placeText ? <span {...part('place-sep')} aria-hidden="true">·</span> : null}
              {v.placeText ? <span {...part('place')}>{v.placeText}</span> : null}
            </span>
          ) : null}
        </div>
      ) : null}
      {dialogNode}
      {details && fields.atmosphere ? (
        <PortalProvider container={dialogPortal ?? null}>
          <Dialog clean open onOpenChange={setDetails} title="气象详情" size="md"
            footer={<>
              {canEdit ? <Button size="sm" variant="ghost" onClick={openEdit}>编辑场景时钟</Button> : null}
              <Button size="sm" variant="primary" onClick={() => setDetails(false)}>关闭</Button>
            </>}>
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 12 }}>
              {Object.entries({ 地点: v.placeFull || '未注明', 环境: fields.environment || '未注明', ...fields.atmosphere }).map(([key, value]) => (
                <div key={key}>
                  <dt style={{ opacity: 0.72, fontSize: 12 }}>{key}</dt>
                  <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{Array.isArray(value) ? value.join('、') || '无'
                    : value === '' ? '未知' : String(value) + (key === '气温' ? '℃' : key === '风力' ? '级' : '')}</dd>
                </div>
              ))}
            </dl>
          </Dialog>
        </PortalProvider>
      ) : null}
    </div>
  );
}


export { parseSceneClockFromRaw };
