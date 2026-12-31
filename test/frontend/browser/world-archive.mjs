/* 本地假档案渲染，不连接酒馆或模型。沿用 skin-matrix 的浏览器环境。 */
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {worldSettings} from '../../../src/scripts/_world.js';
const require=createRequire(process.env.KAMI_TOOLS || '/workspace/tools/package.json');
const browser=await require('playwright').chromium.launch({executablePath:process.env.KAMI_CHROME});
try{
  const skins=JSON.parse(readFileSync('.cache/frontend/skins.json','utf8'));
  const skin=skins.find(s=>s.manifest.id==='horizon') || skins[0];
  const page=await browser.newPage({reducedMotion:'reduce'});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(3600);
  await page.route('**/*',r=>r.request().resourceType()==='document'?
    r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8><body style="background:#243347"><div id=chat></div></body>'}):r.abort());
  await page.goto('http://localhost/world-test');
  if(process.env.KAMI_WORLD_PRESET){
    const preset=JSON.parse(readFileSync(process.env.KAMI_WORLD_PRESET,'utf8'));
    const runtime=preset.extensions.tavern_helper.scripts.flatMap(s=>s.scripts||[s]).find(s=>s.enabled&&s.name.includes('运行库'));
    await page.addScriptTag({content:runtime.content});
  }else await page.addScriptTag({path:'.cache/frontend/runtime.js'});
  const imageSource=['_nai-pure','_image-db','_image-service'].map(n=>readFileSync('src/scripts/'+n+'.js','utf8').replace(/^export /gm,'')).join('\n');
  await page.addScriptTag({content:'window.createTestImages=(()=>{'+imageSource+';window.createArtDb=createKamiImageDb;return createKamiImageService})()'});
  // 使用独立浏览器环境的真实 IndexedDB，验证配图与收藏的双向删除隔离。
  const copied=await page.evaluate(async()=>{
    const db=window.createArtDb({dbName:'art-gallery-browser-test'});
    const env={db,context:()=>({chatId:'east'}),solve:{ready:()=>true,getWorldState:()=>({characters:{lin:{appearance:'silver hair'}}}),
      getVisualCharacters:()=>({}),getVisualOutfits:()=>({})}};
    const service=window.createTestImages(env);
    const art=service.archiveArt(),panel=service.bridge().artFor('chat');
    const blob=await new Promise(resolve=>document.createElement('canvas').toBlob(resolve));
    const {image}=await db.saveGeneratedImage({blob,source:'wrapper',chatId:'other'});
    await db.createGallery({name:'人物',imageIds:[image.id]});
    const key=art.key('east','lin','full');
    const one=await panel.favorites.use('east','lin','full',image.id);
    const seen=art.getPreviewState(key).activeImageId===one.image.id;
    await art.deletePreviewReroll(key,one.image.id);
    const original=!!(await db.getImage(image.id)) && !(await db.getImage(one.image.id));
    const two=await art.favorites.use('east','lin','full',image.id);
    await db.removeImageFromAllGalleries(image.id);
    await db.clearCache();
    service.shutdown();
    const reopened=window.createTestImages(env);
    await reopened.bridge().loadPreviewSlot(key);
    const current=reopened.archiveArt().getPreviewState(key);
    const pic=new Image();pic.src=current.activeUrl;await pic.decode();
    const stillThere=!(await db.getImage(image.id)) && current.activeImageId===two.image.id && pic.naturalWidth>0;
    reopened.shutdown();
    return {seen,original,stillThere};
  });
  assert.deepEqual(copied,{seen:true,original:true,stillThere:true});
  console.log('收藏与配图分别删除、重开后显示原图通过');
  await page.evaluate(({skin,settings})=>{
    const rt=window.KamiRuntimeNext;
    const subs=new Set();
    const data=window.archiveData={world:true,archive:true,chatId:'x',scene:'<introduction><scene_state>{"月":4,"日":17,"时":21,"分":40,"地点":"南港旧街","天气":"薄雾"}</scene_state></introduction>',ready:true,error:'',settings,debug:{},characters:[
      {id:'hero',name:'沈舟',role:'旅人',tier:'玩家角色',present:true,availability:'active',location:'南港',motivation:'调查沉船的来历',knowledge:{k1:{source:'船长转述',type:'听闻',content:'渡船停航了'}}},
      {id:'lin',name:'林月',role:'私家侦探',age:'32 岁',gender:'女',
        personality:{H:4,E:3,X:2,A:3,C:5,O:4,attachment:'安全型',surface:'沉稳可靠',values:'重诺守信',defense:'放慢节奏',speech:'日常语调轻快，讲述案件经过时会刻意放慢语速，提问时总给对方留一点思考的时间。'},
        appearance:'银灰色短发刚好遮住耳尖，常穿一件深蓝色风衣。出门时习惯背着旧帆布包，里面放着笔记本、铅笔和一叠随手画的街道地图。',
        background:'早年在城南的报馆工作，负责记录沿岸商船的往来。后来她离开报馆，在一间书店楼上开了自己的侦探事务所。临街的窗下摆着一张宽大的旧木桌。',motivation:'调查失踪的船只',tier:'核心',present:true,availability:'active',location:'候船厅',secrets:{s1:{content:'保密测试词',exposed:false,knownBy:[]}},relations:{hero:{role:'朋友',attitude:'信任',bond:'',intimacy:''}}}
    ],events:[{id:'f',title:'桥梁检修',visibility:'known',status:'active',actor:'商会',stage:'封桥',trigger:'恢复通行',progress:1,maxSteps:4,scope:'地区性',links:['lin']},
      {id:'h',title:'隐秘事件标题',visibility:'hidden',status:'active',progress:2,maxSteps:4,scope:'秘密',links:[]}],
      stories:[{floor:3,place:'码头',text:'隐秘场外内容',ids:['lin']}]};
    const world=window.previewWorld={snapshot:()=>structuredClone(data),subscribe:fn=>{subs.add(fn);return ()=>subs.delete(fn);},
      configure:s=>{Object.assign(data.settings,s);subs.forEach(fn=>fn());},
      saveCharacter:async(id,p)=>{Object.assign(data.characters.find(c=>c.id===id),p);subs.forEach(fn=>fn());}};
    // 假图只存浏览器内存，校验人物页和名单用同一个头像，不请求真实生图。
    const pictures=window.worldPictures=new Map(), listeners=new Map();
    let hidden=[],broken=[];
    window.hideFrames=(frames,damaged=[])=>{
      hidden=frames;
      broken=damaged;
      listeners.forEach(set=>set.forEach(fn=>fn()));
    };
    window.testChangePhoto=key=>{
      const shot=pictures.get(key);
      shot.activeUrl=shot.activeUrl.replace(encodeURIComponent('半身示意'),'new-photo');
      shot.activeImageId='new-photo';
      listeners.get(key)?.forEach(fn=>fn());
    };
    window.requests=[];
    const db=window.createArtDb({dbName:'art-editor-browser-test'});
    const images=window.testImageService=window.createTestImages({host:window,db,context:()=>({chatId:data.chatId}),solve:{
      ready:()=>true,status:()=>({ready:true}),getAllCharacters:()=>[{id:'lin',narrative:{name:'林月'},visual:{traits:{hairColor:['silver hair']}}}],
      getWorldState:()=>({characters:Object.fromEntries(data.characters.map(c=>[c.id,c]))}),
      getVisualCharacters:()=>({lin:{traits:{hairColor:['silver hair'],extra:['standing']},activeOutfitId:'coat'}}),
      getVisualOutfits:()=>({coat:{name:'蓝外套',parts:{outer:['blue coat','blue collar'],footwear:['black boots']}},
        sweater:{name:'白毛衣',parts:{top:['white sweater','white scarf'],bottom:['black skirt']}}})
    }});
    world.openImage=sub=>{window.foldNavigation=sub;};
    world.art={
      ...images.archiveArt(),
      favorites:{
        albums:async()=>[{id:'one',name:'风景',imageIds:['sky']},{id:'two',name:'头像',imageIds:['sky','face']}],
        read:async()=>new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="blue"/></svg>'],{type:'image/svg+xml'}),
        use:async(...args)=>{window.favoriteApplied=args;}
      },
      key:(chat,id,frame)=>[chat,id,frame].join(':'),
      problem:()=>window.artDisabled?'生图已关闭':'',

      subscribePreview:(key,fn)=>{
        if(!listeners.has(key))listeners.set(key,new Set());
        listeners.get(key).add(fn);return ()=>listeners.get(key).delete(fn);
      },
      getPreviewState:key=>{
        const frame=key.split(':').at(-1);
        const slot=!hidden.includes(frame) && pictures.get(key);
        if(slot && broken.includes(frame))return {...slot,activeUrl:'data:image/png;base64,AA=='};
        return slot||{status:'idle',history:[],activeUrl:''};
      },
      selectPreviewReroll:async (key,id)=>{
        pictures.get(key).activeImageId=id;
        listeners.get(key)?.forEach(f=>f());
      },
      generate:async opts=>{
        window.requests.push(opts);
        const key=world.art.key(opts.chatId,opts.id,opts.frame);
        const history=[...(pictures.get(key)?.history||[]),String(window.requests.length)];
        const [w,h,color]={avatar:[120,120,'#457'],bust:[130,190,'#467568'],full:[130,190,'#8b7965'],scene:[190,130,'#5d708a']}[opts.frame];
        const activeUrl='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="100%" height="100%" fill="'+color+'"/><text fill="white" x="50%" y="50%" text-anchor="middle">'+({bust:'半身示意',full:'立绘示意',scene:'场景示意',avatar:'头像示意'}[opts.frame])+'</text></svg>');
        pictures.set(key,{history,activeImageId:history.at(-1),activeUrl,status:'done'});
        if(opts.frame==='avatar') {
          const old=world.art.key(opts.chatId,opts.id,'expression');
          pictures.set(old,{history:['old-avatar'],activeImageId:'old-avatar',activeUrl,status:'done'});
          listeners.get(old)?.forEach(f=>f());
        }
        listeners.get(key)?.forEach(f=>f());
      }
    };
    window.change=(patch)=>{Object.assign(data,patch);subs.forEach(fn=>fn());};
    window.readAttempts=[];
    world.retryRead=async chatId=>{
      window.readAttempts.push(chatId);
      if(window.failHistoryRead)throw new Error('重读暂时失败');
      window.change({ready:true,canRefreshHistory:false,error:''});
      return true;
    };
    Object.assign(data,{ready:false,canRefreshHistory:true,error:'选中历史尚未对齐，请重放后续楼层'});
    rt.applySkin(skin.manifest,{scheme:Object.keys(skin.manifest.schemes)[0],motion:'off',density:'cozy',fontScale:1,params:{}},{skinCss:skin.css,assetUrls:skin.assetUrls});
    window.KamiToolbox={bridge:()=>({version:()=>0,subscribe:()=>()=>{},world,imageGen:images.bridge()})};
    world.flags=()=>({archive:data.archive,world:data.world});
    world.openWorld=target=>window.KamiToolboxNext.openWorld(target);
    world.openImage=sub=>{window.foldNavigation=sub;window.KamiToolboxNext.open('image',sub);};
    window.worldBtn=()=>window.__hubDefs.find(x=>x.name==='🌍 世界');
  },{skin,settings:worldSettings()});
  const script=process.env.KAMI_WORLD_PRESET?JSON.parse(readFileSync(process.env.KAMI_WORLD_PRESET,'utf8')).extensions.tavern_helper.scripts.flatMap(x=>x.scripts||[x]).find(x=>x.enabled&&x.name.includes('工具箱')).content:readFileSync('src/scripts/60-工具箱.js','utf8');
  const start=script.lastIndexOf('(function () {',script.indexOf("var HUB_NAME = '🧰 工具箱'"));
  assert.ok(start>0);
  await page.addScriptTag({content:script.slice(start)});
  await page.evaluate(()=>window.worldBtn().click());
  const root=page.locator('.kwa-container').first();
  if(process.env.KAMI_WORLD_SKINS)await page.evaluate(all=>{window.worldSkins=all;},skins);
  const checkSkins=async (element,label)=>{
    if(!process.env.KAMI_WORLD_SKINS)return;
    const result=await element.evaluate((r,original)=>{
      const over=[];
      let total=0;
      function apply({manifest,css,assetUrls},scheme){
        window.KamiRuntimeNext.applySkin(manifest,{scheme,motion:'off',density:'cozy',fontScale:1,params:{}},{skinCss:css,assetUrls});
      }
      for(const s of window.worldSkins)for(const scheme of Object.keys(s.manifest.schemes)){
        apply(s,scheme);

        total++;
        const sheet=r.querySelector('.kwa-sheet');
        if(sheet&&(!sheet.clientHeight||sheet.scrollWidth>sheet.clientWidth+2))over.push([s.manifest.id,scheme,'人物页尺寸异常']);
        for(const el of [r,...r.querySelectorAll('.kwa-columns,.kwa-nav,[data-k=nav],[data-k=info-summary],[data-k-part=actions],.kwa-toolbar,.kwa-bio-nav,.kwa-shortlist,.kwa-flow,.kwa-art, .kwa-art-picker,.kwa-controls,.kwa-choice,.kwa-profile,.kwa-motivation')]){
          // 人物行设计为局部横滑。检查它能滑到末项且不撑宽外层，其他容器仍要求没有横向溢出。
          if(el.matches('.kwa-shortlist[data-k-swipe=off]')&&el.scrollWidth>el.clientWidth+2){
            const before=el.scrollLeft;
            el.scrollLeft=el.scrollWidth;
            const box=el.getBoundingClientRect(),last=el.lastElementChild.getBoundingClientRect();
            if(el.scrollLeft<=0||last.right>box.right+2||box.right>r.getBoundingClientRect().right+2)
              over.push([s.manifest.id,scheme,'人物行无法滑到末项']);
            el.scrollLeft=before;
            continue;
          }
          if(el.getClientRects().length&&el.scrollWidth>el.clientWidth+2)over.push([s.manifest.id,scheme,el.className,el.clientWidth,el.scrollWidth]);
        }
      }
      apply(original,Object.keys(original.manifest.schemes)[0]);
      return {total,over};
    },skin);
    console.log(label,result.total,'组皮肤配色',result.over.length,'处异常');
    assert.ok(result.total>=77);
    assert.deepEqual(result.over.slice(0,5),[]);
  };
  const swipe=async (target,dir=1)=>{
    await target.evaluate((el,dir)=>{
      const touch=x=>new Touch({identifier:1,target:el,clientX:x,clientY:175});
      for(const [type,dx] of [['touchstart',0],['touchmove',100],['touchend',100]]){
        const t=touch(190-dir*dx);
        el.dispatchEvent(new TouchEvent(type,{touches:type==='touchend'?[]:[t],changedTouches:[t],composed:true,cancelable:true,bubbles:true}));
      }
    },dir);
    await page.waitForTimeout(120);
  };
  const nav=async name=>{
    if(name==='推演设置')await root.getByRole('button',{name:/^(推演)?设置$/}).first().click();
    else if(name==='环境事件'||name==='场外故事'){
      await root.getByRole('button',{name:'世界推演',exact:true}).click();
      await root.locator('.kwa-sim-nav').getByText(name).click();
      const story = name==='场外故事';
      await root.locator('[data-world-page="'+(story?'stories':'events')+'"]').waitFor();
      assert.equal(await root.locator('.kwa-history').count(),story?1:0);
      assert.equal(await root.locator('.kwa-events-tools').count(),story?0:1);
    }else await root.locator('.kwa-nav').getByRole('button',{name,exact:true}).click();

    await page.waitForTimeout(120);
  };
  try{
    await root.locator('[data-k=info-summary]').waitFor();
    assert.deepEqual(await page.evaluate(()=>window.readAttempts),['x']);
    await page.evaluate(()=>{
      window.change({ready:false,canRefreshHistory:false,error:''});
    });
    await root.getByText('正在读取世界档案…',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.readAttempts),['x']);
    await page.evaluate(()=>{
      window.failHistoryRead=true;
      window.change({ready:false,canRefreshHistory:true,error:'选中历史尚未对齐，请重放后续楼层'});
    });
    await root.getByText('重读暂时失败',{exact:true}).waitFor();
    await page.evaluate(()=>{window.change({});window.change({});window.failHistoryRead=false;});
    assert.deepEqual(await page.evaluate(()=>window.readAttempts),['x','x']);
    await root.getByRole('button',{name:'重试读取',exact:true}).click();
    await root.locator('[data-k=info-summary]').waitFor();
    assert.deepEqual(await page.evaluate(()=>window.readAttempts),['x','x','x']);
    await page.evaluate(()=>window.change({ready:false,canRefreshHistory:false,error:'当前选中的回复版本与后续楼层不属于同一历史，请从变更处重放'}));
    await root.getByText(/当前选中的回复版本与后续楼层不属于同一历史/).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.readAttempts),['x','x','x']);
    await page.evaluate(()=>window.change({ready:true,error:''}));
    await root.locator('[data-k=info-summary]').waitFor();
    console.log('世界面板自动对齐、忙时等待、失败不循环、手动重试及保留真实分叉提示通过');
    for(const width of [1200,390]){
      await page.setViewportSize({width,height:840});
      await root.waitFor();
      for(const name of ['世界总览','我的角色','人物图鉴','环境事件','场外故事','推演设置']){
        if(name!=='世界总览'||width!==1200)await nav(name);
        await page.waitForTimeout(160);
        assert.doesNotMatch(await root.innerText(),/保密测试词|隐秘事件标题|隐秘场外内容/);
        if(name==='世界总览'){
          const simple=await root.locator('[data-k=info-summary]').innerText();
          assert.match(simple,/南港旧街/);
          assert.match(simple,/薄雾/);
          assert.doesNotMatch(simple,/风力|降水|0°C/);
          await checkSkins(root,width+name);
        }
        const over=await root.evaluate(r=>[r.clientWidth,r.scrollWidth]);
        console.log(width,name,over);
        if(process.env.KAMI_WORLD_SCREEN)await page.screenshot({path:'.cache/world-'+width+'-'+name+'.png'});
        assert.ok(over[1]<=over[0]+2,'横向溢出 '+name+' '+width);
      }
      await nav('世界总览');
      if(width===390){
        const active=async name=>root.locator('.kwa-nav [data-layout=bottom] [data-state=active]').filter({hasText:name}).waitFor();
        await swipe(root.locator('.kwa-shortlist'));
        await active('总览');
        // 从浏览器输入层送入触摸，覆盖真实命中、滚动与面板监听链。
        const cdp=await page.context().newCDPSession(page);
        const box=await root.locator('[data-k=info-summary]').boundingBox();
        assert.ok(box);
        const touch=async(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,
          touchPoints:x===undefined?[]:[{x:box.x+x,y:box.y+box.height/2}]});
        try{
          await touch('touchStart',230);
          for(const x of [212,180,135,80])await touch('touchMove',x);
          await touch('touchEnd');
        }finally{await cdp.detach();}
        await active('我的');
        await swipe(root.locator('.kwa-details'));
        await active('图鉴');
        await swipe(root.locator('.kwa-body'),-1);
        await active('我的');
        await nav('世界总览');
        await root.locator('.kwa-owner').click();
        await active('我的');
        await nav('世界总览');
      }
      await root.locator('.kwa-shortlist button:not(.kwa-owner)').first().click();
      await root.locator('.kwa-cover').waitFor();
      assert.doesNotMatch(await root.innerText(),/保密测试词|隐秘事件标题|隐秘场外内容|码头/);
      if(process.env.KAMI_WORLD_SCREEN)await page.screenshot({path:'.cache/world-'+width+'-详情.png'});
      await checkSkins(root,width+'详情');
      if(width===1200)await root.getByLabel('添加配图',{exact:true}).click();
      else await root.getByText('配图',{exact:true}).click();
      const art=root.locator('.kwa-art');
      await art.waitFor();
      assert.deepEqual(await art.locator('.kwa-art-picker button').allTextContents(),['头像','半身','全身','场景']);
      const requestsBeforeSelection=await page.evaluate(()=>window.requests.length);
      await art.getByText('从收藏夹选图',{exact:true}).click();
      await page.getByLabel('收藏图 1',{exact:true}).waitFor();
      assert.equal(await page.locator('.kwa-favorites button').count(),2);
      await page.getByLabel('选择收藏相册',{exact:true}).click();
      await page.getByRole('option').filter({hasText:'风景'}).click();
      assert.equal(await page.locator('.kwa-favorites button').count(),1);
      await page.getByLabel('收藏图 1',{exact:true}).click();
      await page.getByAltText('选中的收藏原图').waitFor();
      await page.getByRole('button',{name:'设为配图',exact:true}).click();
      await art.getByText(/已设为头像/).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.favoriteApplied),['x','lin','avatar','sky']);
      assert.equal(await page.evaluate(()=>window.requests.length),requestsBeforeSelection);
      if(width===1200)assert.equal(await art.getByText(/查看旧表情图/).count(),0);
      assert.equal(await art.locator('textarea').first().inputValue(),'1girl, silver hair, blue collar');
      const pick=async(label,name)=>{
        await art.getByLabel('配图'+label,{exact:true}).click();
        await page.getByRole('option').filter({hasText:new RegExp('(?:^| · )'+name+'$')}).first().click();
      };
      await art.locator('summary').filter({hasText:'补充描述与提示词编辑'}).click();
      await art.locator('summary').filter({hasText:'取景略去'}).click();
      await art.getByText('使用完整档案词').click();
      assert.match(await art.getByLabel('外貌与穿搭',{exact:true}).inputValue(),/black boots/);
      await art.getByText('恢复推荐',{exact:true}).click();
      await pick('服装','聊天 · 白毛衣');
      assert.equal(await art.getByLabel('外貌与穿搭',{exact:true}).inputValue(),'1girl, silver hair, white scarf');
      await pick('表情','浅笑');
      await pick('姿势','回眸');
      await pick('背景','海边落日');
      await art.getByLabel('编辑表情标签',{exact:true}).click();
      await art.getByLabel('表情标签',{exact:true}).fill('smile, closed eyes');
      await art.getByLabel('组合名称').fill('测试微笑'+width);
      await art.getByText('另存为',{exact:true}).click();
      await art.getByText('我的 · 测试微笑'+width,{exact:true}).first().waitFor();
      await art.getByText('管理衣柜',{exact:true}).click();
      await page.getByRole('tab',{name:'衣柜',exact:true,selected:true}).waitFor();
      await page.getByText('‹ 返回人物配图',{exact:true}).click();
      await art.waitFor();
      assert.equal(await art.getByLabel('外貌与穿搭',{exact:true}).inputValue(),'1girl, silver hair, white scarf');
      await art.getByText('前往生图',{exact:true}).click();
      await page.getByRole('tab',{name:'概览',exact:true,selected:true}).waitFor();
      await page.getByText('‹ 返回人物配图',{exact:true}).click();
      await art.waitFor();
      await art.locator('summary').filter({hasText:'补充描述与提示词编辑'}).click();
      await art.locator('summary').filter({hasText:'取景 UC'}).click();
      const negative=art.getByLabel('取景负面词',{exact:true});
      assert.match(await negative.inputValue(),/tiny face/);
      await art.getByText('停用取景 UC',{exact:true}).click();
      assert.ok(await negative.isDisabled());
      await art.getByText('恢复推荐 UC',{exact:true}).click();
      await negative.fill('tiny face, bad framing');
      await checkSkins(root,width+'配图选项');
      if(process.env.KAMI_WORLD_SCREEN)await art.screenshot({path:'.cache/world-'+width+'-选项.png'});
      if(width===1200)assert.equal(await page.evaluate(()=>window.requests.length),0);
      await art.getByRole('button',{name:width===1200?'生成头像':'重画',exact:true}).click();
      await root.locator('.kwa-cover [data-k-part=image]').waitFor();
      const legacy=art.getByText(/查看旧表情图/);
      await legacy.click();
      await art.getByAltText('旧表情图').waitFor();
      await legacy.click();
      const req=await page.evaluate(()=>window.requests.at(-1));
      assert.equal(req.expression,'smile, closed eyes');assert.equal(req.shotUc,'tiny face, bad framing');
      assert.equal(req.outfit,'chat:sweater');assert.match(req.pose,/looking back/);assert.match(req.background,/sunset/);
      if(width===390){
        await art.getByLabel('上一张',{exact:true}).click();
        await art.getByText('1/2',{exact:true}).first().waitFor();
        await art.getByLabel('下一张',{exact:true}).click();
        await art.getByText('2/2',{exact:true}).first().waitFor();
      }
      await checkSkins(root,width+'配图');
      if(process.env.KAMI_WORLD_SCREEN)await page.screenshot({path:'.cache/world-'+width+'-配图.png'});
      await art.getByRole('button',{name:'场景',exact:true}).click();
      await art.locator('summary').filter({hasText:'补充描述与提示词编辑'}).click();
      await art.getByLabel('画面补充',{exact:true}).fill('rainy night');
      await art.getByRole('button',{name:width===1200?'生成场景':'重画',exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>window.requests.at(-1)),{chatId:'x',id:'lin',frame:'scene',look:'1girl, silver hair, standing, blue coat, blue collar, black boots',detail:'rainy night',shotUc:null,outfit:'current',expression:'',pose:'',action:'',gaze:'',background:'',lighting:'',camera:''});
      if(width===1200){
        await page.evaluate(()=>window.artDisabled=true);
        await art.getByRole('button',{name:'半身',exact:true}).click();
        assert.ok(await art.getByRole('button',{name:'生成半身'}).isDisabled());
        await art.getByRole('button',{name:'头像',exact:true}).click();
        await art.locator('img[title="点击放大预览"]').waitFor();
        assert.ok(await art.getByRole('button',{name:'重画'}).isDisabled());
        await page.evaluate(()=>window.artDisabled=false);
      }
      for(const title of ['半身','全身']) {
        await art.getByRole('button',{name:title,exact:true}).click();
        await art.getByRole('button',{name:width===1200?'生成'+title:'重画',exact:true}).click();
      }
      const requestsBeforeViews=await page.evaluate(()=>window.requests.length);
      await root.getByText('近况',{exact:true}).click();
      await root.locator('.kwa-cover [data-kind=bust] img').waitFor();
      await root.locator('[data-k-part=switcher]').getByText('全身立绘').waitFor();
      await checkSkins(root,width+'配图展示');
      if(process.env.KAMI_WORLD_SCREEN)await page.screenshot({path:'.cache/world-'+width+'-立绘.png'});
      if(width===390){
        const head=root.locator('.kwa-cover');
        const shot=async name=>{
          await head.evaluate(el=>el.closest('article').scrollTop=0);
          await page.waitForTimeout(80);
          if(process.env.KAMI_WORLD_SCREEN)await page.screenshot({path:'.cache/world-390-'+name+'.png'});
        };
        await shot('有图');
        await swipe(head.locator('[data-k-part=image]'));
        await head.locator('[data-kind=full]').waitFor();
        await swipe(head,-1);
        await head.locator('[data-kind=bust]').waitFor();
        await head.getByLabel('调整构图').click();
        await page.getByText('右下',{exact:true}).click();
        await page.getByRole('button',{name:'应用构图'}).click();
        assert.equal(await head.locator('[data-k-part=caption]').evaluate(el=>getComputedStyle(el).textAlign),'right');
        await page.evaluate(()=>window.hideFrames([],['bust']));
        await head.locator('[data-kind=full] img').first().waitFor();
        await page.evaluate(()=>window.hideFrames([],['bust','full','avatar']));
        await head.getByLabel('添加配图').waitFor();
        assert.equal(await root.locator('.kwa-sheet img').count(),0);
        await page.evaluate(()=>window.hideFrames(['bust']));
        await head.locator('[data-kind=full] img').first().waitFor();
        await shot('仅立绘');
        await page.evaluate(()=>window.hideFrames(['bust','full']));
        await head.locator('[data-kind=avatar] img').first().waitFor();
        await shot('仅头像');
        await page.evaluate(()=>window.hideFrames(['bust','full','avatar']));
        await head.getByLabel('添加配图').waitFor();
        assert.ok((await head.boundingBox()).height<250);
        await shot('无图');
        await checkSkins(root,'390 无人物图');
        await page.evaluate(()=>window.hideFrames([]));
        await head.locator('[data-kind=bust] img').waitFor();
        for(const [w,scale,scheme] of [[360,1,'dark'],[320,1.25,'dark'],[390,1,'light']]){
          await page.setViewportSize({width:w,height:790});
          await page.evaluate(({skin,scheme,scale})=>window.KamiRuntimeNext.applySkin(skin.manifest,
            {scheme,motion:'off',density:'cozy',fontScale:scale,params:{}},{skinCss:skin.css,assetUrls:skin.assetUrls}),{skin,scheme,scale});
          await page.waitForTimeout(120);
          const result=await head.evaluate(el=>{
            const sheet=el.closest('article'),nav=sheet.querySelector('nav'),box=sheet.querySelector('.kwa-profile');
            sheet.scrollTop=el.offsetHeight-55;
            return {large:el.offsetWidth>=sheet.clientWidth-2&&el.offsetHeight>sheet.clientHeight*.52,
              wide:box.querySelector('.kwa-kv-value').clientWidth>=box.clientWidth-2,
              scroll:sheet.scrollTop>0&&nav.getBoundingClientRect().top>=sheet.getBoundingClientRect().top+50,
              overflow:sheet.scrollWidth>sheet.clientWidth+2};
          });
          if(process.env.KAMI_WORLD_SCREEN)await page.screenshot({path:'.cache/world-'+w+'-长文.png'});
          assert.deepEqual(result,{large:true,wide:true,scroll:true,overflow:false},'手机资料 '+w);
        }
        await page.evaluate(()=>{
          const shot=window.previewWorld.art;
          const key=shot.key('x','lin','bust');
          window.testChangePhoto(key);
        });
        await root.locator('.kwa-cover img[src*="new-photo"]').waitFor();
        await page.setViewportSize({width:320,height:800});
        await checkSkins(root,'320 窄屏配图');
        await page.setViewportSize({width,height:840});
      }
      async function manageFromArt(title,frame) {
        if(title!=='场景图')await root.locator('.kwa-sheet').evaluate(el=>el.scrollTop=0);
        if(title==='全身立绘')await root.locator('[data-k-part=switcher]').getByText(title).click();
        await root.getByLabel('放大'+title,{exact:true}).first().click();
        await page.getByRole('button',{name:'管理'+title,exact:true}).click();
        await root.locator('.kwa-art-picker button[aria-pressed="true"]').filter({hasText:frame}).waitFor();
      }
      await manageFromArt('半身像','半身');
      await root.getByText('近况',{exact:true}).click();
      await manageFromArt('全身立绘','全身');
      await root.getByText('经历',{exact:true}).click();
      await root.getByText('揭示场景图',{exact:true}).waitFor();
      assert.equal(await root.locator('.kwa-illustration--scene').count(),0);
      await root.getByText('揭示场景图',{exact:true}).click();
      await root.locator('.kwa-illustration--scene img').waitFor();
      assert.doesNotMatch(await root.innerText(),/隐秘场外内容|码头/);
      await checkSkins(root,width+'经历封面');
      if(process.env.KAMI_WORLD_SCREEN)await page.screenshot({path:'.cache/world-'+width+'-封面.png'});
      await root.getByText('遮蔽场景图',{exact:true}).click();
      assert.equal(await root.locator('.kwa-illustration--scene').count(),0);
      await root.getByText('揭示场景图',{exact:true}).click();
      await manageFromArt('场景图','场景');
      await root.getByText('经历',{exact:true}).click();
      await root.getByText('揭示场景图',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>window.requests.length),requestsBeforeViews);
      await root.getByText('认知与记忆',{exact:true}).click();
      await root.locator('.kwa-mask button').first().click();
      assert.match(await root.innerText(),/保密测试词/);
      await root.getByText('关系',{exact:true}).click();
      await root.locator('.kwa-mask button').first().click();
      await root.locator('.kwa-rel-head button').first().click();
      assert.equal(await root.locator('[data-k-part=caption] h3').innerText(),'沈舟');
      await nav('世界总览');
      await root.locator('.kwa-shortlist img').first().waitFor();
      await root.locator('.kwa-latest').getByText('揭示').click();
      assert.match(await root.innerText(),/隐秘场外内容/);
      assert.doesNotMatch(await root.innerText(),/隐秘事件标题/);
      await root.locator('.kwa-latest').getByText('遮住').click();
    }
    // 多人经历可跳到另一张人物卡，使用内置立绘验证真实宽高比及图文布局。
    const faces=['claude','qwen','gpt','kimi','glm'].map(n=>'data:image/webp;base64,'+readFileSync('src/skins-next/ai-'+n+'/assets/portrait.hd.webp').toString('base64'));
    await page.evaluate(faces=>{
      const d=window.archiveData;
      const characters=['艾琳','云岚','希尔薇','莉娅','冬青'].map((name,i)=>({
        id:'test'+i,name,role:['航海手记的作者','南港引航员','白塔守望者','巡游乐师','档案馆管理员'][i],
        tier:i===0?'玩家角色':'核心',present:true,availability:'active',personality:{surface:'用一本旧日记，追查三十年前消失的航线。'},
        location:'旧港 · 候船厅',action:'把缺角的海图摊在长椅上，抄下灯塔的闪光间隔。'
      }));
      characters.forEach((c,i)=>{for(const frame of ['full','bust']){
        window.worldPictures.set('x:'+c.id+':'+frame,{history:[frame],activeImageId:frame,status:'done',activeUrl:faces[i]});
      }});
      window.restore={characters:d.characters,stories:d.stories,scene:d.scene};
      window.change({characters,scene:'<introduction><scene_state>'+JSON.stringify({历法:'海历',年:218,月:4,日:17,星期:'周三',节日:'灯船节',时:21,分:40,区域:'南港',地点:'候船厅',季节:'春',环境:'半室外',天气:{天空:'多云',降水:'雨',强度:'小',风力:0,气温:0,能见度:'薄雾',特殊:['虹光']}})+'</scene_state></introduction>',stories:[{floor:5,ids:['test1','test2'],text:'两人约定再见。'}]});
    },faces);
    const realShot=async label=>{
      await page.waitForTimeout(180);
      if(process.env.KAMI_WORLD_SCREEN)await page.screenshot({path:'.cache/world-390-'+label+'.png'});
    };
    await realShot('示例总览');
    await checkSkins(root,'390 完整天气');
    const weather=await root.locator('[data-k=info-summary]').innerText();
    for(const value of ['21:40','候船厅','南港','海历','218','周三','灯船节','春','半室外','多云','小雨','0 级','0°C','薄雾','虹光'])assert.ok(weather.includes(value),value+' '+weather);
    await nav('人物图鉴');
    await realShot('示例图鉴');
    await root.locator('[data-person-id="test1"]').click();
    await realShot('示例详情');
    await swipe(root.locator('.kwa-details'));
    await root.locator('.kwa-bio-nav [data-state=on]').filter({hasText:'性格'}).waitFor();
    await swipe(root.locator('.kwa-details'));
    await root.locator('.kwa-bio-nav [data-state=on]').filter({hasText:'关系'}).waitFor();
    await swipe(root.locator('.kwa-details'),-1);
    await swipe(root.locator('.kwa-details'),-1);
    await swipe(root.locator('.kwa-details'),-1);
    await root.locator('[data-person-id="test1"]').click();
    await nav('人物图鉴');
    await root.locator('[data-person-id="test1"]').click();
    await root.getByText('经历',{exact:true}).click();
    await root.getByLabel('揭示第 5 楼的关联经历').click();
    await root.locator('.kwa-exp button.kwa-chip').filter({hasText:'希尔薇'}).click();
    await root.locator('[data-k-part=caption] h3').filter({hasText:'希尔薇'}).waitFor();
    await nav('世界总览');
    await page.evaluate(()=>window.change({...window.restore,archive:false}));
    await root.locator('.kwa-brief').first().waitFor();
    await root.locator('.kwa-owner').waitFor({state:'detached'});
    assert.equal(await root.locator('.kwa-owner').count(),0);
    await page.evaluate(()=>window.change({world:false,archive:true}));
    await root.locator('.kwa-owner').waitFor();
    await root.locator('.kwa-brief').first().waitFor({state:'detached'});
    assert.equal(await root.locator('.kwa-brief').count(),0);
    await page.evaluate(()=>{
      window.change({world:false,archive:false});
      if(window.worldBtn())throw Error('双关未下架按钮');
      window.change({world:true,archive:true});
      if(!window.worldBtn())throw Error('重新启用未恢复按钮');
      const rt=window.KamiRuntimeNext;
      const config={includeWorldRef:true,worldBook:'图鉴',includePersonaRef:true,includeCardRef:true};
      const api={
        llm:{get:()=>({mode:'tavern',profiles:[],templates:['默认'],template:'默认',prompts:{task:'插图',head:[],tail:[]}})},
        get:()=>({illustration:{promptConfig:config,availableWorldBooks:['图鉴','设定集'],writeMode:'solve',minCount:1,maxCount:2,minChars:0},
          runtime:{status:'就绪'},solve:{ready:true}}),
        previewPrompt:async()=>({adapterId:'none',stats:{totalChars:15,approxTokens:9,historyCount:0,charCount:0,globalCharCount:0,outfitCount:0,
          references:[{title:'指定世界书',chars:500,truncated:true}]},messages:[{role:'user',content:'挂载内容验证'}]}),
        configure:({illustration})=>Object.assign(config,illustration.promptConfig)
      };
      rt.layer().open('main',rt.React.createElement(rt.panels.ToolboxPanel,{toolbox:{version:()=>0,subscribe:()=>()=>{},postproc:api},tab:'postproc',onClose:()=>{}}));
    });
    await page.getByText('④ 上下文参考',{exact:true}).first().click();
    await page.getByText('用户角色卡',{exact:true}).first().waitFor();
    await page.getByText('AI 角色卡',{exact:true}).first().waitFor();
    const source=page.getByLabel('选择世界书来源').first();
    await source.scrollIntoViewIfNeeded();
    if(process.env.KAMI_WORLD_SCREEN) await page.screenshot({path:'.cache/world-390-资料.png'});
    await page.getByRole('button',{name:'预览 Prompt'}).first().click();
    await page.getByText('挂载内容验证',{exact:true}).first().waitFor();
    await page.getByText(/指定世界书 · 500 字（已裁剪）/).first().waitFor();
    console.log('手机二次插图资料挂载与预览通过');
    await page.evaluate(()=>{
      const rt=window.KamiRuntimeNext,chat=document.querySelector('#chat');
      rt.layer().close('main');
      window.change({world:true,archive:true});
      const data=window.archiveData;data.characters.find(c=>c.id==='lin').present=false;
      const api={...window.previewWorld,enabled:()=>true,list:()=>data.events,
        messageInfo:()=>({...data,display:'closed',mode:'mask'})};
      chat.innerHTML='<div class="mes" mesid="0"><div class="mes_text"><p>风从窗外经过。</p></div></div>';
      const feed=rt.chatFrontend({chat:()=>chat,count:()=>1,generating:()=>false,onPick:()=>{},
        getMessage:()=>({mes:'<content>风从窗外经过。</content>',isUser:false}),worldThreads:()=>api});
      feed.start();
    });
    const fold=page.locator('.kwa-fold');
    const toggle=fold.locator('button[aria-expanded]').first();
    await toggle.click();
    const story=fold.locator('article').filter({hasText:'场外故事'});
    await story.waitFor();
    await checkSkins(fold,'390 楼层');
    await page.setViewportSize({width:1200,height:840});
    await checkSkins(fold,'1200 楼层');
    await page.setViewportSize({width:390,height:840});
    assert.doesNotMatch(await fold.innerText(),/码头|隐秘事件标题|隐秘场外内容|林月/);
    if(process.env.KAMI_WORLD_SCREEN)await page.screenshot({path:'.cache/world-390-楼层.png'});
    await story.getByText('揭示').click();
    assert.match(await fold.innerText(),/隐秘场外内容/);
    assert.doesNotMatch(await fold.innerText(),/隐秘事件标题/);
    await toggle.click();
    await toggle.click();
    await story.getByText('揭示').click();
    await story.getByText('林月').click();
    await page.locator('[data-k-part=caption] h3').filter({hasText:'林月'}).first().waitFor();
    await page.locator('.kwa-cover [data-kind=bust]').first().waitFor();
    await page.locator('.kwa-bio-nav').getByText('配图',{exact:true}).first().click();
    await page.locator('.kwa-art').first().waitFor();
    await page.locator('.kwa-art img[title="点击放大预览"]').first().waitFor();
    await page.locator('.kwa-art').getByText('前往生图',{exact:true}).click();
    assert.equal(await page.evaluate(()=>window.foldNavigation),'overview');
    console.log('楼层展开、按条揭示、收起重置、人物跳转和配图共用通过');
    await page.evaluate(async()=>{
      const db=window.createArtDb({dbName:'art-editor-browser-test'});
      const blob=await new Promise(resolve=>document.createElement('canvas').toBlob(resolve));
      const {image}=await db.saveGeneratedImage({blob,source:'wrapper'});
      await db.createGallery({name:'实测相册',imageIds:[image.id]});
      window.previewWorld.art=window.testImageService.archiveArt();
    });
    await page.getByRole('tab',{name:'角色',exact:true}).click();
    await page.locator('[data-k=card] [data-k-part=head]').getByText('林月',{exact:true}).click();
    const editor=page.locator('.kwa-art:visible').first();
    await editor.getByRole('button',{name:'头像',exact:true}).click();
    await editor.getByText('从收藏夹选图',{exact:true}).click();
    await page.getByLabel('收藏图 1',{exact:true}).click();
    await page.getByRole('button',{name:'设为配图',exact:true}).click();
    await editor.locator('img[title="点击放大预览"]').waitFor();
    const nextUrl=await editor.locator('img[title="点击放大预览"]').getAttribute('src');
    await page.evaluate(()=>window.KamiToolboxNext.openWorld({id:'lin'}));
    await page.locator('.kwa-bio-nav').getByText('配图',{exact:true}).first().click();
    const archivePic=page.locator('.kwa-container .kwa-art img[title="点击放大预览"]').first();
    await archivePic.waitFor();
    assert.equal(await archivePic.getAttribute('src'),nextUrl);
    console.log('生图角色从真实相册设置头像后，返回档案显示同一张图通过');
    assert.deepEqual(errors,[]);
  }catch(e){console.error(errors);await page.screenshot({path:'.cache/world-error.png'});throw e;}
}finally{await browser.close();}
