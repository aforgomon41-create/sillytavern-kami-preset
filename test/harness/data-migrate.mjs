import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CURRENT_SOLVE_SCHEMA_VERSION,
  TARGET_DEF_ID,
  detectLegacySolveChat,
  extractLegacySolveData,
  runMigrationChain,
  buildMigrationBackupJson,
  executeChatMigration
} from '../../src/scripts/_data-migrate.js';
import { buildKamiSolveDefinition } from '../../src/scripts/_solve-kami.js';

let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); passed++; };

/* ① 检测旧版 v0.94 chatMetadata 存档 */
const sampleLegacyData = {
  meta: { schemaVersion: 2 },
  narrative: {
    characters: {
      hero: {
        name: '林越',
        tier: '玩家角色',
        status: '在场',
        ageGender: '21岁/男',
        appearanceText: '黑短发，常穿风衣',
        personality: '冷静机警',
        speech: '言简意赅',
        present: true,
        location: '旧书店',
        action: '翻阅笔记',
        plan: '追查线索',
        motivation: '寻找妹妹',
        background: '前调查员',
        relationships: '与林月是旧识',
        nsfwModel: '身材修长',
        nsfwTraits: '克制',
        relations: {},
        knowledge: [{ content: '钟表店藏有暗门', source: '亲眼所见', type: '确认' }],
        secrets: ['真实身份是前警官']
      },
      lin: {
        name: '林月',
        tier: '配角',
        status: '已故',
        ageGender: '女 · 24',
        appearanceText: '银长发',
        personality: '温柔坚韧',
        relations: { hero: { relation: '妹妹', attitude: '信赖' } },
        knowledge: [],
        secrets: []
      }
    },
    threads: { t1: { title: '失踪案', status: 'active', progress: 1, maxSteps: 4, links: ['lin'] } },
    offstage: { f1_s0: { items: [{ characters: ['lin'], location: '码头', summary: '离开前留信' }] } },
    boredom: 20,
    worldMemory: { recent: [{ ids: ['lin'], directions: ['重逢'] }] }
  },
  visual: {
    characters: {
      lin: {
        kind: 'oc',
        name: '林月',
        base: 'silver hair, blue eyes',
        wardrobe: 'white dress',
        defaultUc: 'lowres, bad hands',
        traits: {},
        outfits: { o1: 'old' }
      }
    },
    outfits: {
      o_coat: { id: 'o_coat', name: '风衣', parts: { outer: ['trench coat'] }, uc: ['dress'] }
    },
    folders: { characters: ['主角团'], outfits: ['日常'] }
  },
  imagetags: {
    f1_s0: {
      floor: 1,
      swipeId: 0,
      items: [{
        id: 'img1',
        title: '雨巷',
        size: 'portrait',
        anchor: { p: 2, quote: '她转身走入雨幕' },
        scene: '1girl, upper body, rain alley',
        negative: 'blurry',
        characters: [
          { ref: 'lin', name: '林月', framing: 'upper', clothingMode: 'new', clothing: 'wet shirt, bare shoulder', prompt: 'looking back' },
          { ref: 'hero', name: '林越', outfit: 'o_coat', outfitOverride: { add: ['hat'], remove: ['scarf'] }, prompt: 'standing' }
        ]
      }]
    }
  }
};

const legacyCtx = {
  chatId: 'chat-legacy-1',
  chat: [{ mes: 'hi' }, { mes: '她转身走入雨幕' }],
  chatMetadata: {
    kami: {
      geneses: [{ definition: { id: 'kami-state-v1' }, state: { data: structuredClone(sampleLegacyData) } }]
    },
    variables: {
      kami: { data: structuredClone(sampleLegacyData) }
    }
  }
};

const det = detectLegacySolveChat(legacyCtx);
ok(det.needed === true, '检测到旧版 kami-state-v1 需要迁移');
ok(!detectLegacySolveChat({chatMetadata:{kami:{definitionId:'kami-state-v3',data:{meta:{schemaVersion:4}}}}}).needed,
  '不能把新版存档误当成旧档迁移');
eq(det.fromVersion, 2, '识别旧 schemaVersion=2');
eq(det.toVersion, CURRENT_SOLVE_SCHEMA_VERSION, '目标版本为 3');
eq(det.summary.characters, 2, '统计叙事角色数');
eq(det.summary.visualChars, 1, '统计视觉角色数');
eq(det.summary.outfits, 1, '统计衣柜数');
eq(det.summary.imageFloors, 1, '统计插图楼层数');
eq(det.summary.threads, 1, '统计暗线数');
eq(det.summary.offstage, 1, '统计场外事件数');

/* ② 运行步骤链 v2 → v3 */
const raw = extractLegacySolveData(legacyCtx);
const chain = runMigrationChain(raw, det.fromVersion, { currentFloor: 2 });
ok(chain.ok, '迁移链执行成功');
const d = chain.data;
eq(d.meta.schemaVersion, 3, '升级后 schemaVersion=3');
const h = d.narrative.characters.hero;
eq(h.gender, '男', '解析 ageGender 性别');
eq(h.age, '21岁', '解析 ageGender 年龄');
eq(h.appearance, '黑短发，常穿风衣', 'appearanceText -> appearance');
eq(h.personality.surface, '冷静机警', '旧字符串性格迁入 personality.surface');
eq(h.personality.speech, '言简意赅', 'speech 迁入 personality.speech');
eq(h.intimacy.anatomy, '身材修长', 'nsfwModel 迁入 intimacy.anatomy');
eq(h.intimacy.kinks, '克制', 'nsfwTraits 迁入 intimacy.kinks');
ok(h.background.includes('【旧版人际关系】与林月是旧识'), '旧自由文字人际关系无损追加到 background');
eq(h.knowledge.k1.content, '钟表店藏有暗门', 'knowledge 数组转为按键字典 k1');
eq(h.secrets.s1, { content: '真实身份是前警官', exposed: false, knownBy: [] }, 'secrets 数组转为按键字典 s1');
eq(h.condition, '', '裸状态「在场」不污染 condition');

const lin = d.narrative.characters.lin;
eq(lin.tier, '次要配角', '旧 tier「配角」映射为「次要配角」');
eq(lin.availability, 'deceased', '已故状态映射为 availability=deceased');
eq(lin.condition, '已故', '保留描述性旧状态到 condition');
eq(lin.relations.hero.role, '妹妹', 'relations.relation -> relations.role');
ok(d.narrative.threads.t1 && d.narrative.offstage.f1_s0 && d.narrative.boredom === 20, '保留 narrative.threads/offstage/boredom/worldMemory');

const vlin = d.visual.characters.lin;
eq(vlin.defaultUc, ['lowres', 'bad hands'], 'defaultUc 字符串转数组');
eq(vlin.traits.extra, ['silver hair', 'blue eyes'], '旧 base 迁入 traits.extra');
eq(vlin.outfitOverride.add, ['white dress'], '旧 wardrobe 迁入 outfitOverride.add');
ok(!('base' in vlin) && !('wardrobe' in vlin) && !('outfits' in vlin), '清理旧 visual base/wardrobe/outfits');

const img = d.imagetags.f1_s0.items[0];
eq(img.background, '', '补齐 background 字段');
eq(img.lighting, '', '补齐 lighting 字段');
eq(img.composition, '', '补齐 composition 字段');
eq(img.characters[0].outfit, '', 'clothingMode=new 转为 outfit=""');
eq(img.characters[0].add, ['wet shirt', 'bare shoulder'], 'clothingMode=new 的 clothing 转为 add[]');
ok(!('clothingMode' in img.characters[0]) && !('clothing' in img.characters[0]), '移除旧 clothingMode/clothing');
eq(img.characters[1].outfit, 'o_coat', '保留衣柜引用 outfit');
eq(img.characters[1].add, ['hat'], '保留 outfitOverride.add 到 add[]');
eq(img.characters[1].remove, ['scarf'], '保留 outfitOverride.remove 到 remove[]');

/* ③ 备份 JSON 格式化 */
const backup = JSON.parse(buildMigrationBackupJson(raw, det));
eq(backup.format, 'kami-solve-backup', '备份格式正确');
eq(backup.toVersion, 3, '备份目标版本为 3');

/* ④ 异常回滚验证（模拟 reconnect 失败） */
const rollCtx = structuredClone(legacyCtx);
rollCtx.chat[1].extra = { kami: { ref: 'old' } };
const beforeSnap = JSON.stringify(rollCtx);
let rolledBack = false;
await assert.rejects(executeChatMigration({
  getCtx: () => rollCtx,
  disposeBridge: async () => {},
  reconnectBridge: async () => { throw new Error('模拟重连失败'); },
  saveChat: async () => { rolledBack = true; },
  saveMetadata: async () => {}
}), /模拟重连失败/);
ok(rolledBack, '失败后触发回滚保存');
eq(rollCtx, JSON.parse(beforeSnap), '回滚后 chatMetadata 与楼层 extra.kami 深度一致');

const oldChat = structuredClone(rollCtx);
let active = oldChat, unexpectedSaves = 0;
await assert.rejects(executeChatMigration({
  getCtx: () => active,
  disposeBridge: async () => { active = { ...oldChat, chatId:'another', chat:[], chatMetadata:{} }; },
  saveChat: async () => { unexpectedSaves++; },
  reconnectBridge: async () => {}
}), /聊天已切换/);
eq(unexpectedSaves, 0, '切换后不向其他聊天写入');
eq(oldChat, rollCtx, '切换后保留原存档');

/* ⑤ 若本机存在真实 SOLVE Kernel，做端到端 v1 -> v2 迁移与重载持久化验证 */
const kernelPath = 'd:/SillyTavern/面向LLM的酒馆变量框架/dist/kernel.min.js';
if (fs.existsSync(kernelPath)) {
  const kernelCode = fs.readFileSync(kernelPath, 'utf8');
  const modUrl = 'data:text/javascript;base64,' + Buffer.from(kernelCode, 'utf8').toString('base64');
  const { installKernel } = await import(modUrl);
  const { createKamiSolveBridge } = await import('../../src/scripts/_solve-kami.js');

  const makeLegacyV1Def = (z) => ({
    id: 'kami-state-v1',
    version: '1.0.0',
    schema: z.object({
      meta: z.object({ schemaVersion: z.number().default(2) }).passthrough().default({ schemaVersion: 2 }),
      narrative: z.object({
        characters: z.record(z.string(), z.object({
          name: z.string().default(''),
          tier: z.string().default('配角'),
          status: z.string().default('')
        }).passthrough()).default({}),
        threads: z.record(z.string(), z.any()).default({}),
        offstage: z.record(z.string(), z.any()).default({})
      }).passthrough().default({ characters: {}, threads: {}, offstage: {} }),
      visual: z.object({
        characters: z.record(z.string(), z.any()).default({}),
        outfits: z.record(z.string(), z.any()).default({}),
        folders: z.any().default({ characters: [], outfits: [] })
      }).passthrough().default({ characters: {}, outfits: {}, folders: { characters: [], outfits: [] } }),
      imagetags: z.record(z.string(), z.any()).default({})
    }),
    internal: ['meta', 'visual', 'imagetags'],
    initialData: {
      meta: { schemaVersion: 2 },
      narrative: { characters: {}, threads: {}, offstage: {} },
      visual: { characters: {}, outfits: {}, folders: { characters: [], outfits: [] } },
      imagetags: {}
    }
  });

  const makeRealHost = (chatId) => {
    const listeners = new Map();
    let savedFile = null;
    const ctx = {
      chatId, characterId: '0', groupId: null,
      characters: { '0': { avatar: 's.png', name: 'S' } },
      chat: [
        { is_user: false, is_system: false, mes: 'Greeting', swipe_id: 0, swipes: ['Greeting'], swipe_info: [{}], extra: {}, variables: [{}] },
        { is_user: true, is_system: false, mes: 'Hi', extra: {} },
        { is_user: false, is_system: false, mes: '她转身走进雨巷', swipe_id: 0, swipes: ['她转身走进雨巷'], swipe_info: [{}], extra: {}, variables: [{}] }
      ],
      chatMetadata: {},
      eventTypes: {
        CHAT_CHANGED: 'CHAT_CHANGED', MESSAGE_SWIPE_DELETED: 'MESSAGE_SWIPE_DELETED',
        MESSAGE_RECEIVED: 'MESSAGE_RECEIVED', MESSAGE_EDITED: 'MESSAGE_EDITED',
        MESSAGE_SWIPED: 'MESSAGE_SWIPED', MESSAGE_DELETED: 'MESSAGE_DELETED',
        GENERATION_STARTED: 'GENERATION_STARTED', GENERATION_STOPPED: 'GENERATION_STOPPED',
        GENERATION_ENDED: 'GENERATION_ENDED'
      },
      eventSource: {
        on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); },
        makeLast(ev, fn) { this.on(ev, fn); },
        removeListener(ev, fn) { listeners.get(ev)?.delete(fn); },
        emit(ev, ...args) { for (const fn of (listeners.get(ev) || [])) fn(...args); }
      },
      getRequestHeaders() { return { 'Content-Type': 'application/json' }; },
      saveChat: async () => {
        savedFile = [{ chat_metadata: structuredClone(ctx.chatMetadata) }, ...structuredClone(ctx.chat)];
      },
      saveMetadata: async () => {
        if (savedFile && savedFile[0]) { savedFile[0].chat_metadata = structuredClone(ctx.chatMetadata); }
      }
    };
    const host = {
      location: { origin: 'http://localhost:8000', href: 'http://localhost:8000/' },
      SillyTavern: { getContext: () => ctx },
      crypto: globalThis.crypto,
      structuredClone: globalThis.structuredClone,
      fetch: async (url, init) => {
        const u = String(typeof url === 'string' ? url : url.url);
        if (u.includes('/version')) return new Response(JSON.stringify({ pkgVersion: '1.19.0' }), { status: 200 });
        if (u.includes('/api/chats/get')) {
          if (!savedFile) return new Response(JSON.stringify([{ chat_metadata: ctx.chatMetadata }, ...ctx.chat]), { status: 200 });
          return new Response(JSON.stringify(savedFile), { status: 200 });
        }
        if (u.includes('/api/chats/save')) {
          const body = JSON.parse(init.body);
          savedFile = structuredClone(body.chat);
          if (savedFile[0]?.chat_metadata) ctx.chatMetadata = structuredClone(savedFile[0].chat_metadata);
          for (let i = 1; i < savedFile.length; i++) {
            if (ctx.chat[i - 1]) ctx.chat[i - 1] = structuredClone(savedFile[i]);
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response('{}', { status: 200 });
      }
    };
    return { host, ctx };
  };

  const { host, ctx } = makeRealHost('real-v1-to-v2');
  const k1 = installKernel({ scope: host });
  const l1 = k1.openNamespace('kami', { kind: 'external', scope: 'all-chats', macroPrefix: false, blockTags: false, waitBeforeRequest: false, toastWarnings: false, enableGate: false, enableStatusBar: false, enableLauncher: false, cache: false });
  await l1.sessions.register(makeLegacyV1Def(k1.engine.z), { attach: {} });
  await l1.sessions.settled();
  await l1.controller.submit({
    $set: {
      'narrative.characters.rin': { name: '白石凛', tier: '配角', status: '已故', ageGender: '18岁/女', appearanceText: '黑长直' },
      'visual.characters.rin': { name: '白石凛', base: '1girl, black hair', defaultUc: 'lowres' },
      'imagetags.f1_s0': { floor: 1, swipeId: 0, items: [{ id: 'i1', scene: 'alley', characters: [{ ref: 'rin', clothingMode: 'new', clothing: 'coat', prompt: 'standing' }] }] }
    }
  });
  await l1.dispose();
  delete host.__SOLVE_KERNEL__;

  const k2 = installKernel({ scope: host });
  const def = buildKamiSolveDefinition(k2.engine.z);
  eq(def.id, TARGET_DEF_ID, '新 SOLVE definition id 为 kami-state-v2');
  eq(def.schema.parse(d).meta.schemaVersion, 3, '真实 Zod 解析迁移后数据通过');

  const bridge = createKamiSolveBridge({ host });
  await bridge.connect();
  ok(detectLegacySolveChat(ctx).needed === true, '真实旧档检测需要迁移');
  const migRes = await executeChatMigration({
    getCtx: () => ctx,
    disposeBridge: () => bridge.disposeLease(),
    reconnectBridge: () => bridge.reconnect(),
    saveChat: ctx.saveChat,
    saveMetadata: ctx.saveMetadata
  });
  ok(migRes.ok && bridge.ready(), '真实内核端到端迁移后 bridge 就绪');
  const rin = bridge.getNarrativeCharacters().rin;
  eq([rin.tier, rin.availability, rin.gender, rin.age, rin.appearance], ['次要配角', 'deceased', '女', '18岁', '黑长直'], '真实内核迁出叙事角色正确');
  const vrin = bridge.getVisualCharacters().rin;
  eq([vrin.defaultUc, vrin.traits.extra], [['lowres'], ['1girl', 'black hair']], '真实内核迁出视觉角色正确');
  eq(bridge.getFloorImagetags('f1_s0')[0].characters[0].add, ['coat'], '真实内核迁出插图槽位正确');
  await bridge.dispose();
  delete host.__SOLVE_KERNEL__;

  installKernel({ scope: host });
  const bridgeFresh = createKamiSolveBridge({ host });
  ok(await bridgeFresh.connect() && bridgeFresh.ready(), '重开新租约直接就绪');
  eq(detectLegacySolveChat(ctx).needed, false, '迁移后不再提示需要迁移');
  eq(bridgeFresh.getNarrativeCharacters().rin?.availability, 'deceased', '重载后迁移数据持久保留');
  eq(bridgeFresh.getVisualCharacters().rin?.defaultUc, ['lowres'], '重载后视觉 defaultUc 持久保留');
  await bridgeFresh.dispose();
}

console.log('✓ data-migrate tests passed: ' + passed);
