/**
 * 二次处理中心（工具箱页签）：
 * - 无总控开关，每个用途自带独立子页签、开关、副模型选择（共用同一 API/密钥池）与提示词。
 * - 目前首个用途「插图」同时负责插图生成与角色视觉域/衣柜维护；插图数与预设变量联动。
 * - 开启「插图」时若预设「文生图」仍开启，弹出互斥提醒并支持一键关闭文生图（已有标签块仍正常渲染）。
 */
import * as React from 'react';
import {
  Badge, Button, CollapseCard, Dialog, InfoPopover, Segmented, SettingRow, Switch, Tabs, TextField, ICONS
} from '../ds';
import type { LlmApi, PostProcBridge } from './toolbox-types';

const Row = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</div>
);
const Stack = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--k-gap-group)' }}>{children}</div>
);
const Note = ({ children, tone }: { children: React.ReactNode; tone?: 'danger' | 'warning' }): React.JSX.Element => (
  <p style={{ color: tone ? 'var(--k-' + tone + ')' : 'var(--k-on-muted)', fontSize: 'var(--k-fs-xs)', margin: 0 }}>{children}</p>
);

function MiniNum({ value, label, min, max, width = 76, onCommit }: {
  value: number; label: string; min: number; max: number; width?: number; onCommit: (n: number) => void;
}): React.JSX.Element {
  const [draft, setDraft] = React.useState(String(value));
  React.useEffect(() => { setDraft(String(value)); }, [value]);
  const commit = (): void => {
    const n = Number(draft);
    if (Number.isFinite(n)) { onCommit(Math.max(min, Math.min(max, Math.round(n)))); }
    else { setDraft(String(value)); }
  };
  return (
    <span style={{ display: 'block', width }}>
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
  const il = s.illustration;
  const rt = s.runtime;
  const illLlm = api.illustrationLlm || api.llm;
  const [purpose, setPurpose] = React.useState('illustration');
  const [conflictOpen, setConflictOpen] = React.useState(false);

  const External = ICONS['external-link'];
  const Play = ICONS['play'];
  const Stop = ICONS['square'];

  const llmSnap = illLlm.get();
  const modelMeta = llmSnap.mode === 'custom'
    ? (llmSnap.current?.model || llmSnap.current?.name || '自定义接口')
    : (llmSnap.pick || '当前酒馆连接');

  const toggleIllustration = (next: boolean): void => {
    if (next && api.isPresetText2ImgOn()) {
      setConflictOpen(true);
      return;
    }
    api.setIllustrationLink(next);
  };

  const confirmDisableText2Img = (): void => {
    api.disablePresetText2Img();
    api.setIllustrationLink(true);
    setConflictOpen(false);
    notify('已关闭预设「文生图」并开启二次处理插图');
  };

  const illustrationTab = (
    <Stack>
      {/* 用途独立控制条 */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
        <Switch size="sm" aria-label="启用插图二次处理" checked={il.enabled} onCheckedChange={toggleIllustration} />
        <strong style={{ fontSize: 'var(--k-fs-sm)' }}>插图二次处理</strong>
        <Badge tone={rt.running ? 'accent' : il.enabled ? 'success' : 'neutral'}>{rt.running ? '运行中' : il.enabled ? '已开启' : '已关闭'}</Badge>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
          {rt.running ? (
            <Button size="sm" variant="danger" onClick={() => api.cancel()}>{Stop ? <Stop width={13} height={13} aria-hidden="true" /> : null} 中断处理</Button>
          ) : (
            <Button size="sm" variant="primary" onClick={() => {
              void api.runLatest().then((r) => {
                const o = r as { ok?: boolean } | null;
                if (o && o.ok) { notify('插图二次处理已完成'); }
              });
            }}>{Play ? <Play width={13} height={13} aria-hidden="true" /> : null} 立即处理</Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => onJump('image', 'overview')}>生图设置 {External ? <External width={13} height={13} aria-hidden="true" /> : null}</Button>
        </div>
      </div>
      {rt.status !== '就绪' || rt.lastError ? (
        <Note {...(rt.lastError ? { tone: 'danger' as const } : {})}>
          {rt.status}{rt.lastMs > 0 && !rt.running ? ('（耗时 ' + (rt.lastMs / 1000).toFixed(1) + 's）') : ''}
        </Note>
      ) : null}

      {/* 本用途独立选择的副模型（API/Key 仍来自共享池） */}
      <CollapseCard title="插图副模型" persistKey="postproc:illustration:model" meta={modelMeta} defaultOpen={false}>
        {renderModel(illLlm, '插图副模型', '每个用途可独立选用不同模型；所有自定义接口与本机密钥仍与压缩、手动搜索共用同一配置池。')}
      </CollapseCard>

      {/* 插图设置（可折叠 + 清晰说明） */}
      <CollapseCard title="插图设置" persistKey="postproc:illustration:settings" meta={il.writeMode === 'solve' ? '外挂变量' : '修改原文'} defaultOpen>
        <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
          <SettingRow
            label="回复完成后自动运行"
            description="关闭后仍可随时点预设按钮栏的「🖼 插图」或上方「立即处理」手动调用"
            control={<Switch size="sm" checked={il.autoRun} onCheckedChange={(v) => api.configure({ illustration: { autoRun: v } })} />}
          />
          <SettingRow
            label="触发最短字数"
            description="回复正文字数低于此值时自动跳过，避免浪费副模型调用"
            control={<MiniNum value={il.minChars} label="触发最短字数" min={0} max={2000} onCommit={(n) => api.configure({ illustration: { minChars: n } })} />}
          />
          <SettingRow
            label="插图数量范围"
            description="与预设变量联动，修改会同步写回预设"
            info={<InfoPopover label="插图数量范围说明"><p>此范围与预设变量 <code>image_count_min</code> / <code>image_count_max</code> 实时同步，用于告诉插图副模型每轮建议生成的插图数量。</p></InfoPopover>}
            control={
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <MiniNum width={64} value={il.minCount} label="最少插图数" min={0} max={20} onCommit={(n) => api.configure({ illustration: { minCount: n } })} />
                <span style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-sm)' }}>~</span>
                <MiniNum width={64} value={il.maxCount} label="最多插图数" min={0} max={30} onCommit={(n) => api.configure({ illustration: { maxCount: n } })} />
              </div>
            }
          />
          <SettingRow
            label="允许模型自选尺寸"
            description="根据画面构图自动输出竖图、横图或方图建议（仍受 1MP 保护）"
            control={<Switch size="sm" checked={il.allowModelSize} onCheckedChange={(v) => api.configure({ illustration: { allowModelSize: v } })} />}
          />
          <SettingRow
            label="插图方式"
            description={il.writeMode === 'solve' ? '不改动消息原文，挂载于 SOLVE 变量中' : '直接将包裹符号块写入消息原文'}
            info={
              <InfoPopover label="插图方式说明">
                <div style={{ display: 'grid', gap: 6 }}>
                  <p style={{ margin: 0 }}><strong>外挂变量（推荐）</strong>：插图信息保存在 SOLVE 楼层变量里，不污染聊天原文与提示词上下文；内核离线时会自动回退到修改原文。</p>
                  <p style={{ margin: 0 }}><strong>修改原文</strong>：直接把包裹符号块插回消息正文，方便与其他生图插件通用。</p>
                </div>
              </InfoPopover>
            }
            control={
              <Segmented size="sm" label="插图方式" value={il.writeMode}
                options={[{ value: 'solve', label: '外挂变量' }, { value: 'rewrite', label: '修改原文' }]}
                onValueChange={(v) => api.configure({ illustration: { writeMode: v as 'solve' | 'rewrite' } })} />
            }
          />
          <SettingRow
            label="维护角色视觉档案与衣柜"
            description="由插图副模型在出图时一并增量更新角色外貌与服装"
            control={
              <Row>
                <Button size="sm" variant="ghost" onClick={() => onJump('image', 'wardrobe')}>前往衣柜 {External ? <External width={13} height={13} aria-hidden="true" /> : null}</Button>
                <Switch size="sm" checked={il.maintainWardrobe} onCheckedChange={(v) => api.configure({ illustration: { maintainWardrobe: v } })} />
              </Row>
            }
          />
          {il.maintainWardrobe ? (
            <SettingRow
              label="叙事档案注入主模型"
              description="发送给主模型时仅附加性格、关系等叙事设定，不含生图标签"
              control={<Switch size="sm" checked={il.injectNarrativeToMain} onCheckedChange={(v) => api.configure({ illustration: { injectNarrativeToMain: v } })} />}
            />
          ) : null}
        </div>
      </CollapseCard>

      {/* 本用途独立提示词 */}
      {renderPrompts(illLlm, '插图提示词', '仅作用于「插图」用途，后续新增的其他二次处理用途各自独立。')}
    </Stack>
  );

  return (
    <Stack>
      <Tabs label="二次处理用途" mode="scroll" value={purpose} onValueChange={setPurpose} items={[
        { value: 'illustration', label: '插图', content: illustrationTab }
      ]} />

      {conflictOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setConflictOpen(false); } }} title="与「文生图」互斥" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setConflictOpen(false)}>取消</Button>
            <Button size="sm" variant="primary" onClick={confirmDisableText2Img}>关闭文生图并开启</Button>
          </>}>
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)', lineHeight: 1.6 }}>
            预设中的「🎨 文生图」目前处于开启状态。开启「二次处理插图」将自动关闭它（避免重复插图）；正文里已有的标签块仍会正常渲染。
          </p>
        </Dialog>
      ) : null}
    </Stack>
  );
}
