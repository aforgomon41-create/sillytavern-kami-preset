#!/usr/bin/env node
/**
 * 构建分支标记离线自测（不写文件、不切分支、不联网）
 * 用法：node test/harness/branch-tag.mjs
 *
 * 重点：只有明确确认 main / master 才返回空后缀；detached HEAD、读不到 git、
 * KAMI_BRANCH 为空都不能伪装成 main。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  UNKNOWN_BRANCH_TAG, normalizeBranchTag, resolveBranch, currentBranchTag,
  artifactName, parseArtifactName,
} from '../../build/branch-tag.mjs';

let pass = 0, fail = 0;
function eq(actual, expected, label) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    pass++;
    return;
  }
  fail++;
  console.error('FAIL  ' + label + '：期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual));
}
const ok = (cond, label) => eq(!!cond, true, label);

console.log('--- 分支名规整 ---');
eq(normalizeBranchTag('main'), '', 'main 才返回空后缀');
eq(normalizeBranchTag('master'), '', 'master 兼容为空后缀');
eq(normalizeBranchTag('MAIN'), 'main', '大小写不同的分支不生成正式包');
eq(normalizeBranchTag('实验-main'), 'main', '规整后的同名支线仍带后缀');
eq(normalizeBranchTag('experiment/1.0'), 'experiment-1-0', '实验分支规整为可解析的支线后缀');
eq(normalizeBranchTag('feature/foo'), 'feature-foo', '普通支线名照常保留');
eq(normalizeBranchTag(''), UNKNOWN_BRANCH_TAG, '空值不能当 main');
eq(normalizeBranchTag('   '), UNKNOWN_BRANCH_TAG, '纯空白不能当 main');
eq(normalizeBranchTag(null), UNKNOWN_BRANCH_TAG, 'null 不能当 main');
eq(normalizeBranchTag('HEAD'), UNKNOWN_BRANCH_TAG, 'detached HEAD 不能当 main');
eq(normalizeBranchTag('---'), UNKNOWN_BRANCH_TAG, '无法规整的分支名不能当 main');
ok(normalizeBranchTag('feature/' + 'x'.repeat(80)).length <= 40, '支线后缀不超过 40 字符');

console.log('--- 环境变量显式指定 ---');
const missingRoot = path.join(os.tmpdir(), 'kami-branch-tag-missing-' + process.pid + '-' + Date.now());
eq(fs.existsSync(missingRoot), false, '夹具路径不存在（无需写盘）');
{
  const info = resolveBranch(missingRoot, { KAMI_BRANCH: 'main' });
  eq(info.state, 'unknown', '单靠环境变量 main 不能生成正式包');
  eq(info.tag, UNKNOWN_BRANCH_TAG, '取不到 git 不采用无后缀命名');
  eq(info.source, 'git', '正式分支以 git 为准');
}
{
  const info = resolveBranch(missingRoot, { KAMI_BRANCH: 'master' });
  eq(info.state, 'unknown', 'master 同样需要本地确认');
}
{
  const info = resolveBranch(missingRoot, { KAMI_BRANCH: 'experiment/1.0' });
  eq(info.state, 'branch', '显式支线仍可正常构建');
  eq(info.tag, 'experiment-1-0', '显式支线得到安全后缀');
  eq(currentBranchTag(missingRoot, { KAMI_BRANCH: 'experiment/1.0' }), 'experiment-1-0', 'currentBranchTag 返回支线后缀');
}
for (const [label, env] of [
  ['空字符串覆盖', { KAMI_BRANCH: '' }],
  ['纯空白覆盖', { KAMI_BRANCH: '   ' }],
  ['HEAD 覆盖', { KAMI_BRANCH: 'HEAD' }],
]) {
  const info = resolveBranch(missingRoot, env);
  eq(info.state, 'unknown', label + '：不能确认为 main');
  eq(info.tag, UNKNOWN_BRANCH_TAG, label + '：不得产生正式包后缀');
  eq(currentBranchTag(missingRoot, env), UNKNOWN_BRANCH_TAG, label + '：currentBranchTag 也返回 unknown');
}

console.log('--- 读不到 git 时失败关闭 ---');
{
  const info = resolveBranch(missingRoot, {});
  eq(info.state, 'unknown', '取不到 git 时状态为 unknown');
  eq(info.tag, UNKNOWN_BRANCH_TAG, '取不到 git 时不返回正式包名后缀');
  eq(info.source, 'git', '标记来源为 git 读取失败');
}

console.log('--- 产物名后缀 ---');
eq(artifactName(1, '00', 3, '20261227', ''), 'kami-v1.00-3-20261227.json', '只有确认主分支才拼出无后缀正式名');
eq(artifactName(1, '00', 3, '20261227', 'experiment-1-0'), 'kami-v1.00-3-20261227-experiment-1-0.json', '实验支线名带后缀');
eq(artifactName(1, '00', 3, '20261227', UNKNOWN_BRANCH_TAG), 'kami-v1.00-3-20261227-unknown.json', 'unknown 也只能得到带后缀的非正式名');
eq(parseArtifactName('kami-v1.00-3-20261227-experiment-1-0.json').branch, 'experiment-1-0', '带后缀产物可被解析');
eq(parseArtifactName('kami-v1.00-3-20261227.json').branch, '', '正式名解析为空支线');

console.log('--- 构建接线 ---');
{
  const buildSrc = fs.readFileSync(new URL('../../build/build.mjs', import.meta.url), 'utf8');
  ok(/if \(BRANCH\.state === 'unknown'\) \{[\s\S]{0,260}process\.exit\(1\);/.test(buildSrc),
    '构建脚本遇到无法确认的分支必须中止，不能继续生成正式包名');
  ok(buildSrc.includes('const BRANCH_TAG = BRANCH.tag;'), '构建脚本只在确认分支后使用其标记');
  for (const name of ['branch-tag.mjs', 'update-flow.mjs', 'update-progress.mjs']) {
    ok(buildSrc.includes("test/harness/" + name), '构建已接入 test/harness/' + name);
  }
}

console.log('\n结果：' + pass + ' / ' + (pass + fail) + ' 通过');
process.exit(fail ? 1 : 0);
