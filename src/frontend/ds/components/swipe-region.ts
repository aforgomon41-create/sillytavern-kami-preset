import * as React from 'react';
import {registerSwipeRegion} from '../gestures';
import type {SwipeStep} from './context';

/** 向面板登记局部翻页区域。由同一个面板处理方向判定、阈值、下拉收起与取消。 */
export function useSwipeRegion(ref:React.RefObject<HTMLElement|null>,step:SwipeStep|null) {
  const fn=React.useRef(step);
  fn.current=step;
  React.useLayoutEffect(()=>{
    const el=ref.current;
    if(!el||!fn.current)return;
    return registerSwipeRegion(el,dir=>fn.current?.(dir));
  });
}
