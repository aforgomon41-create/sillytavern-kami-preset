import { readFileSync } from 'node:fs';

const icons = JSON.parse(readFileSync(new URL('../../src/skins-next/icons.json', import.meta.url), 'utf8'));

// 预览和正式包共用同一套默认值。保留试验版参数名，沿用用户按皮肤保存的选择。
export function prepareBuiltin(manifest) {
  manifest.icons = { ...icons, ...manifest.icons };
  manifest.params = [...(manifest.params ?? []), {
    id: 'settings-layout', name: '设置排布', type: 'enum', default: 'grouped',
    options: [{ value: 'grouped', name: '分组' }, { value: 'list', name: '列表' }],
    bind: 'var:--k-skin-settings-layout', group: '布局'
  }];
}
