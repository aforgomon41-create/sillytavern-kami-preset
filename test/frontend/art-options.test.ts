import assert from 'node:assert/strict';
import test from 'node:test';
import { ART_CATALOG } from '../../src/frontend/panels/art-catalog';
import { builtInCombos, choices, compatible, groups, randomPicks, pickSnapshot } from '../../src/frontend/panels/art-options';

test('七组选项不重名，按取景隐藏画面外的动作', () => {
  assert.deepEqual(groups.map(g=>ART_CATALOG[g].length), [70,50,80,15,40,15,20]);
  for(const group of groups) {
    const items=ART_CATALOG[group];
    assert.equal(new Set(items.map(p=>p.name)).size,items.length);
    assert.ok(items.every(p=>p.category && p.name && p.tags.trim()));
  }
  for (const name of ['奔跑','向前走','旋身']) {
    for (const frame of ['avatar','bust','full','scene'] as const) {
      assert.equal(choices(frame,'action').some(p=>p.name===name),frame==='full'||frame==='scene');
    }
  }
});

test('内置组合能找到对应选项，头像不夹带全身姿势', () => {
  const full=builtInCombos('full');
  assert.deepEqual(full.map(c=>Object.keys(c.picks).length),[5,5,5,5]);
  assert.ok(full.every(c=>compatible(c.picks)));
  const avatar=builtInCombos('avatar');
  assert.equal(avatar[1]?.picks.pose,undefined);
  assert.equal(avatar[2]?.picks.pose?.name,'回眸');
});

test('随机保留锁定项和手写内容，单项随机不动其他项，收藏不保存人物信息', () => {
  const pose=choices('full','pose').find(p=>p.name==='侧卧')!;
  const run=choices('full','action').find(p=>p.name==='奔跑')!;
  const bg=choices('full','background').find(p=>p.name==='雨夜街道')!;
  const sun=choices('full','lighting').find(p=>p.name==='午后阳光')!;
  assert.ok(!compatible({pose,action:run}));
  assert.ok(!compatible({background:bg,lighting:sun}));
  const initial={pose,background:bg,locks:{pose:true,background:true},detail:'extra',outfit:'chat:dress'};
  for(let i=0;i<32;i++){
    const next=randomPicks('full',initial,undefined,()=>i/32);
    assert.ok(compatible(next));
    assert.equal(next.pose,pose);
    assert.equal(next.background,bg);
    assert.equal(next.detail,'extra');
    const single=randomPicks('full',next,'expression',()=>0);
    assert.notEqual(single.expression?.id,next.expression?.id);
    assert.deepEqual({...single,expression:next.expression},next);
    assert.deepEqual(randomPicks('full',next,'pose'),next);
  }
  assert.deepEqual(pickSnapshot(initial),{pose,background:bg});
});
