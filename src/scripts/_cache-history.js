/* 输入为酒馆为本次补全组装的消息。按原聊天中实际可见的 AI 回复计算批次，
 * 不把子提示词、示例对话、隐藏楼层或本次未完成的用户输入算成新一轮。 */
export function kamiPrepareHistory(messages, source, policy, type) {
  if (!Array.isArray(messages) || !Array.isArray(source) || !source.length) return;
  function parts(m) {
    return typeof m.content === 'string' ? [m.content] :
      Array.isArray(m.content) ? m.content.map(p => p?.type === 'text' && typeof p.text === 'string' ? p.text : '') : [];
  }
  let start = -1, end = -1;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m || m.role !== 'system') continue;
    const text = parts(m).join('\n');
    if (start < 0 && /(?:^|\n)[ \t]*<CHAT_HISTORY>[ \t]*(?:\r?\n|$)/.test(text)) start = i;
    if (start >= 0 && /(?:^|\n)[ \t]*<\/CHAT_HISTORY>[ \t]*(?:\r?\n|$)/.test(text)) { end = i; break; }
  }
  if (start < 0 || end <= start) return;
  const floors = [];
  for (let i = 0; i < source.length; i++) {
    const m = source[i];
    if (m && !m.is_user && !m.is_system && m.mes && !m.extra?.tool_invocations?.length) floors.push(i);
  }
  if (type === 'swipe' && floors[floors.length - 1] === source.length - 1) floors.pop();
  const keep = Math.max(1, Math.floor(policy?.keepRounds || 10));
  const size = Math.max(1, Math.floor(policy?.batchRounds || 10));
  const cutoff = policy?.batch ? Math.max(0, Math.floor((floors.length - keep) / size) * size) : 0;
  const pins = new Set(policy?.pins || []);
  const seen = new Set();
  // 三类示范独立找最近一次。每次可有多张插图，保留同次生成的整组。
  const example = /<(options|medium|image_Tag|MakeImage|image)>([\s\S]*?)<\/\1>/g;
  const saved = /<(summary|search_results|char_setting|world_threads)>[\s\S]*?<\/\1>/g;
  let cursor = floors.length;
  for (let i = end - 1; i > start && cursor > 0; i--) {
    const m = messages[i];
    if (!m || m.role !== 'assistant' || m.tool_calls?.length || m.name === 'example_assistant') continue;
    const floor = floors[--cursor], textParts = parts(m);
    const text = textParts.join('\n');
    if (!text || !text.includes('<')) continue;
    const summary = text.match(/<summary>([\s\S]*?)<\/summary>/);
    // 多模态、签名、缺失或空摘要的楼层不整楼替换。核对摘要归属防止第三方注入导致楼号错位。
    const compress = cursor < cutoff && !pins.has(floor) && !m.signature && summary?.[1].trim()
      && String(source[floor].mes).includes(summary[0])
      && (typeof m.content === 'string' || m.content.every(p => p?.type === 'text'));
    const here = new Set();
    const next = textParts.map(t => {
      if (!t) return t;
      const selected = [];
      const reduced = t.replace(example, (block, tag, body) => {
        const key = tag === 'medium' || tag === 'options' ? tag : 'image';
        if (!body.trim() || seen.has(key)) return '';
        here.add(key);
        selected.push(block);
        return block;
      });
      if (!compress) return reduced;
      return (t.match(saved) || []).concat(selected).join('\n');
    });
    here.forEach(k => seen.add(k));
    if (next.every((v, j) => v === textParts[j])) continue;
    const content = typeof m.content === 'string' ? next[0] : m.content.map((part, j) =>
      part?.type === 'text' && typeof part.text === 'string' ? {...part, text:next[j]} : part);
    messages[i] = {...m, content};
  }
}
