/* 断点续写纯逻辑模块（零外部依赖，行首 export，供 build/kami-doc.mjs 内联与 Node 单测共用）。
 * - analyzeTruncation：识别未闭合的 <out_body> / <nyaruko_think> / <content> 并提取断点锚点。
 * - buildResumeInstruction / patchMessagesForResume：在保持 KV-Cache 的前提下构造直续指令并附带本楼思维链。
 * - stitchResumedOutput / mergeResumedReasoning：续写落地后清洗接缝、去重并合并两段思维链。 */

var RESUME_STRUCT_TAGS = [
  'nyaruko_think',
  'out_body',
  'introduction',
  'scene_state',
  'content',
  'appendix',
  'options',
  'kami_vars',
  'kami_vars_mutual',
  'char_setting',
  'world_threads',
  'search_results',
  'summary'
];

var RESUME_REOPEN_TAGS = ['introduction', 'content', 'appendix', 'options', 'kami_vars', 'char_setting', 'world_threads'];

export function analyzeTruncation(text) {
  var raw = typeof text === 'string' ? text : '';
  var stripped = raw.replace(/<!--[\s\S]*?-->/g, function (m) { return m.replace(/[^\n]/g, ' '); });
  var tagRe = new RegExp('<(\\/?)(' + RESUME_STRUCT_TAGS.join('|') + ')(?:\\s[^<>]*)?>', 'gi');
  var openStack = [];
  var sawOutBodyOpen = false, sawOutBodyClose = false;
  var sawThinkOpen = false, sawThinkClose = false;
  var sawContentOpen = false, sawContentClose = false;
  var match;
  while ((match = tagRe.exec(stripped)) !== null) {
    var full = match[0];
    if (/\/\s*>$/.test(full)) { continue; }
    var isClose = match[1] === '/';
    var tag = String(match[2] || '').toLowerCase();
    if (!isClose) {
      openStack.push(tag);
      if (tag === 'out_body') { sawOutBodyOpen = true; }
      else if (tag === 'nyaruko_think') { sawThinkOpen = true; }
      else if (tag === 'content') { sawContentOpen = true; }
    } else {
      if (tag === 'out_body') { sawOutBodyClose = true; }
      else if (tag === 'nyaruko_think') { sawThinkClose = true; }
      else if (tag === 'content') { sawContentClose = true; }
      for (var i = openStack.length - 1; i >= 0; i -= 1) {
        if (openStack[i] === tag) {
          openStack.splice(i);
          break;
        }
      }
    }
  }
  var truncated = false;
  var reason = '';
  var missingTag = '';
  if (sawOutBodyOpen && !sawOutBodyClose) {
    truncated = true;
    reason = 'unclosed_out_body';
    missingTag = '</out_body>';
  } else if (sawThinkOpen && !sawThinkClose) {
    truncated = true;
    reason = 'unclosed_think';
    missingTag = '</nyaruko_think>';
  } else if (sawContentOpen && !sawContentClose && !sawOutBodyClose) {
    truncated = true;
    reason = 'unclosed_content';
    missingTag = '</content>';
  }
  var anchorSrc = raw.replace(/[\r\n]+$/, '');
  var tailAnchor = anchorSrc.length > 160 ? anchorSrc.slice(-160) : anchorSrc;
  return {
    truncated: truncated,
    reason: reason,
    missingTag: missingTag,
    openStack: openStack,
    tailAnchor: tailAnchor
  };
}

export function buildResumeInstruction(opts) {
  opts = opts || {};
  var prevMes = typeof opts.prevMes === 'string' ? opts.prevMes : '';
  var analysis = opts.analysis || analyzeTruncation(prevMes);
  var maxReasoningChars = Number.isFinite(opts.maxReasoningChars) && opts.maxReasoningChars > 500
    ? Math.floor(opts.maxReasoningChars)
    : 12000;
  var rawReasoning = typeof opts.prevReasoning === 'string' ? opts.prevReasoning.trim() : '';
  var reasoningText = rawReasoning;
  if (reasoningText.length > maxReasoningChars) {
    var headKeep = Math.min(3500, Math.floor(maxReasoningChars * 0.35));
    var tailKeep = maxReasoningChars - headKeep;
    reasoningText = reasoningText.slice(0, headKeep) + '\n...[中段略]...\n' + reasoningText.slice(-tailKeep);
  }
  var stackText = analysis.openStack && analysis.openStack.length
    ? analysis.openStack.map(function (t) { return '<' + t + '>'; }).join(' -> ')
    : '<out_body>';
  var closeGuide = analysis.reason === 'unclosed_think'
    ? '先补完未闭合的思考并输出 </nyaruko_think>，再紧接着输出完整的 <out_body>...</out_body>。'
    : '直接从断点继续写完剩余正文与必要的 <appendix>（如选项、角色或暗线块），并按逆序闭合全部未闭合标签直到 </out_body>。';
  var lines = [
    '<resume_continuation_task>',
    '本条请求是上一条助手回复的【断点续写】，不是新的一轮对话。',
    '最高优先级覆盖规则：',
    '1. 忽略尾部关于「从头开始推演」「重新运行完整检查表」「重新输出完整 <out_body>」的指令；不要从头思考，直接对着断点续写。',
    '2. 严禁重复输出已经打开的标签（如 <out_body>、<introduction>、<!-- 奈亚子做前锋了~ -->、<content> 等），也不要重复断点锚点之前或锚点内的任何字符。',
    '3. 当前未闭合标签栈：' + stackText + '（缺失闭合：' + (analysis.missingTag || '</out_body>') + '）。' + closeGuide,
    '4. 断点前的最后原文锚点（你的输出第一字符必须紧接其后）：',
    '```text',
    analysis.tailAnchor || '',
    '```'
  ];
  if (reasoningText) {
    lines.push('5. 供你延续剧情思路用的本楼已有思维链（无需复述，也不要重做一遍）：');
    lines.push('<prior_reasoning>');
    lines.push(reasoningText);
    lines.push('</prior_reasoning>');
  }
  lines.push('</resume_continuation_task>');
  return lines.join('\n');
}

function stripResumeTailText(text) {
  var out = String(text || '');
  /* 移除酒馆自带的通用继续提示 */
  out = out.replace(/\[Continue your last message[^\]]*\]/gi, '');
  out = out.replace(/Continue your last message without repeating its original content\.?/gi, '');
  /* 移除整块 thinking_protocol（各种模型推理格式协议） */
  out = out.replace(/<thinking_protocol\b[\s\S]*?<\/thinking_protocol>/gi, '');
  /* 移除尾部「卡思维链」与重启指示块 */
  if (/(?:卡思维链|nyaruko_cot_start|奈亚子做前锋了|<out_body>.*?纯\s*XML)/.test(out)) {
    var hasProtected = /<(?:kami_state|kami_player_actions|kami_vars_schema|kami_vars_guide|kami_vars_feedback|kami_scene_state|kami_characters|kami_world_threads|god|search_results|INFORMATION|CHAT_HISTORY)\b/i.test(out);
    if (!hasProtected) {
      out = '';
    } else {
      var lines = out.split('\n');
      var kept = [];
      for (var i = 0; i < lines.length; i += 1) {
        var ln = lines[i];
        if (/(?:卡思维链|nyaruko_cot_start|奈亚子做前锋了|全部推演留在原生思考通道|仅输出符合\s*`?<output_rules>`?\s*的)/.test(ln)) { continue; }
        kept.push(ln);
      }
      out = kept.join('\n');
    }
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function patchMessagesForResume(chat, payload) {
  if (!Array.isArray(chat) || !payload || typeof payload !== 'object') {
    return { applied: false, strippedTailCount: 0 };
  }
  var lastAssistantIdx = -1;
  for (var i = chat.length - 1; i >= 0; i -= 1) {
    if (chat[i] && chat[i].role === 'assistant') {
      lastAssistantIdx = i;
      break;
    }
  }
  if (lastAssistantIdx < 0 && typeof payload.prevMes === 'string' && payload.prevMes) {
    chat.push({ role: 'assistant', content: payload.prevMes });
    lastAssistantIdx = chat.length - 1;
  }
  var strippedTailCount = 0;
  for (var j = chat.length - 1; j > lastAssistantIdx; j -= 1) {
    var msg = chat[j];
    if (!msg) { chat.splice(j, 1); strippedTailCount += 1; continue; }
    if (typeof msg.content === 'string') {
      var cleaned = stripResumeTailText(msg.content);
      if (!cleaned) {
        chat.splice(j, 1);
        strippedTailCount += 1;
      } else if (cleaned !== msg.content) {
        msg.content = cleaned;
        strippedTailCount += 1;
      }
    } else if (Array.isArray(msg.content)) {
      var keptParts = [];
      var changedParts = false;
      for (var p = 0; p < msg.content.length; p += 1) {
        var part = msg.content[p];
        if (part && part.type === 'text' && typeof part.text === 'string') {
          var cp = stripResumeTailText(part.text);
          if (!cp) { changedParts = true; continue; }
          if (cp !== part.text) { part.text = cp; changedParts = true; }
          keptParts.push(part);
        } else if (part) {
          keptParts.push(part);
        }
      }
      if (!keptParts.length) {
        chat.splice(j, 1);
        strippedTailCount += 1;
      } else if (changedParts) {
        msg.content = keptParts;
        strippedTailCount += 1;
      }
    }
  }
  chat.push({ role: 'user', content: buildResumeInstruction(payload) });
  return { applied: true, strippedTailCount: strippedTailCount };
}

function isCjkOrFullwidth(ch) {
  if (!ch) { return false; }
  return /[\u2e80-\u9fff\u3000-\u303f\uff00-\uffef\u2014\u2026\u201c\u201d\u2018\u2019]/.test(ch);
}

function isSignificantOverlap(s) {
  if (/^<\/?[a-zA-Z_][a-zA-Z0-9_]*>$/.test(s) && s.length >= 5) { return true; }
  var sig = s.replace(/[\s\u3000.,!?;:'"`~\-_=+*()[\]{}<>\/\\|，。！？；：、“”‘’（）【】《》—…·]/g, '');
  return sig.length >= 2;
}

export function stitchResumedOutput(beforeMes, afterMes, opts) {
  var before = typeof beforeMes === 'string' ? beforeMes : '';
  var after = typeof afterMes === 'string' ? afterMes : '';
  if (!before || !after) {
    return { text: after, changed: false, delta: '', notes: [] };
  }
  var base = before;
  var delta = '';
  if (after.indexOf(before) === 0) {
    delta = after.slice(before.length);
  } else {
    var trimmedBefore = before.replace(/[\s\u3000]+$/, '');
    if (trimmedBefore && after.indexOf(trimmedBefore) === 0) {
      base = trimmedBefore;
      delta = after.slice(trimmedBefore.length);
    } else {
      return { text: after, changed: false, delta: '', notes: [] };
    }
  }
  if (!delta) {
    return { text: after, changed: false, delta: '', notes: [] };
  }
  var notes = [];
  var analysis = (opts && opts.analysis) || analyzeTruncation(before);
  var openStack = Array.isArray(analysis.openStack) ? analysis.openStack : [];
  var openMap = Object.create(null);
  for (var k = 0; k < openStack.length; k += 1) { openMap[openStack[k]] = 1; }
  var beforeHasIntro = /<introduction(?:\s[^<>]*)?>/i.test(before.replace(/<!--[\s\S]*?-->/g, ''));

  /* ① 去掉酒馆 continue_postfix 塞进中文断句或残缺标签中间的单空格 */
  if (delta.charAt(0) === ' ' && delta.length > 1 && delta.charAt(1) !== ' ') {
    var prevLast = base.charAt(base.length - 1);
    var nextFirst = delta.charAt(1);
    var midTagCut = /<[\/A-Za-z_][^>]*$/.test(base);
    var bothAsciiWord = /[A-Za-z0-9]/.test(prevLast) && /[A-Za-z0-9]/.test(nextFirst);
    var shouldDropSpace = midTagCut || (!bothAsciiWord && (
      isCjkOrFullwidth(prevLast) ||
      isCjkOrFullwidth(nextFirst) ||
      prevLast === '<' || prevLast === '>' || prevLast === '\n' ||
      nextFirst === '<' || nextFirst === '\n'
    ));
    if (shouldDropSpace) {
      delta = delta.slice(1);
      notes.push('strip_postfix_space');
    }
  }

  /* ② 去掉模型误重复输出的已开外层标签与占位 <introduction> */
  var strippedTag = true;
  while (strippedTag && delta) {
    strippedTag = false;
    var leadMatch = /^[ \t\r\n]*/.exec(delta);
    var leadLen = leadMatch ? leadMatch[0].length : 0;
    var rest = delta.slice(leadLen);
    if (openMap.out_body) {
      var mOut = /^<out_body(?:\s[^<>]*)?>/i.exec(rest);
      if (mOut) {
        delta = rest.slice(mOut[0].length).replace(/^[ \t]*\r?\n?/, '');
        notes.push('strip_reopen_out_body');
        strippedTag = true;
        continue;
      }
      if (beforeHasIntro) {
        var mIntroBlock = /^<introduction(?:\s[^<>]*)?>\s*(?:(?:<!--[\s\S]*?-->|<scene_state(?:\s[^<>]*)?>[\s\S]*?<\/scene_state>)\s*)*<\/introduction>/i.exec(rest);
        if (mIntroBlock) {
          delta = rest.slice(mIntroBlock[0].length).replace(/^[ \t]*\r?\n?/, '');
          notes.push('strip_dup_intro');
          strippedTag = true;
          continue;
        }
      }
    }
    for (var ti = 0; ti < RESUME_REOPEN_TAGS.length; ti += 1) {
      var tagName = RESUME_REOPEN_TAGS[ti];
      if (!openMap[tagName]) { continue; }
      var mTag = new RegExp('^<' + tagName + '(?:\\s[^<>]*)?>', 'i').exec(rest);
      if (mTag) {
        delta = rest.slice(mTag[0].length);
        notes.push('strip_reopen_' + tagName);
        strippedTag = true;
        break;
      }
    }
  }

  /* 再次检查去标签后残余的单空格 */
  if (notes.length > 0 && delta.charAt(0) === ' ' && delta.length > 1 && delta.charAt(1) !== ' ') {
    var pLast2 = base.charAt(base.length - 1);
    var nFirst2 = delta.charAt(1);
    if (!( /[A-Za-z0-9]/.test(pLast2) && /[A-Za-z0-9]/.test(nFirst2) )) {
      delta = delta.slice(1);
    }
  }

  /* ③ 首尾精确重叠子串去重（长度 4～120） */
  var maxLen = Math.min(120, base.length, delta.length);
  for (var len = maxLen; len >= 4; len -= 1) {
    var tail = base.slice(-len);
    if (delta.slice(0, len) === tail && isSignificantOverlap(tail)) {
      delta = delta.slice(len);
      notes.push('dedup_overlap:' + len);
      break;
    }
  }

  var stitched = base + delta;
  return {
    text: stitched,
    changed: stitched !== after,
    delta: delta,
    notes: notes
  };
}

export function mergeResumedReasoning(prevReasoning, curReasoning) {
  var prev = typeof prevReasoning === 'string' ? prevReasoning.trim() : '';
  var cur = typeof curReasoning === 'string' ? curReasoning.trim() : '';
  if (!prev) { return cur; }
  if (!cur) { return prev; }
  if (cur.indexOf(prev) >= 0) { return cur; }
  if (prev.indexOf(cur) >= 0) { return prev; }
  return prev + '\n\n---\n【断点续写】\n' + cur;
}
