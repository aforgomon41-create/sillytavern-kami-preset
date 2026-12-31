/** 使用发布包模拟酒馆助手的独立脚本 iframe，检查手机上的实际触摸目标。 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { flattenScriptTrees } from '../../../build/kami-doc.mjs';
const { chromium } = createRequire(process.env.KAMI_TOOLS || '/workspace/tools/package.json')('playwright');
const preset = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const scripts = flattenScriptTrees(preset.extensions.tavern_helper.scripts);
const browser = await chromium.launch({ executablePath: process.env.KAMI_CHROME });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.setDefaultTimeout(6500);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => r.request().isNavigationRequest()
    ? r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="chat"></div><button id="host" onclick="this.textContent=1">操作</button></body>' })
    : r.abort());
  await page.goto('http://localhost/upgrade');
  await page.evaluate(settings => {
    const ctx = {chatId:'old', characterId:1, chat:[{mes:'开场'}], chatCompletionSettings:settings,
      chatMetadata:{variables:{kami:{data:{meta:{schemaVersion:2},narrative:{characters:{c:{name:'示例'}}}}}}}};
    window.SillyTavern = { getContext: () => ctx };
  }, {prompt_order:preset.prompt_order, prompts:preset.prompts, name:'kami-test'});
  async function mount(name) {
    const script = scripts.find(s => s.enabled && s.name.includes(name));
    const handle = await page.evaluateHandle(() => {
      const el = document.createElement('iframe');
      el.hidden = true;
      return document.body.appendChild(el);
    });
    const frame = await handle.contentFrame();
    await frame.evaluate(() => {
      window.SillyTavern = parent.SillyTavern;
      window.getVariables = () => ({});
      window.replaceVariables = () => {};
    });
    await frame.addScriptTag({ content: script.content });
  }
  const ids = () => page.evaluate(() => KamiRuntimeNext.layer().ids());
  const button = name => page.getByRole('button', { name, exact: true });
  async function dismissMigration() {
    await button('暂不迁移').waitFor();
    assert.deepEqual(await ids(), ['kami-migrate-dialog']);
    for (const name of ['下载备份 (JSON)', '暂不迁移', '确认并开始迁移']) {
      const reachable = await button(name).evaluate(b => {
        const r = b.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
          b.contains(b.getRootNode().elementFromPoint(r.x+r.width/2, r.y+r.height/2));
      });
      assert.ok(reachable, name + ' 在屏内且无遮挡');
    }
    await button('暂不迁移').tap();
    await button('暂不迁移').waitFor({state:'detached'});
  }
  await mount('运行库');
  await mount('引导');
  await mount('数据迁移');
  await button('同意并继续').waitFor();
  assert.deepEqual(await ids(), ['kami-guide']);
  await page.locator('[data-guide-agree] [role=checkbox]').tap();
  await button('同意并继续').tap();
  await page.locator('[data-k="panel"] [data-k-part="close"]').first().tap();
  await dismissMigration();
  await page.locator('#host').tap();
  assert.equal(await page.locator('#host').textContent(), '1');
  // 反向启动，验证原生弹窗和迟到的引导都不会与迁移叠加。
  await page.evaluate(() => {
    KamiGuide.shutdown();
    KamiMigrate.shutdown();
    document.body.appendChild(document.createElement('dialog')).showModal();
  });
  await page.setViewportSize({width:320,height:568});
  await mount('数据迁移');
  await page.waitForTimeout(950);
  assert.deepEqual(await ids(), []);
  await page.evaluate(() => document.querySelector('dialog').close());
  await button('暂不迁移').waitFor();
  await mount('引导');
  await page.waitForTimeout(2100);
  await dismissMigration();
  await button('同意并继续').waitFor();
  assert.deepEqual(await ids(), ['kami-guide']);
  await page.evaluate(() => { KamiGuide.shutdown(); KamiMigrate.shutdown(); });
  assert.deepEqual(await ids(), []);
  assert.deepEqual(errors, []);
  console.log('手机启动测试通过：引导先开、迁移先开、酒馆原生弹窗、窄屏触摸和关闭后操作');
} finally { await browser.close(); }
