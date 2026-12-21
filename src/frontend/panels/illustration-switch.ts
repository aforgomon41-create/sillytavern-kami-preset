type Result = { ok?: boolean; msg?: string };

/** 仅在确认旧模式关闭后开启新模式。第二步失败时保留实际状态，避免反向切换误开。 */
export function switchIllustration(from: string, to: string, disable: () => Result | undefined, enable: () => Result | void): string {
  let closed = false;
  try {
    const off = disable();
    if (!off?.ok) { return off?.msg || '无法关闭' + from; }
    closed = true;
    const on = enable();
    if (on && !on.ok) { return from + '已关闭，' + to + '开启失败' + (on.msg ? '：' + on.msg : ''); }
    return '已关闭' + from + '并开启' + to;
  } catch {
    return closed ? from + '已关闭，请检查' + to + '的状态' : '无法确认' + from + '已关闭，未继续切换';
  }
}
