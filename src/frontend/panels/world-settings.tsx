import * as React from 'react';
import { Button, Panel, CollapseCard, Field, Segmented, SettingRow, Slider, Switch, TextArea, TextField } from '../ds';
import type { IntimacyInjectMode, WorldApi, WorldSettings } from './world-types';
import { WorldArchive } from './world-archive';

type Props={api:WorldApi;initialId?:string;initialPage?:string;onClose?:()=>void};
export function WorldPanel(props:Props & {onClose:()=>void}) {
  const ref=React.useRef<(()=>void)|null>(null);
  return <Panel title="世界" onClose={()=>ref.current?ref.current():props.onClose()} defaultSize={{w:1120,h:840}}>
    <WorldView {...props} closeRequest={ref}/>
  </Panel>;
}
export function WorldView({api,initialId,initialPage,onClose,closeRequest}:Props & {closeRequest?:React.MutableRefObject<(()=>void)|null>}):React.JSX.Element {
  return <WorldArchive api={api} onClose={onClose} closeRequest={closeRequest} {...(initialPage?{initialPage}:{})} {...(initialId ? {initialId} : {})} settingsView={<Settings api={api}/>}/>;
}

function Numeric({label,value,max,min=0,step=1,commit}:{label:string;value:number;min?:number;max:number;step?:number;commit:(v:number)=>void}) {
  const [draft,set] = React.useState(value);
  React.useEffect(()=>set(value),[value]);
  return <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(165px, 100%),1fr))",gap:10,alignItems:"center"}}><span>{label}</span><div><Slider aria-label={label} min={min} max={max} step={step}
      value={draft} onValueChange={set} onValueCommit={commit}/></div></div>;
}

function Settings({api}:{api:WorldApi}) {
  const [,refresh]=React.useReducer((v:number)=>v+1,0);
  React.useEffect(()=>api.subscribe(refresh),[api]);
  const data=api.snapshot(false), s=data.settings;
  const [error,setError]=React.useState('');
  function change(p:Partial<WorldSettings>) { api.configure(p); setError(''); }
  function scalar(key:keyof WorldSettings,label:string,max:number,step=1,min=0) {
    return <Numeric label={label} value={Number(s[key])} min={min} max={max} step={step} commit={v=>change({[key]:v})}/>;
  }
  const migrateApi = typeof window !== 'undefined' ? (window as unknown as { KamiMigrate?: { detect?: () => { needed?: boolean }; open?: () => boolean } }).KamiMigrate : undefined;
  const needsMigrate = !!(migrateApi?.detect?.()?.needed);
  return <div style={{display:'grid',gap:10,minWidth:0}}>
    <Field label="楼层折叠栏"><Segmented label="楼层折叠栏" value={s.display} options={[
      {value:'closed',label:'默认折叠'},{value:'open',label:'默认展开'},{value:'hidden',label:'隐藏'}
    ]} onValueChange={v=>change({display:v as WorldSettings['display']})}/></Field>
    <SettingRow label="允许模型写入玩家档案" help="开启后主模型可更新玩家角色除评级/姓名/在场外的新字段（如动机、着装、性格与记忆）。"
      control={<Switch aria-label="允许模型写入玩家档案" checked={!!s.allowHeroModelWrite} onCheckedChange={v=>change({allowHeroModelWrite:v})}/>}/>
    <Field label="亲密域注入策略" hint="跟随 NSFW 时将自动联动预设中的 NSFW 基础开关。">
      <Segmented label="亲密域注入策略" value={s.intimacyInject || 'auto'} options={[
        {value:'auto',label:'跟随 NSFW'},{value:'always',label:'始终注入'},{value:'off',label:'关闭'}
      ]} onValueChange={v=>change({intimacyInject:v as IntimacyInjectMode})}/>
    </Field>
    {scalar('recentActiveWindow','次要/边缘角色活跃窗口（楼层）',50,1,1)}
    {migrateApi && <SettingRow label="旧版存档迁移" help={needsMigrate ? '检测到当前聊天为旧版结构，建议先备份再迁移。' : '当前聊天已是最新 v0.95 结构（kami-state-v2）。'}
      control={<Button size="sm" variant={needsMigrate ? 'primary' : 'ghost'} onClick={()=>migrateApi.open?.()}>{needsMigrate ? '打开迁移工具' : '检查存档'}</Button>}/> }
    <p>预设中的世界推演已{data.world?'开启':'关闭'}，角色存档已{data.archive?'开启':'关闭'}。关闭后保留已有档案。数量或频率设为 0 可单独暂停相应推演。</p>
    {data.world && <>
      {scalar('events','同时进行的环境事件上限',2)}
      {scalar('frequency','戏剧冲突频率倍数',2,0.1)}
    </>}
    {scalar('weatherFrequency','天气变化频率倍数',2,0.1)}
    <small>天气持续越久越容易变化。设为 0 暂停随机变天，满 24 小时、换区域或历法等情况仍会变天。</small>
    {data.world && <>
      {data.archive ? <>
        {scalar('actors','每轮最多抽取场外角色',3)}
        {s.actors>0 && <>
          {scalar('length','场外故事总字数目标',150,10,30)}
          {scalar('affinity','优先选择关联人物的概率（1 为总是优先）',1,0.05)}
          <CollapseCard title="角色抽取权重" persist={false} defaultOpen={false}>
            {scalar('cooldown','重复抽取间隔（轮）',10)}
            {['核心','主要配角','次要配角','边缘','龙套'].map((t,i)=><Numeric key={t} label={t} value={s.weights[i]!} max={50} step={0.5}
              commit={n=>change({weights:s.weights.map((w,j)=>i===j?n:w)})}/>)}
          </CollapseCard></>}
        </> : <p>在预设里打开角色存档，才能按角色关系抽取场外人物。</p>}
      {s.frequency>0 && <CollapseCard title="冲突方向与强度" persist={false} defaultOpen={false}>
        {scalar('growth','无聊值增长倍数（与推进速度相乘）',3,0.1,0.1)}
        {scalar('avoid','方向避重（轮）',10)}
        <Field label="方向池（至少四项，顿号分隔，移开焦点保存）"><TextArea rows={4} defaultValue={s.directions.join('、')}
          onBlur={e=>{
            const directions=Array.from(new Set(e.currentTarget.value.split(/[、,，\n]/).map(t=>t.trim()).filter(Boolean)));
            if(directions.length<4 || directions.length>80 || directions.some(t=>t.length>20 || /[<>{}]/.test(t))) setError('请保留 4–80 个不同方向，每项不超过 20 字，不含尖括号及花括号。');
            else change({directions});
          }}/></Field>
        <p>各档依次为轻微、中等、强烈、剧变的相对权重，逗号分隔。</p>
        {s.intensity.map((row,i)=><Field key={i} label={'无聊值 '+['0–19','20–39','40–59','60–79','80–99','100'][i]}>
          <TextField defaultValue={row.join(', ')} onBlur={e=>{
            const vals=e.currentTarget.value.trim().split(/[,，、\s]+/).map(Number);
            if(vals.length!==4 || !vals.some(Boolean) || vals.some(n=>!Number.isFinite(n)||n<0||n>100)) setError('每档请填四个 0–100 的数字，不能全为零。');
            else change({intensity:s.intensity.map((r,j)=>i===j?vals:r)});
          }}/>
        </Field>)}
        {error && <p role="alert">{error}</p>}
      </CollapseCard>}
      {s.mode!=='hero' && <SettingRow label="显示调试信息" control={<Switch aria-label="显示调试信息" checked={s.debug} onCheckedChange={debug=>change({debug})}/>}/>}
      {s.debug && Object.entries(data.debug).map(([label,value])=><SettingRow key={label} label={label} control={<span>{String(value || (value===0?'0':'—'))}</span>}/>)}
    </>}
  </div>;
}
