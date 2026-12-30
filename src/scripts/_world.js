/* 每次主生成只抽一次。变化随候选提交给 SOLVE，发送提示本身不写存档。 */
function worldNumber(value, fallback, lo, hi) {
  return Number.isFinite(value) ? Math.max(lo, Math.min(hi, value)) : fallback;
}
function worldId(id) {
  return typeof id === 'string' && /^[\w\u4e00-\u9fa5-]{1,80}$/u.test(id) &&
    ['__proto__', 'constructor', 'prototype'].indexOf(id) < 0;
}
export function worldSettings(input) {
  var s = input || {};
  var pool = '误会 嫉妒 重逢 告白 背叛 和解 秘密暴露 意外发现 认知颠覆 错误情报 资源争夺 立场冲突 交易 利益诱惑 意外机遇 偶然相遇 失而复得 突发变故 情感失控 关系突破 信任危机 离别 天气变化 社会事件 秩序变化 外界干扰 旧事反噬 承诺兑现 伏笔回收 行为代价 两难选择 时间限制 机会成本 价值观碰撞'.split(' ');
  var choices = Array.isArray(s.directions) ? Array.from(new Set(s.directions.filter(function (v) {
    return typeof v === 'string' && /^[^<>\r\n{}]{1,20}$/.test(v);
  }))).slice(0, 80) : [];
  return {
    mode: ['hero', 'all'].includes(s.mode) ? s.mode : 'mask',
    display: ['open', 'hidden'].includes(s.display) ? s.display : 'closed',
    events: Math.round(worldNumber(s.events, 2, 0, 2)),
    actors: Math.round(worldNumber(s.actors, 2, 0, 3)),
    length: Math.round(worldNumber(s.length, 100, 30, 150)),
    frequency: worldNumber(s.frequency, 1, 0, 2),
    weatherFrequency: worldNumber(s.weatherFrequency, 1, 0, 2),
    growth: worldNumber(s.growth, 1, 0.1, 3),
    affinity: worldNumber(s.affinity, 0.8, 0, 1),
    avoid: Math.round(worldNumber(s.avoid, 3, 0, 10)),
    cooldown: Math.round(worldNumber(s.cooldown, 2, 0, 10)),
    weights: [12,8,4,2,0.5].map(function (v,i) { return worldNumber((s.weights || [])[i], v, 0, 50); }),
    directions: choices.length >= 4 ? choices : pool,
    intensity: [[90,10,0,0],[65,30,5,0],[35,45,18,2],[15,40,35,10],[5,25,45,25],[0,15,45,40]].map(function (row,i) {
      var vals = (s.intensity || [])[i] || [];
      var next = row.map(function (v,j) { return worldNumber(vals[j], v, 0, 100); });
      return next.some(Boolean) ? next : row;
    }),
    debug: !!s.debug
  };
}

export function worldStories(text, floor) {
  var src = String(text || '').replace(/<(nyaruko_think|think|thinking|summary)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, '');
  var out = [], re = /<offstage>\s*([\s\S]*?)\s*<\/offstage>/gi, m;
  while ((m = re.exec(src))) {
    var head = /^\[([^\]\n]*)\][ \t]*([^\r\n]*)\r?\n/.exec(m[1]);
    var body = m[1].slice(head ? head[0].length : 0).trim();
    if (body) out.push({floor:floor, ids:head ? head[1].split(/[,，、\s]+/).filter(worldId) : [],
      place:head ? head[2].trim() : '', text:body});
  }
  return out;
}

function worldDraw(list, weight, random) {
  var weights = list.map(weight);
  var sum = weights.reduce(function (a,b) { return a+b; },0);
  if (!sum) return null;
  var r = random()*sum;
  for (var i=0; i<list.length; i++) if ((r -= weights[i]) < 0) return list[i];
  return list[list.length-1];
}

export function worldRoll(narr, settings, archive, pace, random) {
  var s = worldSettings(settings), rng = random || Math.random;
  var b = worldNumber(narr.boredom,0,0,100), band = Math.floor(b/20);
  var memory = narr.worldMemory || {}, history = Array.isArray(memory.recent) ? memory.recent : [];
  var odds = Math.min(100, [3,10,25,50,75,100][band]*s.frequency);
  var result = {pace:pace, growth:s.growth, odds:odds, before:b, intensity:'', directions:[], ids:[], score:s.frequency>0};
  if (odds && rng()*100 < odds) {
    result.intensity = worldDraw(['轻微','中等','强烈','剧变'], function (_,i) {return s.intensity[band][i];}, rng);
    var recent = history.slice(0,s.avoid).flatMap(function (h) {return h.directions || [];});
    var pool = s.directions.filter(function (d) {return !recent.includes(d);});
    var count = Math.min(4+Math.floor(rng()*3), s.directions.length);
    while (result.directions.length < count) {
      if (!pool.length) pool = s.directions.filter(function (d) {return !result.directions.includes(d);});
      result.directions.push(pool.splice(Math.floor(rng()*pool.length),1)[0]);
    }
  }
  if (!archive || !s.actors) return result;
  var characters = narr.characters || {};
  var candidates = Object.keys(characters).filter(function (id) {
    var c = characters[id];
    return worldId(id) && c && c.present === false && c.tier !== '玩家角色' &&
      !/^(?:用户角色|主角|玩家)$/.test(c.role) && !/死亡|已故|退场|昏迷|在场中/.test(c.status || '') &&
      !history.slice(0,s.cooldown).some(function (h) {return (h.ids || []).includes(id);});
  });
  function weight(id) {
    var tier = characters[id].tier;
    var i = ['核心','主要配角','次要配角','边缘','龙套'].indexOf(tier);
    var gap = history.findIndex(function (h) {return (h.ids || []).includes(id);});
    return s.weights[i<0 ? 2 : i]*(1+(gap<0 ? history.length : gap)/10);
  }
  function linked(id) {
    var a = result.ids[0], left = characters[a], right = characters[id];
    return !!((left.relations || {})[id] || (right.relations || {})[a] ||
      (left.location && left.location === right.location && !/未知|不明/.test(left.location)) ||
      (s.events && Object.values(narr.threads || {}).some(function (t) {
        return t.status==='active' && Array.isArray(t.links) && t.links.includes(a) && t.links.includes(id);
      })));
  }
  while (result.ids.length<s.actors && candidates.length) {
    var linkedPool = result.ids.length && rng()<s.affinity ? candidates.filter(linked) : [];
    var picked = worldDraw(linkedPool,weight,rng) || worldDraw(candidates,weight,rng);
    if (!picked) break;
    result.ids.push(picked);
    candidates.splice(candidates.indexOf(picked),1);
  }
  return result;
}

export function worldPrompt(roll, s) {
  var lines = [];
  if (s.events) lines.push('环境事件最多同时活跃'+s.events+'条，依据世界自身日程推进。');
  if (roll.score) lines.push('仅评价主叙事，场外不计。于 world_threads 数组单独提交一次 {"$inc":{"narrative.boredom":10}}（用实际基础变化替换10）。停滞15，平静10，实质进展5，新变化0，冲突-30，强烈-60，高潮-100。');
  if (roll.intensity) lines.push('戏剧变化（'+roll.intensity+'）从 '+roll.directions.join('、')+' 任选一项。优先已有因果，自行判断场外后果能否回流，尊重基调与知情边界，不代替玩家决定。');
  if (roll.ids.length) lines.push('场外关注 '+roll.ids.join('、')+'。已自然登场者跳过；其余按动机和实际经过时间自主行动，允许合理互动。仅有变化时每则写 <offstage>[角色ID,角色ID] 地点\n简述</offstage>，合计约'+s.length+'字。参与不等于互通知情。');
  return lines.length ? '<world_dispatch>\n'+lines.join('\n')+'\n</world_dispatch>' : '';
}

/* 仅接受一次白名单基础量，写回绝对值。候选绑定由 SOLVE 管理，不把随机结果留在用户消息中。 */
export function worldCommit(narr, roll, delta, key) {
  var mem = narr.worldMemory || {};
  if (!roll || mem.key === key) return null;
  var next = {};
  var score = roll.score && [15,10,5,0,-30,-60,-100].includes(delta);
  if (score) {
    var change = delta>0 ? Math.max(1, Math.round(delta*roll.pace*roll.growth)) : delta;
    next['narrative.boredom'] = worldNumber(roll.before+change,0,0,100);
  }
  var h = {ids:roll.ids,directions:roll.directions};
  next['narrative.worldMemory'] = {
    key:key, recent:[h].concat(mem.recent || []).slice(0,10),
    last:{pace:roll.pace,odds:roll.odds,intensity:roll.intensity,ids:h.ids,directions:h.directions}
  };
  return {$set:next};
}

export function createWorldEngine(env) {
  var solve = env.solve, pending = null, cached = null;
  function settings() { return env.settings(); }
  function state() {
    return solve && solve.ready() && solve.getWorldState ? solve.getWorldState() : {};
  }
  function flags() {
    var p = env.preset;
    return {archive:!p || !p.isCharArchiveEnabled || p.isCharArchiveEnabled(),
      world:!p || !p.isWorldThreadsEnabled || p.isWorldThreadsEnabled()};
  }
  function dispatch(run, type) {
    var ctx = env.context(), f = flags(), s = settings();
    if (!ctx || !f.world || !solve || !solve.ready()) { pending = null; return ''; }
    var chat = ctx.chat || [], last = chat.length-1;
    while (last>=0 && chat[last].is_system) last--;
    if (last<0 || (!chat[last].is_user && !['swipe','regenerate','normal'].includes(type))) return '';
    var key = JSON.stringify([ctx.chatId,run,last]);
    if (cached && cached.key === key && run) return cached.text;
    var user = last;
    while (user>=0 && (!chat[user].is_user || chat[user].is_system)) user--;
    var pace = env.preset && env.preset.worldPace ? env.preset.worldPace() : 1;
    var roll = worldRoll(state(),s,f.archive,pace);
    if (!s.frequency && !s.actors && !s.events) { pending=null; return ''; }
    var text = worldPrompt(roll,s);
    pending = text ? {chat:ctx.chatId,user:user,message:chat[user] && chat[user].mes,roll:roll,
      floor:chat[last].is_user ? last+1 : last, type:type} : null;
    cached = {key:key,text:text};
    return text;
  }
  function prepare(ctx,idx,fk,blocks) {
    var s = settings(), f = flags(), n = state(), p = pending;
    var roll = f.world && p && p.chat===ctx.chatId && (ctx.chat[p.user] && ctx.chat[p.user].mes)===p.message &&
      (p.floor===idx || (p.user<0 && idx===p.floor+1)) ? p.roll : null;
    var delta, eventBlocks = [];
    if (f.world) blocks.forEach(function (block) {
      var parsed = ppParseThreadOps(block, solve.parseOperations);
      if (!parsed.ok) { if (s.events) eventBlocks.push(block); return; }
      var ops = [];
      parsed.ops.forEach(function (item) {
        if (item.$inc && Object.prototype.hasOwnProperty.call(item.$inc,'narrative.boredom')) {
          if (delta===undefined && s.frequency) delta = item.$inc['narrative.boredom'];
          delete item.$inc['narrative.boredom'];
          if (!Object.keys(item.$inc).length) delete item.$inc;
        }
        if (Object.keys(item).length) ops.push(item);
      });
      if (s.events && ops.length) eventBlocks.push(ops);
    });
    var mark = ctx.chat[idx].extra && ctx.chat[idx].extra.kami || {};
    var key = [mark.messageId || fk,mark.swipeId || fk].join('/');
    var change = roll && (roll.score || roll.ids.length || (f.archive && s.actors)) ? worldCommit(n,roll,delta,key) : null;
    return {blocks:eventBlocks,change:change,cap:s.events,done:function () { if (pending===p) pending=null; }};
  }
  function storiesAt(floor) {
    var ctx = env.context(), m = ctx && ctx.chat && ctx.chat[floor];
    return !m || m.is_user || m.is_system ? [] : worldStories(m.mes,floor);
  }
  function avatar(ctx, ch) {
    if (typeof ctx.getThumbnailUrl!=='function' || !ch.name || ch.tier==='玩家角色') return '';
    var card=ctx.characters && ctx.characters[ctx.characterId];
    if (!card || !card.avatar || card.name!==ch.name || card.avatar==='none') return '';
    return ctx.getThumbnailUrl('avatar',card.avatar);
  }
  function snapshot(includeHistory) {
    var ctx = env.context() || {}, s = settings(), n = state(), f = flags();
    var mem = n.worldMemory || {}, roll = mem.last || {};
    var stories = [];
    if (includeHistory!==false && s.mode!=='hero') (ctx.chat || []).forEach(function (msg,i) {
      if (msg && !msg.is_user && !msg.is_system && /<offstage>/i.test(msg.mes)) stories.push.apply(stories,worldStories(msg.mes,i));
    });
    // 与当前候选一致，只取最近 AI 楼层的场景信息，未开场景时钟时留空。
    var scene = '';
    if (includeHistory !== false && env.preset && env.preset.sceneClockEnabled && env.preset.sceneClockEnabled()) {
      for (var i=(ctx.chat || []).length-1;i>=0;i--) {
        var row=ctx.chat[i];
        if (!row || row.is_user || row.is_system) continue;
        var intro=String(row.mes || '').match(/<introduction>[\s\S]*?<\/introduction>/gi);
        if (intro) scene=intro[intro.length-1];
        break;
      }
    }
    var info = env.api().solveStatus();
    return {scene:scene,chatId:String(ctx.chatId || ''),ready:info.ready,error:info.error || '',
      world:f.world,archive:f.archive,events:env.api().list(),settings:s,stories:stories,
      characters:Object.entries(n.characters || {}).map(function (entry) {
        return Object.assign({},entry[1],{id:entry[0],name:entry[1].name || entry[0],avatar:avatar(ctx,entry[1])});
      }),
      debug:!s.debug || s.mode==='hero' ? {} : {'无聊值':n.boredom || 0,'推进系数':roll.pace,'上轮触发概率':roll.odds==null ? '—' : roll.odds+'%',
        '冲突强度':roll.intensity || '未触发','候选方向':(roll.directions || []).join('、'),'抽取角色':(roll.ids || []).join('、')}};
  }
  async function saveCharacter(id,patch) {
    if (!solve || !solve.ready() || !worldId(id)) throw new Error('请检查当前聊天或角色 ID');
    var chars = state().characters || {}, old = chars[id] || {}, updates = {}, unsets = [];
    var path = 'narrative.characters.'+id;
    var allowed = ['tier','name','status','role','location','action','plan','motivation','relationships','appearanceText','ageGender','personality','speech','background','nsfwModel','nsfwTraits'];
    var data = {};
    Object.keys(patch).forEach(function (k) {
      if (allowed.includes(k) && typeof patch[k]==='string') data[k] = patch[k].trim();
      if (k==='present' && typeof patch[k]==='boolean') data[k] = patch[k];
      if ((k==='knowledge'||k==='secrets') && Array.isArray(patch[k])) data[k] = patch[k];
      if (k==='relations' && patch[k] && typeof patch[k]==='object') {
        if (Object.keys(patch[k]).some(function (other) {return !worldId(other) || other===id || !chars[other];})) throw new Error('关联角色不存在或指向自己');
        Object.keys(old.relations || {}).forEach(function (other) {
          if (worldId(other) && !Object.hasOwn(patch[k],other)) unsets.push(path+'.relations.'+other);
        });
        data[k] = patch[k];
      }
    });
    if (data.tier==='玩家角色') {
      Object.keys(chars).forEach(function (other) {
        if (other!==id && worldId(other) && chars[other].tier==='玩家角色') updates['narrative.characters.'+other+'.tier']='核心';
      });
      data.present = true;
    }
    if (!(Object.hasOwn(data,'name') ? data.name : old.name)) throw new Error('请填写姓名');
    updates[path] = data;
    var ops = [{$set:updates}];
    if (unsets.length) ops.push({$unset:unsets});
    await solve.submitOps(ops,{atomic:true});
    env.notify();
  }
  function messageInfo(floor, latest) {
    var s=settings(), f=flags(), stories=s.mode==='hero'?[]:storiesAt(floor);
    return {
      mode:s.mode,display:s.display,world:f.world,archive:f.archive,stories:stories,
      events:latest && f.world && s.events ? env.api().list().filter(function(t) {
        return t.status==='active' && (s.mode!=='hero' || t.visibility==='known');
      }) : [],
      chatId:(env.context() || {}).chatId,
      characters:latest || stories.length ? Object.entries(state().characters || {}).map(function (pair) {
        return {id:pair[0],name:pair[1].name || pair[0],present:pair[1].present,tier:pair[1].tier};
      }) : []
    };
  }
  function jump(floor) {
    if (!Number.isInteger(floor) || floor<0) return;
    var ctx = env.context() || {}, host = env.host;
    if (host.KamiToolbox && host.KamiToolbox.close) host.KamiToolbox.close();
    if (typeof ctx.scrollToMessage==='function') { ctx.scrollToMessage(floor); return; }
    var el = host.document && host.document.querySelector('#chat .mes[mesid="'+floor+'"]');
    if (el) el.scrollIntoView({block:'center'});
    else if (typeof ctx.executeSlashCommandsWithOptions==='function') ctx.executeSlashCommandsWithOptions('/chat-jump '+floor);
  }
  // 玩家身份固定，模型只能选定尚未建档的首位玩家，不能再降级、覆盖或删除。
  function protectHero(ops, chars) {
    var owner = Object.keys(chars).find(function (id) {return chars[id].tier==='玩家角色';});
    var valid = [];
    ops.forEach(function (op) {
      if (op.$unset) {
        var keep = op.$unset.filter(function (path) {
          var parts=path.split('.');
          return parts[2]!==owner || (parts.length>3 && !['tier','name','present'].includes(parts[3]));
        });
        if (keep.length) valid.push({$unset:keep});
      }
      if (op.$set) {
        var out={};
        Object.entries(op.$set).forEach(function (entry) {
          var path=entry[0], parts=path.split('.'), id=parts[2], val=entry[1];
          if (parts.length===3) {
            val=Object.assign({},val);
            if (val.tier==='玩家角色') {
              if (!owner) owner=id;
              if (id!==owner) delete val.tier;
            }
            if (id===owner) { val.tier='玩家角色'; val.present=true; }
          } else if (parts[3]==='tier') {
            if (val==='玩家角色' && !owner) owner=id;
            if ((id===owner)!==(val==='玩家角色')) return;
          } else if (id===owner && parts[3]==='present' && !val) return;
          out[path]=val;
        });
        if (Object.keys(out).length) valid.push({$set:out});
      }
    });
    return valid;
  }
  return {dispatch:dispatch,prepare:prepare,protectHero:protectHero,flags:flags,clear:function () {pending=null;cached=null;},
    methods:{messageInfo:messageInfo,snapshot:snapshot,storiesAt:storiesAt,saveCharacter:saveCharacter,jump:jump,configure:env.configure}};
}
