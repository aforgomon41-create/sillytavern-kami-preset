/**
 * 二次处理中心（工具箱独立页签）：副模型后处理总控。
 * 复用共享副模型配置池（ModelConfig / PromptEditor），提供两个可独立开关的用途模块：
 *   1) 智能插图：联动开关与「生图」页签双向同步，支持一键互跳；默认无痕写 SOLVE 楼层变量，提供兜底改原文开关。
 *   2) 角色档案与衣柜维护：增量维护双域角色（narrative / visual），可选将干净叙事域注入主模型。
 */
import * as React from 'react';
import { Badge, Button, Field, InfoPopover, Segmented, SettingRow, SettingSection, Switch, TextField, ICONS } from '../ds';
import type { LlmApi, PostProcBridge } from './toolbox-types';

const Row = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</div>
);
const Stack = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--k-gap-section)' }}>{children}</div>
);
const Grid2 = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 'var(--k-gap-group)' }}>{children}</div>
);
const Note = ({ children, tone }: { children: React.ReactNode; tone?: 'danger' | 'warning' }): React.JSX.Element => (
  <p style={{ color: tone ? 'var(--k-' + tone + ')' : 'var(--k-on-muted)', fontSize: 'var(--k-fs-sm)', margin: 0 }}>{children}</p>
);
const info = (label: string, text: string): React.JSX.Element => <InfoPopover label={'关于「' + label + '」'}><p>{text}</p></InfoPopover>;

function MiniNum({ value, label, min, max, onCommit }: { value: number; label: string; min: number; max: number; onCommit: (n: number) => void }): React.JSX.Element {
  const [draft, setDraft] = React.useState(String(value));
  React.useEffect(() => { setDraft(String(value)); }, [value]);
  const commit = (): void => {
    const n = Number(draft);
    if (Number.isFinite(n)) { onCommit(Math.max(min, Math.min(max, Math.round(n)))); }
    else { setDraft(String(value)); }
  };
  return (
    <span style={{ display: 'block', width: 96 }}>
      <TextField type="number" inputMode="numeric" size="sm" aria-label={label} value={draft} min={min} max={max}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); } }} />
    </span>
  );
}

export interface PostProcPanelProps {
  api: PostProcBridge;
  notify: (msg: string) => void;
  onJump: (tab: string, subTab?: string) => void;
  renderModel: (api: LlmApi, title: string, note: string) => React.ReactNode;
  renderPrompts: (api: LlmApi, title: string, hint: string) => React.ReactNode;
}

export function PostProcPanel({ api, notify, onJump, renderModel, renderPrompts }: PostProcPanelProps): React.JSX.Element {
  const s = api.get();
  const rt = s.runtime;
  const sv = s.solve;
  const External = ICONS['external-link'];
  const Play = ICONS['play'];
  const Stop = ICONS['square'];
  const solveTone: 'success' | 'warning' | 'neutral' = sv.ready ? 'success' : sv.phase === 'offline' ? 'warning' : 'neutral';
  const solveText = sv.ready
    ? ('SOLVE 已连接（' + (sv.mode === 'reused-native' ? '复用完整版' : sv.mode === 'reused-shared' ? '复用共享内核' : sv.mode === 'cached' ? '离线缓存' : '远程加载') + ' · ' + sv.characterCount + ' 位角色）')
    : sv.phase === 'loading' ? 'SOLVE 连接中…' : ('SOLVE 离线（' + (sv.error || '将自动回退') + '）');

  return (
    <Stack>
      {/* 总览与运行状态卡 */}
      <SettingSection title="二次处理总控" aside={info('二次处理', '在 AI 回复完成后再调用一次副模型，自动完成「智能插图标签生成」或「角色档案/衣柜维护」，不拖慢主对话生成。')}
        badge={<Badge tone={rt.running ? 'accent' : s.enabled ? 'success' : 'neutral'}>{rt.running ? '处理中' : s.enabled ? '已启用' : '未启用'}</Badge>}>
        <SettingRow label="启用二次处理" description="总开关：关闭后不会自动或后台触发副模型"
          control={<Switch checked={s.enabled} onCheckedChange={(v) => api.configure({ enabled: v })} />} />
        <SettingRow label="AI 回复完成后自动触发" description="关闭后仍可随时点下方按钮手动处理"
          control={<Switch checked={s.autoRun} disabled={!s.enabled} onCheckedChange={(v) => api.configure({ autoRun: v })} />} />
        <SettingRow label="跳过过短回复（字数下限）" description="避免对简短过渡句浪费副模型调用"
          control={<MiniNum value={s.minChars} label="跳过字数下限" min={0} max={2000} onCommit={(n) => api.configure({ minChars: n })} />} />
        <Row>
          {rt.running ? (
            <Button variant="danger" onClick={() => api.cancel()}>{Stop ? <Stop width={14} height={14} aria-hidden="true" /> : null} 中断处理</Button>
          ) : (
            <Button variant="primary" onClick={() => { void api.runLatest().then((r) => { const o = r as { ok?: boolean } | null; if (o && o.ok) { notify('二次处理已完成'); } }); }}>
              {Play ? <Play width={14} height={14} aria-hidden="true" /> : null} 立即处理最新楼层
            </Button>
          )}
          <Badge tone={solveTone}>{solveText}</Badge>
        </Row>
        <Note {...(rt.lastError ? { tone: 'danger' as const } : {})}>
          {rt.status}{rt.lastMs > 0 && !rt.running ? ('（耗时 ' + (rt.lastMs / 1000).toFixed(1) + 's）') : ''}
        </Note>
      </SettingSection>

      {/* 用途模块 1：智能插图（与生图页签双向联动） */}
      <SettingSection title="用途 · 智能插图"
        badge={<Badge tone={s.illustration.enabled ? 'accent' : 'neutral'}>{s.illustration.enabled ? '已联动生图' : '已关闭'}</Badge>}
        aside={<Button size="sm" variant="ghost" onClick={() => onJump('image', 'overview')}>前往生图设置 {External ? <External width={13} height={13} aria-hidden="true" /> : null}</Button>}>
        <SettingRow label="联动生图（智能插图）" description="与「生图 → 概览」中的联动开关实时同步"
          control={<Switch checked={s.illustration.enabled} onCheckedChange={(v) => api.setIllustrationLink(v)} />} />
        {s.illustration.enabled ? (
          <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
            <Grid2>
              <Field label="最少插图数"><MiniNum value={s.illustration.minCount} label="最少插图数" min={1} max={8} onCommit={(n) => api.configure({ illustration: { minCount: n } })} /></Field>
              <Field label="最多插图数"><MiniNum value={s.illustration.maxCount} label="最多插图数" min={1} max={12} onCommit={(n) => api.configure({ illustration: { maxCount: n } })} /></Field>
            </Grid2>
            <SettingRow label="允许模型自选画幅" description="根据竖/横/方构图自动输出 size 提示（受生图页 1MP 护栏保护）"
              control={<Switch checked={s.illustration.allowModelSize} onCheckedChange={(v) => api.configure({ illustration: { allowModelSize: v } })} />} />
            <Field label="插图标签写入方式" hint="推荐使用 SOLVE 无痕变量，不改聊天原文；若内核离线会自动回退到写入原文。">
              <Segmented label="插图标签写入方式" value={s.illustration.writeMode}
                options={[{ value: 'solve', label: '无痕挂 SOLVE（推荐）' }, { value: 'rewrite', label: '兜底改写原文' }]}
                onValueChange={(v) => api.configure({ illustration: { writeMode: v as 'solve' | 'rewrite' } })} />
            </Field>
          </div>
        ) : null}
      </SettingSection>

      {/* 用途模块 2：角色档案与衣柜维护 */}
      <SettingSection title="用途 · 角色档案与衣柜维护"
        badge={<Badge tone={s.character.enabled ? 'success' : 'neutral'}>{sv.characterCount} 位角色</Badge>}
        aside={<Button size="sm" variant="ghost" onClick={() => onJump('image', 'wardrobe')}>前往衣柜管理 {External ? <External width={13} height={13} aria-hidden="true" /> : null}</Button>}>
        <SettingRow label="自动提取与更新角色档案" description="双域 JSON 存于 SOLVE：narrative 给主模型记忆，visual（外貌/衣柜）仅供生图与二次处理"
          control={<Switch checked={s.character.enabled} onCheckedChange={(v) => api.configure({ character: { enabled: v } })} />} />
        {s.character.enabled ? (
          <SettingRow label="将叙事域注入主模型" description="发送前仅注入角色性格/关系/背景等 narrative 字段，绝对不含生图 tags"
            control={<Switch checked={s.character.injectNarrativeToMain} onCheckedChange={(v) => api.configure({ character: { injectNarrativeToMain: v } })} />} />
        ) : null}
      </SettingSection>

      {/* 共享副模型池 */}
      {renderModel(api.llm, '二次处理副模型（共享池）', '压缩、手动搜索与二次处理共用同一个自定义接口与本机密钥池：在任何一处保存的 API/Key 在其他地方都可直接选用。')}

      {/* 高级提示词模板 */}
      {renderPrompts(api.llm, '二次处理提示词模板', '高级项：默认已内置结构化 JSON 契约，通常无需改动。')}
    </Stack>
  );
}
