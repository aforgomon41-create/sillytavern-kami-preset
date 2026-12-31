/**
 * 独立数据迁移弹窗（由 65-数据迁移.js 或设置页按需打开）。
 * 共用 ds.Dialog，遵守对话契约（不点遮罩关闭）。
 */
import * as React from 'react';
import { Badge, Button, Dialog, SettingSection } from '../ds';

export interface MigrationSummary {
  characters: number;
  visualChars: number;
  outfits: number;
  imageFloors: number;
  threads: number;
  offstage: number;
  worldMemory: number;
}

export interface MigrationDetectInfo {
  needed: boolean;
  fromVersion: number;
  toVersion: number;
  defId: string;
  chatId: string;
  summary: MigrationSummary;
  warnings: string[];
}

export interface MigrationResult {
  ok: boolean;
  skipped?: boolean;
  warnings?: string[];
  stepsApplied?: Array<{ from: number; to: number; label: string; description: string }>;
}

export interface MigrateDialogProps {
  info: MigrationDetectInfo;
  onConfirm: () => Promise<MigrationResult>;
  onExportBackup: () => void;
  onDismiss: () => void;
  onClose: () => void;
}

export function MigrateDialog({ info, onConfirm, onExportBackup, onDismiss, onClose }: MigrateDialogProps): React.JSX.Element {
  const [phase, setPhase] = React.useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [error, setError] = React.useState('');
  const [warnings, setWarnings] = React.useState<string[]>(info.warnings || []);

  const run = async (): Promise<void> => {
    if (phase === 'running') { return; }
    setPhase('running');
    setError('');
    try {
      const res = await onConfirm();
      if (res && Array.isArray(res.warnings)) { setWarnings(res.warnings); }
      setPhase('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase('error');
    }
  };

  const s = info.summary;
  const stats = [
    ['叙事角色', s.characters],
    ['视觉角色', s.visualChars],
    ['衣柜服装', s.outfits],
    ['插图楼层', s.imageFloors],
    ['世界暗线', s.threads],
    ['场外事件', s.offstage],
    ['世界记忆', s.worldMemory]
  ] as const;

  return (
    <Dialog open size="md" clean title="检测到旧版存档，需要迁移"
      onOpenChange={(o) => { if (!o && phase !== 'running') { onClose(); } }}
      footer={phase === 'done' ? (
        <Button size="sm" variant="primary" onClick={onClose}>完成</Button>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, minWidth: 0 }}>
          <Button size="sm" variant="ghost" disabled={phase === 'running'} onClick={onExportBackup}>下载备份 (JSON)</Button>
          <Button size="sm" variant="ghost" disabled={phase === 'running'} onClick={onDismiss}>暂不迁移</Button>
          <Button size="sm" variant="primary" busy={phase === 'running'} disabled={phase === 'running'} onClick={() => { void run(); }}>
            {phase === 'running' ? '迁移中…' : phase === 'error' ? '重试迁移' : '确认并开始迁移'}
          </Button>
        </div>
      )}>
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Badge tone="warning">{info.defId || ('v' + info.fromVersion)}</Badge>
          <span style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-sm)' }}>→</span>
          <Badge tone="accent">{'kami-state-v2 (schema v' + info.toVersion + ')'}</Badge>
        </div>

        <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)', color: 'var(--k-on-muted)', lineHeight: 1.6 }}>
          当前聊天使用的是旧版数据结构（v0.94 及以前）。确认后将程序化迁移到 v0.95 扁平结构，过程会先建立内存快照，若中途异常将自动回滚原始存档。
        </p>

        <SettingSection title="待迁移数据统计">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 8 }}>
            {stats.map(([label, n]) => (
              <div key={label} style={{ padding: '6px 8px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                <div style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>{label}</div>
                <div style={{ fontSize: 'var(--k-fs-md)', fontWeight: 600 }}>{n}</div>
              </div>
            ))}
          </div>
        </SettingSection>

        <SettingSection title="本次升级变更">
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 'var(--k-fs-sm)', color: 'var(--k-on-muted)', lineHeight: 1.65 }}>
            <li>角色分级「配角」映射为「次要配角」，拆出性别/年龄、外观/着装、状态/健康字段。</li>
            <li>建立 HEXACO + 依恋性格域与 6 维亲密域；关系/认知/秘密改为按键字典。</li>
            <li>旧版自由文字人际关系（若无结构化关系）会追加保存至背景末尾，不丢失内容。</li>
            <li>插图角色服装简化为 3 键（outfit/add/remove），并补齐 background/lighting/composition 槽位。</li>
          </ul>
        </SettingSection>

        {phase === 'done' ? (
          <p role="status" style={{ margin: 0, fontSize: 'var(--k-fs-sm)', color: 'var(--k-success, var(--k-accent))' }}>
            迁移完成！存档已切换至 kami-state-v2，面板将自动刷新。
          </p>
        ) : null}

        {phase === 'running' ? (
          <p role="status" style={{ margin: 0, fontSize: 'var(--k-fs-sm)', color: 'var(--k-on-muted)' }}>
            正在分批转换并写入存档，请保持当前聊天打开；完成后会自动刷新。
          </p>
        ) : null}

        {warnings.length > 0 ? (
          <div style={{ padding: '8px 10px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>迁移提示（{warnings.length} 条）</div>
            <ul style={{ margin: 0, paddingLeft: 16 }}>
              {warnings.slice(0, 8).map((w, i) => <li key={i}>{w}</li>)}
              {warnings.length > 8 ? <li>…其余 {warnings.length - 8} 条已略</li> : null}
            </ul>
          </div>
        ) : null}

        {error ? (
          <p role="alert" style={{ margin: 0, padding: '8px 10px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-danger-soft)', color: 'var(--k-on-danger-soft)', fontSize: 'var(--k-fs-sm)' }}>
            迁移失败（已尝试回滚原始存档）：{error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
