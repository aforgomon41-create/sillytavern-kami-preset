/**
 * SOLVE `Kit` 适配器：把 SOLVE 状态栏组件映射到卡密预设自带的设计系统（src/frontend/ds）。
 * 统一使用设计系统组件，不直接引入底层对话框原语，不启用点击外部关闭。
 */
import * as React from 'react';
import {
  Badge,
  Button,
  Card,
  CollapseCard,
  Empty,
  IconButton,
  InfoPopover,
  NavList,
  Panel,
  Segmented,
  Slider,
  Switch,
  Tabs,
  TextField,
  Tooltip,
  TooltipProvider,
} from '../ds';
import type { Kit } from './solve-statusbar/kit';

export const kamiSolveKit: Kit = {
  Panel: (p) => (
    <Panel
      title={p.title}
      onClose={p.onClose}
      {...(p.footer !== undefined ? { footer: p.footer } : {})}
      {...(p.actions !== undefined ? { actions: p.actions } : {})}
      {...(p.closeLabel !== undefined ? { closeLabel: p.closeLabel } : {})}
      {...(p.geometry !== undefined ? { geometry: p.geometry } : {})}
      {...(p.defaultSize !== undefined ? { defaultSize: p.defaultSize } : {})}
      {...(p.minSize !== undefined ? { minSize: p.minSize } : {})}
    >
      {p.children}
    </Panel>
  ),
  Tabs: (p) => (
    <Tabs
      items={p.items}
      label={p.label}
      {...(p.value !== undefined ? { value: p.value } : {})}
      {...(p.defaultValue !== undefined ? { defaultValue: p.defaultValue } : {})}
      {...(p.onValueChange !== undefined ? { onValueChange: p.onValueChange } : {})}
      {...(p.mode !== undefined ? { mode: p.mode } : {})}
      {...(p.swipe !== undefined ? { swipe: p.swipe } : {})}
      {...(p.sticky !== undefined ? { sticky: p.sticky } : {})}
    />
  ),
  Card: (p) => (
    <Card
      {...(p.title !== undefined ? { title: p.title } : {})}
      {...(p.meta !== undefined ? { meta: p.meta } : {})}
      {...(p.footer !== undefined ? { footer: p.footer } : {})}
    >
      {p.children}
    </Card>
  ),
  CollapseCard: (p) => (
    <CollapseCard
      {...(p.title !== undefined ? { title: p.title } : {})}
      {...(p.meta !== undefined ? { meta: p.meta } : {})}
      {...(p.defaultOpen !== undefined ? { defaultOpen: p.defaultOpen } : {})}
      {...(p.open !== undefined ? { open: p.open } : {})}
      {...(p.onOpenChange !== undefined ? { onOpenChange: p.onOpenChange } : {})}
      persist={false}
    >
      {p.children}
    </CollapseCard>
  ),
  Badge: (p) => <Badge {...(p.tone !== undefined ? { tone: p.tone } : {})}>{p.children}</Badge>,
  Button: ({ variant, size, type, ...rest }) => (
    <Button
      {...(variant !== undefined ? { variant } : {})}
      {...(size !== undefined ? { size } : {})}
      {...(type === 'submit' || type === 'button' ? { type } : {})}
      {...rest}
    />
  ),
  IconButton: ({ label, variant, size, children, ...rest }) => (
    <IconButton
      label={label}
      {...(variant !== undefined ? { variant } : {})}
      {...(size !== undefined ? { size } : {})}
      {...rest}
    >
      {children}
    </IconButton>
  ),
  Tooltip: (p) => <Tooltip content={p.content}>{p.children}</Tooltip>,
  TooltipProvider: (p) => <TooltipProvider>{p.children}</TooltipProvider>,
  InfoPopover: (p) => (
    <InfoPopover
      {...(p.label !== undefined ? { label: p.label } : {})}
      {...(p.trigger !== undefined ? { trigger: p.trigger } : {})}
    >
      {p.children}
    </InfoPopover>
  ),
  Slider: (p) => (
    <Slider
      value={p.value}
      min={p.min}
      max={p.max}
      onValueChange={p.onValueChange}
      {...(p.step !== undefined ? { step: p.step } : {})}
      {...(p.format !== undefined ? { format: p.format } : {})}
      {...(p['aria-label'] !== undefined ? { 'aria-label': p['aria-label'] } : {})}
    />
  ),
  Switch: (p) => (
    <Switch
      {...(p.checked !== undefined ? { checked: p.checked } : {})}
      {...(p.onCheckedChange !== undefined ? { onCheckedChange: p.onCheckedChange } : {})}
      {...(p['aria-label'] !== undefined ? { 'aria-label': p['aria-label'] } : {})}
    />
  ),
  NavList: (p) => (
    <NavList
      items={p.items.map((it) => ({
        id: it.id,
        label: it.label,
        ...(it.meta !== undefined ? { meta: it.meta } : {}),
        ...(typeof it.icon === 'string' ? { icon: it.icon } : {}),
      }))}
      layout={p.layout}
      label={p.label}
      onSelect={p.onSelect}
      {...(p.current !== undefined ? { current: p.current } : {})}
    />
  ),
  Segmented: (p) => (
    <Segmented
      options={p.options}
      value={p.value}
      onValueChange={p.onValueChange}
      label={p.label}
      {...(p.size !== undefined ? { size: p.size } : {})}
    />
  ),
  TextField: ({ size, ...rest }) => (
    <TextField
      {...(size !== undefined ? { size } : {})}
      {...rest}
    />
  ),
  Empty: (p) => (
    <Empty
      title={p.title}
      {...(p.description !== undefined ? { description: p.description } : {})}
      {...(p.actions !== undefined ? { actions: p.actions } : {})}
      {...(p.icon !== undefined ? { icon: p.icon } : {})}
    />
  ),
};

export type { Kit };
