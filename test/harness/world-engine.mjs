import assert from 'node:assert/strict';
import fs from 'node:fs';
import {worldRoll, worldSettings, worldPrompt, worldStories, worldCommit} from '../../src/scripts/_world.js';
import {createKamiLlmBridge,createKamiLlmSettingsController} from '../../src/scripts/_llm-settings.js';
const settings=worldSettings();
assert.equal(settings.allowHeroModelWrite,false);
assert.equal(settings.intimacyInject,'auto');
assert.equal(settings.recentActiveWindow,10);
assert.equal(settings.weatherFrequency,1);
assert.equal(worldSettings({weatherFrequency:0}).weatherFrequency,0);
assert.equal(worldSettings({weatherFrequency:3}).weatherFrequency,2);
const chars={
  me:{name:'主角',tier:'玩家角色',present:false},
  gone:{name:'已故',tier:'核心',present:false,availability:'deceased'},
  exited:{name:'退场',tier:'核心',present:false,availability:'exited'},
  incap:{name:'昏迷',tier:'主要配角',present:false,availability:'incapacitated'},
  old:{name:'旧档',tier:'核心'},here:{name:'在场',present:true},
  lin:{name:'林月',tier:'核心',present:false,availability:'active',relations:{su:{role:'同事',attitude:'',bond:'',intimacy:''}}},
  other:{name:'路人',tier:'龙套',present:false,availability:'active'},
  su:{name:'苏雨',tier:'次要配角',present:false,availability:'active'}
};
const n={characters:chars,boredom:100,threads:{}};
let roll=worldRoll(n,settings,true,1.5,()=>0);
assert.deepEqual(roll.ids,['lin','su']);
assert.equal(roll.intensity,'中等');
assert.equal(new Set(roll.directions).size,4);
assert.doesNotMatch(worldPrompt(roll,settings),/主角|已故|退场|昏迷|narrative.boredom":100/);
assert.ok(!worldRoll(n,settings,false,1).ids.length);
assert.ok(!worldRoll(n,{actors:0,frequency:0},true,1).intensity);
assert.equal(worldPrompt(worldRoll(n,{actors:0,frequency:0},true,1),{events:0}),'');
let next=worldCommit(n,roll,-30,'1').$set;
assert.equal(next['narrative.boredom'],70);
let later={...n,worldMemory:next['narrative.worldMemory']};
assert.equal(worldCommit(later,roll,-30,'1'),null);
let nextRoll=worldRoll(later,settings,true,1,()=>0);
assert.deepEqual(nextRoll.ids,['other']);
assert.ok(nextRoll.directions.every(d=>!roll.directions.includes(d)));
assert.equal(worldCommit(n,{...roll,before:5},10,'2').$set['narrative.boredom'],20);
assert.equal(worldCommit(n,{...roll,before:5},-30,'2').$set['narrative.boredom'],0);
assert.equal(worldCommit(n,roll,999,'2').$set['narrative.boredom'],undefined);
const story='<offstage>[lin,su] 南门\n苏雨转述消息，林月仍存疑。</offstage>';
assert.deepEqual(worldStories('<think>'+story+'</think>'+story+'<offstage>未闭合',7),[
  {floor:7,ids:['lin','su'],place:'南门',text:'苏雨转述消息，林月仍存疑。'}
]);
const source=['_narrative-schema','_postproc-pure','_world','_postproc-service','_nai-pure','_image-service'].map(file=>fs.readFileSync(new URL('../../src/scripts/'+file+'.js',import.meta.url),'utf8').replace(/^export /gm,'')).join('\n');
const {make,createKamiImageService,createWorldEngine}=new Function('createKamiLlmBridge','createKamiLlmSettingsController',source+';return {make:createKamiPostProcService,createImageService:createKamiImageService,createWorldEngine};'.replace('createImageService:createKamiImageService','createKamiImageService'))(createKamiLlmBridge,createKamiLlmSettingsController);
// 验证 protectHero 在 allowHeroModelWrite 关闭/开启下的硬锁边界
{
  const engine=createWorldEngine({solve:{ready:()=>true,getWorldState:()=>({})},settings:()=>worldSettings(),context:()=>({chat:[]}),notify(){},configure(){},api:()=>({solveStatus:()=>({ready:true}),list:()=>[]})});
  const baseChars={hero:{name:'沈舟',tier:'玩家角色',present:true,attire:'旧外套'}};
  const incoming=[
    {$set:{'narrative.characters.hero.attire':'湿风衣','narrative.characters.hero.tier':'核心','narrative.characters.hero.name':'假名','narrative.characters.hero.present':false,'narrative.characters.hero._sys':{createdFloor:99}}},
    {$unset:['narrative.characters.hero.mood','narrative.characters.hero.tier','narrative.characters.hero.name','narrative.characters.hero.present','narrative.characters.hero._sys']}
  ];
  assert.deepEqual(engine.protectHero(incoming,baseChars,{allowHeroModelWrite:false}),[],'默认关闭玩家写入时拦截全部玩家字段');
  const allowed=engine.protectHero(incoming,baseChars,{allowHeroModelWrite:true});
  assert.deepEqual(allowed,[
    {$set:{'narrative.characters.hero.attire':'湿风衣'}},
    {$unset:['narrative.characters.hero.mood']}
  ],'开启玩家写入后仅放行非硬锁字段，tier/name/present/_sys 始终锁定');
}
const ctx={chatId:'one',chat:[{mes:'出发',is_user:true}]};
let world=true,archive=true,writes=0,vars={};
let live={...n,boredom:10};
const solve={
  getVisualCharacters:()=>({lin:{traits:{hairColor:['silver hair']}}}),getWorldState:()=>live,ready:()=>true,status:()=>({ready:true}),subscribe:()=>()=>{},
  getNarrativeCharacters:()=>live.characters,getNarrativeThreads:()=>live.threads,
  formatThreadsContext:()=>'<kami_world_threads>',formatNarrativeContext:()=>'<kami_characters>',
  submitOps:async ops=>{
    writes++;
    for(const {$set} of ops)for(const [key,value] of Object.entries($set)){
      const parts=key.split('.').slice(1);let cur=live;
      while(parts.length>1)cur=cur[parts.shift()]??={};
      cur[parts[0]]=value;
    }
  }
};
const images=createKamiImageService({host:{setTimeout,clearTimeout},solve,context:()=>ctx});
const service=make({archiveArt:images.archiveArt(),host:{setTimeout:()=>0,clearTimeout(){}},solve,context:()=>ctx,llmPool:{},
  readVariables:()=>vars,writeVariables:v=>vars=v,presetSync:{worldPace:()=>1.5,isWorldThreadsEnabled:()=>world,isCharArchiveEnabled:()=>archive,getImageCountRange:()=>null}});
const api=service.threadsApi();
assert.equal(api.art.subject(api.snapshot().chatId,'lin').prompt,'silver hair');
assert.equal(api.art.key('one','lin','full'),images.bridge().previewKey('char','lin','chat'));
assert.equal(api.art.subject('two','lin'),null);
assert.equal(api.art.get,undefined,'图鉴不暴露生图连接密钥');
assert.doesNotMatch(JSON.stringify(api.snapshot()),/silver hair/);
images.shutdown();
const d=service.worldDispatch(1,'normal');
assert.match(d,/场外关注/);
assert.equal(service.worldDispatch(1,'normal'),d);
const msg={is_user:false,swipe_id:0,mes:story+'<world_threads>[{"$inc":{"narrative.boredom":10}},{"$inc":{"narrative.boredom":15}},{"$set":{"narrative.threads.rain":{"title":"洪水","visibility":"hidden","scope":"地区性"}}}]</world_threads>'};
ctx.chat.push(msg);
await Promise.all([service.ingestMainWorldThreads(1),service.ingestMainWorldThreads(1)]);
assert.equal(live.boredom,25);
assert.equal(live.threads.rain.title,'洪水');
assert.equal(writes,1);
assert.equal(api.snapshot().stories.length,1);
assert.deepEqual(api.snapshot(false,'events').stories,[]);
assert.equal(api.snapshot(false,'events').events.length,1);
assert.deepEqual(api.snapshot(true,'stories').events,[]);
assert.deepEqual(api.snapshot(false,'settings').characters,[]);
assert.equal(api.snapshot(true,'stories').stories[0].place,'南门');
const savedText=msg.mes;
msg.mes=msg.mes.replace('南门','北门');
assert.equal(api.snapshot(true,'stories').stories[0].place,'北门');
ctx.chat.unshift({is_user:true,mes:'前情'});
assert.equal(api.snapshot(true,'stories').stories[0].floor,2);
ctx.chat.shift();
msg.mes=savedText;
assert.equal(api.snapshot(true,'home').stories[0].floor,1);
// saveCharacter 写入 v0.95 字段并忽略 _sys
await api.saveCharacter('lin',{availability:'busy',mood:'警觉',personality:{H:5,E:2,X:null,A:3,C:4,O:4,attachment:'安全型',surface:'沉稳',values:'诚实',defense:'理性化',speech:'简洁'},intimacy:{attitude:'克制'},knowledge:{k1:{content:'线索',source:'亲眼',type:'确认'}},secrets:{s1:{content:'身世',exposed:false,knownBy:[]}},memories:{m1:{summary:'初次见面',impact:'建立信任',floor:1}},_sys:{createdFloor:999}});
assert.equal(live.characters.lin.availability,'busy');
assert.equal(live.characters.lin.personality.H,5);
assert.equal(live.characters.lin.intimacy.attitude,'克制');
assert.equal(live.characters.lin.knowledge.k1.type,'确认');
assert.equal(live.characters.lin.memories.m1.floor,1);
assert.notEqual(live.characters.lin._sys.createdFloor,999);
api.configure({mode:'hero',debug:true});
assert.equal(api.snapshot().stories.length,0);
assert.deepEqual(api.snapshot().debug,{});
assert.equal(vars['kami-postproc'].world.mode,'hero');
world=false;
assert.equal(service.getThreadsInjection(),'');
assert.equal(service.worldDispatch(2,'normal'),'');
assert.equal(service.getNarrativeInjection(),'<kami_characters>');
archive=false;world=true;
assert.doesNotMatch(service.worldDispatch(3,'swipe'),/场外关注/);
api.configure({frequency:0,events:0});
assert.equal(service.worldDispatch(4,'normal'),'');
assert.equal(service.getThreadsInjection(),'');
assert.equal(api.snapshot().events.length,1);
service.shutdown();
console.log('世界推演：抽取、避重、知情、速度、候选幂等、消息、SOLVE 交互与独立开关通过');

// 对实际发送钩子做隔离回放，验证不污染原始消息、多模态与关闭子项。
const hook=fs.readFileSync(new URL('../../src/scripts/35-提示词发送修改.js',import.meta.url),'utf8');
const fn=hook.slice(hook.indexOf('  var CHAT_HISTORY_END_RE'),hook.indexOf('  function applyResumeContinuation'));
const fake={KamiPostProc:{worldDispatch:()=>'<world_dispatch>\n分发\n</world_dispatch>'}};
const invoke=new Function('HOST','worldGen','worldRun','weatherSwipe','sceneWeatherHint','stCtx','warn',fn+';return injectNarrativeCharacters;');
function send(type,source,active=true,dryRun=false) {
  const user={role:'user',content:source};
  const request={chat:[{role:'system',content:(active?'<world_threads_task>规则</world_threads_task>':'')+
    '\n### 世界推演核对\n- **仅收到世界派发时**：【核对】\n### 角色数据维护\n- **仅启用角色存档时**：【核对】'},
    {role:'assistant',content:'正文'+story+'<char_setting>[]</char_setting><world_threads>[]</world_threads>'},user],dryRun};
  invoke(fake,type,5,false,()=>'',()=>ctx,assert.fail)(request);
  assert.deepEqual(user.content,source);
  assert.equal(request.chat[1].content,'正文'+story);
  assert.doesNotMatch(request.chat[0].content,/角色数据维护/);
  return request.chat;
}
assert.match(send('normal','正文')[2].content,/正文\n\n<world_dispatch>/);
assert.equal(send('normal',[{type:'text',text:'看图'}])[2].content.length,2);
assert.doesNotMatch(JSON.stringify(send('normal','正文',false)),/世界推演核对|分发/);
assert.doesNotMatch(JSON.stringify(send('normal','正文',true,true)),/分发/);
for (const kind of ['quiet','continue','impersonate']) assert.doesNotMatch(JSON.stringify(send(kind,'正文')),/分发/);
console.log('发送钩子：普通、混合内容、停用、试算、续写与后台请求通过');
