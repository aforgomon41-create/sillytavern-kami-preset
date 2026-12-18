/** 功能性图标（内联 SVG，跟随 currentColor）。皮肤要换图标风格用装饰或部件 CSS，不改这里的语义。 */
import * as React from 'react';

type P = React.SVGProps<SVGSVGElement>;
const base = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

export const IconCheck = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
export const IconChevronDown = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M6 9l6 6 6-6" /></svg>;
export const IconChevronRight = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M9 6l6 6-6 6" /></svg>;
export const IconClose = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const IconMinus = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M6 12h12" /></svg>;
export const IconCopy = (p: P): React.JSX.Element => <svg {...base} {...p}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>;
export const IconCode = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M8 7l-5 5 5 5M16 7l5 5-5 5" /></svg>;
export const IconPencil = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>;
export const IconTrash = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>;
export const IconSend = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M21 3L10 14" /><path d="M21 3l-6.5 18-4.5-7-7-4.5L21 3z" /></svg>;
export const IconFill = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M12 4v10M8 10l4 4 4-4" /><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2" /></svg>;
export const IconUndo = (p: P): React.JSX.Element => <svg {...base} {...p}><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>;
