import assert from 'node:assert/strict';
import { kamiCacheUsage as read, kamiCacheReader, kamiCacheSummary, watchKamiCache } from '../../src/scripts/_cache-usage.js';
import { kamiResponsePipeline } from '../../src/scripts/_response-pipeline.js';

const openai = { usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 80 } } };
const deepseek = { usage: { prompt_cache_hit_tokens: 20, prompt_cache_miss_tokens: 180 } };
const anthropic = { message: { usage: { input_tokens: 10, cache_creation_input_tokens: 30, cache_read_input_tokens: 60 } } };
const gemini = { usageMetadata: { promptTokenCount: 60, cachedContentTokenCount: 0 } };
const sample = { input: 100, hit: 80 };
assert.deepEqual(read(openai), sample);
assert.deepEqual(read(deepseek), { input: 200, hit: 20 });
assert.deepEqual(read(anthropic), { input: 100, hit: 60 });
assert.deepEqual(read(gemini), { input: 60, hit: 0 });
assert.deepEqual(read({response:{usage:{input_tokens:120,input_tokens_details:{cached_tokens:12}}}}), {input:120,hit:12});
assert.deepEqual(read({prompt_tokens:5}), {input:5,hit:null});
assert.equal(read({output_tokens:3}), null);
for (const hit of [-1, Infinity, '2', 201, null]) assert.equal(read({prompt_tokens:200,cached_tokens:hit}).hit,null);
assert.deepEqual(kamiCacheSummary([read(openai),read(deepseek),null,read({prompt_tokens:800})]),{input:300,hit:100,samples:2});
const wire = 'data: '+JSON.stringify({ choices:[{delta:{content:'{} "中\\"'}}] })+'\r\n\r\ndata: '+JSON.stringify(openai)+'\n\ndata: [DONE]\n\n';
const bytes = new TextEncoder().encode(wire);
for (let cut=0;cut<=bytes.length;cut++) {
  const rows=[], consume=kamiCacheReader(x=>rows.push(x));
  consume(bytes.slice(0,cut)); consume(bytes.slice(cut));
  assert.deepEqual(rows,[sample]);
}
const host = {location:new URL('http://localhost:8000/'),fetch:async()=>new Response(wire,{headers:{'content-type':'text/event-stream'}})};
const original=host.fetch;
const ctx={chatId:'A',characterId:1,chat:[{is_user:true},{swipe_id:1,swipe_info:[{extra:{}},{extra:{}}]}]};
const events={},listen=(k,f)=>{events[k]=f};
const release=watchKamiCache(host,kamiResponsePipeline(host),()=>ctx,listen,()=>{});
const run=async(type='normal')=>{const r=await host.fetch('/api/backends/chat-completions/generate',{body:JSON.stringify({type,messages:[]})});assert.equal(await r.text(),wire)};
await run('quiet'); events.MESSAGE_RECEIVED(1);assert.equal(ctx.chat[1].extra,undefined);
host.__kamiBgRawActive=true;await run();host.__kamiBgRawActive=false;events.MESSAGE_RECEIVED(1);assert.equal(ctx.chat[1].extra,undefined);
await run();ctx.chatId='B';events.MESSAGE_RECEIVED(1);assert.equal(ctx.chat[1].extra,undefined);
await run(); events.GENERATION_STOPPED();events.MESSAGE_RECEIVED(1);assert.equal(ctx.chat[1].extra,undefined);
await run('swipe');events.GENERATION_ENDED();await new Promise(resolve=>setTimeout(resolve,5));events.MESSAGE_RECEIVED(1);
assert.deepEqual(ctx.chat[1].extra.kamiCacheUsage,sample);
assert.deepEqual(ctx.chat[1].swipe_info[1].extra.kamiCacheUsage,sample);
assert.equal(ctx.chat[1].swipe_info[0].extra.kamiCacheUsage,undefined);
release();assert.equal(host.fetch,original);
console.log('缓存命中率：用量格式、有效样本、流分片、后台排除、候选与切聊天检查通过');

// 模拟平板进卡。缓存标记仅在楼层靠近屏幕时挂载，切卡后迟到的回调不能补写旧楼层。
{
  const { JSDOM } = await import('jsdom');
  const { readFileSync } = await import('node:fs');
  const { runInNewContext } = await import('node:vm');
  const source = readFileSync(new URL('../../src/scripts/_cache-meter.js', import.meta.url), 'utf8');
  const mount = runInNewContext(source.replace('export function', 'function')+'\nmountKamiCacheMeter',
    { watchKamiCache, kamiCacheUsage: read, kamiCacheSummary });
  const win = new JSDOM('<div id="chat"></div>', { url: host.location.href }).window;
  const root = win.document.getElementById('chat'), watched = new Set(), frames = new Set();
  let notify;
  win.fetch = original;
  win.IntersectionObserver = class {
    constructor(fn) { notify = fn; }
    observe(el) { watched.add(el); }
    unobserve(el) { watched.delete(el); }
    disconnect() { watched.clear(); }
  };
  win.requestAnimationFrame = f => { frames.add(f); return f; };
  win.cancelAnimationFrame = f => frames.delete(f);
  const flush = () => { for (const f of frames) f(); frames.clear(); };
  const rows = Array.from({length:240}, (_,i)=>({is_user:i%2===0}));
  root.innerHTML = rows.map((_,i)=>'<div class="mes" mesid="'+i+'"><div class="ch_name"></div></div>').join('');
  const stop = mount(win, {}, ()=>({chat:rows}), listen, kamiResponsePipeline(win));
  const show = (...els) => {
    notify(els.map(target=>({target,isIntersecting:true})));
    flush();
  };
  const badges = () => root.querySelectorAll('[data-kami-cache-rate]');
  const last = root.lastElementChild;
  assert.equal(watched.size,240);
  assert.equal(badges().length,0);
  show(last, last.previousElementSibling);
  assert.equal(badges().length,1);
  rows[239].extra = {kamiCacheUsage:sample};
  events.MESSAGE_SWIPED(239); flush();
  assert.equal(badges()[0].textContent,'缓存 80%');
  show(root.children[1],last);
  assert.equal(badges().length,2);
  root.replaceChildren();
  await Promise.resolve();
  assert.equal(watched.size,0);
  last.querySelector('button').remove();
  show(last);
  assert.equal(last.querySelector('button'),null);
  root.append(last);
  await Promise.resolve();
  show(last);
  assert.equal(badges().length,1);
  stop();
  assert.equal(watched.size,0);
  assert.equal(badges().length,0);
  win.close();
  console.log('平板长聊天：按需挂载、切候选、切聊天和卸载检查通过');
}
