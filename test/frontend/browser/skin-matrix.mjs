/**
 * 预设、工具箱和消息的全配色回归。npm run audit:skins
 * 与同目录其他浏览器测试共用 KAMI_TOOLS，KAMI_CHROME 可指定本机 Chrome。
 * 用仓库的预设数据和内存接口，不加载外链字体或访问个人酒馆。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { tabs } from '../../../build/frontend/preview-preset-data.mjs';
import { auditInPage } from './audit-lib.mjs';

const require = createRequire(process.env.KAMI_TOOLS || '/workspace/tools/package.json');
const { chromium } = require('playwright');
const skins = JSON.parse(readFileSync('.cache/frontend/skins.json', 'utf8'));
const fixture = await build({
  entryPoints: ['design/previews/preset-panel/memory-api.ts'], write: false, bundle: true,
  format: 'iife', globalName: 'fixture', jsx: 'automatic', loader: { '.css': 'text', '.png': 'dataurl' }
});
const browser = await chromium.launch({ executablePath: process.env.KAMI_CHROME });
const errors = [];
let cases = 0, checked = 0;

try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => route.request().resourceType() === 'document'
    ? route.fulfill({ body: '<!doctype html><meta charset="utf-8"><div id="chat"></div>', contentType: 'text/html' })
    : route.abort());
  await page.goto('http://localhost/skin-review');
  await page.addScriptTag({ path: '.cache/frontend/runtime.js' });
  await page.addScriptTag({ content: fixture.outputFiles[0].text });
  await page.evaluate(({ skins, tabs }) => {
    const rt = window.KamiRuntimeNext;
    const api = window.fixture.memoryApi(tabs);
    const search = {
      enabled: true, mode: 'service', provider: 'wikipedia', wikiLanguage: 'zh',
      providers: [{ id: 'wikipedia', label: 'Wikipedia', note: '百科资料' }],
      limits: { maxQueries: 3, maxSources: 8, maxFacts: 12, maxTokens: 2000 },
      system: '', message: '', defaultSystem: ''
    };
    const manager = new rt.SkinManager({ load: () => null, save: () => {} }, rt, skins, window);
    let enabled = true;
    const parts = {};
    const prefs = {
      chatFrontend: { get: () => enabled, set: (value) => { enabled = value; return true; } },
      chatParts: { get: () => parts, set: (id, value) => { parts[id] = value; return true; } }
    };
    const toolbox = {
      version: () => 0, subscribe: () => () => {},
      search: { get: () => search, refreshSecrets: async () => {} }
    };
    window.showPanel = (name) => rt.layer().open('main', rt.React.createElement(rt.panels[name], {
      ...(name === 'PresetPanel' ? { api } : name === 'DisplayPanel' ? { manager, prefs } : { toolbox, tab: 'search' }), onClose: () => {}
    }));
    window.applyScheme = ([index, scheme, params]) => {
      const { manifest, css, assetUrls } = skins[index];
      rt.applySkin(manifest, { scheme, motion: 'off', density: 'cozy', fontScale: 1, params }, { skinCss: css, assetUrls });
      return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    };
  }, { skins, tabs });

  async function check(name, width) {
    const chat = name === 'chat';
    await page.setViewportSize({ width, height: 844 });
    const dense = name === 'writing';
    if (dense) {
      await page.getByRole('tab', { name: '写作指导' }).click();
      const choice = page.locator('[data-role="choice"]:has([data-k="info-button"])').first();
      if (await choice.getAttribute('data-state') !== 'selected') {
        await choice.locator('[data-k-part="select"]').click();
      }
    } else if (name === 'messages') {
      await page.getByRole('tab', { name: '消息', exact: true }).click();
    } else if (!chat) {
      await page.evaluate((name) => {
        if (name === 'PresetPanel') { localStorage.removeItem('kami.tab.v1:preset'); }
        window.showPanel(name);
      }, name);
    }
    await page.locator(chat ? '[data-k="msg-view"]' : '[data-k="panel"]').first().waitFor();
    for (const [index, { manifest }] of skins.entries()) {
      for (const scheme of Object.keys(manifest.schemes)) {
        await page.evaluate((pair) => window.applyScheme(pair), [index, scheme]);
        if (chat) {
          const indents = await page.locator('#chat [data-k-content="body"] > [data-k-part="para"]').evaluateAll((ps) =>
            ps.map((p) => {
              const style = getComputedStyle(p);
              return Math.round(100 * parseFloat(style.textIndent) / parseFloat(style.fontSize));
            }));
          assert.deepEqual(indents, [200, 200], manifest.id + ' 正文首行应缩进两字');
          if (manifest.id === 'horizon') {
            const radii = await page.evaluate(() => {
              const out = {};
              const walk = (root) => {
                for (const el of root.querySelectorAll('*')) {
                  if (el.getAttribute && el.getAttribute('data-k') === 'msg-view') { out[el.getAttribute('data-k-kind')] = getComputedStyle(el).borderTopLeftRadius; }
                  if (el.shadowRoot) { walk(el.shadowRoot); }
                }
              };
              walk(document);
              return out;
            });
            assert.deepEqual(radii, { think: '18px', body: '18px', options: '18px' }, manifest.id + ' 消息前端各块共用 18px 圆角');
          }
        } else if (dense) {
          const info = page.locator('[data-role="choice"][data-state="selected"] [data-k="info-button"]').first();
          assert.ok(await info.evaluate((el) => {
            const style = getComputedStyle(el);
            return style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.color !== style.backgroundColor;
          }), manifest.id + ' 选中卡片的说明按钮应有独立底色');
        } else if (name === 'messages' || name === 'ToolboxPanel') {
          const layout = name === 'messages' ? 'message' : 'search';
          assert.equal(await page.locator('[data-k-setting-groups="' + layout + '"] > section').count(), 3, manifest.id);
        }
        if (name === 'messages' && manifest.series?.id === 'ai-chan') {
          const stage = await page.locator('[data-k="panel"]').evaluate((panel) => {
            const scene = panel.querySelector('[data-k-ornament="panel-scene"]');
            const art = panel.querySelector('[data-k-ornament="surface-backdrop"]');
            const portrait = getComputedStyle(art, '::after');
            const body = panel.querySelector(':scope > [data-k-part="body"]');
            const content = body.firstElementChild.getBoundingClientRect();
            const left = art.getBoundingClientRect().right - parseFloat(portrait.width) - parseFloat(portrait.right);
            return {
              scene: scene.clientWidth >= panel.clientWidth - 1 && getComputedStyle(scene).maskImage !== 'none',
              portrait: portrait.opacity === '1' && portrait.backgroundImage !== 'none',
              clear: content.right <= left + 1
            };
          });
          if (width > 1000) {
            assert.deepEqual(stage, { scene: true, portrait: true, clear: true }, manifest.id + ' 电脑背景与操作区');
          } else {
            assert.ok(!stage.scene && !stage.portrait, manifest.id + ' 手机不保留电脑角色栏');
          }
        }
        // 透明面板需同时经得起纯黑、纯白两个极端宿主背景，普通面板仍须自行铺底。
        const glass = !chat && await page.locator('[data-k="panel"]').first().evaluate((p) =>
          getComputedStyle(p).backdropFilter?.includes('blur('));
        // 有透光滑杆时额外检查最大值，防止默认设置合格、拉满后说明字消失。
        const transmission = glass && manifest.params?.find((p) => p.id === 'transmission');
        const result = { checked: 0, failures: [] };
        for (const value of transmission ? [undefined, transmission.max] : [undefined]) {
          if (value !== undefined) {
            await page.evaluate((pair) => window.applyScheme(pair), [index, scheme, { transmission: value }]);
          }
          for (const backdrop of glass ? ['black', 'white'] : ['']) {
            if (backdrop) { await page.evaluate((bg) => { document.body.style.backgroundColor = bg; }, backdrop); }
            const audit = await page.evaluate(auditInPage, chat ? '@mounts' : '[data-k="panel"]');
            result.checked += audit.checked;
            result.failures.push(...audit.failures.map((failure) => ({ ...failure, backdrop, transmission: value })));
          }
        }
        if (glass) { await page.evaluate(() => { document.body.style.backgroundColor = ''; }); }
        const overflow = await page.evaluate((chat) => {
          if (chat) {
            return [...document.querySelectorAll('[data-kami-msg-host], [data-kami-msg-body]')].some((host) =>
              host.shadowRoot?.querySelector('[data-k="msg-view"]')?.scrollWidth > host.getBoundingClientRect().width + 1);
          }
          const panel = document.querySelector('kami-layer').shadowRoot.querySelector('[data-k="panel"]');
          const head = panel.querySelector(':scope > [data-k-part="head"]');
          const title = head.querySelector('[data-k-part="title"]');
          const body = panel.querySelector(':scope > [data-k-part="body"]');
          const bar = body.querySelector('[data-k="tabs"][data-sticky]:not([data-sidebar]) > [data-k-part="list"]');
          if (bar) {
            const p = panel.getBoundingClientRect(), r = bar.getBoundingClientRect();
            if (r.left < p.left + 9 || r.right > p.right - 9) { return true; }
          }
          for (const art of panel.querySelectorAll('[data-role="choice"] > [data-k-ornament="card-corner"]')) {
            const a = art.getBoundingClientRect();
            if (!a.width || !a.height) { continue; }
            for (const node of art.parentElement.querySelectorAll('[data-k-part="title"], [data-k-part="info"]')) {
              const b = node.getBoundingClientRect();
              if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) { return true; }
            }
          }
          return [head, title, body].some((node) => node.scrollWidth > node.clientWidth + 1);
        }, chat);
        cases++;
        checked += result.checked;
        if (!result.checked || result.failures.length || overflow) {
          errors.push({ name, width, skin: manifest.id, scheme, overflow, ...result });
        }
      }
    }
  }

  assert.ok(skins.length);
  await page.evaluate(() => window.applyScheme([0, 'light']));
  for (const width of [1440, 390, 320]) {
    await check('PresetPanel', width);
    await check('writing', width);
    await check('ToolboxPanel', width);
    await page.evaluate(() => window.showPanel('DisplayPanel'));
    // 点说明不能碰到旁边的开关。再次点按和键盘关闭都应有效。
    await check('messages', width);
    const info = page.getByRole('button', { name: '消息前端说明', exact: true });
    const help = page.locator('[data-k-setting-help]');
    assert.equal(await help.count(), 0);
    await info.click();
    await help.waitFor();
    await info.click();
    await help.waitFor({ state: 'hidden' });
    await info.focus();
    await page.keyboard.press('Enter');
    await help.waitFor();
    await page.keyboard.press('Escape');
    await help.waitFor({ state: 'hidden' });
    await page.getByRole('tab', { name: '皮肤', exact: true }).click();
    const filter = page.locator('[aria-label="皮肤系列"]');
    await filter.getByText('风格', { exact: true }).click();
    const choices = page.locator('[data-k="panel"] [data-role="choice"]');
    const styles = skins.filter((s) => s.manifest.series?.id === 'styles');
    assert.ok(styles.length);
    assert.equal(await choices.count(), styles.length);
    for (const { manifest } of styles) {
      const card = choices.filter({ has: page.getByText(manifest.name, { exact: true }) });
      {
        const before = await page.locator('[data-k="panel"]').evaluate((p) => p.closest('[data-k-skin]')?.getAttribute('data-k-skin'));
        const expand = card.getByRole('button', { name: '放大预览「' + manifest.name + '」' });
        await expand.click();
        const preview = page.locator('[data-k-panorama="expanded"]');
        const palette = page.locator('[aria-label="试看配色"]');
        for (const [name, scheme] of [['深色', 'dark'], ['浅色', 'light']]) {
          await palette.getByText(name, { exact: true }).click();
          await page.locator('[data-k-panorama="expanded"][data-k-scheme="' + scheme + '"]').waitFor();
          assert.equal(await preview.evaluate((p) => p.scrollWidth <= p.clientWidth + 1), true);
        }
        await page.getByRole('dialog', { name: manifest.name, exact: true }).getByRole('button', { name: '关闭', exact: true }).click();
        assert.equal(await page.locator('[data-k="panel"]').evaluate((p) => p.closest('[data-k-skin]')?.getAttribute('data-k-skin')), before);
        const fills = await card.evaluate((c) => {
          const sample = c.querySelector('[data-k-preview]');
          return Math.abs(sample.clientWidth - c.clientWidth) <= 1 && Math.abs(sample.clientHeight - c.clientHeight) <= 1;
        });
        assert.ok(fills, '预览铺满卡片');
      }
      await card.getByRole('radio').click();
      assert.equal(await card.getAttribute('data-state'), 'selected');
      const sample = card.locator('[data-k-preview]');
      await sample.locator('[data-k-panorama="tile"]').waitFor();
      assert.ok(await sample.evaluate((host) => !host.style.height && host.clientHeight >= host.scrollHeight - 1));
    }
    await filter.getByText('全部', { exact: true }).click();
    assert.equal(await choices.count(), skins.length);

    // 代表皮肤中按实际点击顺序验证开关、列表回退与宽窄分栏。
    {
      const trial = skins.find(({ manifest }) => manifest.id === 'horizon');
      assert.ok(trial);
      const byTab = (name) => page.getByRole('tab', { name, exact: true }).click();
      const toggle = (name) => page.getByRole('switch', { name, exact: true });
      const groups = page.locator('[data-k-setting-groups="message"] > section');
      await page.getByRole('radio', { name: trial.manifest.name, exact: true }).click();
      await byTab('消息');
      assert.equal(await groups.count(), 3);
      const columns = await groups.evaluateAll((els) => new Set(els.map((el) => el.offsetLeft)).size);
      assert.equal(columns, width > 1000 ? 2 : 1);
      const main = toggle('消息前端'), sub = toggle('消息前端 · 搜索资料');
      await sub.click();
      await main.click();
      assert.equal(await sub.count(), 0);
      await main.click();
      assert.equal(await sub.getAttribute('aria-checked'), 'false');
      await sub.click();
      for (const mode of ['列表', '分组']) {
        await byTab('特效与参数');
        await page.locator('[aria-label="设置排布"]').getByText(mode, { exact: true }).click();
        await byTab('消息');
        assert.equal(await groups.count(), mode === '列表' ? 0 : 3);
      }
      await byTab('皮肤');
    }
  }
  await page.evaluate(() => {
    const rt = window.KamiRuntimeNext;
    rt.layer().close('main');
    const chat = document.querySelector('#chat');
    chat.innerHTML = '<div class="mes" mesid="0"><div class="mes_text"><p>风从窗外经过。</p><p>“听，钟响了。”</p></div></div>';
    const mes = '<content>风从窗外经过。\n\n“听，钟响了。”</content><appendix><options>["去海边看看","等下一班列车"]</options></appendix>';
    const feed = rt.chatFrontend({
      chat: () => chat, getMessage: () => ({ mes, isUser: false, reasoning: '天色将晚。' }),
      count: () => 1, generating: () => false, onPick: () => {}, optionsOpen: () => true
    });
    feed.start();
  });
  for (const width of [1440, 320]) { await check('chat', width); }
  console.log('皮肤检查 %d 组，共 %d 处文字与输入框，%d 组异常', cases, checked, errors.length);
  assert.ok(checked && !errors.length, JSON.stringify(errors.slice(0, 5)));
} finally {
  await browser.close();
}
