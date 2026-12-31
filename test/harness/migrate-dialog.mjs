// 使用构建后的 React 运行库与真实脚本接线，避免只测转换逻辑、弹窗却没有渲染。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { JSDOM } from 'jsdom';
import { expandPanelGestures, flattenScriptTrees } from '../../build/kami-doc.mjs';

const read = file => fs.readFileSync(file, 'utf8');
const artifact = process.argv[2];
const scripts = artifact && flattenScriptTrees(JSON.parse(read(artifact)).extensions.tavern_helper.scripts);
const migrate = scripts ? scripts.find(s => s.enabled && s.name.includes('数据迁移')).content
  : expandPanelGestures(process.cwd(), read('src/scripts/65-数据迁移.js'));
const toolbox = scripts ? scripts.find(s => s.enabled && s.name.includes('🧰 工具箱')).content : read('src/scripts/60-工具箱.js');
const uiStart = toolbox.lastIndexOf('(function () {', toolbox.indexOf("var HUB_NAME = '🧰 工具箱'"));
assert.ok(uiStart > 0);
const runtime = scripts ? scripts.find(s => s.enabled && s.name.includes('运行库')).content : read('.cache/frontend/runtime.js');
const dom = new JSDOM('<!doctype html><body><div id="chat"></div></body>', {
  runScripts:'outside-only', pretendToBeVisual:true, url:'http://localhost/'
});
const w = dom.window;
w.matchMedia = () => ({ matches:false, addEventListener(){}, removeEventListener(){} });
w.ResizeObserver = class { observe(){} unobserve(){} disconnect(){} };
w.HTMLElement.prototype.scrollIntoView = () => {};
w.Element.prototype.getAnimations = () => [];
const events = new EventEmitter();
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
let saves = 0, writes = 0;
const makeChat = (chatId, version=2) => ({
  chatId, chat:[{is_user:false,mes:'示例回复'}], eventSource:events, eventTypes:{CHAT_CHANGED:'change'},
  chatMetadata:{variables:{kami:{data:{meta:{schemaVersion:version},narrative:{characters:{test:{name:'示例',tier:'配角'}}}}}}},
  async saveChat(){ saves++; }, async saveMetadata(){}
});
let ctx = makeChat('old');
const layer = () => w.KamiRuntimeNext.layer(w.document);
const button = label => Array.from(layer().shadow.querySelectorAll('button')).find(b=>b.textContent.trim()===label);
const confirm = () => button('确认并开始迁移');
try {
  w.eval(migrate);
  // 脚本先启动，酒馆、运行库和存档稍后就绪。
  w.SillyTavern = { getContext:()=>({...ctx}) };
  w.eval(runtime);
  await wait(420);
  assert.ok(confirm(), '检测旧档后自动渲染确认窗');
  assert.equal(saves,0);
  button('暂不迁移').click();
  w.document.dispatchEvent(new w.Event('kami:solve-changed'));
  await wait(350);
  assert.ok(!confirm(), '暂不迁移后不重复打扰');
  w.eval(toolbox.slice(uiStart));
  w.KamiToolboxNext.open('update');
  await wait(60);
  assert.ok(button('手动数据迁移'),'更新页即使没有远程更新服务也可手动迁移');
  button('手动数据迁移').click();
  await wait(60);
  assert.ok(confirm(),'手动检查可重新打开确认窗');
  confirm().click();
  await wait(60);
  assert.equal(saves,0,'存档服务不可用时不清空旧档');
  assert.ok(button('重试迁移'));
  w.KamiSolve = {
    async disposeLease(){}, async reconnect(){ return this; }, status:()=>({ready:true}),
    async submit(ops) {
      writes++;
      assert.equal(ops.$set.meta.schemaVersion,3);
      assert.equal(ops.$set.narrative.characters.test.tier,'次要配角');
      ctx.chatMetadata.variables.kami = {data:ops.$set};
    }
  };
  button('重试迁移').click();
  await wait(80);
  assert.equal(writes,1);
  assert.ok(button('完成'));
  button('完成').click();
  button('手动数据迁移').click();
  await wait(60);
  assert.ok(!confirm());
  assert.match(layer().shadow.textContent,/未检测到需要迁移/);
  assert.equal(writes,1);
  ctx=makeChat('old-2');
  events.emit('change');
  await wait(720);
  assert.ok(!confirm(),'工具箱正在使用时，自动提示不抢占窗口');
  w.KamiToolboxNext.close();
  await wait(700);
  assert.ok(confirm(),'切换到另一旧档时再次提示');
  ctx=makeChat('new',3);
  events.emit('change');
  assert.ok(!confirm());
  w.KamiMigrate.shutdown();
  assert.equal(events.listenerCount('change'),0);
  console.log('迁移弹窗：自动检测、暂不迁移、更新页手动检查、失败重试、确认写入及切换聊天通过');
} finally {
  w.KamiMigrate?.shutdown();
  w.KamiToolboxNext?.shutdown();
  w.KamiRuntimeNext?.dispose();
  w.close();
}
