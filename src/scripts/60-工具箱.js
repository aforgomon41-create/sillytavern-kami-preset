/* ============================================================
 * 🧰 工具箱 v2.0（压缩 / 网络搜索 / 其他功能 / 更新）
 * 2026-10-30 脚本整理：界面换成「🧩 运行库」的 ToolboxPanel（文件末尾「界面接线」一段，原「🧪 工具箱」并入），
 * 下面关于旧面板（DOM 拼的窗口、契约类、手势）的历史说明只作追溯。
 * 原压缩脚本 ID 与 KamiSummarize 接口保持兼容；下方 v1.x 为压缩功能历史。
 * 酒馆助手（TavernHelper / JS-Slash-Runner 4.9.5+）脚本
 * ------------------------------------------------------------
 * ⚠️ v1.3 起摘要请求会带 json_schema —— 这个参数要**酒馆助手 4.11** 才认
 *   （本机实测版本 4.11.0）。旧版会静默忽略它，此时靠 OUTPUT_CONTRACT 那段
 *   提示词约束输出格式，功能不受影响，只是少了服务端强制。
 * v1.3（2026-09-29，三个用户反馈的 bug）：
 *   · 摘要改走结构化输出（json_schema + 提示词契约双保险），解析器只认合法 JSON：
 *     供应商报错信息再也不会被当成压缩块写进世界书（旧版只要非空就收）。
 *     解析不过自动换边重试一次，仍不过就判该块失败 —— 不写盘、不隐藏、断点续跑。
 *     落盘前一定还原成人话（时间线/本块剧情/关键变化），世界书条目里不塞 JSON。
 *   · **块条目的正文是唯一真相**：面板读条目本身，不再读账本里的副本；
 *     保存时也不再回写正文 —— 你在世界书里手改的内容既不会被无视，也不会被覆盖。
 *     账本瘦身成 v3（只有结构：前沿 / 例外楼层 / 我们隐藏过哪些楼 / 待重做段 / 块档案）。
 *     世界书保存事件（worldinfo_updated）会触发面板自动对账，另有「刷新」按钮兜底。
 *   · **缺块会补**：账本里有档案、条目却没了的段记成「待重做」，
 *     下次大总结先重做这些段（连已隐藏楼层的原文一起读回来），再往前推进。
 *     账本也丢了的极端情况：面板报警 + 一颗按钮，由用户决定要不要重新纳入。
 *
 * v1.4（2026-12-28，知情边界留存）：压缩块额外保留约 40–80 token 的「知情与传闻」：
 *   · 默认任务与运行时 OUTPUT_CONTRACT 要求 changes 追加以「知情与传闻：」开头的条目，
 *     写清谁知道什么、来源与认知状态（确认/听闻/推测/误信）；秘密、谎言和传闻不转成事实；
 *   · 超长楼层材料不再在尾部硬截断：summary / char_setting / world_threads / offstage
 *     等完整闭合的后处理块原样保留在材料末尾（clipFloorForSummary）；
 *   · 摘要 JSON 仍是 timeline / plot / changes 三字段，旧自定义模板与旧测试继续兼容。
 *
 * v1.2：iOS 上面板打不开的修法（舞台高度下限 + 滚回原点 + 窄屏判定改读 body）。
 * v1.1（2026-09-21，并入主任务线）：摘要提示词支持多模板；四个控件类名迁到
 * 契约 §4.2 新登记的 `.kami-text` / `.kami-select` / `.kami-textarea`
 * （此前借用数字框的 `.kami-number`，被那条 `text-align:right` 带成了右对齐）。
 *
 * 长上下文压缩的中转面板。两个模式**并存**（可以同时开：
 * 默认不建议，只有「超长期玩同一个会话」才两个都开 —— 口径见引导「长文压缩」页），
 * 各管各的，互不依赖：
 *
 * ① 滚动压缩（管理酒馆正则，不自己压缩）
 *    面板里开关正则「压缩|摘要/设定」（id 0c74198f…，真相在 src/regex/list.json），
 *    并可调整它的起始深度（minDepth，默认 20）。写入走酒馆助手的正则接口
 *    （replaceTavernRegexes → 活设置 + saveSettingsDebounced），不碰预设文件。
 *    本脚本关闭后这条正则**照常工作**——它本来就独立于任何脚本。
 *
 * ② 超限压缩（大总结）
 *    平时不压缩。每次生成前只做「只读测量」：钩住宿主 fetch（照反截断的链式规矩，
 *    只读不改），数一次实际要发送的 token。估算值 = 头部开销（实测总tg -
 *    实测楼层和）+ 当前未隐藏楼层 + 新输入。达到上限（默认 400k）自动触发，
 *    也可以在面板里手动触发：
 *      · 圈定范围：上一压缩前沿 + 1 ～ 当前楼层 - 保留楼数（默认 20），
 *        已隐藏的与「例外楼层」跳过；
 *      · 按每块楼数（默认 20）切块，每块一次**独立摘要请求**
 *        （generateRaw 原始路径：不带预设、tool_choice:'none'——反截断认得
 *        这个标记会主动放手；原始路径不经过酒馆正则引擎，拿到的是楼层原文）；
 *      · 每个块的请求都带上**之前所有压缩块**与**例外楼层**的信息，接力连贯；
 *      · 全部成功的块才落盘：**一个块一个世界书条目**
 *          「📜 压缩块 #N｜楼层 X-Y」 常驻 · @D⚙ 按深度注入
 *            深度 = 块尾楼层之后的未隐藏楼层数 → 块锚定在自己最后一名"住户"
 *            的正后方；同深度时 order 取 1000000-起始楼号，先来的块排前面。
 *            深度只在例外楼层/保留楼数变化时需要重算（面板会自动同步），
 *            聊天照常增长不影响——深度按"距末尾"数，保留区大小不变它就不变。
 *          「📜 压缩状态（勿动）」 关闭 · JSON 账本（块档案/例外楼层/压缩前沿）
 *        聊天没有绑定世界书时自动创建并绑定。世界书由酒馆自己注入提示词，
 *        所以**切预设、刷新页面、甚至关掉本脚本，压缩块都在**；
 *      · 然后把已总结楼层标记隐藏（酒馆原生 is_hidden：不进提示词，
 *        界面上变半透明仍可读，消息菜单可手动解除）。
 *      · 中途失败：已成功的块照常落盘并隐藏，失败块连同后面的楼层原样保留，
 *        下次触发从断点继续。
 *
 * ③ 摘要条目状态卡
 *    显示「🧱 摘要(小总结)」条目（id 3fd5251a…）的开关，可手动开关
 *    （走 prompt_order + saveSettingsDebounced，与 🌟 预设设置同一条安全通道）。
 *    **任何模式下都不自动开关它**。说明文字向用户讲清楚：
 *    滚动压缩开着时应常开摘要条目——哪一楼没生成摘要，那一楼被压缩后就
 *    什么都不剩；只开超限压缩时则可关（大总结读的是楼层原文）。
 *
 * 面板骨架照抄 40-预设设置.js：.kami-* 契约类 + 手势共享模块 + 内联兜底皮肤，
 * 四套皮肤零改动。面板位置存脚本变量 kami-summarize。
 *
 * ⚠️ 组件类的**标准是预设设置面板**（40-预设设置.js），不是引导面板：
 *   · 开关卡 = button.kami-item.kami-card + .is-on + aria-pressed（40 第 1546 行）
 *   · 动作按钮 = kami-btn / kami-btn--ghost（40 第 1367 行的卡片头钮就是 ghost）
 *   · 预设设置面板**没有** --primary，accent 填充那是引导面板 footer 的语汇，别用
 *   · 数字框 input.kami-number、关闭 kami-icon-btn、注释标记 data-kami-note-mark 同源
 *
 * v1.0 变更（主任务审计单，2026-09-21）：
 *   · 面板控件一律吃契约类：字段行 = .kami-field 三件套（40 号第 1538-1545 行同款），
 *     开关卡 = span.kami-card-head > span.kami-item-main，按钮 = kami-btn--ghost。
 *     **99 处内联外观清零**，只剩契约认可的例外（舞台几何 / touchAction / 开合 display）；
 *     剩下少数「契约里没有登记类」的尺寸（宽控件撑满、多行文本框、小标签行、块正文换行）
 *     收进 LAYOUT_CSS 一段只写布局的注入样式（先例 = 50 号 GUIDE_CSS 排版层）。
 *   · 标题栏稳定两行且零对抗：副标题（世界书名）撤到「压缩块」区——它曾是爆行根源
 *     （flex 开 wrap 后按自然宽度断行），撤掉后 rain 的 order:3 匹配不到任何元素。
 *   · 开关态高亮改回吃皮肤（主任务已修好三套皮肤选择器缺的空格），删掉自注入的 HILITE_CSS。
 *   · 修：COPY.blocks.blockTag 漏定义（块标题渲染出 undefined）、例外楼层空值加出 #0、
 *     st.error 面板不可见（现渲染在压缩块区并指路清除）、清除按钮三种文案统一走 COPY、
 *     注销后流水线不再写盘/隐藏、两段确认定时器与指针捕获入注销、世界书写入串行化、
 *     楼层删除收拢落盘、数字框改值不再整片重画（焦点不丢）、提示词角色下拉带条目序号。
 *   · meta export_with.data 改 false：自定义接口的密钥不随预设导出。
 *
 * 已知边界（docs/大总结功能.md 有完整说明）：
 *    · 删除楼层会让已有压缩块的楼层号漂移（酒馆的删除事件不报被删序号）；
 *    · 脚本运行中不重入；注销不影响已写入的世界书条目、已隐藏的楼层与正则状态；
 *    · 触发上限按「实测发送 token」算，上限大于模型上下文时会在触发前先撑爆，
 *      请按模型调小（页脚常驻显示上次实测值）。
 *
 * 控制台：KamiSummarize.status() / .inspect() / .runOnce() / .shutdown()
 * 本脚本不使用任何斜杠命令，一切功能都依赖酒馆助手接口。
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '2.0';
  var API_NAME = 'KamiSummarize';
  var VARS_KEY = 'kami-summarize';
  var CHAR_ID = 100001; /* ── 对象标识（真相在 src/regex/list.json 与 src/preset.base.json） ── */
  var ROLL_ID = '0c74198f-1acc-43e3-8d88-d776d7242b89';   // 压缩|摘要/设定(默认最小深度20)
  var ROLL_NAME = '压缩|摘要/设定';
  var SUMMARY_ID = '3fd5251a-b51b-4fc2-a4a8-fbb955faa527'; // 🧱 摘要(小总结)
  var LB_BLOCK_PREFIX = '📜 压缩块 #';
  var LB_STATE = '📜 压缩状态（勿动）';

  var DEF_THRESHOLD = 400000;
  var DEF_KEEP = 20;
  var DEF_CHUNK = 20;
  var MAX_FLOOR_CHARS = 12000;   // 单楼进入摘要请求的上限（超长截断普通叙述，尾部四类后处理块完整保留）
  var MAX_PIN_CHARS = 4000;      // 例外楼层进入摘要请求的上限（同样保留尾部后处理块）
  var MAX_PROMPT_ENTRIES = 6;    // 头/尾各自最多几个条目

  /* ── 默认任务提示词（「恢复默认」回到这里） ── */
  var DEFAULT_TASK = [
    '<compress_task>',
    '# 任务：撰写剧情压缩块',
    '',
    '你是一部正在连载的长篇互动故事的剧情记录员。你会按顺序收到三份材料：',
    '1.【历史压缩块】更早剧情的既有提要，按时间排列；',
    '2.【例外楼层】被要求完整保留的楼层原文，只用来理解上下文，不要复述它们；',
    '3.【本块楼层】本次要总结的楼层原文，包含玩家楼层与角色楼层。',
    '',
    '请通读本块楼层，对照历史压缩块，写出**本块**的剧情提要。',
    '',
    '## 输出格式（严格遵守）',
    '只输出一个 JSON 对象，不要解释、开场白或代码块标记：',
    '{"timeline":"…","plot":"…","changes":["…","知情与传闻：…"]}',
    '· timeline：本块覆盖的时间跨度与场景转移，一到两句；',
    '· plot：本块的剧情提要，第三人称叙述，300 到 600 字，须覆盖核心事件及其因果、',
    '  人物关系与情绪的变化、重要对话得出的结论、地点与物品的转移；',
    '· changes：原有 0 到 8 条关键变化照常逐条写（人物状态与关系、物品地点与时间线的推进、',
    '  尚未解决、后续必须回收的伏笔）。本块有场外行动或知情变化时，再**另加** 1 到 3 条以「知情与传闻：」开头的条目，',
    '  合计约 40 到 80 token：写清谁知道了什么、来源与获知途径、认知状态（确认/听闻/推测/误信）。',
    '  秘密、谎言、未经证实的传闻必须保留原状态，绝不能改写成客观事实；没有场外行动和知情变化时，',
    '  省略额外条目。原有条目与知情条目合起来是字符串数组。',
    '',
    '## 写作规则',
    '- 与历史压缩块自然衔接：已写过的信息不重复，只写增量与变化；',
    '- 对话概括为转述，但约定、承诺、威胁、转折这类关键台词必须保留原意；',
    '- 人名、称谓、专有名词沿用原文写法，不要改译或简写；',
    '- 楼层里的 XML 标签（<summary>、<options>、<offstage> 等）只是格式外壳：标签本身忽略，',
    '  但 <summary> 里的「知情与传闻」与 <offstage> 里的场外经过都属于摘要材料，不能当格式残留丢弃。',
    '  场外经过是世界背景，不等于主角或所有在场者的已见已知；谁实际知道、如何知道，仍按原文的来源与传播链记录；',
    '- 已确认的事实、角色的秘密、谎言、听闻与推测分开写；不得把角色误信或尚未证实的传言写成客观事实；',
    '- 不替代或改写玩家角色的行动与决定；只记录已经发生的经过与知情边界；',
    '- 状态要具体：伤势、持有物、金钱、时间点宁可写细，不要含糊带过；',
    '- 本块结尾悬而未决的情节点，必须在 changes 里单列一条；',
    '- JSON 的字符串里不要出现 markdown 语法（列表、加粗、标题都不要）。',
    '</compress_task>'
  ].join('\n');

  /* 结构化输出的**运行时契约**：不管用户把「任务正文」改成什么样子，
     这一段都会作为最后一条消息附在请求末尾。必要性：老用户的自定义提示词
     与模板存在脚本变量里，它们不懂 JSON，光靠默认任务正文救不了 ——
     少了它，这些人的摘要会永远卡在「返回内容不是合法 JSON」。
     格式只此一处权威（默认任务正文里那份是给人看的副本）。 */
  var OUTPUT_CONTRACT = [
    '<output_format>',
    '最后一步：把上面的结果整理成**一个 JSON 对象**输出，不要输出任何其它内容。',
    '',
    '{"timeline":"…","plot":"…","changes":["…","知情与传闻：…"]}',
    '',
    '· timeline：字符串。本块覆盖的时间跨度与场景转移，一到两句。',
    '· plot：字符串。本块的剧情提要，第三人称叙述，300 到 600 字。',
    '· changes：字符串数组。原有 0 到 8 条关键变化照常写，每条一句话。有场外行动或知情变化时，末尾另加 1 到 3 条以「知情与传闻：」开头的条目，合计约 40 到 80 token，写清谁知道了什么、来源与认知状态（确认/听闻/推测/误信）；秘密、谎言和未经证实的传闻保留原状态，不得写成事实；没有新增则省略额外条目。',
    '',
    '若无法完成总结，同样必须返回此结构的 JSON，并将 plot 替换为实际说明。',
    '只输出这一个 JSON 对象：不要解释、不要开场白、不要代码块标记，也不要 markdown 语法。',
    '</output_format>'
  ].join('\n');

  /* ── 面板文案（唯一出处；改文案只动这张表） ──
     {x} {n} {a} {b} {c} {err} {lb} 是占位符，润色时必须原样保留。 */
  var COPY = {
    "hubTip": "压缩、网络搜索与其他功能（点击展开工具箱）",
    "hubAbsent": "工具箱脚本未就绪",
    "mode": {
      "section": "压缩模式",
      "rollTitle": "滚动压缩",
      "rollDepthLine": "超过 {n} 楼只发摘要",
      "rollNote": "把较早的旧楼层替换为单楼摘要。只在超长期会话里才建议与超限压缩同时开。",
      "grandTitle": "超限压缩（大总结）",
      "grandNote": "平时发送完整楼层。发送量达到上限后自动把旧楼层总结成压缩块并隐藏。",
      "on": "开启",
      "off": "关闭",
      "bad": "不可用"
    },
    "roll": {
      "section": "滚动压缩参数",
      "depthLabel": "起始深度",
      "depthHint": "距最新楼层超过此数值时只发摘要。填 0 表示从第 1 楼起全部压缩。"
    },
    "grand": {
      "section": "超限压缩参数",
      "thresholdLabel": "触发上限",
      "thresholdHint": "总发送量达到此 token 上限时自动触发大总结。建议小于模型的上下文窗口。",
      "keepLabel": "保留最新楼数",
      "keepHint": "最新的这部分楼层永远发送完整原文，不参与大总结与隐藏。",
      "chunkLabel": "每块楼数",
      "chunkHint": "每次把设定数量的旧楼层总结为 1 个压缩块，各块生成后不再合并。",
      "runNow": "立即大总结",
      "running": "总结中",
      "unhideAll": "全部取消隐藏",
      "clearData": "清除压缩数据",
      "clearArmed": "再点一次确认",
      "runHint": "手动触发不受开关限制。若中途失败会停在失败处，下次从断点继续。"
    },
    "model": {
      "section": "大总结模型",
      "tavern": "跟随酒馆",
      "custom": "自定义接口",
      "note": "选择大总结使用的 AI 接口。跟随酒馆使用当前连接，自定义接口可保存多套独立配置。",
      "cfgLabel": "已存配置",
      "noCfgName": "（未命名配置）",
      "sourceLabel": "接口格式",
      "apiUrlLabel": "接口地址",
      "keyLabel": "密钥",
      "modelLabel": "模型名",
      "sources": [
        {
          "v": "custom",
          "n": "OpenAI 兼容（自定义）"
        },
        {
          "v": "openai",
          "n": "OpenAI"
        },
        {
          "v": "claude",
          "n": "Claude"
        },
        {
          "v": "makersuite",
          "n": "Gemini（Google AI Studio）"
        },
        {
          "v": "deepseek",
          "n": "DeepSeek"
        },
        {
          "v": "xai",
          "n": "xAI"
        },
        {
          "v": "openrouter",
          "n": "OpenRouter"
        },
        {
          "v": "azure_openai",
          "n": "Azure OpenAI"
        }
      ],
      "sourceHint": "接口格式须与接口地址匹配。例如选 Claude 格式时，地址必须支持 Anthropic 协议。",
      "apiUrlHint": "自定义格式请填写完整请求地址。其他格式一般填反代地址，留空则使用官方地址。",
      "keyHint": "密钥按酒馆账号分别保存在当前浏览器的本地存储中，不随预设导出，也不会写入聊天记录或世界书。",
      "modelHint": "可直接填写模型名称，也可点击下方按钮在线获取模型列表。",
      "fetchModels": "获取模型列表",
      "fetching": "获取中…",
      "fetchFail": "获取模型列表失败：{err}",
      "fetchEmpty": "接口未返回任何可用模型",
      "fetchPick": "（请选择模型）",
      "pickModelLabel": "选择模型",
      "pickLabel": "连接配置",
      "pickCurrent": "当前连接",
      "pickMissing": "连接配置「{name}」已不存在，本次自动使用当前连接",
      "pickNone": "酒馆中没有已保存的对话补全连接配置",
      "pickHint": "可直接选用酒馆已保存的连接配置，无需重复填写接口参数。",
      "pickProxyNote": "使用酒馆代理的配置可能无法读取其内置密钥。若总结失败，请切换至自定义接口手动填写密钥。",
      "saveAs": "存为新配置",
      "namePh": "配置名称",
      "nameMissing": "请先输入配置名称",
      "saveDone": "已保存配置「{name}」",
      "delBtn": "删除当前配置",
      "delDone": "已删除配置「{name}」",
      "delLast": "至少保留一套配置",
      "customHint": "地址、密钥与模型名均填写完整后生效。若有缺失将自动回退为跟随酒馆。"
    },
    "prompts": {
      "section": "摘要提示词",
      "head": "头部提示词（可选）",
      "task": "任务正文（后接剧情材料）",
      "tail": "尾部提示词（可选）",
      "addEntry": "添加一条",
      "removeEntry": "删除",
      "reset": "恢复默认",
      "roleLabel": "角色",
      "hint": "头尾可自由增删角色与内容条目，任务区用于调整总结规则。改动即时生效。",
      "roleSystem": "系统",
      "roleUser": "用户",
      "roleChar": "角色",
      "tplLabel": "提示词模板",
      "tplNamePh": "模板名称",
      "tplSaveAs": "存为新模板",
      "tplDel": "删除当前模板",
      "tplDelLast": "至少保留一套模板",
      "tplSaved": "已保存模板「{name}」",
      "tplDeleted": "已删除模板「{name}」",
      "tplNameMissing": "请先输入模板名称",
      "tplHint": "切换模板会替换提示词内容与结构，保存后可随时切换不同总结风格。",
      "tplDefaultName": "默认"
    },
    "pins": {
      "section": "例外楼层（不参与压缩）",
      "empty": "暂无例外楼层",
      "ph": "楼层号",
      "add": "添加",
      "remove": "移除",
      "chipTitle": "点击移除",
      "note": "例外楼层始终保留原文显示且不被隐藏。每次生成压缩块时，模型都会参考这些楼层的完整原文。"
    },
    "blocks": {
      "section": "压缩块",
      "blockTag": "块",
      "empty": "暂无压缩块。开启超限压缩达到上限后会自动生成，也可点击顶部的「立即大总结」手动生成。",
      "depthTag": "注入深度",
      "note": "每个压缩块对应一个世界书条目（📜 压缩块 #N），按位置锚定在楼层后注入。数据保存在当前绑定的世界书「{lb}」中，更换预设不会丢失。条目正文支持手动修改，改完点「刷新」即可同步。",
      "lbNone": "（当前聊天未绑定世界书）",
      "errHint": "压缩数据读取异常：{err}",
      "errFix": "可点击顶部「清除压缩数据」重置当前聊天的压缩记录。已被隐藏的楼层不会受影响。",
      "pendingTag": "待重新生成",
      "pendingNote": "有 {n} 个楼层的压缩块条目缺失或被清空。下次大总结会自动重新总结并补回。",
      "orphanNote": "检测到 {n} 个已隐藏楼层没有压缩块。手动隐藏的楼层无需处理；若因条目误删导致，可点下方按钮重新总结。",
      "orphanBtn": "重新纳入大总结",
      "dupNote": "发现 {n} 组楼层范围重复的压缩块，目前仅生效其中一块。建议在世界书里删掉多余条目。",
      "suspectNote": "有 {n} 个压缩块的内容疑似接口报错，已在下方标出。在世界书里删掉对应条目后重新大总结即可。",
      "suspectTag": "疑似失败内容",
      "refresh": "刷新",
      "refreshTip": "重新读取世界书，同步手动修改的内容"
    },
    "entry": {
      "section": "「🧱 摘要(小总结)」条目",
      "turnOn": "开启条目",
      "turnOff": "关闭条目",
      "note": "使用滚动压缩时建议常开此条目，避免旧楼层因缺少单楼摘要而丢失剧情。仅使用超限压缩时可关闭。本面板不会自动改变此条目的开关状态。"
    },
    "toasts": {
      "running": "大总结正在进行中，请等待当前任务完成",
      "noChat": "当前没有打开的聊天",
      "start": "大总结开始（{x}）",
      "startAuto": "达到上限自动触发",
      "startManual": "手动触发",
      "nothing": "没有需要压缩的楼层（当前已保留最新 {n} 楼）",
      "onlyPins": "范围内无待压缩楼层（前沿已推进至第 {n} 楼）",
      "partial": "大总结未全部完成：{err}",
      "partialTail": "。已完成的 {n} 个压缩块照常生效。",
      "done": "大总结完成：新增 {a} 个压缩块，隐藏 {b} 楼（当前共 {c} 块）",
      "repairFail": "补回楼层 {range} 的压缩块失败：{err}",
      "repairQueued": "已将 {n} 个隐藏楼层重新加入大总结，下次触发时会自动补回压缩块",
      "refreshed": "已重新读取世界书",
      "schemaBad": "模型未按要求格式作答（{why}）。本块未写入，楼层完整保留，可稍后重试。返回内容：{head}",
      "schemaWhy": {
        "empty": "返回内容为空",
        "errorText": "接口返回错误信息",
        "noJson": "未按要求格式输出",
        "badJson": "输出被打断，格式不完整",
        "errorJson": "接口返回错误数据",
        "noFields": "缺少剧情提要正文"
      },
      "noHidden": "当前聊天没有被隐藏的楼层",
      "noOrphan": "没有需要重新纳入的隐藏楼层",
      "unhideDone": "已恢复 {n} 个楼层的显示（压缩数据保持原样）",
      "noLorebook": "当前聊天未绑定世界书，且没有压缩数据",
      "clearFail": "删除世界书条目失败：{err}",
      "clearDone": "已清除当前聊天的压缩数据（共 {n} 个条目，已隐藏楼层保持原样，可点击「全部取消隐藏」恢复显示）",
      "pinRange": "楼层号必须在 0 到 {n} 之间",
      "pinMissing": "例外楼层中不存在 #{n} 楼",
      "pinDup": "#{n} 楼已在例外楼层中",
      "pinSaveFail": "写入世界书失败：{err}",
      "pinAdded": "已添加例外楼层 #{n} 楼",
      "pinRemoved": "已移除例外楼层 #{n} 楼",
      "grandOn": "超限压缩已开启：发送量达到 {n} token 时自动触发大总结",
      "numBad": "请填写有效数字",
      "writeFail": "写入失败：{err}",
      "toggleFail": "切换失败：{err}",
      "noSummaryEntry": "当前预设中未找到「🧱 摘要(小总结)」条目",
      "noRollRegex": "当前预设中未找到滚动压缩正则「{name}」",
      "noGenerate": "酒馆助手缺少 generateRaw 接口（请检查酒馆助手版本）",
      "emptyReply": "模型返回内容为空",
      "tooMany": "头部与尾部最多各添加 {n} 条",
      "saveFail": "保存失败：{err}"
    }
  };
  /* ── 面板文案到这里为止 ── */

  /* 面板手势共享模块（构建期内联，两块面板共用同一份） */
  /* @@KAMI_CACHE_SESSION@@ */
  /* @@KAMI_TOOLBOX_TABS@@ */
  /* @@KAMI_TOOLBOX_BRIDGE@@ */
  /* @@KAMI_SEARCH_PROVIDERS@@ */
  /* @@KAMI_SEARCH_PURE@@ */
  /* @@KAMI_SEARCH_TASK_DEF@@ */
  /* @@KAMI_SEARCH_TASK@@ */
  /* @@KAMI_RESPONSE_PIPELINE@@ */
  /* @@KAMI_RESPONSE_TRANSPORT@@ */
  /* @@KAMI_SEARCH_NATIVE_PROBE@@ */
  /* @@KAMI_USER_SCOPE@@ */
  /* @@KAMI_LOCAL_STORE@@ */
  /* @@KAMI_SEARCH_SERVICE@@ */
  /* @@KAMI_LLM_POOL@@ */
  /* @@KAMI_LLM_SETTINGS@@ */
  /* @@KAMI_SEARCH_MANUAL_UI@@ */
  /* @@KAMI_TAG_CATALOG@@ */
  /* @@KAMI_NAI_PURE@@ */
  /* @@KAMI_IMAGE_DB@@ */
  /* @@KAMI_NARRATIVE_SCHEMA@@ */
  /* @@KAMI_SOLVE_KAMI@@ */
  /* @@KAMI_POSTPROC_PURE@@ */
  /* @@KAMI_WORLD@@ */
  /* @@KAMI_POSTPROC_SERVICE@@ */
  /* @@KAMI_IMAGE_SERVICE@@ */

  /* 压缩纯逻辑（摘要响应解析器 + 世界书对账器；构建期内联，离线单测直接读那份源码） */
  /* @@KAMI_SUMMARIZE_PURE@@ */

  /* 兜底皮肤（唯一真相：src/skin/base.css，构建期内联成字符串常量） */

  /* ───────── 宿主窗口 ───────── */

  function looksLikeTavern(w) {
    try {
      var d = w.document;
      if (!d) { return false; }
      if (d.getElementById('send_textarea')) { return true; }
      if (d.querySelector('#chat')) { return true; }
      if (d.querySelector('.mes_text')) { return true; }
      if (d.querySelector('#sheld')) { return true; }
    } catch (e) { }
    return false;
  }

  var HOST = (function () {
    var c = [window], i, w;
    try { if (window.parent && window.parent !== window) { c.push(window.parent); } } catch (e) { }
    try { if (window.top && window.top !== window && window.top !== window.parent) { c.push(window.top); } } catch (e) { }
    for (i = 0; i < c.length; i++) { if (looksLikeTavern(c[i])) { return c[i]; } }
    for (i = 0; i < c.length; i++) {
      w = c[i];
      try { if (w && w.document && w.document.documentElement) { return w; } } catch (e) { }
    }
    return window;
  })();
  var HDOC = null;
  try { HDOC = HOST.document; } catch (e) { HDOC = document; }

  function log(msg) {
    try { if (window.console && console.log) { console.log('[压缩] ' + msg); } } catch (e) { }
  }
  function toast(kind, msg, title) {
    try {
      var box = (HOST && HOST.toastr) || (typeof toastr !== 'undefined' ? toastr : null);
      if (box && typeof box[kind] === 'function') { box[kind](msg, title || '📜 压缩'); }
    } catch (e) { }
    log('TOAST(' + kind + ') ' + msg);
  }
  function msgOf(e) { return (e && e.message) ? e.message : String(e); }

  /* ───────── 酒馆设置读取（照抄 40-预设设置.js 的通道） ───────── */

  function stCtx() {
    var cands = [], i;
    function push(o) { try { if (o && cands.indexOf(o) < 0) { cands.push(o); } } catch (e) { } }
    try { push(window.SillyTavern); } catch (e) { }
    try { push(HOST && HOST.SillyTavern); } catch (e) { }
    try { if (window.parent && window.parent !== window) { push(window.parent.SillyTavern); } } catch (e) { }
    try { if (window.top && window.top !== window) { push(window.top.SillyTavern); } } catch (e) { }
    for (i = 0; i < cands.length; i++) {
      try { if (typeof cands[i].getContext === 'function') { return cands[i].getContext(); } } catch (e) { }
    }
    return null;
  }
  function settingsOf(ctx) {
    if (!ctx) { return null; }
    try { if (ctx.chatCompletionSettings) { return ctx.chatCompletionSettings; } } catch (e) { }
    try { if (HOST && HOST.oai_settings) { return HOST.oai_settings; } } catch (e) { }
    return null;
  }
  function pickOrder(s) {
    var list = (s && s.prompt_order) ? s.prompt_order : [], i, best = null;
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].character_id === CHAR_ID && list[i].order && list[i].order.length) { return list[i]; }
    }
    for (i = 0; i < list.length; i++) {
      if (!list[i] || !list[i].order || !list[i].order.length) { continue; }
      if (!best || list[i].order.length > best.order.length) { best = list[i]; }
    }
    return best;
  }
  function readRaw() {
    var ctx = stCtx();
    if (!ctx) { return { ok: false, error: '拿不到酒馆设置：SillyTavern.getContext 不可用' }; }
    var s = settingsOf(ctx);
    if (!s) { return { ok: false, error: '酒馆设置里没有 chatCompletionSettings' }; }
    var pm = pickOrder(s);
    if (!pm) { return { ok: false, error: '当前预设的 prompt_order 是空的', ctx: ctx, settings: s }; }
    return { ok: true, error: null, ctx: ctx, settings: s, order: pm };
  }
  function notifyPresetChanged(ctx) {
    var es = null, name = null, i, cands = [ctx, HOST];
    for (i = 0; i < cands.length; i++) {
      if (!cands[i]) { continue; }
      if (!es) { es = cands[i].eventSource || null; }
      if (!name && cands[i].eventTypes) { name = cands[i].eventTypes.OAI_PRESET_CHANGED_AFTER || null; }
    }
    if (!es || typeof es.emit !== 'function' || !name) { return false; }
    try { es.emit(name); return true; } catch (e) { return false; }
  }
  function chatLen() {
    try { var ctx = stCtx(); if (ctx && ctx.chat && typeof ctx.chat.length === 'number') { return ctx.chat.length; } } catch (e) { }
    try { if (typeof chat !== 'undefined' && chat && chat.length) { return chat.length; } } catch (e) { }
    return 0;
  }

  /* ───────── 状态 ───────── */

  var disposed = false;
  var geom = { x: null, y: null, w: null, h: null };
  var cfg = {
    batchOn: true, keepRounds: 10, batchRounds: 10, cacheSession: false, cacheWorld: false,
    grandOn: false, threshold: DEF_THRESHOLD, keep: DEF_KEEP, chunk: DEF_CHUNK,
    sumModel: { mode: 'tavern', current: '', tavernPick: '' },   // tavernPick: '' = 当前连接，否则是酒馆连接配置名
    sumConfigs: [],   // [{name, source, apiurl, key, model}]
    prompts: { head: [], taskRole: 'system', task: DEFAULT_TASK, tail: [] },
    taskCustom: false,
    /* 摘要提示词模板（v1.1 起）：prompts 是**当前正在编辑的那一套**，promptTpls 是
       若干份快照，promptTplCurrent 指向其中一份。编辑 prompts 时同步写回当前模板
       （见 syncCurrentTpl），所以切走再切回来不会丢改动。 */
    promptTpls: [],   // [{name, head, taskRole, task, tail}]
    promptTplCurrent: ''
  };
  var INSTANCE_ID = 'sum-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  var DEFAULT_API_URLS = {
    openai: 'https://api.openai.com/v1', claude: 'https://api.anthropic.com/v1',
    makersuite: 'https://generativelanguage.googleapis.com', deepseek: 'https://api.deepseek.com/v1',
    xai: 'https://api.x.ai/v1', openrouter: 'https://openrouter.ai/api/v1'
  };
  function defaultApiUrl(source) { return DEFAULT_API_URLS[source] || ''; }
  var llmKeyScope = null, llmKeyScopePromise = null;
  function llmKeyPrefix(scope) { return 'kami-llm-keys-v1:' + encodeURIComponent(scope || 'local') + ':compress:'; }
  function hostLocalStorage() {
    try { var ls = HOST && HOST.localStorage; return (ls && typeof ls.getItem === 'function') ? ls : null; } catch (e) { return null; }
  }
  function readLocalCompressKey(name) {
    if (!llmKeyScope) { return ''; }
    var ls = hostLocalStorage();
    if (!ls || !name) { return ''; }
    try {
      var v = ls.getItem(llmKeyPrefix(llmKeyScope) + encodeURIComponent(name));
      return typeof v === 'string' ? v.trim() : '';
    } catch (e) { return ''; }
  }
  function writeLocalCompressKey(name, val) {
    if (!llmKeyScope) { return ''; }
    var ls = hostLocalStorage();
    if (!ls || !name) { return; }
    try {
      var k = llmKeyPrefix(llmKeyScope) + encodeURIComponent(name);
      var cleaned = String(val || '').trim();
      if (cleaned) { ls.setItem(k, cleaned); }
      else { ls.removeItem(k); }
    } catch (e) { }
  }
  function deleteLocalCompressKey(name) {
    if (!llmKeyScope) { return ''; }
    var ls = hostLocalStorage();
    if (!ls || !name) { return; }
    try {
      ls.removeItem(llmKeyPrefix(llmKeyScope) + encodeURIComponent(name));
    } catch (e) { }
  }
  function syncCompressKeys(migrateLocal) {
    var hadLegacy = false;
    for (var i = 0; i < cfg.sumConfigs.length; i++) {
      var row = cfg.sumConfigs[i];
      if (!row || !row.name) { continue; }
      var storedKey = readLocalCompressKey(row.name);
      if (row.key && String(row.key).trim()) {
        hadLegacy = true;
        if (!storedKey) { writeLocalCompressKey(row.name, row.key); }
        else { row.key = storedKey; }
      } else if (storedKey) {
        row.key = storedKey;
        if (migrateLocal) { writeLocalCompressKey(row.name, storedKey); }
      }
    }
    return hadLegacy;
  }
  async function ensureCompressKeyScope() {
    if (llmKeyScopePromise) { return llmKeyScopePromise; }
    llmKeyScopePromise = (async function () {
      try {
        var h = await kamiResolveSharedScope(HOST, kamiUserHandle, function (fetcher) { return modelListHeaders(fetcher); });
        if (!h) { llmKeyScopePromise = null; return null; }
        if (!disposed && typeof h === 'string') {
          llmKeyScope = h;
          if (compressStore) {
            compressStore.setScope(h);
            if (!compressStore.isDirty()) {
              var localCs = compressStore.readLocal();
              if (localCs && localCs.data && localCs.ts > compressStore.getLoadedTs()) {
                applyCompressSaved(localCs.data);
                flushVarsNow(true, true);
              }
            }
          }
          LLM_POOL.setScope(h);
          if (cfg.sumConfigs.length) {
            syncCompressKeys(true);
            var migScopeComp = LLM_POOL.migrateLegacy(cfg.sumConfigs, 'compress');
            if (cfg.sumModel.current && migScopeComp.mapped && migScopeComp.mapped[cfg.sumModel.current]) { cfg.sumModel.current = migScopeComp.mapped[cfg.sumModel.current]; }
            cfg.sumConfigs = [];
            flushVarsNow(true, true);
          }
          if (IMAGE_GEN) { IMAGE_GEN.setKeyScope(h); }
          if (POSTPROC && typeof POSTPROC.setScope === 'function') { POSTPROC.setScope(h); }
          if (SEARCH && typeof SEARCH.setScope === 'function') { SEARCH.setScope(h); }
          syncCompressKeys(true);
          if (!disposed) { renderContent(); bridgeNotify(); }
        }
      } catch (e) { llmKeyScopePromise = null; }
      return llmKeyScope;
    })();
    return llmKeyScopePromise;
  }
  var LLM_POOL = createKamiLlmPool({ deferScope: true, localStorage: hostLocalStorage, onSave: saveVars });
  var compressLlmEditor = createKamiLlmSettingsController({state:cfg,pool:LLM_POOL,copy:COPY,defaultTask:DEFAULT_TASK,save:saveVars,render:renderContent,toast:toast,invalidate:invalidateModelList,onDeleteKey:deleteLocalCompressKey,onTaskChange:function(isCustom){cfg.taskCustom=!!isCustom;}});
  function snapPrompts(){ return compressLlmEditor.snapshot(); }
  function currentTpl(){ return compressLlmEditor.currentTemplate(); }
  function currentSumConfig(){ return compressLlmEditor.currentConfig(); }
  var pingTimer = null, saveTimer = null, hideHandler = null;
  var armTimer = null;        // 两段式确认的 4 秒定时器（注销时清）
  var unsubs = [];
  var regexWrites = 0, entryWrites = 0;
  var lastError = null;

  /* 超限压缩进行中（面板标签与页脚都会显示进度） */
  var pipeline = { running: false, done: 0, total: 0 };
  var chatEpoch = 0, stateLoadSeq = 0, stateReadPromise = null, loadedChatStamp = null;
  function chatStamp() {
    var ctx = stCtx() || {}, lb = null;
    try { lb = getChatLorebook() || null; } catch (e) { }
    return { epoch: chatEpoch, chat: ctx.chat, id: JSON.stringify([ctx.characterId, ctx.groupId, ctx.chatId]), lb: lb };
  }
  function sameChat(stamp) {
    if (disposed || !stamp || stamp.epoch !== chatEpoch) { return false; }
    var now = chatStamp();
    return stamp.chat === now.chat && stamp.id === now.id && (!stamp.lb || stamp.lb === now.lb);
  }
  function requireChat(stamp) {
    if (sameChat(stamp)) { return; }
    var err = new Error('聊天已切换或脚本已关闭，本次操作已取消');
    err.chatCancelled = true;
    throw err;
  }
  function publishChatState(value, stamp, seq) {
    requireChat(stamp);
    if (seq !== stateLoadSeq) { return stateReadPromise; }
    st = value;
    loadedChatStamp = stamp;
    return value;
  }

  /* 本聊天的压缩状态（真相在聊天世界书条目里，这里是它的内存映像）。
     v1.3 起「块条目的正文」是唯一真相：
       · 面板显示的、请求带上的、注入提示词的都是**块条目自己**的内容 ——
         你在世界书里改正文，面板立刻跟着变，脚本再也不回写覆盖你改的东西；
       · 账本（📜 压缩状态（勿动））只记结构：前沿 / 例外楼层 / 我们隐藏过哪些楼 / 块的档案；
       · 账本里有档案、条目却没了（你删了或清空了正文）= 你要求这段重来 →
         记进 pending，下次大总结重新总结这些楼层。 */
  var st = freshState();
  function freshState() {
    return {
      v: 3, lbName: null, stateUid: null,
      blocks: [],          // 活着的块 {from,to,at,uid,depth,text}（text 来自块条目）
      pending: [],         // 待重做段 {from,to}（条目没了/正文空了，等着重新总结）
      pins: [], covered: -1, hiddenByUs: [], updatedAt: null,
      adopted: false, error: null, notice: [], suspect: [], orphan: [], dup: []
    };
  }

  /* 实测（会话内记忆，不持久化）：钩子里每次生成后更新 */
  var measure = { installed: false, native: null, host: null, last: null };
  var floorTokCache = {};
  var tokenCounter = null;   // { kind: 'async'|'sync'|'est', fn }
  /* 结构化输出上次是哪条路走通的：'on' = json_schema 通过，'off' = 只剩提示词约束。
     每次摘要先试走通的那条，失败自动换边再试（见 summarizeChunk）。 */
  var schemaMode = 'on';

  /* ───────── 脚本变量 + 本机镜像（面板几何 + 超限压缩参数 + 页签；绝不含明文密钥） ───────── */

  function readCompressScriptVars() {
    try { return typeof getVariables === 'function' ? (getVariables({ type: 'script' }) || {}) : {}; }
    catch (e) { log('读脚本变量失败：' + msgOf(e)); return {}; }
  }
  function writeCompressScriptVars(all) {
    if (typeof replaceVariables !== 'function') { return false; }
    return replaceVariables(all, { type: 'script' });
  }
  function pickCompressPrefs(raw) {
    if (!raw || typeof raw !== 'object') { return null; }
    var out = {}, hasAny = false;
    if (raw.panel && typeof raw.panel === 'object') { out.panel = raw.panel; hasAny = true; }
    if (raw.cfg && typeof raw.cfg === 'object') { out.cfg = raw.cfg; hasAny = true; }
    if (typeof raw.toolboxTab === 'string' && VALID_TABS.indexOf(raw.toolboxTab) >= 0) { out.toolboxTab = raw.toolboxTab; hasAny = true; }
    return hasAny ? out : null;
  }
  function buildCompressPrefSnapshot() {
    return {
      toolboxTab: toolboxTab,
      panel: { x: geom.x, y: geom.y, w: geom.w, h: geom.h },
      cfg: {
        batchOn: cfg.batchOn, keepRounds: cfg.keepRounds, batchRounds: cfg.batchRounds, cacheSession: cfg.cacheSession, cacheWorld: cfg.cacheWorld,
        grandOn: cfg.grandOn, threshold: cfg.threshold, keep: cfg.keep, chunk: cfg.chunk,
        sumModel: { mode: cfg.sumModel.mode, current: cfg.sumModel.current, tavernPick: cfg.sumModel.tavernPick },
        sumConfigs: [],
        prompts: { head: cfg.prompts.head, taskRole: cfg.prompts.taskRole, task: cfg.prompts.task, tail: cfg.prompts.tail },
        taskCustom: !!cfg.taskCustom,
        promptTpls: cfg.promptTpls,
        promptTplCurrent: cfg.promptTplCurrent
      }
    };
  }
  var compressStore = typeof createKamiLocalStore === 'function' ? createKamiLocalStore({
    host: HOST,
    localStorage: hostLocalStorage,
    namespace: 'compress',
    varKey: VARS_KEY,
    readVariables: readCompressScriptVars,
    writeVariables: writeCompressScriptVars
  }) : null;

  function applyCompressSaved(saved) {
    if (!saved || typeof saved !== 'object') { return; }
    if (saved.panel && typeof saved.panel === 'object') {
      if (typeof saved.panel.x === 'number') { geom.x = saved.panel.x; }
      if (typeof saved.panel.y === 'number') { geom.y = saved.panel.y; }
      if (typeof saved.panel.w === 'number') { geom.w = saved.panel.w; }
      if (typeof saved.panel.h === 'number') { geom.h = saved.panel.h; }
    }
    if (saved.cfg && typeof saved.cfg === 'object') {
      cfg.batchOn = saved.cfg.batchOn !== false;
      cfg.cacheSession = saved.cfg.cacheSession === true;
      cfg.cacheWorld = saved.cfg.cacheWorld === true;
      for (var key of ['keepRounds', 'batchRounds']) {
        cfg[key] = Number.isSafeInteger(saved.cfg[key]) ? Math.max(1, Math.min(250, saved.cfg[key])) : 10;
      }
      if (typeof saved.cfg.grandOn === 'boolean') { cfg.grandOn = saved.cfg.grandOn; }
      if (typeof saved.cfg.threshold === 'number' && saved.cfg.threshold >= 1000) { cfg.threshold = saved.cfg.threshold; }
      if (typeof saved.cfg.keep === 'number' && saved.cfg.keep >= 1) { cfg.keep = Math.floor(saved.cfg.keep); }
      if (typeof saved.cfg.chunk === 'number' && saved.cfg.chunk >= 1) { cfg.chunk = Math.floor(saved.cfg.chunk); }
      /* 大总结模型（跟随酒馆 / 自定义多配置）。
         v0.3 旧形状（sumModel 带 apiurl/key/model 单套）迁移成一条已存配置。 */
      if (Array.isArray(saved.cfg.sumConfigs)) {
        cfg.sumConfigs.length = 0;
        for (var sc = 0; sc < saved.cfg.sumConfigs.length; sc++) {
          var c0 = saved.cfg.sumConfigs[sc];
          if (c0 && typeof c0.name === 'string' && c0.name) {
            cfg.sumConfigs.push({
              name: c0.name,
              source: (typeof c0.source === 'string' && c0.source) ? c0.source : 'custom',
              apiurl: (typeof c0.apiurl === 'string') ? c0.apiurl : '',
              key: (typeof c0.key === 'string') ? c0.key : '',
              model: (typeof c0.model === 'string') ? c0.model : ''
            });
          }
        }
      }
      if (saved.cfg.sumModel && typeof saved.cfg.sumModel === 'object') {
        var sm = saved.cfg.sumModel;
        if (sm.mode === 'tavern' || sm.mode === 'custom') { cfg.sumModel.mode = sm.mode; }
        if (typeof sm.current === 'string') { cfg.sumModel.current = sm.current; }
        if (typeof sm.tavernPick === 'string') { cfg.sumModel.tavernPick = sm.tavernPick; }
        /* v0.3 → v0.4 迁移：旧的单套自定义配置转成一条已存配置 */
        if (!cfg.sumConfigs.length && (sm.apiurl || sm.key || sm.model)) {
          cfg.sumConfigs.push({ name: '默认', source: 'custom', apiurl: sm.apiurl || '', key: sm.key || '', model: sm.model || '' });
          cfg.sumModel.current = '默认';
        }
      }
      /* 摘要提示词（头/任务/尾） */
      if (saved.cfg.prompts && typeof saved.cfg.prompts === 'object') {
        var pp = saved.cfg.prompts;
        function adoptList(src, dst) {
          if (!Array.isArray(src)) { return; }
          dst.length = 0;
          for (var q = 0; q < src.length && q < MAX_PROMPT_ENTRIES; q++) {
            var it = src[q];
            if (it && typeof it.content === 'string' && ['system', 'user', 'assistant'].indexOf(it.role) >= 0) {
              dst.push({ role: it.role, content: it.content });
            }
          }
        }
        adoptList(pp.head, cfg.prompts.head);
        adoptList(pp.tail, cfg.prompts.tail);
        if (typeof pp.task === 'string') { cfg.prompts.task = pp.task; }
        if (['system', 'user', 'assistant'].indexOf(pp.taskRole) >= 0) { cfg.prompts.taskRole = pp.taskRole; }
      }
      /* 摘要提示词模板（v1.1 新增）。 */
      if (Array.isArray(saved.cfg.promptTpls)) {
        cfg.promptTpls.length = 0;
        var adoptTplList = function (src, dst) {
          if (!Array.isArray(src)) { return; }
          for (var q2 = 0; q2 < src.length && q2 < MAX_PROMPT_ENTRIES; q2++) {
            var it2 = src[q2];
            if (it2 && typeof it2.content === 'string' && ['system', 'user', 'assistant'].indexOf(it2.role) >= 0) {
              dst.push({ role: it2.role, content: it2.content });
            }
          }
        };
        for (var tp = 0; tp < saved.cfg.promptTpls.length; tp++) {
          var t0 = saved.cfg.promptTpls[tp];
          if (!t0 || typeof t0.name !== 'string' || !t0.name) { continue; }
          var one = { name: t0.name, head: [], taskRole: 'system', task: DEFAULT_TASK, tail: [] };
          adoptTplList(t0.head, one.head);
          adoptTplList(t0.tail, one.tail);
          if (typeof t0.task === 'string') { one.task = t0.task; }
          if (['system', 'user', 'assistant'].indexOf(t0.taskRole) >= 0) { one.taskRole = t0.taskRole; }
          cfg.promptTpls.push(one);
        }
      }
      if (typeof saved.cfg.promptTplCurrent === 'string') { cfg.promptTplCurrent = saved.cfg.promptTplCurrent; }
      var looksLikeBuiltinCompressTask = function (txt) {
        var s = String(txt === undefined || txt === null ? '' : txt).trim();
        return !s || s === String(DEFAULT_TASK || '').trim() || s.indexOf('<compress_task>\n# 任务：撰写剧情压缩块') === 0 || s.indexOf('你是负责给角色扮演对话做剧情摘要') === 0;
      };
      var isCompressTaskCustom = (typeof saved.cfg.taskCustom === 'boolean')
        ? (saved.cfg.taskCustom && String(cfg.prompts.task || '').trim() !== String(DEFAULT_TASK || '').trim())
        : !looksLikeBuiltinCompressTask(cfg.prompts.task);
      cfg.taskCustom = isCompressTaskCustom;
      if (!isCompressTaskCustom) {
        cfg.prompts.task = DEFAULT_TASK;
      }
      for (var bt = 0; bt < cfg.promptTpls.length; bt++) {
        if (cfg.promptTpls[bt] && cfg.promptTpls[bt].name === COPY.prompts.tplDefaultName && (looksLikeBuiltinCompressTask(cfg.promptTpls[bt].task) || !isCompressTaskCustom)) {
          cfg.promptTpls[bt].task = DEFAULT_TASK;
        }
      }
      if (!cfg.promptTpls.length) {
        var first = snapPrompts();
        first.name = COPY.prompts.tplDefaultName;
        cfg.promptTpls.push(first);
      }
      if (!currentTpl()) { cfg.promptTplCurrent = cfg.promptTpls[0].name; }
    }
    if (saved && VALID_TABS.indexOf(saved.toolboxTab) >= 0) { toolboxTab = saved.toolboxTab; }
  }

  function readVars() {
    var all = readCompressScriptVars();
    var rawVar = all && all[VARS_KEY];
    if (compressStore) {
      var loaded = compressStore.load({
        pickFromVars: function (varsObj) { return pickCompressPrefs(varsObj && varsObj[VARS_KEY]); }
      });
      if (loaded && loaded.data) {
        applyCompressSaved(loaded.data);
        if (loaded.source === 'local' && !pickCompressPrefs(rawVar)) {
          flushVarsNow(true, true);
        }
      }
    } else {
      applyCompressSaved(rawVar);
    }
    /* 无论脚本变量是否为空，都必须调 LLM_POOL.load(...) 以便从本机恢复集中化副模型池与密钥 */
    LLM_POOL.load(Array.isArray(rawVar && rawVar.llmPool) ? rawVar.llmPool : []);
    if (cfg.sumConfigs.length) {
      var hadLegacyComp = syncCompressKeys(false);
      var migComp = LLM_POOL.migrateLegacy(cfg.sumConfigs, 'compress');
      if (cfg.sumModel.current && migComp.mapped && migComp.mapped[cfg.sumModel.current]) { cfg.sumModel.current = migComp.mapped[cfg.sumModel.current]; }
      cfg.sumConfigs = [];
      if ((hadLegacyComp || migComp.changed) && hostLocalStorage()) { flushVarsNow(true); }
    } else if (syncCompressKeys(false) && hostLocalStorage()) {
      flushVarsNow(true);
    }
  }
  function serializeSumConfigsForVars() {
    var out = [];
    for (var i = 0; i < cfg.sumConfigs.length; i++) {
      var c = cfg.sumConfigs[i];
      if (!c) { continue; }
      writeLocalCompressKey(c.name, c.key);
      out.push({ name: c.name, source: c.source || 'custom', apiurl: c.apiurl || '', key: '', model: c.model || '' });
    }
    return out;
  }
  function flushVarsNow(force, silentDirty) {
    if (disposed && !force) { return; }
    try {
      var pref = buildCompressPrefSnapshot();
      var poolSnap = LLM_POOL.serializeForVars();
      if (compressStore) {
        compressStore.save(pref, {
          silentDirty: !!silentDirty,
          applyToVars: function (all, p) {
            all[VARS_KEY] = Object.assign({ llmPool: poolSnap }, p);
          }
        });
        return;
      }
      if (typeof replaceVariables !== 'function') { return; }
      var all = readCompressScriptVars();
      all[VARS_KEY] = Object.assign({ llmPool: poolSnap }, pref);
      replaceVariables(all, { type: 'script' });
    } catch (e) { log('写脚本变量失败：' + msgOf(e)); }
  }
  function saveVars() {
    if (saveTimer) { try { clearTimeout(saveTimer); } catch (e) { } }
    saveTimer = setTimeout(function () {
      saveTimer = null;
      flushVarsNow(false);
    }, 250);
  }

  /* ───────── 聊天压缩状态（聊天世界书） ─────────
     「📜 压缩块 #N」若干条（一块一条，给模型读）+「📜 压缩状态（勿动）」一条
     （JSON 账本，给脚本查，关闭状态永不进提示词）。

     ⚠️ 读写刻意走**酒馆原生**的 loadWorldInfo / saveWorldInfo
     （SillyTavern.getContext() 暴露），不走酒馆助手的 getLorebookEntries /
     replaceLorebookEntries：后者把条目按自己的字段表重映射后**整文件写回**
     （lorebook_entry.ts 的 toLorebookEntry / fromPartialLorebookEntry），
     酒馆原生条目里不在表上的字段（ignoreBudget、matchPersonaDescription 等）
     会被悄悄抹掉——包括聊天世界书里用户自己的条目。原生读写没有这个问题，
     还能给块条目设 ignoreBudget=true，免得块被世界书预算截断丢弃
     （world-info.js：预算到顶后 !entry.ignoreBudget 的条目一律跳过）。 */

  function hasNativeLorebook() {
    var ctx = stCtx();
    return !!(ctx && typeof ctx.loadWorldInfo === 'function' && typeof ctx.saveWorldInfo === 'function' &&
      typeof getChatLorebook === 'function');
  }
  async function ensureChatLorebook(stamp) {
    requireChat(stamp);
    var lb = getChatLorebook();
    if (lb) { stamp.lb = lb; return lb; }
    if (typeof createLorebook !== 'function' || typeof setChatLorebook !== 'function') {
      throw new Error('缺少安全创建聊天世界书的接口，请更新酒馆助手或先手动绑定聊天世界书');
    }
    /* 不能用 getOrCreateChatLorebook：其内部创建后会绑定届时的当前聊天。
       创建和绑定拆开，异步创建完成后先核验聊天；唯一名字避免覆盖已有世界书。 */
    var name = 'Chat_Book_Kami_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
    if (!await createLorebook(name)) { throw new Error('创建聊天世界书失败'); }
    requireChat(stamp);
    lb = getChatLorebook();
    if (!lb) {
      /* setChatLorebook 在调用时同步绑定，随后才异步保存元数据。 */
      await setChatLorebook(name);
      requireChat(stamp);
      lb = getChatLorebook();
      if (lb !== name) { throw new Error('聊天世界书绑定已变化，本次写入已取消'); }
    }
    stamp.lb = lb;
    return lb;
  }
  /* 酒馆原生条目模板（镜像 world-info.js 的 newWorldInfoEntryTemplate，1.18）；
     新建条目必须带全字段，别让酒馆拿到 undefined。 */
  var WI_TEMPLATE = {
    key: [], keysecondary: [], comment: '', content: '',
    constant: false, vectorized: false, selective: true, selectiveLogic: 0, addMemo: false,
    order: 100, position: 0, disable: false, ignoreBudget: false,
    excludeRecursion: false, preventRecursion: false,
    matchPersonaDescription: false, matchCharacterDescription: false,
    matchCharacterPersonality: false, matchCharacterDepthPrompt: false,
    matchScenario: false, matchCreatorNotes: false,
    delayUntilRecursion: 0, probability: 100, useProbability: true,
    depth: 4, outletName: '', group: '', groupOverride: false, groupWeight: 100,
    scanDepth: null, caseSensitive: null, matchWholeWords: null, useGroupScoring: null,
    automationId: '', role: 0, sticky: null, cooldown: null, delay: null, triggers: []
  };

  function findRawEntry(entryMap, comment) {
    for (var k in entryMap) {
      if (Object.prototype.hasOwnProperty.call(entryMap, k)) {
        var e = entryMap[k];
        if (e && e.comment === comment) { return e; }
      }
    }
    return null;
  }
  function rawEntryList(entryMap) {
    var out = [];
    for (var k in entryMap) {
      if (Object.prototype.hasOwnProperty.call(entryMap, k) && entryMap[k]) { out.push(entryMap[k]); }
    }
    return out;
  }

  /* ───────── 块条目的解析（正文的唯一真相） ─────────
     条目名字是结构化的：「📜 压缩块 #N｜楼层 X-Y」。名字里的楼层范围是收养与对账的依据，
     正文（含用户手改）由条目自己拥有，脚本只读不覆盖。
     解析与对账的纯逻辑在 _summarize-pure.js（构建期内联，见文件顶部占位注释）。 */

  /* 读世界书 → 对账。真相优先级：
       ① 块条目（正文 + 名字里的楼层范围）—— 唯一真相，用户手改立刻生效；
       ② 账本「📜 压缩状态（勿动）」—— 只提供结构（前沿 / 例外楼层 / 我们隐藏过哪些楼 / 块的档案）；
       ③ 账本里有档案、条目却没了 ⇒ 那一段进 pending，下次大总结重做（用户删块 = 要求这段重来）。
     对账本身是纯函数 reconcileBlocks()，这里只负责取数与落地。 */
  async function loadChatState() {
    var stamp = chatStamp(), seq = ++stateLoadSeq;
    var loaded = freshState();
    stateReadPromise = loadChatStateInto(loaded, stamp).then(function () { return publishChatState(loaded, stamp, seq); });
    return stateReadPromise;
  }
  async function loadChatStateInto(st, stamp) {
    if (!hasNativeLorebook()) { st.error = '拿不到酒馆原生的世界书读写接口'; return st; }
    var ctx = stCtx();
    var lb = null;
    try { lb = getChatLorebook(); } catch (e) { st.error = '读聊天世界书失败：' + msgOf(e); return st; }
    if (!lb) { return st; }   // 本聊天没绑世界书 = 没有压缩数据（不主动创建，写的时候才建）
    st.lbName = lb;
    var raw = null, entryMap = {};
    try {
      raw = await ctx.loadWorldInfo(lb);
      requireChat(stamp);
      entryMap = (raw && raw.entries && typeof raw.entries === 'object') ? raw.entries : {};
    } catch (e) { st.error = '读世界书条目失败：' + msgOf(e); return st; }

    /* 账本（只读结构；JSON 坏了就只是丢了结构，块条目本身照常能用） */
    var ledger = null;
    var stateEntry = findRawEntry(entryMap, LB_STATE);
    if (stateEntry) {
      st.stateUid = stateEntry.uid;
      try {
        var data = JSON.parse(stateEntry.content || '{}');
        if (data && typeof data === 'object') { ledger = data; }
      } catch (e) {
        st.error = '压缩状态条目不是合法 JSON（已被手工改坏？）——可点「清除本聊天压缩数据」重来';
      }
    }

    /* 聊天现状：楼层总数 + 哪些楼被隐藏。
       ⚠️ 只读**前沿那一段**（0 到 covered），不读整个聊天：对账只关心压缩覆盖过的楼层，
       而世界书保存事件（用户在编辑器里打字）会频繁触发这条路径 —— 长聊天全量读会卡。
       前沿的三种来源都要算上：账本的 covered、账本的块档案、账本的待重做段，
       **以及世界书里块条目名字里的楼层范围**（账本整个丢了时，只有条目的名字能告诉我们
       压缩到过哪一楼；漏了这条，底下就找不到"孤儿隐藏楼层"，账本丢失场景会静默失灵）。 */
    var len = chatLen();
    var hiddenFloors = [];
    var coveredSoFar = (ledger && typeof ledger.covered === 'number') ? ledger.covered : -1;
    if (Array.isArray(ledger && ledger.blocks)) {
      for (var lb0 = 0; lb0 < ledger.blocks.length; lb0++) {
        var arc0 = ledger.blocks[lb0];
        if (arc0 && typeof arc0.to === 'number' && arc0.to > coveredSoFar) { coveredSoFar = arc0.to; }
      }
    }
    if (Array.isArray(ledger && ledger.pending)) {
      for (var lp0 = 0; lp0 < ledger.pending.length; lp0++) {
        var rng0 = ledger.pending[lp0];
        if (rng0 && typeof rng0.to === 'number' && rng0.to > coveredSoFar) { coveredSoFar = rng0.to; }
      }
    }
    var entriesAll = rawEntryList(entryMap);
    for (var en0 = 0; en0 < entriesAll.length; en0++) {
      var one0 = entriesAll[en0];
      if (!one0 || typeof one0.comment !== 'string') { continue; }
      var pn0 = parseBlockName(LB_BLOCK_PREFIX, one0.comment);
      if (pn0 && pn0.to > coveredSoFar) { coveredSoFar = pn0.to; }
    }
    if (len && coveredSoFar >= 0) {
      /* 读的区间必须盖住 hiddenByUs 里的每一楼（否则下面按"没读到=没隐藏"裁剪会误删记录） */
      var scanTop = coveredSoFar;
      /* 丢账本时，剩余块名不能证明末段从未被压缩；检查整个可压缩区。 */
      if (!ledger) { scanTop = Math.max(scanTop, len - 1 - cfg.keep); }
      if (Array.isArray(ledger && ledger.hiddenByUs)) {
        for (var hu0 = 0; hu0 < ledger.hiddenByUs.length; hu0++) {
          if (typeof ledger.hiddenByUs[hu0] === 'number' && ledger.hiddenByUs[hu0] > scanTop) { scanTop = ledger.hiddenByUs[hu0]; }
        }
      }
      var readTop = Math.min(scanTop, len - 1);
      try {
        var list = getChatMessages('0-' + readTop) || [];
        for (var i = 0; i < list.length; i++) {
          if (list[i] && list[i].is_hidden) { hiddenFloors.push(list[i].message_id); }
        }
      } catch (e) { hiddenFloors = []; }
    }

    var plan = reconcileBlocks({
      prefix: LB_BLOCK_PREFIX,
      entries: entriesAll,
      ledger: ledger,
      pins: st.pins,
      hiddenFloors: hiddenFloors,
      orphanScanTop: !ledger && coveredSoFar >= 0 ? Math.max(coveredSoFar, len - 1 - cfg.keep) : coveredSoFar,
      len: len,
      keep: cfg.keep
    });
    st.blocks = plan.blocks;
    st.pending = plan.pending;
    st.covered = plan.covered;
    st.hiddenByUs = plan.hiddenByUs;
    st.pins = plan.pins;
    st.adopted = plan.adopted;
    st.orphan = plan.orphan;
    st.dup = plan.dup;
    st.suspect = plan.suspect;
    if (ledger && typeof ledger.updatedAt === 'number') { st.updatedAt = ledger.updatedAt; }

    /* 给面板的一句人话汇总（文案在 COPY 表里，纯逻辑不认识文案） */
    if (st.pending.length) { st.notice.push(COPY.blocks.pendingNote.replace('{n}', countFloors(st.pending))); }
    if (st.orphan.length) { st.notice.push(COPY.blocks.orphanNote.replace('{n}', countFloors(st.orphan))); }
    if (st.dup.length) { st.notice.push(COPY.blocks.dupNote.replace('{n}', st.dup.length)); }
    if (st.suspect.length) { st.notice.push(COPY.blocks.suspectNote.replace('{n}', st.suspect.length)); }
    if (!st.blocks.length && !st.pending.length && !st.error && (ledger || entriesAll.length)) {
      /* 有账本却没块：账本被手工清过。不算错误，面板显示空态即可。 */
      log('账本里没有任何块档案（曾被手工改动？）');
    }
    return st;
  }

  /* 块条目：一个块一个条目。名字带楼层范围（账本丢失时按名字收养），
     正文 = 一行头 + 提要文本；位置 @D⚙ 按深度注入，深度 = 块尾楼层之后的
     未隐藏楼层数（块锚在自己最后一名"住户"正后方，详见头部注释）。 */
  /* 块条目的正文/名字：格式归脚本，正文归用户（blockContent / stripBlockHeader
     在 _summarize-pure.js 里，这里只留名字这一件带前缀的事） */
  function blockComment(index, b) {
    return LB_BLOCK_PREFIX + (index + 1) + '｜楼层 ' + b.from + '-' + b.to;
  }
  /* 深度计数器：suffix[f] = 楼层 f 及之后还有多少未隐藏楼层。
     块尾是 F → 注入深度 = suffix[F+1]（藏在 F 与下一个未隐藏楼层之间）。 */
  function makeDepthCounter() {
    var len = chatLen();
    var list = [];
    try { list = (len ? (getChatMessages('0-' + (len - 1)) || []) : []); } catch (e) { list = []; }
    var hidden = {};
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m && m.is_hidden) { hidden[m.message_id] = 1; }
    }
    var suffix = new Array(len + 1);
    suffix[len] = 0;
    for (var f = len - 1; f >= 0; f--) { suffix[f] = suffix[f + 1] + (hidden[f] ? 0 : 1); }
    return function (floorIdx) {
      if (floorIdx === null || floorIdx === undefined) { return 0; }
      if (floorIdx >= len) { return cfg.keep; }   // 楼层被删过的旧块：退回保留区前，别贴到末尾
      return suffix[floorIdx + 1];
    };
  }

  /* 世界书写入串行队列（F2）：saveChatState / syncBlockDepths / clearChatData 都是
     「读世界书 → 改 → 写回」，跑批时用户在面板上同时改例外楼层或保留数，两条读写
     交错会让后写者用自己的快照覆盖对方（丢一次例外楼层或丢一个块）。队列把每次
     「读-改-写」串成原子的一段。 */
  var wbQueue = Promise.resolve();
  function wbWrite(fn) {
    var stamp = chatStamp(), snapshot = st;
    var run = wbQueue.then(function () { requireChat(stamp); return fn(stamp, snapshot); }).catch(function (e) { log('世界书写入队列任务失败：' + msgOf(e)); throw e; });
    /* 队列尾巴单独接一个不会 reject 的句柄，避免一次失败把后面所有写入堵死 */
    wbQueue = run.then(function () { }, function () { });
    return run;
  }

  async function saveChatState() { return wbWrite(saveChatStateNow); }
  async function saveChatStateNow(stamp, st) {
    requireChat(stamp);
    if (st && st.error) { throw new Error('压缩状态读取异常，为防止损坏数据已阻止写入，请先刷新或清除压缩数据'); }
    if (!hasNativeLorebook()) { throw new Error('拿不到酒馆原生的世界书读写接口'); }
    var ctx = stCtx();
    var lb = null;
    try { lb = await ensureChatLorebook(stamp); } catch (e) {
      if (e && e.chatCancelled) { throw e; }
      throw new Error('创建/绑定聊天世界书失败：' + msgOf(e));
    }
    requireChat(stamp);
    st.lbName = lb;
    st.updatedAt = Date.now();
    var depthAfter = makeDepthCounter();
    var raw = null;
    try { raw = await ctx.loadWorldInfo(lb); } catch (e) { throw new Error('读世界书失败：' + msgOf(e)); }
    requireChat(stamp);
    if (!raw || typeof raw !== 'object') { throw new Error('读世界书失败：返回为空'); }
    if (!raw.entries || typeof raw.entries !== 'object') { raw.entries = {}; }
    var entryMap = raw.entries;

    var maxUid = -1, maxDisplay = -1, k, e0;
    for (k in entryMap) {
      if (Object.prototype.hasOwnProperty.call(entryMap, k) && (e0 = entryMap[k])) {
        if (e0.uid > maxUid) { maxUid = e0.uid; }
        if (typeof e0.displayIndex === 'number' && e0.displayIndex > maxDisplay) { maxDisplay = e0.displayIndex; }
      }
    }

    var created = 0, updated = 0, keptText = 0;
    for (var i = 0; i < st.blocks.length; i++) {
      var b = st.blocks[i];
      b.depth = depthAfter(b.to);
      var fields = {
        comment: blockComment(i, b),
        constant: true, disable: false, position: 4, role: 0,
        depth: b.depth, order: 1000000 - b.from,
        probability: 100, useProbability: true, ignoreBudget: true, addMemo: true
      };
      var key = (b.uid !== null && b.uid !== undefined && entryMap[b.uid]) ? b.uid : null;
      var cur = (key !== null) ? entryMap[key] : null;
      if (cur) {
        /* 正文以**世界书里的当下内容**为准：面板开着的时候你刚改过条目，
           这里的 st.blocks 还是旧的 —— 照抄旧的就把你的手改覆盖了。
           正文只在两种情况下由脚本写：条目是新建的，或者连格式头都没有。 */
        var curText = stripBlockHeader(String(cur.content || ''));
        if (curText.trim()) { if (curText !== b.text) { keptText++; } b.text = curText; }
        Object.assign(cur, fields);
        var want = blockContent(b.from, b.to, b.text);
        if (String(cur.content || '') !== want) { cur.content = want; }
        updated++;
      } else {
        maxUid++; maxDisplay++;
        b.uid = maxUid;
        var ne = Object.assign({ uid: maxUid, displayIndex: maxDisplay }, WI_TEMPLATE);
        Object.assign(ne, fields);
        ne.content = blockContent(b.from, b.to, b.text);
        entryMap[maxUid] = ne;
        created++;
      }
    }
    /* 账本：关闭状态（disable:true），永不进提示词。
       v3 起**不存正文**（正文的真相在块条目里，两份副本必然不一致）：
       只记结构 —— 前沿 / 例外楼层 / 我们隐藏过哪些楼 / 待重做段 / 每块的档案（范围 + 条目 uid）。 */
    var ledgerBlocks = [];
    for (var lb2 = 0; lb2 < st.blocks.length; lb2++) {
      var bb = st.blocks[lb2];
      ledgerBlocks.push({ from: bb.from, to: bb.to, at: bb.at || null, uid: (bb.uid === undefined ? null : bb.uid) });
    }
    var stateJson = JSON.stringify({
      v: 3, updatedAt: st.updatedAt, covered: st.covered, pins: st.pins,
      hiddenByUs: st.hiddenByUs, pending: st.pending, blocks: ledgerBlocks
    }, null, 2);
    var stateEntry = findRawEntry(entryMap, LB_STATE);
    if (stateEntry) {
      st.stateUid = stateEntry.uid;
      stateEntry.content = stateJson;
      stateEntry.disable = true;
    } else {
      maxUid++; maxDisplay++;
      st.stateUid = maxUid;
      var se = Object.assign({ uid: maxUid, displayIndex: maxDisplay }, WI_TEMPLATE);
      Object.assign(se, { comment: LB_STATE, content: stateJson, disable: true, constant: false, position: 1, order: 1, ignoreBudget: true });
      entryMap[maxUid] = se;
    }
    try { await ctx.saveWorldInfo(lb, raw, true); } catch (e) { throw new Error('写世界书失败：' + msgOf(e)); }
    requireChat(stamp);
    try { if (typeof ctx.reloadWorldInfoEditor === 'function') { ctx.reloadWorldInfoEditor(false, false); } } catch (e) { }
    log('压缩状态已写入聊天世界书「' + lb + '」（块 ' + st.blocks.length + ' 个：新建 ' + created + '，更新 ' + updated + '；前沿 ' + st.covered + ' 楼）');
  }

  /* 深度核对：例外楼层增删、保留楼数改动、手动取消隐藏都会让"块尾之后的
     未隐藏楼层数"变化；有出入就只改受影响的条目（读是内存缓存操作，零成本）。 */
  async function syncBlockDepths(reason) { return wbWrite(function (stamp, state) { return syncBlockDepthsNow(reason, stamp, state); }); }
  async function syncBlockDepthsNow(reason, stamp, st) {
    if (disposed || !st || st.error || !st.blocks.length || !st.lbName) { return; }
    if (!hasNativeLorebook()) { return; }
    var ctx = stCtx();
    try {
      var raw = await ctx.loadWorldInfo(st.lbName);
      requireChat(stamp);
      var entryMap = (raw && raw.entries) ? raw.entries : {};
      var depthAfter = makeDepthCounter();
      var changed = 0;
      for (var i = 0; i < st.blocks.length; i++) {
        var b = st.blocks[i];
        if (b.uid === null || b.uid === undefined || !entryMap[b.uid]) { continue; }
        var d = depthAfter(b.to);
        if (b.depth !== d) { b.depth = d; entryMap[b.uid].depth = d; changed++; }
      }
      if (changed) {
        await ctx.saveWorldInfo(st.lbName, raw, true);
        requireChat(stamp);
        try { if (typeof ctx.reloadWorldInfoEditor === 'function') { ctx.reloadWorldInfoEditor(false, false); } } catch (e) { }
        log('已同步 ' + changed + ' 个块的注入深度（' + reason + '）');
        renderContent();
      }
    } catch (e) { log('同步注入深度失败：' + msgOf(e)); }
  }

  async function clearChatData() { if (pipeline.running) { toast('warning', COPY.toasts.running); return; } return wbWrite(clearChatDataNow); }
  async function clearChatDataNow(stamp) {
    await loadChatState();
    requireChat(stamp);
    if (!st.lbName) { toast('info', COPY.toasts.noLorebook); return; }
    var ctx = stCtx();
    var uids = [], seen = {}, i;
    function take(id) { if (id !== null && id !== undefined && !seen[id]) { seen[id] = 1; uids.push(id); } }
    take(st.stateUid);
    for (i = 0; i < st.blocks.length; i++) { take(st.blocks[i].uid); }
    try {
      var raw = await ctx.loadWorldInfo(st.lbName);
      requireChat(stamp);
      var all = rawEntryList((raw && raw.entries) || {});
      for (i = 0; i < all.length; i++) {
        if (typeof all[i].comment === 'string' && all[i].comment.indexOf(LB_BLOCK_PREFIX) === 0) { take(all[i].uid); }
      }
      for (i = 0; i < uids.length; i++) { delete raw.entries[uids[i]]; }
      await ctx.saveWorldInfo(st.lbName, raw, true);
      requireChat(stamp);
    } catch (e) { toast('error', COPY.toasts.clearFail.replace('{err}', msgOf(e))); return; }
    st = freshState();
    toast('success', COPY.toasts.clearDone.replace('{n}', uids.length));
    renderContent();
    renderStatus();
  }

  /* ───────── 滚动压缩正则管理 ───────── */

  function hasTavernHelperRegex() {
    return typeof getTavernRegexes === 'function' && typeof replaceTavernRegexes === 'function';
  }
  function getRegexList() {
    return getTavernRegexes({ type: 'preset' }) || [];
  }
  function findRollRegex(list) {
    var i, r;
    for (i = 0; i < list.length; i++) {
      r = list[i];
      if (r && r.id === ROLL_ID) { return r; }
    }
    for (i = 0; i < list.length; i++) {
      r = list[i];
      if (r && String(r.script_name || '').indexOf(ROLL_NAME) === 0) { return r; }
    }
    return null;
  }
  /* enabled / depth 都可以只传一个；幂等：没变化就不写 */
  async function writeRollRegex(enabled, depth) {
    if (!hasTavernHelperRegex()) { throw new Error('酒馆助手缺少正则接口（版本过旧？）'); }
    var list = getRegexList();
    var r = findRollRegex(list);
    if (!r) { throw new Error(COPY.toasts.noRollRegex.replace('{name}', ROLL_NAME)); }
    var changed = false;
    if (typeof enabled === 'boolean' && r.enabled !== enabled) { r.enabled = enabled; changed = true; }
    if (typeof depth === 'number' && isFinite(depth) && r.min_depth !== depth) { r.min_depth = depth; changed = true; }
    if (!changed) { return { changed: 0 }; }
    await replaceTavernRegexes(list, { type: 'preset', name: 'in_use' });
    regexWrites++;
    log('滚动压缩正则已写入：enabled=' + r.enabled + ' minDepth=' + r.min_depth + '（第 ' + regexWrites + ' 次写）');
    return { changed: 1 };
  }
  function rollInfo() {
    if (!hasTavernHelperRegex()) { return { ok: false, error: '酒馆助手缺少正则接口' }; }
    try {
      var r = findRollRegex(getRegexList());
      if (!r) { return { ok: false, error: '当前预设里没有滚动压缩正则' }; }
      return { ok: true, enabled: !!r.enabled, minDepth: (r.min_depth === null || r.min_depth === undefined) ? 0 : r.min_depth };
    } catch (e) { return { ok: false, error: msgOf(e) }; }
  }

  // 滚动模式继续由酒馆的深度正则处理。分批和关闭时不能同时打开该正则。
  var changingMode = false, cacheSession = null;
  function historyPolicy() {
    // 只查当前预设的正则，避免在发送路径读取整份工具箱快照。
    var settings = settingsOf(stCtx());
    var list = settings && settings.extensions && settings.extensions.regex_scripts;
    var nativeRoll = Array.isArray(list) && findRollRegex(list);
    var rolling = nativeRoll && typeof nativeRoll.disabled === 'boolean' ? !nativeRoll.disabled : rollInfo().enabled;
    return { batch: cfg.batchOn && !rolling, keepRounds: cfg.keepRounds,
      batchRounds: cfg.batchRounds, pins: sameChat(loadedChatStamp) ? st.pins.slice() : [] };
  }
  async function selectHistoryMode(mode, depth) {
    if (changingMode || ['batch','roll','off'].indexOf(mode) < 0) return;
    changingMode = true;
    try {
      var info = rollInfo();
      if (mode === 'roll' || (info.ok && info.enabled) || typeof depth === 'number') {
        await writeRollRegex(mode === 'roll', depth);
      }
      cfg.batchOn = mode === 'batch';
      saveVars();
      lastError = null;
    } finally {
      changingMode = false;
      renderContent(); renderStatus();
    }
  }

  /* ───────── 「🧱 摘要(小总结)」条目状态 ───────── */

  function summaryInfo() {
    var raw = readRaw();
    if (!raw.ok) { return { ok: false, error: raw.error }; }
    var name = null, enabled = null, i, j;
    var prompts = raw.settings.prompts || [];
    for (i = 0; i < prompts.length; i++) {
      if (prompts[i] && prompts[i].identifier === SUMMARY_ID) { name = prompts[i].name; break; }
    }
    var list = raw.order.order || [];
    for (j = 0; j < list.length; j++) {
      if (list[j] && list[j].identifier === SUMMARY_ID) { enabled = !!list[j].enabled; break; }
    }
    if (enabled === null) { return { ok: false, error: COPY.toasts.noSummaryEntry }; }
    return { ok: true, enabled: enabled, name: name || '🧱 摘要(小总结)' };
  }
  async function writeSummaryEntry(on) {
    var raw = readRaw();
    if (!raw.ok) { throw new Error(raw.error); }
    var list = raw.order.order || [], ent = null, i;
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].identifier === SUMMARY_ID) { ent = list[i]; break; }
    }
    if (!ent) { throw new Error('当前预设里没有「🧱 摘要(小总结)」条目'); }
    if (ent.enabled === on) { return { changed: 0 }; }
    ent.enabled = on;
    try {
      if (typeof raw.ctx.saveSettingsDebounced !== 'function') { throw new Error('找不到 saveSettingsDebounced'); }
      raw.ctx.saveSettingsDebounced();
      entryWrites++;
    } catch (e) {
      ent.enabled = !on;   // 回滚内存态，宁可没写也不要显示假状态
      throw new Error(COPY.toasts.saveFail.replace('{err}', msgOf(e)));
    }
    notifyPresetChanged(raw.ctx);
    log('「🧱 摘要(小总结)」条目已' + (on ? '开启' : '关闭') + '（第 ' + entryWrites + ' 次写）');
    return { changed: 1 };
  }

  /* ───────── token 计数 ───────── */

  function counterOf() {
    if (tokenCounter) { return tokenCounter; }
    var ctx = stCtx();
    if (ctx && typeof ctx.getTokenCountAsync === 'function') { tokenCounter = { kind: 'async', fn: ctx.getTokenCountAsync.bind(ctx) }; return tokenCounter; }
    if (ctx && typeof ctx.getTokenCount === 'function') { tokenCounter = { kind: 'sync', fn: ctx.getTokenCount.bind(ctx) }; return tokenCounter; }
    tokenCounter = { kind: 'est', fn: null };
    return tokenCounter;
  }
  async function countText(text) {
    var s = String(text === undefined || text === null ? '' : text);
    if (!s) { return 0; }
    var c = counterOf();
    try {
      if (c.kind === 'async') { return await c.fn(s, 0); }
      if (c.kind === 'sync') { return c.fn(s, 0); }
    } catch (e) { log('token 计数失败，退回估算法：' + msgOf(e)); tokenCounter = { kind: 'est', fn: null }; }
    return Math.ceil(s.length * 0.6);
  }
  /* 未隐藏楼层的 token 总和（带缓存；键 = 楼号 + 内容长度） */
  async function floorsTokens() {
    var stamp = chatStamp();
    var len = chatLen();
    if (!len) { return 0; }
    var list = null;
    try { list = getChatMessages('0-' + (len - 1)) || []; } catch (e) { return 0; }
    var sum = 0;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || m.is_hidden) { continue; }
      var mes = m.message || '';
      var key = String(m.message_id), cached = floorTokCache[key];
      var v = cached && cached.text === mes ? cached.tokens : undefined;
      if (v === undefined) {
        v = await countText(mes);
        requireChat(stamp);
        floorTokCache[key] = { text: mes, tokens: v };
      }
      sum += v;
    }
    return sum;
  }

  /* ───────── 发送量实测（只读钩子，照反截断的链式规矩挂） ───────── */

  var ENDPOINT = /\/api\/backends\/[^/]+\/generate\b/;
  var MEASURE_MARK = '__kamiMeasureHook';

  function urlOf(input) {
    try {
      if (typeof input === 'string') { return input; }
      if (input && typeof input.url === 'string') { return input.url; }
    } catch (e) { }
    return '';
  }
  function contentTextOf(m) {
    var c = m ? m.content : null;
    if (typeof c === 'string') { return c; }
    if (Array.isArray(c)) {
      var out = [];
      for (var i = 0; i < c.length; i++) {
        if (c[i] && c[i].type === 'text' && typeof c[i].text === 'string') { out.push(c[i].text); }
      }
      return out.join('\n');
    }
    return '';
  }
  function installMeasureHook() {
    if (measure.installed || disposed) { return; }
    var host = null;
    try { host = HOST; void host.fetch; } catch (e) { host = null; }
    if (!host || typeof host.fetch !== 'function') { log('拿不到宿主 fetch，不装实测钩子（只用楼层估算法）'); return; }
    var current = host.fetch;
    var native = (current && current[MEASURE_MARK] && current[MEASURE_MARK].native) ? current[MEASURE_MARK].native : current;
    var hooked = function () {
      var args = arguments, ctx2 = this || host;
      var url = '';
      try { url = urlOf(args[0]); } catch (e) { }
      var p = native.apply(ctx2, args);        // 先放行，绝不为测量耽搁请求
      try {
        if (!disposed && measure.installed && url && ENDPOINT.test(url) && !pipeline.running) {
          var raw = (args[1] && typeof args[1].body === 'string') ? args[1].body : null;
          if (raw) { measureAsync(raw); }      // 异步补记，不 await
        }
      } catch (e) { }
      return p;
    };
    hooked[MEASURE_MARK] = { native: native };
    host.fetch = hooked;
    measure.installed = true; measure.native = native; measure.host = host;
    log('发送量实测钩子已装上（只读不改请求）');
  }
  function disposeMeasureHook() {
    if (!measure.installed) { return; }
    try {
      var cur = measure.host ? measure.host.fetch : null;
      if (cur && cur[MEASURE_MARK]) { measure.host.fetch = measure.native; }
      else { log('fetch 上还压着别的补丁，实测钩子先不动它（页面刷新会整体还原）'); }
    } catch (e) { }
    measure.installed = false; measure.host = null; measure.native = null;
  }
  async function measureAsync(raw) {
    var stamp = chatStamp();
    try {
      var body = JSON.parse(raw);
      /* 独立搜索 / 二次处理 / 大总结不含剧情头部，不能用它们覆盖剧情生成的用量基线。 */
      if (body && (body._kami_native_probe || body._kami_background_task)) { return; }
      var msgs = body && body.messages;
      if (!Array.isArray(msgs) || !msgs.length) { return; }
      var total = 0;
      for (var i = 0; i < msgs.length; i++) { total += await countText(contentTextOf(msgs[i])); }
      var floorsSum = await floorsTokens();
      requireChat(stamp);
      measure.last = { total: total, floorsSum: floorsSum, at: Date.now() };
      log('实测：本次发送 ≈ ' + total + ' token（楼层 ' + floorsSum + '）');
      renderStatus();
    } catch (e) { log('实测失败（不影响请求）：' + msgOf(e)); }
  }
  /* 估算下次发送量：头部开销（实测总数-实测楼层和）+ 当前未隐藏楼层 + 新输入 */
  async function estimateNext(type) {
    var floorTok = await floorsTokens();
    var overhead = 0;
    if (measure.last && measure.last.total >= measure.last.floorsSum) {
      overhead = measure.last.total - measure.last.floorsSum;
    }
    var extra = 0;
    if (type === 'normal') {
      var el2 = null;
      try { el2 = HDOC.getElementById('send_textarea'); } catch (e) { }
      var t = el2 ? String(el2.value || '') : '';
      if (t) { extra = await countText(t); }
    }
    return { est: floorTok + overhead + extra, floorTok: floorTok, overhead: overhead, extra: extra };
  }

  /* ───────── 超限压缩流水线 ───────── */

  /* 旧的硬截断：保留兼容，其它地方若调用仍按旧行为。
     大总结的楼层材料改走 clipFloorForSummary（_summarize-pure.js），
     把 summary/char_setting/world_threads/offstage 四类后处理块完整保留下来。 */
  function clip(s, max) {
    s = String(s === undefined || s === null ? '' : s);
    if (s.length <= max) { return s; }
    return s.slice(0, max) + '……（本楼过长，已截断）';
  }

  /* 从返回值里取正文。三种形状：
       ① 字符串（绝大多数接口）；
       ② 对象带 content（酒馆助手在「带着工具且模型真调了工具」时会返回它）；
       ③ 对象只有 tool_calls —— Claude 那条路：服务端把 json_schema 变成一个**强制工具**，
          content 恒为空串，JSON 在工具参数里（这是「Claude + json_schema」唯一正确的读法）。
       顺带认一下反截断的占位工具形状（参数是 {content:'…'}）。 */
  function responseTextOf(res) {
    if (typeof res === 'string') { return res; }
    if (!res || typeof res !== 'object') { return ''; }
    if (typeof res.content === 'string' && res.content.trim()) { return res.content; }
    var calls = res.tool_calls;
    if (Array.isArray(calls) && calls.length) {
      var pick = null, i, one, schemaName = (summaryJsonSchema && summaryJsonSchema().name) || '';
      for (i = 0; i < calls.length; i++) {
        one = calls[i];
        var nm = one && one.function && one.function.name;
        if (schemaName && nm === schemaName) { pick = one; break; }
        if (!pick) { pick = one; }
      }
      var args = pick && pick.function && typeof pick.function.arguments === 'string' ? pick.function.arguments : '';
      if (args) {
        try {
          var o = JSON.parse(args);
          if (o && typeof o === 'object' && typeof o.content === 'string' && o.content.trim()) { return o.content; }
        } catch (e) { }
        return args;
      }
    }
    return typeof res.content === 'string' ? res.content : '';
  }

  /* 块摘要请求：材料 → 结构化输出 → 人话正文。
     返回 {text}，失败一律抛错（**绝不把没通过校验的东西交出去**）。
     两段式：先带 json_schema 试一次，解析不过/请求被拒就退回「只靠提示词约束」再试一次 ——
     有些反代不认 response_format，不留这条路会让压缩对它永久失效。
     注意：解析标准全程不放宽，第二次也一样只认合法 JSON。 */
  async function summarizeChunk(chunk, pinsInRange, stamp) {
    requireChat(stamp);
    var mats = [];
    mats.push('【历史压缩块】');
    /* 只带**在本块之前**的块：补块时 st.blocks 里可能有更晚的块（时间在后面的
       剧情不该出现在"历史"里，否则模型会提前总结还没发生的事）。 */
    var hist = [];
    for (var h = 0; h < st.blocks.length; h++) {
      if (st.blocks[h].to < chunk[0]) { hist.push(st.blocks[h]); }
    }
    if (!hist.length) { mats.push('（无，这是第一块）'); }
    for (var i = 0; i < hist.length; i++) {
      var b = hist[i];
      mats.push('—— 块（楼层 ' + b.from + '-' + b.to + '）——\n' + b.text);
    }
    mats.push('');
    mats.push('【例外楼层】');
    var pinList = [];
    for (var p = 0; p < pinsInRange.length; p++) { pinList.push(pinsInRange[p]); }
    if (!pinList.length) { mats.push('（无）'); }
    for (var q = 0; q < pinList.length; q++) {
      var pm = chatMsg(pinList[q]);
      mats.push('—— 例外楼层 ' + pinList[q] + ' ——\n' + clipFloorForSummary(pm ? pm.message : '', MAX_PIN_CHARS));
    }
    mats.push('');
    mats.push('【本块楼层：' + chunk[0] + ' 到 ' + chunk[chunk.length - 1] + '】');
    for (var c = 0; c < chunk.length; c++) {
      var m = chatMsg(chunk[c]);
      var who = m ? (m.is_user ? '用户' : '角色') : '?';
      var nm = m && m.name ? m.name : '';
      mats.push('—— 楼层 ' + chunk[c] + '（' + who + (nm ? '·' + nm : '') + '）——\n' + clipFloorForSummary(m ? m.message : '', MAX_FLOOR_CHARS));
    }
    /* 请求组合：头条目 → 任务 → 材料（固定 user）→ 尾条目。空内容的头尾条目跳过。 */
    var msgs = [];
    var i2, e;
    for (i2 = 0; i2 < cfg.prompts.head.length; i2++) {
      e = cfg.prompts.head[i2];
      if (e.content && e.content.trim()) { msgs.push({ role: e.role, content: e.content }); }
    }
    if (cfg.prompts.task && cfg.prompts.task.trim()) { msgs.push({ role: cfg.prompts.taskRole, content: cfg.prompts.task }); }
    msgs.push({ role: 'user', content: mats.join('\n\n') });
    for (i2 = 0; i2 < cfg.prompts.tail.length; i2++) {
      e = cfg.prompts.tail[i2];
      if (e.content && e.content.trim()) { msgs.push({ role: e.role, content: e.content }); }
    }
    /* 输出格式契约永远压在最后一条：它不依赖用户的任务正文（自定义模板也管用） */
    msgs.push({ role: 'system', content: OUTPUT_CONTRACT });
    if (typeof generateRaw !== 'function') { throw new Error(COPY.toasts.noGenerate); }
    /* 占位工具 + tool_choice:'none'：酒馆助手的标准生成路径只有在带 tools 时
       才把 tool_choice 注入请求体（responseGenerator.ts 的 optionsInjector 只认
       hasTools 才写 tool_choice，光有 json_schema 不写），而反截断只认请求体里的
       tool_choice:'none' 才会放手。所以占位工具**必须留着**，别以为有了 json_schema
       就能把它删掉 —— 删了反截断会接管这次摘要请求。
       自定义接口（source:'custom'）同样在 toolCallCompat 的支持名单里。 */
    var baseReq = {
      generation_id: 'kami-summarize-' + Date.now(),
      ordered_prompts: msgs,
      should_silence: true,
      tools: [{ type: 'function', function: { name: 'kami_noop', description: '占位工具，不要调用。', parameters: { type: 'object', properties: {}, required: [] } } }],
      tool_choice: 'none'
    };
    /* 自定义接口的临时参数：每次尝试都要带上（Object.assign 出去的对象各自独立） */
    var customApi = null;
    if (cfg.sumModel.mode === 'custom') {
      var cc = currentSumConfig();
      var ccUrl = cc ? (cc.apiurl || defaultApiUrl(cc.source)) : '';
      if (cc && ccUrl && cc.key && cc.model) {
        var ccSrc = cc.source || 'custom';
        var ccModel = cc.model;
        if (ccSrc === 'makersuite') {
          ccUrl = String(ccUrl).trim()
            .replace(/\/+$/, '')
            .replace(/\/(?:chat\/completions|messages|models)$/i, '')
            .replace(/\/v1beta\/openai$/i, '')
            .replace(/\/(?:v1|v1beta)$/i, '')
            .replace(/\/+$/, '');
          ccModel = String(ccModel).trim().replace(/^models\//i, '');
        }
        customApi = {
          apiurl: ccUrl,
          key: cc.key,
          model: ccModel,
          source: ccSrc   // 请求格式跟所选接口格式走（custom=OpenAI 兼容自定义）
        };
      } else { toast('warning', COPY.model.customHint); }
    }
    var send = async function (useSchema) {
      var genId = baseReq.generation_id + (useSchema ? '' : '-plain');
      var req = {
        generation_id: genId,
        ordered_prompts: baseReq.ordered_prompts,
        should_silence: true,
        tools: baseReq.tools,
        tool_choice: 'none'
      };
      if (useSchema) { req.json_schema = summaryJsonSchema(); }
      if (customApi) { req.custom_api = customApi; }
      var callPromise;
      callPromise = withRawRequest({
        task: 'summarize',
        customApi: customApi || null,
        profileName: customApi ? '' : (cfg.sumModel.tavernPick || '')
      }, function () { return generateRaw(req); });
      var timerId = null;
      var deadline = new Promise(function (_, reject) {
        timerId = setTimeout(function () {
          try { if (typeof stopGenerationById === 'function') { stopGenerationById(genId); } } catch (e) { }
          reject(new Error('单块摘要超时（180 秒），请检查接口或模型响应'));
        }, 180000);
      });
      pipeline.activeGenId = genId;
      try { return await Promise.race([Promise.resolve(callPromise), deadline]); }
      finally {
        if (timerId !== null) { clearTimeout(timerId); }
        if (pipeline.activeGenId === genId) { pipeline.activeGenId = ''; }
      }
    };
    /* 上次哪一种模式通过，下次就先试它（省一次往返）；失败会自己换边再试。 */
    var order = (schemaMode === 'off') ? [false, true] : [true, false];
    var lastErr = '';
    for (var attempt = 0; attempt < order.length; attempt++) {
      var useSchema = order[attempt];
      var res = null;
      try {
        requireChat(stamp);
        res = await send(useSchema);
        requireChat(stamp);
      } catch (err) {
        if (err && err.chatCancelled) { throw err; }
        lastErr = msgOf(err);
        if (useSchema) { log('带 json_schema 的摘要请求被拒（' + lastErr + '），改用提示词约束重试'); }
        continue;
      }
      var parsed = parseSummaryResponse(responseTextOf(res));
      if (parsed.ok) {
        if (useSchema) { schemaMode = 'on'; }
        else if (attempt > 0) { schemaMode = 'off'; }
        return parsed.text;
      }
      lastErr = COPY.toasts.schemaBad
        .replace('{why}', COPY.toasts.schemaWhy[parsed.reason] || parsed.reason)
        .replace('{head}', parsed.rawHead || '（空）');
      /* 只在「模型给了东西但不是我们的 JSON」时才怀疑结构化输出这条路走不通。
         如果是接口报错、空回复这类**传输层**问题，json_schema 是无辜的 ——
         乱翻模式只会让后面的块白丢一次 json_schema 强制（探测脚本抓到的真实行为）。 */
      var formatTrouble = (parsed.reason === 'noJson' || parsed.reason === 'badJson' || parsed.reason === 'noFields');
      if (useSchema && formatTrouble) {
        schemaMode = 'off';
        log('带 json_schema 的摘要响应没通过校验（' + parsed.reason + '），改用提示词约束重试：' + parsed.rawHead);
      } else {
        log('摘要响应没通过校验（' + parsed.reason + '）：' + parsed.rawHead);
      }
    }
    throw new Error(lastErr || COPY.toasts.emptyReply);
  }
  function chatMsg(i) {
    try {
      var list = getChatMessages(String(i));
      return (list && list.length) ? list[0] : null;
    } catch (e) { return null; }
  }

  async function setFloorHidden(ids, hidden, stamp) {
    if (stamp) { requireChat(stamp); }
    if (!ids.length) { return; }
    if (typeof setChatMessages !== 'function') { throw new Error('酒馆助手没有 setChatMessages（版本过旧？）'); }
    var payload = [];
    for (var i = 0; i < ids.length; i++) { payload.push({ message_id: ids[i], is_hidden: !!hidden }); }
    await setChatMessages(payload, { refresh: 'affected' });
    if (stamp) { requireChat(stamp); }
  }

  async function unhideAll() {
    if (pipeline.running) { toast('warning', COPY.toasts.running); return; }
    if (SEARCH && SEARCH.status().running) { toast('warning', '请先等待搜索完成，或取消搜索'); return; }
    var stamp = chatStamp();
    var len = chatLen();
    if (!len) { toast('info', COPY.toasts.noChat); return; }
    var list = getChatMessages('0-' + (len - 1)) || [];
    var ids = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].is_hidden) { ids.push(list[i].message_id); }
    }
    if (!ids.length) { toast('info', COPY.toasts.noHidden); return; }
    await setFloorHidden(ids, false, stamp);
    /* 取消隐藏之后这些楼不再由我们隐藏：hiddenByUs 必须跟着清空，
       否则下次对账会把它们当成「我们隐藏的孤儿楼层」自动重新总结一遍。 */
    st.hiddenByUs = [];
    if (st.lbName) {
      try { await saveChatState(); } catch (e) { log('取消隐藏后落盘失败（不影响显示）：' + msgOf(e)); }
    }
    toast('success', COPY.toasts.unhideDone.replace('{n}', ids.length));
  }

  async function runPipeline(trigger) {
    if (disposed) { lastError = '脚本已注销'; return; }
    if (pipeline.running) { toast('warning', COPY.toasts.running); return; }
    if (SEARCH && SEARCH.status().running) { toast('warning', '请先等待搜索完成，或取消搜索'); return; }
    var len = chatLen();
    if (!len) { toast('warning', COPY.toasts.noChat); return; }
    if (trigger === 'auto' && !cfg.grandOn) { return; }
    var stamp = chatStamp();

    pipeline.running = true; pipeline.done = 0; pipeline.total = 0;
    updateDef(); renderStatus();
    toast('info', COPY.toasts.start.replace('{x}', trigger === 'auto' ? COPY.toasts.startAuto : COPY.toasts.startManual));

    var newBlocks = [], failMsg = null, hideIds = [];
    try {
      await loadChatState();
      requireChat(stamp);
      if (st.orphan.length) {
        toast('warning', COPY.blocks.orphanNote.replace('{n}', countFloors(st.orphan)));
      }
      var keep = Math.max(1, Math.min(500, cfg.keep));
      var chunkSize = Math.max(1, Math.min(200, cfg.chunk));
      var end = len - 1 - keep;
      var start = st.covered + 1;
      var all = getChatMessages('0-' + (len - 1)) || [];
      var pinMap = {};
      for (var p = 0; p < st.pins.length; p++) { pinMap[st.pins[p]] = 1; }
      var pinsInRange = [];
      for (var pi = 0; pi < st.pins.length; pi++) { if (st.pins[pi] <= end) { pinsInRange.push(st.pins[pi]); } }

      /* ① 补块：账本里有档案、条目却没了的段（你把块条目删了/清空了 = 要求这段重来）。
            这些楼层基本都已经被隐藏 —— 它们正是被那个丢掉的块隐藏的，
            不把原文读回来，这段剧情就永远补不上（用户报的「缺块不补」就是这条）。 */
      var repairChunks = [];
      for (var pr = 0; pr < st.pending.length; pr++) {
        var pf = pendingFloors(st.pending[pr], len, st.pins);
        for (var pt = 0; pt < pf.length; pt += chunkSize) { repairChunks.push(pf.slice(pt, pt + chunkSize)); }
      }

      /* ② 常规：前沿之后、保留区之前、未隐藏、非例外楼层 */
      var targets = [];
      for (var i = start; i <= end; i++) {
        var m = all[i];
        if (!m || m.is_hidden) { continue; }
        if (pinMap[i]) { continue; }
        targets.push(i);
      }
      /* 按每块楼数切块（纯按数量切；楼号可能有例外楼层造成的空洞，没关系） */
      var chunks = [];
      for (var t = 0; t < targets.length; t += chunkSize) {
        chunks.push(targets.slice(t, t + chunkSize));
      }
      if (!chunks.length && !repairChunks.length) {
        /* 未知隐藏区保留提示，不能在没有生成摘要时静默推进覆盖前沿。 */
        if (st.orphan.length) { return; }
        if (end < start) {
          toast('info', COPY.toasts.nothing.replace('{n}', keep));
        } else {
          /* 范围里全被隐藏或全是例外楼层：前沿推进到本轮末尾，避免下次重复扫同一段 */
          st.covered = end;
          await saveChatState();
          toast('info', COPY.toasts.onlyPins.replace('{n}', end));
        }
        return;
      }
      pipeline.total = repairChunks.length + chunks.length;
      if (repairChunks.length) {
        log('先补 ' + repairChunks.length + ' 段缺失的压缩块（共 ' + countFloors(st.pending) + ' 楼）');
      }
      var coveredNow = st.covered;
      var doneCount = 0;
      var bumpProgress = function () {
        pipeline.done = doneCount;
        renderStatus();
      };

      /* ③ 补块先跑（历史补齐了，新材料才接得上） */
      var rc = 0, pendingLeft = [];
      for (; rc < st.pending.length && !failMsg; rc++) {
        var rng = st.pending[rc];
        var rfloors = pendingFloors(rng, len, st.pins);
        var rq = 0;
        for (; rq < rfloors.length; rq += chunkSize) {
          if (disposed) { failMsg = '脚本已注销'; break; }
          var piece = rfloors.slice(rq, rq + chunkSize);
          try {
            var rtext = await summarizeChunk(piece, pinsInRange, stamp);
            requireChat(stamp);
            var rblk = { from: piece[0], to: piece[piece.length - 1], at: Date.now(), text: rtext };
            st.blocks.push(rblk);
            st.blocks.sort(function (x, y) { return x.from - y.from || x.to - y.to; });
            newBlocks.push(rblk);
            doneCount++;
            log('补块完成（楼层 ' + rblk.from + '-' + rblk.to + '）');
            bumpProgress();
          } catch (e) {
            failMsg = COPY.toasts.repairFail
              .replace('{range}', rng.from + '-' + rng.to)
              .replace('{err}', msgOf(e));
            /* 这一段没做完的部分留着，下次接着来 */
            pendingLeft.push({ from: piece[0], to: rfloors[rfloors.length - 1] });
            break;
          }
        }
        if (failMsg) {
          /* 后面还没轮到的段原样留着 */
          for (var rest = rc + 1; rest < st.pending.length; rest++) { pendingLeft.push(st.pending[rest]); }
          break;
        }
      }

      /* ④ 常规块 */
      for (var c = 0; c < chunks.length && !failMsg; c++) {
        if (disposed) { failMsg = '脚本已注销'; break; }
        try {
          /* st.blocks 里带着本轮已完成的块（summarizeChunk 只会带上本块之前的） */
          var text = await summarizeChunk(chunks[c], pinsInRange, stamp);
          requireChat(stamp);
          var blk = { from: chunks[c][0], to: chunks[c][chunks[c].length - 1], at: Date.now(), text: text };
          st.blocks.push(blk);
          newBlocks.push(blk);
          coveredNow = Math.max(coveredNow, blk.to);
          doneCount++;
          log('块 ' + (c + 1) + '/' + chunks.length + ' 完成（楼层 ' + blk.from + '-' + blk.to + '）');
          bumpProgress();
        } catch (e) {
          failMsg = '第 ' + (c + 1) + ' 块（楼层 ' + chunks[c][0] + '-' + chunks[c][chunks[c].length - 1] + '）总结失败：' + msgOf(e);
          break;
        }
      }
      if (!sameChat(stamp)) {
        /* 注销后不再写盘、不再隐藏（F1：跑批中途脚本被关，已算出的块留在内存里即可） */
        log('流水线进行中脚本被注销：放弃本次落盘与隐藏');
      } else {
        var pendingChanged = JSON.stringify(st.pending) !== JSON.stringify(pendingLeft);
        st.pending = pendingLeft;
        if (newBlocks.length) {
          /* 前沿只推进到**成功块**的末尾：失败块连同后面的楼层，下次触发从断点继续 */
          st.covered = coveredNow;
          /* 这次成功块覆盖的楼层：可见的藏起来；全部记进 hiddenByUs（= 我们隐藏的，
             将来它们万一丢了块，脚本才敢自动把原文读回来重做）。
             ⚠️ hiddenByUs 必须在这句 saveChatState **之前**填好 —— 否则账本里没有
             「这些楼是我们隐藏的」这条记录，等用户删掉块条目时脚本就认不出它们，
             只能退化成"报个警等用户点按钮"。 */
          var ownedMap = {};
          for (var b2 = 0; b2 < newBlocks.length; b2++) {
            for (var f = newBlocks[b2].from; f <= newBlocks[b2].to; f++) {
              if (!pinMap[f]) {
                ownedMap[f] = 1;
                if (all[f] && !all[f].is_hidden && hideIds.indexOf(f) < 0) { hideIds.push(f); }
              }
            }
          }
          hideIds.sort(function (x, y) { return x - y; });
          for (var ok in ownedMap) {
            if (Object.prototype.hasOwnProperty.call(ownedMap, ok) && st.hiddenByUs.indexOf(Number(ok)) < 0) {
              st.hiddenByUs.push(Number(ok));
            }
          }
          st.hiddenByUs.sort(function (x, y) { return x - y; });
          await saveChatState();
          requireChat(stamp);
          await setFloorHidden(hideIds, true, stamp);
        } else if (pendingChanged) {
          /* 补块一段都没成（或只是清理了空段）：把剩余待办落盘，别等下次重新推 */
          await saveChatState();
        }
      }
    } catch (e) {
      failMsg = failMsg || msgOf(e);
    } finally {
      pipeline.running = false;
    }
    if (!sameChat(stamp)) { return; }
    if (failMsg) {
      lastError = failMsg;
      toast('error', COPY.toasts.partial.replace('{err}', failMsg) + (newBlocks.length ? COPY.toasts.partialTail.replace('{n}', newBlocks.length) : ''));
    } else {
      lastError = null;
      toast('success', COPY.toasts.done.replace('{a}', newBlocks.length).replace('{b}', hideIds.length).replace('{c}', st.blocks.length));
    }
    updateDef();
    renderStatus();
    renderContent();
  }

  /* 自动触发：挂在生成起点（酒馆会等这个事件的所有监听者跑完才继续），
     所以总结+隐藏能赶在这一轮提示词组装之前完成。绝不让异常抛出去。 */
  async function onGenerationStarted(type) {
    if (disposed || pipeline.running || !cfg.grandOn) { return; }
    var t = String(type || 'normal');
    if (t === 'quiet' || t === 'impersonate') { return; }
    var stamp = chatStamp();
    try {
      await syncBlockDepths('生成前核对');   // 手动取消隐藏等造成的漂移在这里兜住
      requireChat(stamp);
      var est = await estimateNext(t);
      requireChat(stamp);
      log('生成前估算：' + est.est + ' token（楼层 ' + est.floorTok + ' + 头部 ' + est.overhead + ' + 新输入 ' + est.extra + '），上限 ' + cfg.threshold);
      if (est.est >= cfg.threshold) { await runPipeline('auto'); }
    } catch (e) {
      log('自动触发检查失败（不阻塞生成）：' + msgOf(e));
    }
  }
  function onChatChanged() {
    chatEpoch++; stateLoadSeq++;
    st = freshState();
    measure.last = null;
    floorTokCache = {};
    lastError = null;
    var stamp = chatStamp();
    return loadChatState().then(function () {
      requireChat(stamp);
      renderContent();
      renderStatus();
      return syncBlockDepths('切换聊天');
    }).catch(function (e) { if (!e.chatCancelled) { log('切换聊天后读取失败：' + msgOf(e)); } });
  }
  /* 面板与世界书对齐：重新读一遍世界书（块条目是正文的唯一真相），
     顺带体检（待重做段 / 孤儿隐藏楼层 / 疑似报错内容）。
     · 打开面板时调用（进来就是最新的）；
     · 酒馆保存世界书后调用（WORLDINFO_UPDATED，手动改完 1 秒内面板跟着变）；
     · 面板上「刷新」按钮兜底（拿不到那个事件时）。 */
  async function refreshState(reason) {
    if (disposed || pipeline.running) { return; }
    var stamp = chatStamp();
    await loadChatState();
    requireChat(stamp);
    if (reason === 'autosync') {
      log('世界书有变动，已重新对账（块 ' + st.blocks.length + '，待重做 ' + st.pending.length + ' 段）');
    } else if (reason === 'manual' || reason === '手动刷新') {
      toast('info', COPY.toasts.refreshed);
    }
    renderContent();
    renderStatus();
  }
  /* 世界书事件：用户在世界书面板里改条目（ST 1.18 是输入即存，没有保存按钮），
     保存完发 worldinfo_updated。只认当前聊天绑的世界书，别被别的世界书刷屏。
     防抖 400ms：ST 自己就是 1 秒防抖，连续打字会连着触发。 */
  var wiSyncTimer = null;
  function onWorldInfoUpdated(name) {
    if (disposed) { return; }
    var mine = null;
    try { mine = getChatLorebook(); } catch (e) { return; }
    if (!mine || String(name || '') !== String(mine)) { return; }
    try { if (wiSyncTimer) { clearTimeout(wiSyncTimer); } } catch (e) { }
    wiSyncTimer = setTimeout(function () {
      wiSyncTimer = null;
      refreshState('autosync').catch(function (e) { log('世界书同步失败：' + msgOf(e)); });
    }, 400);
  }
  /* 把「已被隐藏、却没有压缩块管着」的楼层纳入待重做。
     只由用户点按钮触发：这些楼可能是用户自己 /hide 的，脚本不替他做主。 */
  async function repairOrphans() {
    if (pipeline.running) { toast('warning', COPY.toasts.running); return; }
    var stamp = chatStamp();
    await loadChatState();
    requireChat(stamp);
    if (!st.orphan.length) { toast('info', COPY.toasts.noOrphan); return; }
    var floors = [];
    for (var i = 0; i < st.orphan.length; i++) {
      for (var f = st.orphan[i].from; f <= st.orphan[i].to; f++) { floors.push(f); }
    }
    if (!floors.length) { return; }
    st.pending = mergeRanges(st.pending.concat(st.orphan));
    for (var o = 0; o < st.orphan.length; o++) { st.covered = Math.max(st.covered, st.orphan[o].to); }
    for (var j = 0; j < floors.length; j++) {
      if (st.hiddenByUs.indexOf(floors[j]) < 0) { st.hiddenByUs.push(floors[j]); }
    }
    st.hiddenByUs.sort(function (x, y) { return x - y; });
    await saveChatState();
    requireChat(stamp);
    toast('success', COPY.toasts.repairQueued.replace('{n}', floors.length));
    /* 重新对账一遍：notice / orphan / suspect 全部回到真实状态（别手搓面板文案） */
    await loadChatState();
    requireChat(stamp);
    renderContent();
    renderStatus();
  }
  function onMessagesChanged() {
    /* 删除楼层会让楼层号漂移（酒馆不报被删序号），这里只把越界的引用收进来并提示 */
    var len = chatLen();
    var drifted = false;
    if (st.covered > len - 1) { st.covered = len - 1; drifted = true; }
    for (var i = 0; i < st.pins.length; i++) {
      if (st.pins[i] > len - 1) { st.pins.splice(i, 1); i--; drifted = true; }
    }
    if (drifted) {
      log('检测到楼层删除：压缩块的楼层号可能整体漂移，详见面板说明');
      /* 收拢要落盘，否则下次 loadChatState 又从账本读回未收拢的值 */
      if (st.lbName) { saveChatState().catch(function (e) { log('收拢落盘失败：' + msgOf(e)); }); }
    }
    renderContent();
    renderStatus();
  }

  /* ── 面板内容（数据变了就整片重画正文；几何与手势不动） ── */


  /* 酒馆「连接配置」直接拿来用（不复制、不落地）。
     名单从酒馆的 extension_settings.connectionManager.profiles 只读；真正请求时，
     把选中那套的「源格式 / 地址 / 模型」临时套到活的 oai_settings 上，跑完立刻还原。
     这样接口格式、地址、模型全按酒馆原班人马处理，密钥也走酒馆自己那份。 */
  function tavernCCProfiles() {
    var out = [];
    try {
      var ctx = stCtx();
      var list = ctx && ctx.extensionSettings && ctx.extensionSettings.connectionManager && ctx.extensionSettings.connectionManager.profiles;
      if (Array.isArray(list)) {
        for (var i = 0; i < list.length; i++) {
          var pf = list[i];
          if (pf && pf.mode !== 'tc' && typeof pf.name === 'string') { out.push(pf); }
        }
      }
    } catch (e) { }
    return out;
  }
  function findTavernProfile(name) {
    var list = tavernCCProfiles();
    for (var i = 0; i < list.length; i++) { if (list[i].name === name) { return list[i]; } }
    return null;
  }
  /* 借用：把选中配置的源格式/地址/模型临时写进活的 oai_settings——只动内存，
     不保存、不碰预设文件，跑完 fn 立刻还原。主生成此刻正等着我们
     （GENERATION_STARTED 是 await 的），不会有并发生成读到临时值。 */
  var profileQueue = Promise.resolve();
  var activeRawOverride = null;
  var bgRawOwnerToken = null;
  function resolveProfileSource(ctx, apiName) {
    if (!apiName) { return ''; }
    try {
      var map = ctx && ctx.CONNECT_API_MAP;
      if (map && map[apiName] && map[apiName].source) { return String(map[apiName].source); }
    } catch (e) { }
    if (apiName === 'google') { return 'makersuite'; }
    if (apiName === 'oai') { return 'openai'; }
    return String(apiName);
  }
  function resolveProxyPreset(ctx, s, proxyName) {
    if (!proxyName || proxyName === 'None') { return null; }
    var list = [];
    if (s && Array.isArray(s.proxies)) { list = s.proxies; }
    else if (ctx && Array.isArray(ctx.proxies)) { list = ctx.proxies; }
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p && p.name === proxyName) {
        return { url: String(p.url || ''), password: String(p.password || '') };
      }
    }
    return null;
  }
  function hasAuthHeaderInCustomHeaders(raw) {
    return typeof raw === 'string' && /(?:^|[\r\n{,])\s*["']?authorization["']?\s*:/i.test(raw);
  }
  function applyActiveRawOverride(data) {
    if (disposed || !activeRawOverride || !data || typeof data !== 'object') { return; }
    data._kami_background_task = activeRawOverride.task || 'background';
    data.enable_web_search = false;
    data.request_images = false;
    if (activeRawOverride.task !== 'web_search') {
      delete data.reasoning_effort;
      delete data.verbosity;
    }
    if (activeRawOverride.customApi) {
      var ca = activeRawOverride.customApi;
      var src = ca.source || 'custom';
      data.chat_completion_source = src;
      if (ca.model) { data.model = ca.model; }
      if (src === 'custom') {
        data.custom_api_format = 'openai_compat';
        data.custom_claude_prompt_caching = false;
        data.custom_openai_responses_websocket = false;
        if (ca.apiurl) { data.custom_url = ca.apiurl; }
        delete data.custom_include_body;
        delete data.custom_exclude_body;
        if (ca.key && !hasAuthHeaderInCustomHeaders(data.custom_include_headers)) {
          data.custom_include_headers = JSON.stringify({ Authorization: 'Bearer ' + ca.key });
        }
      } else {
        delete data.custom_api_format;
        if (ca.apiurl) { data.reverse_proxy = ca.apiurl; }
        data.proxy_password = ca.key || '';
      }
    } else if (activeRawOverride.profile) {
      var pr = activeRawOverride.profile;
      if (pr.source) { data.chat_completion_source = pr.source; }
      if (pr.model) { data.model = pr.model; }
      if (pr.source === 'custom') { data.custom_api_format = pr.customApiFormat || 'openai_compat'; }
      if (pr.customUrl) { data.custom_url = pr.customUrl; delete data.reverse_proxy; }
      else if (pr.reverseProxy) { data.reverse_proxy = pr.reverseProxy; data.proxy_password = pr.proxyPassword || ''; }
      else { delete data.reverse_proxy; delete data.proxy_password; }
      if (pr.secretId) { data.secret_id = pr.secretId; }
    }
  }
  function withRawRequest(rawOpts, fn) {
    var task = profileQueue.then(function () { return applyRawSettings(rawOpts, fn); });
    profileQueue = task.catch(function () {});
    return task;
  }
  function withTavernProfile(name, fn) {
    return withRawRequest({ profileName: name }, fn);
  }
  async function applyRawSettings(rawOpts, fn) {
    rawOpts = rawOpts || {};
    var name = rawOpts.profileName || '';
    var customApi = rawOpts.customApi || null;
    var task = rawOpts.task || '';
    var ctx = stCtx();
    var s = settingsOf(ctx);
    var hostObj = (typeof HOST !== 'undefined' && HOST) ? HOST : null;
    var prevOverride = activeRawOverride;
    var prevBgActive = hostObj ? hostObj.__kamiBgRawActive : undefined;
    var prevOwner = bgRawOwnerToken;
    var hasPrevBg = !!(hostObj && Object.prototype.hasOwnProperty.call(hostObj, '__kamiBgRawActive'));
    var token = {};
    if (hostObj) {
      hostObj.__kamiBgRawActive = task || 'background';
      bgRawOwnerToken = token;
    }
    var old = {};
    var owned = {};
    var applied = {};
    var keys = [];
    function remember(k) {
      if (keys.indexOf(k) >= 0) { return; }
      keys.push(k);
      old[k] = s[k];
      owned[k] = Object.prototype.hasOwnProperty.call(s, k);
    }
    function restoreKeys() {
      if (!s) { return; }
      for (var j = 0; j < keys.length; j++) {
        var k = keys[j];
        if (s[k] === applied[k]) {
          if (owned[k]) { s[k] = old[k]; } else { delete s[k]; }
        }
      }
    }
    try {
      if (customApi) {
        var caSrc = customApi.source || 'custom';
        if (s && caSrc === 'custom') {
          var customPatches = {
            custom_api_format: 'openai_compat',
            custom_claude_prompt_caching: false,
            custom_openai_responses_websocket: false,
            custom_include_body: '',
            custom_exclude_body: '',
            custom_include_headers: ''
          };
          for (var ck in customPatches) {
            if (Object.prototype.hasOwnProperty.call(customPatches, ck)) {
              remember(ck);
              s[ck] = customPatches[ck];
              applied[ck] = s[ck];
            }
          }
        }
        activeRawOverride = { task: task || 'background', customApi: customApi, profile: null };
        return await fn();
      }
      if (name) {
        var pf = findTavernProfile(name);
        if (!ctx || !s || !pf) {
          toast('warning', COPY.model.pickMissing.replace('{name}', name));
          activeRawOverride = task ? { task: task, customApi: null, profile: null } : null;
          return await fn();
        }
        /* 酒馆按来源读取 custom_model / deepseek_model 等字段，model 只是兼容字段。 */
        var source = resolveProfileSource(ctx, pf.api) || s.chat_completion_source;
        var modelField = source && /^[a-z_]+$/.test(source) ? (source === 'makersuite' ? 'google' : source) + '_model' : null;
        var customApiFormat = (typeof pf['custom-api-format'] === 'string' && pf['custom-api-format'].trim()) ? pf['custom-api-format'].trim() : 'openai_compat';
        var url = (typeof pf['api-url'] === 'string') ? pf['api-url'].trim() : '';
        var proxyPreset = (!url && typeof pf.proxy === 'string') ? resolveProxyPreset(ctx, s, pf.proxy.trim()) : null;
        var secretId = (typeof pf['secret-id'] === 'string' && pf['secret-id'].trim()) ? pf['secret-id'].trim() : (pf.secretRef && typeof pf.secretRef.id === 'string' ? pf.secretRef.id.trim() : '');
        var pKeys = ['chat_completion_source', 'reverse_proxy', 'proxy_password', 'custom_url', 'model'];
        if (modelField) { pKeys.push(modelField); }
        if (source === 'custom') { pKeys.push('custom_api_format'); }
        for (var i = 0; i < pKeys.length; i++) { remember(pKeys[i]); }
        if (pf.api) { s.chat_completion_source = source; }
        if (pf.model) { s.model = pf.model; if (modelField) { s[modelField] = pf.model; } }
        if (source === 'custom') { s.custom_api_format = customApiFormat; }
        if (url) {
          if (source === 'custom') { s.custom_url = url; delete s.reverse_proxy; }
          else { s.reverse_proxy = url; }
        } else if (proxyPreset && proxyPreset.url) {
          s.reverse_proxy = proxyPreset.url;
          s.proxy_password = proxyPreset.password;
        } else {
          delete s.reverse_proxy;
        }
        var hasPfPwd = (typeof pf['proxy-password'] === 'string' && pf['proxy-password']);
        if (hasPfPwd) { s.proxy_password = pf['proxy-password']; }
        else if (!(proxyPreset && proxyPreset.url)) { delete s.proxy_password; }
        for (var a = 0; a < keys.length; a++) { applied[keys[a]] = s[keys[a]]; }
        activeRawOverride = {
          task: task || 'background',
          customApi: null,
          profile: {
            source: pf.api ? source : '',
            model: pf.model || '',
            customApiFormat: customApiFormat,
            customUrl: (source === 'custom' && url) ? url : '',
            reverseProxy: (source !== 'custom' && url) ? url : (proxyPreset ? proxyPreset.url : ''),
            proxyPassword: hasPfPwd ? pf['proxy-password'] : (proxyPreset ? proxyPreset.password : ''),
            secretId: secretId
          }
        };
        return await fn();
      }
      activeRawOverride = task ? { task: task, customApi: null, profile: null } : null;
      return await fn();
    } finally {
      restoreKeys();
      activeRawOverride = prevOverride;
      if (hostObj && bgRawOwnerToken === token) {
        if (hasPrevBg) { hostObj.__kamiBgRawActive = prevBgActive; }
        else { try { delete hostObj.__kamiBgRawActive; } catch (e) { hostObj.__kamiBgRawActive = undefined; } }
        bgRawOwnerToken = prevOwner;
      }
      if (name) { log('已还原酒馆连接设置（' + name + '）'); }
    }
  }
  /* 从接口拉模型列表：走酒馆服务端的 /status（各源按它的字段要求给地址与密钥）。 */
  var modelListCache = {};   // 配置名 -> [模型名]
  var fetchState = 'idle';   // idle | busy
  var modelFetchSeq = 0, modelFetchAbort = null;
  function modelConfigKey(cur) { return JSON.stringify([cur.source, cur.apiurl, cur.key]); }
  function cachedModelList(cur) {
    var item = modelListCache[cur.name];
    return item && item.key === modelConfigKey(cur) ? item.ids : null;
  }
  function invalidateModelList(name) {
    delete modelListCache[name];
    modelFetchSeq++;
    if (modelFetchAbort) { modelFetchAbort.abort(); modelFetchAbort = null; }
    fetchState = 'idle';
    bridgeNotify();
  }
  function modelListRequest(cur) {
    var source = cur.source || 'custom';
    var def = (typeof defaultApiUrl === 'function') ? defaultApiUrl(source) : ({ openai: 'https://api.openai.com/v1', claude: 'https://api.anthropic.com/v1', makersuite: 'https://generativelanguage.googleapis.com', deepseek: 'https://api.deepseek.com/v1', xai: 'https://api.x.ai/v1', openrouter: 'https://openrouter.ai/api/v1' }[source] || '');
    var base = String(cur.apiurl || def || '').trim().replace(/\/+$/, '');
    if (!base) { throw new Error('请先填写接口根地址，例如 https://服务地址/v1'); }
    var url;
    try { url = new URL(base); } catch (e) { throw new Error('接口地址无效，请填写以 http:// 或 https:// 开头的完整地址'); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') { throw new Error('接口地址必须使用 http:// 或 https://'); }
    if (url.username || url.password) { throw new Error('请把密钥填在密钥栏，接口地址不能包含用户名或密码'); }
    /* 模型列表总是取根地址；也兼容误粘贴的聊天请求路径。 */
    url.pathname = url.pathname.replace(/\/(?:chat\/completions|messages|models)\/?$/, '').replace(/\/+$/, '');
    url.search = ''; url.hash = '';
    var headers = { Authorization: 'Bearer ' + String(cur.key || '').trim() };
    if (source === 'claude') {
      headers['x-api-key'] = String(cur.key || '').trim();
      headers['anthropic-version'] = '2023-06-01';
    } else if (source === 'azure_openai') {
      /* Azure v1 的模型目录不需要部署名或 api-version，走标准 /models。 */
      var beforeOpenai = url.pathname.split('/openai')[0];
      url.pathname = beforeOpenai + '/openai/v1';
      headers['api-key'] = String(cur.key || '').trim();
    }
    base = url.toString().replace(/\/+$/, '');
    /* Gemini 由酒馆转换 models/foo 名字；其余来源走 custom，以独立密钥为准。 */
    if (source === 'makersuite') {
      return { chat_completion_source: 'makersuite', reverse_proxy: base.replace(/\/(?:v1|v1beta)$/, ''), proxy_password: String(cur.key || '').trim() };
    }
    /* JSON 是 YAML 的子集，避免特殊字符把自定义头串成额外字段；显式声明 openai_compat 防 TauriTavern 残留格式。 */
    return { chat_completion_source: 'custom', custom_api_format: 'openai_compat', custom_url: base, custom_include_headers: JSON.stringify(headers) };
  }
  async function modelListHeaders(requestFetch) {
    var ctx = stCtx();
    if (ctx && typeof ctx.getRequestHeaders === 'function') { return ctx.getRequestHeaders(); }
    if (HOST && typeof HOST.getRequestHeaders === 'function') { return HOST.getRequestHeaders(); }
    var resp = await requestFetch('/csrf-token', { credentials: 'same-origin', cache: 'no-store' });
    if (!resp.ok) { throw new Error('读取酒馆校验码失败（HTTP ' + resp.status + '），请刷新页面后重试'); }
    var data = await resp.json();
    if (!data || typeof data.token !== 'string') { throw new Error('读取酒馆校验码失败，请刷新页面后重试'); }
    return { 'Content-Type': 'application/json', 'X-CSRF-Token': data.token };
  }
  async function fetchLlmModelCatalog(config, signal) {
    var requestFetch = HOST && typeof HOST.fetch === 'function' ? HOST.fetch.bind(HOST) : fetch;
        var headers = await modelListHeaders(requestFetch);
        var resp = await requestFetch('/api/backends/chat-completions/status', {
          method: 'POST', headers: headers, credentials: 'same-origin', cache: 'no-store',
          signal: signal, body: JSON.stringify(modelListRequest(config))
        });
        var json = null;
        try { json = await resp.json(); } catch (e) { }
        if (!resp.ok || (json && json.error)) {
          var detail = json && ((json.error && json.error.message) || json.message || (typeof json.error === 'string' ? json.error : ''));
          throw new Error('HTTP ' + resp.status + (detail ? '：' + String(detail).slice(0, 240) : '：接口拒绝了请求，请检查地址和密钥'));
        }
        if (!json || !Array.isArray(json.data)) { throw new Error('接口返回格式不正确，没有模型列表 data 数组'); }
        return json;

  }
  async function fetchModelList() {
    if (disposed || fetchState === 'busy') { return; }
    var cur = currentSumConfig();
    if (!cur) { return; }
    var config = Object.assign({}, cur), seq = ++modelFetchSeq, key = modelConfigKey(config);
    var requestFetch = HOST && typeof HOST.fetch === 'function' ? HOST.fetch.bind(HOST) : fetch;
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    modelFetchAbort = controller;
    fetchState = 'busy';
    renderContent();   // 按钮进「获取中…」并禁用
    var timeout = null;
    try {
      var body = modelListRequest(config);
      var work = fetchLlmModelCatalog(config, controller ? controller.signal : undefined);
      var deadline = new Promise(function (_, reject) {
        timeout = setTimeout(function () { if (controller) { controller.abort(); } reject(new Error('获取超时（30 秒），请检查接口连接后重试')); }, 30000);
      });
      var json = await Promise.race([work, deadline]);
      if (disposed || seq !== modelFetchSeq || modelConfigKey(config) !== key) { return; }
      var ids = json.data.map(function (m) { return String(typeof m === 'string' ? m : (m && (m.id || m.name)) || '').trim(); }).filter(Boolean);
      ids = Array.from(new Set(ids)).sort();
      if (!ids.length) { toast('warning', COPY.model.fetchEmpty); return; }
      modelListCache[config.name] = { key: key, ids: ids };
      toast('success', ids.length + ' 个模型' + (json.has_more ? '（接口还有后续分页，可手动填写其他模型名）' : ''));
    } catch (e) {
      if (!disposed && seq === modelFetchSeq) {
        var message = msgOf(e);
        if (config.key) { message = message.split(config.key).join('[密钥已隐藏]'); }
        toast('error', COPY.model.fetchFail.replace('{err}', message));
      }
    } finally {
      if (timeout !== null) { clearTimeout(timeout); }
      if (seq === modelFetchSeq) { modelFetchAbort = null; fetchState = 'idle'; if (!disposed) { renderContent(); } }
    }
  }

  /* 数字输入统一写回：depth 写正则，其余写 cfg。
     **不整片重画面板**（交接铁律）：写完后只把夹取后的值回填进输入框、刷状态栏，
     焦点与光标都不丢。el 是触发变化的那个 input。 */
  async function applyNum(key, value, el) {
    var v = Number(value);
    if (!isFinite(v)) { toast('warning', COPY.toasts.numBad); if (el) { el.value = ''; } return; }
    var fixed = null;
    try {
      if (key === 'depth') {
        var d = Math.max(0, Math.min(999, Math.floor(v)));
        await writeRollRegex(undefined, d);
        fixed = d;
      } else if (key === 'keepRounds' || key === 'batchRounds') {
        fixed = Math.max(1, Math.min(250, Math.floor(v)));
        cfg[key] = fixed;
        saveVars();
      } else if (key === 'threshold') {
        cfg.threshold = Math.max(1000, Math.min(4000000, Math.floor(v)));
        fixed = cfg.threshold;
        saveVars();
      } else if (key === 'keep') {
        cfg.keep = Math.max(1, Math.min(500, Math.floor(v)));
        fixed = cfg.keep;
        saveVars();
        await syncBlockDepths('保留楼数变化');
      } else if (key === 'chunk') {
        cfg.chunk = Math.max(1, Math.min(200, Math.floor(v)));
        fixed = cfg.chunk;
        saveVars();
      } else if (key === 'pin') {
        return;   // 楼层号不走 change（由添加/移除按钮处理）
      }
      lastError = null;
    } catch (e) {
      lastError = msgOf(e);
      toast('error', COPY.toasts.writeFail.replace('{err}', msgOf(e)));
    }
    if (el && fixed !== null && el.value !== String(fixed)) { el.value = String(fixed); }
    renderStatus();
  }
  async function toggleMode(which) {
    try {
      if (which === 'roll') {
        var info = rollInfo();
        if (!info.ok) { throw new Error(info.error); }
        await selectHistoryMode(info.enabled ? 'off' : 'roll');
      } else {
        cfg.grandOn = !cfg.grandOn;
        saveVars();
        if (cfg.grandOn) { toast('info', COPY.toasts.grandOn.replace('{n}', cfg.threshold)); }
      }
      lastError = null;
    } catch (e) {
      lastError = msgOf(e);
      toast('error', COPY.toasts.toggleFail.replace('{err}', msgOf(e)));
    }
    renderContent();
    renderStatus();
  }
  async function addPin(v, remove) {
    var stamp = chatStamp();
    var len = chatLen();
    /* 空值/非数字先拦掉：Number('') === 0 会混进一条 #0（用户真机点过） */
    if (v === '' || v === null || v === undefined || String(v).trim() === '') { toast('warning', COPY.toasts.numBad); return; }
    var n = Math.floor(Number(v));
    if (!isFinite(n) || n < 0 || (len && n > len - 1)) { toast('warning', COPY.toasts.pinRange.replace('{n}', Math.max(0, len - 1))); return; }
    if (!pipeline.running) { await loadChatState(); }
    requireChat(stamp);
    var at = st.pins.indexOf(n);
    if (remove) {
      if (at < 0) { toast('info', COPY.toasts.pinMissing.replace('{n}', n)); return; }
      st.pins.splice(at, 1);
    } else {
      if (at >= 0) { toast('info', COPY.toasts.pinDup.replace('{n}', n)); return; }
      st.pins.push(n);
      st.pins.sort(function (a, b) { return a - b; });
    }
    try { await saveChatState(); } catch (e) { toast('error', COPY.toasts.pinSaveFail.replace('{err}', msgOf(e))); return; }
    requireChat(stamp);
    await syncBlockDepths('例外楼层变化');
    toast('success', (remove ? COPY.toasts.pinRemoved : COPY.toasts.pinAdded).replace('{n}', n));
    renderContent();
    renderStatus();
  }

  /* ── 面板事件（照 40-预设设置.js 的 pointer 分段结构，无 tab 行） ── */

  /* 状态 / 内容有变：通知面板重画（面板经读写桥订阅；2026-10-30 起旧 DOM 面板已删，这两个名字留作统一的「变了」入口） */
  function renderStatus() { bridgeNotify(); }
  function renderContent() { bridgeNotify(); }  /* 面板由本脚本末尾的「界面接线」一段画（运行库的 ToolboxPanel，经 HOST.KamiToolboxNext 开关）；
     2026-10-30 脚本整理：原来这里自己用 DOM 拼的旧面板（窗口、页签、手势、几何）已删除。 */
  function nextUi() { try { var n = HOST.KamiToolboxNext; return n && n.alive() ? n : null; } catch (e) { return null; } }
  function openPanel() { openToolbox('compress'); }
  function closePanel() { var n = nextUi(); if (n) { n.close(); } }
  function isOpen() { var n = nextUi(); return !!(n && n.isOpen && n.isOpen()); }
  function togglePanel() { var n = nextUi(); if (n) { n.toggle(); } }

  /* ───────── 登记按钮 ───────── */

  function updateDef() {
    if (MANUAL_SEARCH_UI) { MANUAL_SEARCH_UI.ping(); }
    bridgeNotify();
    try { if (HOST.__hub && typeof HOST.__hub.paint === 'function') { HOST.__hub.paint(); } } catch (e) { }
  }
  /* ───────── 全局 API ───────── */

  function status() {
    var roll = rollInfo(), info = summaryInfo();
    return {
      version: VERSION,
      grandOn: cfg.grandOn, threshold: cfg.threshold, keep: cfg.keep, chunk: cfg.chunk,
      roll: roll, summaryEntry: info, batchOn: cfg.batchOn && !(roll.ok && roll.enabled), keepRounds: cfg.keepRounds, batchRounds: cfg.batchRounds,
      lorebook: st.lbName, blocks: st.blocks.length, covered: st.covered, pins: st.pins.slice(),
      pending: st.pending.map(function (p) { return p.from + '-' + p.to; }),
      orphan: st.orphan.map(function (p) { return p.from + '-' + p.to; }),
      suspect: st.suspect.length, dup: st.dup.length,
      hiddenByUs: st.hiddenByUs.length, schemaMode: schemaMode,
      measured: measure.last, pipeline: { running: pipeline.running, done: pipeline.done, total: pipeline.total },
      lastError: lastError,
      panelOpen: isOpen(), regexWrites: regexWrites, entryWrites: entryWrites, disposed: disposed
    };
  }
  function inspect() {
    var safeCfg = JSON.parse(JSON.stringify(cfg));
    if (Array.isArray(safeCfg.sumConfigs)) {
      for (var i = 0; i < safeCfg.sumConfigs.length; i++) {
        if (safeCfg.sumConfigs[i] && safeCfg.sumConfigs[i].key) { safeCfg.sumConfigs[i].key = '***'; }
      }
    }
    return {
      cfg: safeCfg,
      state: {
        lbName: st.lbName, covered: st.covered, pins: st.pins.slice(), updatedAt: st.updatedAt,
        error: st.error || null, adopted: !!st.adopted, notice: st.notice.slice(),
        pending: JSON.parse(JSON.stringify(st.pending)), orphan: JSON.parse(JSON.stringify(st.orphan)),
        dup: st.dup.slice(), hiddenByUs: st.hiddenByUs.slice(), schemaMode: schemaMode,
        blocks: st.blocks.map(function (b) { return { from: b.from, to: b.to, at: b.at, uid: b.uid, depth: b.depth, chars: b.text.length, suspect: looksLikeProviderError(b.text) }; })
      },
      blockTexts: st.blocks.map(function (b) { return b.text; })
    };
  }
  function expose() {
    var api = {
      version: VERSION,
      __instance: INSTANCE_ID,
      open: openPanel, close: closePanel, toggle: togglePanel,
      status: status, inspect: inspect,
      isCompressedFloor: function (id) {
        return st.hiddenByUs.indexOf(id) >= 0 && sameChat(loadedChatStamp);
      },
      runOnce: function () { return runPipeline('manual'); },
      setRolling: function (on, depth) { return selectHistoryMode(on ? 'roll' : 'off', depth); },
      setHistoryMode: selectHistoryMode,
      setGrand: function (on) { cfg.grandOn = !!on; saveVars(); renderContent(); renderStatus(); return cfg.grandOn; },
      addPin: function (n) { return addPin(n, false); },
      removePin: function (n) { return addPin(n, true); },
      unhideAll: function () { return unhideAll(); },
      clearChatData: function () { return clearChatData(); },
      refresh: function () { return refreshState('manual'); },
      repairOrphans: function () { return repairOrphans(); },
      shutdown: function () { teardown(); }
    };
    try { HOST[API_NAME] = api; } catch (e) { }
    try { window[API_NAME] = api; } catch (e) { }
    exposeToolbox();
  }

  /* ───────── 注销（零残留；压缩成果照章留在聊天里） ───────── */

  function teardown() {
    if (disposed) { return; }
    if (pipeline.activeGenId && typeof stopGenerationById === 'function') {
      try { stopGenerationById(pipeline.activeGenId); } catch (e) { }
    }
    if (saveTimer) {
      try { clearTimeout(saveTimer); saveTimer = null; } catch (e) { }
      flushVarsNow(true);
    }
    disposed = true;
    activeRawOverride = null;
    if (HOST && bgRawOwnerToken) { try { delete HOST.__kamiBgRawActive; } catch (e) { HOST.__kamiBgRawActive = undefined; } bgRawOwnerToken = null; }
    if (compressStore) { try { compressStore.dispose(); } catch (e) { } }
    disposeToolboxServices();
    modelFetchSeq++;
    if (modelFetchAbort) { modelFetchAbort.abort(); modelFetchAbort = null; }
    log('正在注销：摘事件 / 停实测钩子 / 删全局');
    try { if (pingTimer) { clearInterval(pingTimer); pingTimer = null; } } catch (e) { }
    try { if (armTimer) { clearTimeout(armTimer); armTimer = null; } } catch (e) { }   /* R1：两段确认的 4 秒定时器 */
    try { if (wiSyncTimer) { clearTimeout(wiSyncTimer); wiSyncTimer = null; } } catch (e) { }   /* 世界书同步的 400ms 防抖 */
    for (var i = 0; i < unsubs.length; i++) { try { if (unsubs[i] && unsubs[i].stop) { unsubs[i].stop(); } } catch (e) { } }
    unsubs = [];
    disposeMeasureHook();
    try { if (hideHandler) { window.removeEventListener('pagehide', hideHandler); } } catch (e) { }
    try { if (hideHandler && HOST !== window) { HOST.removeEventListener('pagehide', hideHandler); } } catch (e) { }
    hideHandler = null;
    /* 按钮登记归末尾的「界面接线」管（它有自己的 pagehide 注销），这里不碰中转站 */
    try { if (HOST[API_NAME] && HOST[API_NAME].__instance === INSTANCE_ID) { delete HOST[API_NAME]; } } catch (e) { }
    try { if (window[API_NAME] && window[API_NAME].__instance === INSTANCE_ID) { delete window[API_NAME]; } } catch (e) { }
    log('注销完成：面板、样式、登记、实测钩子、全局 API 都已收回；世界书条目、隐藏楼层、正则状态按设计保持原样');
  }

  /* ───────── 启动 ───────── */

  function boot() {
    try { if (HOST[API_NAME] && typeof HOST[API_NAME].shutdown === 'function') { HOST[API_NAME].shutdown(); } } catch (e) { }
    log('启动 v' + VERSION + '（手势与兜底皮肤已内联）');
    readVars();
    loadChatState().then(function () { renderStatus(); }).catch(function (e) { if (!e.chatCancelled) { log(msgOf(e)); } });
    installMeasureHook();
    if (typeof createKamiCacheSession === 'function') {
      cacheSession = createKamiCacheSession(HOST, stCtx, function () { return cfg.cacheSession; });
    }

    if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined') {
      try {
        if (tavern_events.CHAT_COMPLETION_SETTINGS_READY) {
          var offBgReady = eventOn(tavern_events.CHAT_COMPLETION_SETTINGS_READY, applyActiveRawOverride);
          if (cacheSession) {
            var offSession = eventOn(tavern_events.CHAT_COMPLETION_SETTINGS_READY, function (body) {
              if (disposed || HOST.__kamiBgRawActive || activeRawOverride) return;
              try { cacheSession.apply(body); bridgeNotify('cache'); } catch (e) { log('会话标识未附加'); }
            });
            if (typeof offSession === 'function') unsubs.push({stop:offSession});
            else if (offSession && typeof offSession.stop === 'function') unsubs.push(offSession);
          }
          if (typeof offBgReady === 'function') { unsubs.push({ stop: offBgReady }); }
          else if (offBgReady && typeof offBgReady.stop === 'function') { unsubs.push(offBgReady); }
        }
      } catch (e) { log('挂后台请求隔离事件失败：' + msgOf(e)); }
      try { unsubs.push(eventOn(tavern_events.GENERATION_STARTED, onGenerationStarted)); } catch (e) { log('挂生成事件失败：' + msgOf(e)); }
      try { unsubs.push(eventOn(tavern_events.CHAT_CHANGED, onChatChanged)); } catch (e) { }
      try { unsubs.push(eventOn(tavern_events.MESSAGE_DELETED, onMessagesChanged)); } catch (e) { }
      /* 世界书条目被改动（ST 1.18 世界书面板是输入即存，1 秒防抖后发这个事件）：
         面板跟着刷新，用户手改的块正文立刻反映出来。 */
      try {
        if (tavern_events.WORLDINFO_UPDATED) { unsubs.push(eventOn(tavern_events.WORLDINFO_UPDATED, onWorldInfoUpdated)); }
      } catch (e) { log('挂世界书事件失败（面板刷新按钮仍可用）：' + msgOf(e)); }
    } else {
      log('拿不到 eventOn/tavern_events：自动触发不可用（面板的手动触发不受影响）');
    }

    expose();
    initToolboxServices();
    if (LLM_POOL && typeof LLM_POOL.subscribe === 'function') {
      unsubs.push({ stop: LLM_POOL.subscribe(bridgeNotify) });
    }
    ensureCompressKeyScope();
    pingTimer = setInterval(function () {
      if (!disposed) {
        if (!llmKeyScope && !llmKeyScopePromise) { ensureCompressKeyScope(); }
        if (SEARCH) { SEARCH.syncTask(); }
        if (MANUAL_SEARCH_UI) { MANUAL_SEARCH_UI.ping(); }
        if (POSTPROC && typeof POSTPROC.pingHub === 'function') { POSTPROC.pingHub(); }
      }
    }, 2500);
    hideHandler = function (ev) { if (ev && ev.persisted) { return; } try { teardown('脚本关闭'); } catch (e) { } };
    try { window.addEventListener('pagehide', hideHandler); } catch (e) { }
    if (HOST !== window) { try { HOST.addEventListener('pagehide', hideHandler); } catch (e) { } }
    log('就绪：' + JSON.stringify({
      grandOn: cfg.grandOn, threshold: cfg.threshold, keep: cfg.keep, chunk: cfg.chunk,
      blocks: st.blocks.length, covered: st.covered, pins: st.pins.length
    }));
  }

  /* 等「🧩 运行库」就绪再启动（2026-10-27 修）：
     各脚本跑在各自的 iframe 里、并行加载，「运行库排第一位」不保证它先执行完。
     boot() 里的 initToolboxServices() 一上来就要用组件核心，原来同步调用 → 实测真实酒馆里每次刷新都抛
     「运行库未加载」，后面的登记按钮、卸载清理都没执行：工具箱按钮不出现，压缩与搜索整个不可用。
     运行库自带的 ready() 挂在它自己身上，没加载时取不到，所以这里听它注册完广播的 kami-runtime-ready，
     再加轮询兜底；20 秒还没有就给人话报错（用户把运行库关了）。 */
  function whenRuntimeReady(fn) {
    var settled = false, poll = null, started = Date.now();
    function hostRuntime() { try { return HOST.KamiRuntimeNext || null; } catch (e) { return null; } }
    function stopWaiting() {
      settled = true;
      if (poll) { clearInterval(poll); poll = null; }
      try { HOST.document.removeEventListener('kami-runtime-ready', onReady); } catch (e) { }
    }
    function onReady() { if (settled || disposed) { return; } stopWaiting(); fn(); }
    if (hostRuntime()) { fn(); return; }
    log('等待「🧩 运行库」加载……');
    try { HOST.document.addEventListener('kami-runtime-ready', onReady); } catch (e) { }
    poll = setInterval(function () {
      if (settled) { return; }
      if (disposed) { stopWaiting(); return; }
      if (hostRuntime()) { onReady(); return; }
      if (Date.now() - started > 20000) {
        stopWaiting();
        console.error('[压缩] 启动失败：等了 20 秒仍没有「🧩 运行库」。请在酒馆助手脚本列表启用它，并让它排在第一位。');
      }
    }, 100);
  }

  whenRuntimeReady(function () {
    try { boot(); } catch (e) { console.error('[压缩] 启动失败', e); }
  });
})();

/* ────────────────────────────────────────────────────────────────────
 * 界面接线（2026-10-30 脚本整理：原「🧪 工具箱 v0.1」并入本脚本）
 * 面板由「🧩 运行库」的 ToolboxPanel 画；逻辑与状态全在上面那一段，经读写桥拿数据、调动作：
 *   · 压缩 / 网络搜索 / 手动搜索 → 上面的 KamiToolbox.bridge()
 *   · 其他功能（标签处理、常驻附加指令、导出）与更新页（版本信息、检查更新、继承旧预设）→ 🌟 预设设置 的 KamiPreset.toolsBridge() / updateBridge()
 *   · 远程更新流程里的三个窗口（要不要更新 / 进度 / 逐条裁决）：登记 HOST.KamiUpdateUi，🔄 远程更新 用这里的窗口
 * 按钮条上的「🧰 工具箱」由这一段登记；pagehide 时注销——按钮登记、面板与窗口、全局 API 全部收回。
 * ──────────────────────────────────────────────────────────────────── */
(function () {
  var VERSION = '2.0';
  var HUB_NAME = '🧰 工具箱';
  var HUB_ORDER = 40;
  var LAYER_ID = 'kami-toolbox';
  var HOST = (function () {
    try { if (window.parent && window.parent !== window && window.parent.document) { return window.parent; } } catch (e) { }
    return window;
  })();
  var disposed = false, rt = null, ownDef = null, timer = null, isOpen = false, tab = 'compress', uiHideHandler = null;
  var pingTimer = null, offBridge = null;
  function log(msg) { try { console.log('[工具箱·界面] ' + msg); } catch (e) { } }

  function bridges() {
    var tb = null, other = null, update = null;
    try { if (HOST.KamiToolbox && typeof HOST.KamiToolbox.bridge === 'function') { tb = HOST.KamiToolbox.bridge(); } } catch (e) { tb = null; }
    try { if (HOST.KamiPreset && typeof HOST.KamiPreset.toolsBridge === 'function') { other = HOST.KamiPreset.toolsBridge(); } } catch (e) { other = null; }
    try { if (HOST.KamiPreset && typeof HOST.KamiPreset.updateBridge === 'function') { update = HOST.KamiPreset.updateBridge(); } } catch (e) { update = null; }
    return { toolbox: tb, other: other, update: update };
  }
  function h() { return rt.React.createElement; }

  function open(which, sub) {
    if (disposed || !rt) { return; }
    if (which === 'world') { openWorld(sub); return; }
    if (worldOpen) closeWorld();
    if (which) { tab = which; }
    else {
      try {
        var curSt = HOST.KamiToolbox && typeof HOST.KamiToolbox.status === 'function' ? HOST.KamiToolbox.status() : null;
        if (curSt && curSt.tab) { tab = curSt.tab; }
      } catch (e) { }
    }
    var b = bridges();
    if (offBridge) { offBridge(); offBridge = null; }
    if (b.toolbox) { offBridge = b.toolbox.subscribe(paintButton); }
    rt.layer().open(LAYER_ID, h()(rt.panels.ToolboxPanel, {
      toolbox: b.toolbox, other: b.other, update: b.update, tab: tab,
      onMigrate: function () {
        var migration = HOST.KamiMigrate;
        if (!migration || typeof migration.open !== 'function') return '请先启用「📦 数据迁移」脚本。';
        if (!migration.detect().needed) return '当前聊天未检测到需要迁移的旧版数据。';
        return migration.open() ? '' : '迁移窗口尚未就绪，请稍后再试。';
      },
      ...(sub ? { imageSubTab: sub } : {}),
      onTabChange: function (t) {
        tab = t;
        try { if (HOST.KamiToolbox && typeof HOST.KamiToolbox.setTab === 'function') { HOST.KamiToolbox.setTab(t); } } catch (e) { }
      },
      onClose: close, onManualSearch: manualSearch
    }));
    isOpen = true;
  }
  function close() {
    isOpen = false;
    if (offBridge) { offBridge(); offBridge = null; }
    try { if (rt) { rt.layer().close(LAYER_ID); } } catch (e) { }
  }
  function toggle() { if (isOpen) { close(); } else { open(); } }

  /* 手动搜索窗口：开在同一层上（不依赖面板开着），关掉 = 中断（如果还在跑） */
  function manualSearch() {
    if (disposed || !rt) { return; }
    var b = bridges();
    var manual = b.toolbox && b.toolbox.manual;
    if (!manual) { toast('warning', '网络搜索还没就绪（🧰 工具箱脚本是否开着？）'); return; }
    var st = manual.status();
    if (!st.enabled || st.mode !== 'service') { toast('warning', '请先开启搜索能力并选择搜索服务'); return; }
    if (st.running && !st.manualRunning) { toast('warning', '请先等待自动搜索完成'); return; }
    rt.layer().open('kami-manual-search', h()(rt.panels.ManualSearchDialog, { manual: manual, onClose: function () { try { rt.layer().close('kami-manual-search'); } catch (e) { } } }));
  }
  function toast(kind, msg) {
    try {
      var box = (HOST && HOST.toastr) || (typeof toastr !== 'undefined' ? toastr : null);
      if (box && typeof box[kind] === 'function') { box[kind](msg, '工具箱'); return; }
    } catch (e) { }
    log(msg);
  }

  /* 70 号远程更新的三个窗口 */
  var updateUi = {
    alive: function () { return !disposed && !!rt; },
    ask: function (remote, local) {
      if (disposed || !rt) { return null; }
      return new Promise(function (resolve) {
        var done = false;
        rt.layer().open('kami-update-ask', h()(rt.panels.UpdateAskDialog, {
          remote: remote, local: local,
          onAnswer: function (yes) { if (done) { return; } done = true; try { rt.layer().close('kami-update-ask'); } catch (e) { } resolve(!!yes); }
        }));
      });
    },
    progress: function (view, handlers) {
      if (!rt) { return; }
      if (!view) { try { rt.layer().close('kami-update-progress'); } catch (e) { } return; }
      rt.layer().open('kami-update-progress', h()(rt.panels.UpdateProgressDialog, {
        view: view,
        onRetry: function () { if (handlers && handlers.retry) { handlers.retry(); } },
        onClose: function () { if (handlers && handlers.close) { handlers.close(); } else { try { rt.layer().close('kami-update-progress'); } catch (e) { } } }
      }));
    },
    review: function (plan, done) {
      if (disposed || !rt) { return false; }
      var settled = false;
      rt.layer().open('kami-merge-review', h()(rt.panels.MergeReviewDialog, {
        plan: plan,
        onDone: function (p) { if (settled) { return; } settled = true; try { rt.layer().close('kami-merge-review'); } catch (e) { } done(p); }
      }));
      return true;
    }
  };

  function buttonLabel() {
    try {
      var b = HOST.KamiToolbox && HOST.KamiToolbox.bridge ? HOST.KamiToolbox.bridge() : null;
      var s = b ? b.compress.get() : null;
      if (s && s.pipeline.running) { return HUB_NAME + '·总结中 ' + s.pipeline.done + '/' + s.pipeline.total; }
      if (s && s.lastError) { return HUB_NAME + '⚠'; }
    } catch (e) { }
    return HUB_NAME;
  }
  function paintButton() { try { if (HOST.__hub && typeof HOST.__hub.paint === 'function') { HOST.__hub.paint(); } } catch (e) { } }

  var WORLD_NAME = '🌍 世界', worldProvider = null, presetProvider = null, worldDef = null, worldApi = null, worldOff = null, worldOpen = false;
  function closeWorld() {
    worldOpen = false;
    if (rt) rt.layer().close('kami-world');
  }
  function openWorld(target) {
    if (disposed || !rt || !worldDef || !worldApi) return;
    if (isOpen) close();
    var current = worldApi;
    rt.layer().open('kami-world', h()(rt.panels.WorldPanel, {
      api: Object.assign({}, current, {
        jump: function (floor) { closeWorld(); current.jump(floor); },
        openImage: function (sub) { closeWorld(); current.openImage(sub); }
      }),
      onClose: closeWorld,
      initialId: target && target.id, initialPage: target && target.page
    }));
    worldOpen = true;
  }
  function syncWorld() {
    if (disposed) return;
    var flags = worldApi && worldApi.flags && worldApi.flags();
    var visible = !!(flags && (flags.archive || flags.world));
    if (visible === !!worldDef) return;
    var defs = HOST.__hubDefs || (HOST.__hubDefs = []);
    if (visible) {
      worldDef = {name:WORLD_NAME, __kamiNext:WORLD_NAME, order:35, ping:Date.now(),
        tip:'世界总览、我的角色、人物图鉴与世界推演',
        alive:function () { return !disposed && worldDef === this; },
        ready:function () { return !!rt && !!rt.panels.WorldPanel; },
        click:function () { if (worldOpen) closeWorld(); else openWorld(); }};
      defs.push(worldDef);
    } else {
      var i = defs.indexOf(worldDef);
      if (i >= 0) defs.splice(i,1);
      worldDef = null;
      if (worldOpen) closeWorld();
    }
    HOST.dispatchEvent(new HOST.Event('kami-hub-def'));
  }
  function bindWorld() {
    if (worldDef) worldDef.ping = Date.now();
    if (worldApi && worldProvider === HOST.KamiToolbox && presetProvider === HOST.KamiPreset) return;
    worldProvider = HOST.KamiToolbox; presetProvider = HOST.KamiPreset;
    var next = worldProvider && worldProvider.bridge && worldProvider.bridge()?.world;
    if (worldApi !== next) {
      if (worldOff) worldOff();
      worldApi = next;
      worldOff = next && next.subscribe(syncWorld);
    }
    syncWorld();
  }
  function registerButton() {
    try {
      var defs = HOST.__hubDefs || (HOST.__hubDefs = []);
      for (var i = defs.length - 1; i >= 0; i -= 1) { if (defs[i] && (defs[i].__kamiNext === HUB_NAME || defs[i].__kamiNext === WORLD_NAME)) { defs.splice(i, 1); } }
      ownDef = {
        name: HUB_NAME,
        __kamiNext: HUB_NAME,
        order: HUB_ORDER,
        tip: '工具箱：压缩、网络搜索、二次处理、生图、其他功能、更新（点击展开面板）',
        ping: Date.now(),
        alive: function () { return !disposed; },
        label: buttonLabel,
        ready: function () { return !!rt; },
        absent: '工具箱还没就绪（🧩 运行库 是否开着？）',
        click: function () { toggle(); }
      };
      defs.push(ownDef);
      try { var ev = HOST.document.createEvent('Event'); ev.initEvent('kami-hub-def', false, false); HOST.dispatchEvent(ev); } catch (e) { }
    } catch (e) { log('⚠ 登记按钮失败：' + e.message); }
  }

  function boot(r) {
    if (disposed) { return; }
    try { if (HOST.KamiToolboxNext && typeof HOST.KamiToolboxNext.shutdown === 'function') { HOST.KamiToolboxNext.shutdown(); } } catch (e) { }
    rt = r;
    try {
      HOST.KamiToolboxNext = { version: VERSION, alive: function () { return !disposed; }, open: open, openWorld: openWorld, close: close, toggle: toggle, isOpen: function () { return isOpen; }, manualSearch: manualSearch, shutdown: shutdown };
      HOST.KamiUpdateUi = updateUi;
    } catch (e) { }
    registerButton();
    bindWorld();
    pingTimer = setInterval(function () { if (ownDef && !disposed) { ownDef.ping = Date.now(); bindWorld(); } }, 2500);
    log('启动 v' + VERSION);
  }

  var waited = 0;
  function wait() {
    if (disposed) { return; }
    var r = HOST.KamiRuntimeNext;
    if (r && r.panels && r.panels.ToolboxPanel) { boot(r); return; }
    if ((waited += 100) > 15000) { log('⚠ 等不到运行库（🧩 运行库 是否开着？）'); return; }
    timer = setTimeout(wait, 100);
  }

  function shutdown() {
    if (disposed) { return; }
    disposed = true;
    if (timer) { clearTimeout(timer); timer = null; }
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    close();
    if (worldOff) worldOff();
    if (worldOpen) closeWorld();
    try { if (rt) { ['kami-manual-search', 'kami-update-ask', 'kami-update-progress', 'kami-merge-review'].forEach(function (id) { rt.layer().close(id); }); } } catch (e) { }
    try {
      var defs = HOST.__hubDefs || [];
      for (var j = defs.length - 1; j >= 0; j -= 1) { if (defs[j] === ownDef || defs[j] === worldDef) { defs.splice(j, 1); } }
      var ev = HOST.document.createEvent('Event'); ev.initEvent('kami-hub-def', false, false); HOST.dispatchEvent(ev);
    } catch (e) { }
    ownDef = null;
    try { if (HOST.KamiToolboxNext && HOST.KamiToolboxNext.shutdown === shutdown) { delete HOST.KamiToolboxNext; } } catch (e) { }
    try { if (HOST.KamiUpdateUi === updateUi) { delete HOST.KamiUpdateUi; } } catch (e) { }
    try { if (uiHideHandler) { window.removeEventListener('pagehide', uiHideHandler); uiHideHandler = null; } } catch (e) { }
    log('已注销');
  }
  uiHideHandler = function (ev) { if (ev && ev.persisted) { return; } shutdown(); };
  try { window.addEventListener('pagehide', uiHideHandler); } catch (e) { }
  wait();
})();
