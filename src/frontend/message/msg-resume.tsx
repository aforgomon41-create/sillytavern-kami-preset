/**
 * 最新 AI 楼层「断点续写」提示条（遵循前端契约 v1.0）：
 * - 全部结构走设计系统组件与 data-k="msg-resume" 钩子，外观完全跟随 --k-* 令牌与当前皮肤；
 * - 支持 running / truncated / undo 三种状态，通过 ResumeBarApi 订阅实时刷新。
 */
import * as React from 'react';
import { k, part } from '../ds/hooks';
import { IconUndo } from '../ds/icons';
import { ICONS } from '../ds/icons/registry';
import { Badge, Button, IconButton, Spinner } from '../ds';

export interface ResumeBarSnapshot {
  mode: 'hidden' | 'running' | 'truncated' | 'undo';
  sig: string;
  missingTag: string;
  canUndo: boolean;
}

export interface ResumeBarApi {
  snapshot(mesId: number): ResumeBarSnapshot;
  subscribe(fn: () => void): () => void;
  trigger(): Promise<boolean>;
  undo(): Promise<boolean>;
  dismiss(): void;
  clearUndo(): void;
}

export function MsgResume({ api, mesId }: { api: ResumeBarApi; mesId: number }): React.JSX.Element | null {
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => api.subscribe(() => setTick((n) => n + 1)), [api]);

  const snap = React.useMemo(() => api.snapshot(mesId), [api, mesId, tick]);
  if (!snap || snap.mode === 'hidden') { return null; }

  const AlertIcon = ICONS['alert']!;
  const CheckIcon = ICONS['check-mark']!;
  const PlayIcon = ICONS['play']!;
  const CloseIcon = ICONS['x']!;

  return (
    <section {...k('msg-resume')} data-state={snap.mode} data-kami-nocopy="" role="status" aria-live="polite">
      <div {...part('lead')}>
        <span {...part('icon')} aria-hidden="true">
          {snap.mode === 'running'
            ? <Spinner size="sm" label="续写中" />
            : snap.mode === 'undo'
              ? <CheckIcon width={15} height={15} strokeWidth={1.9} />
              : <AlertIcon width={15} height={15} strokeWidth={1.85} />}
        </span>
        <span {...part('text')}>
          {snap.mode === 'running'
            ? '正在从断点续写…'
            : snap.mode === 'undo'
              ? '已断点续写完成'
              : '检测到输出截断'}
        </span>
        {snap.mode === 'truncated' && snap.missingTag ? (
          <span {...part('meta')}>
            <Badge tone="warning">{snap.missingTag}</Badge>
          </span>
        ) : null}
      </div>
      <div {...part('actions')} data-k-compact-row="xs">
        {snap.mode === 'running' ? (
          <Button size="sm" variant="primary" busy disabled>续写中</Button>
        ) : snap.mode === 'truncated' ? (
          <>
            <Button size="sm" variant="primary" icon={<PlayIcon width={13} height={13} />} onClick={() => { void api.trigger(); }}>
              {snap.canUndo ? '继续续写' : '断点续写'}
            </Button>
            {snap.canUndo ? (
              <IconButton size="sm" variant="ghost" label="撤销本次续写" onClick={() => { void api.undo(); }}>
                <IconUndo width={14} height={14} />
              </IconButton>
            ) : null}
            <IconButton size="sm" variant="ghost" label="隐藏本次提示" onClick={() => api.dismiss()}>
              <CloseIcon width={14} height={14} />
            </IconButton>
          </>
        ) : (
          <>
            <Button size="sm" variant="default" icon={<IconUndo width={13} height={13} />} onClick={() => { void api.undo(); }}>
              撤销续写
            </Button>
            <IconButton size="sm" variant="ghost" label="关闭提示" onClick={() => api.clearUndo()}>
              <CloseIcon width={14} height={14} />
            </IconButton>
          </>
        )}
      </div>
    </section>
  );
}
