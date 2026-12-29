// 与预设的显示面板共用同一个 SkinManager。所有选择仅存于本页。
const rt=window.KamiRuntimeNext
const shell=document.querySelector('#host').attachShadow({mode:'open'})
rt.hub().attach(shell)
shell.append(document.querySelector('#view').content.cloneNode(true))
const $=id=>shell.getElementById(id)
const mgr=new rt.SkinManager({load:()=>null,save:()=>{}},rt,skins,window)
const catalog=mgr.list()
const schemeNames={light:'浅色',dark:'深色',reading:'阅读',auto:'系统'}
function startSkins(){
  const groups=new Map()
  for(const m of catalog){
    const name=m.series?.name||'默认与风格'
    if(!groups.has(name))groups.set(name,[])
    groups.get(name).push(m)
  }
  const picker=$('picker')
  picker.innerHTML='<button class="cycle" id="before" aria-label="上一套皮肤" title="上一套皮肤">'+ic('back',16)+'</button>'+
    '<select id="skin" aria-label="预览皮肤"></select><button class="cycle" id="after" aria-label="下一套皮肤" title="下一套皮肤">'+ic('arrow',16)+'</button>'+
    '<div id="modes" role="group" aria-label="皮肤配色"></div><button id="display" title="打开预设的显示设置" aria-label="显示设置">'+ic('tune',16)+'<span>显示</span></button>'
  for(const [name,items] of groups){
    const group=document.createElement('optgroup')
    group.label=name
    for(const item of items)group.append(new Option(item.name,item.id))
    $('skin').append(group)
  }
  const choose=id=>{
    const m=mgr.entry(id)?.manifest
    if(!m)return
    const scheme=rt.current().scheme
    mgr.applyPreview(id,m.schemes[scheme]?scheme:rt.current().mode)
  }
  $('skin').onchange=e=>choose(e.target.value)
  const cycle=step=>{
    const list=$('skin').options
    choose(list[($('skin').selectedIndex+step+list.length)%list.length].value)
  }
  $('before').onclick=()=>cycle(-1)
  $('after').onclick=()=>cycle(1)
  $('modes').onclick=e=>{
    const button=e.target.closest('[data-scheme]')
    if(button)mgr.setScheme(button.dataset.scheme)
  }
  $('display').onclick=()=>{
    const layer=rt.layer()
    layer.open('archive-settings',rt.React.createElement(rt.panels.DisplayPanel,{
      manager:mgr,onClose:()=>layer.close('archive-settings'),defaultSize:{w:710,h:680}
    }))
  }
  let last=[]
  function sync(){
    const active=rt.current(),stage=$('stage')
    for(const attr of last)if(!(attr in active.attrs))stage.removeAttribute(attr)
    for(const [key,val] of Object.entries(active.attrs))stage.setAttribute(key,val)
    last=Object.keys(active.attrs)
    const m=mgr.current.manifest
    $('skin').value=m.id
    const choices=Object.keys(m.schemes)
    if($('modes').dataset.skin!==m.id){
      $('modes').dataset.skin=m.id
      $('modes').replaceChildren(...choices.map(k=>{
        const b=document.createElement('button')
        b.dataset.scheme=k;b.textContent=schemeNames[k]||k
        return b
      }))
    }
    for(const b of $('modes').children)b.setAttribute('aria-pressed',String(b.dataset.scheme===active.scheme))
    if($('bg').dataset.mode!==active.mode){
      $('bg').dataset.mode=active.mode
      $('bg').innerHTML=harbor(active.mode==='light')
    }
    document.title='世界档案 · '+m.name+' · '+(schemeNames[active.scheme]||active.scheme)
  }
  document.addEventListener('kami:skin-changed',sync)
  const initial=mgr.entry('horizon')?.manifest||catalog[0]
  mgr.applyPreview(initial.id,initial.defaultScheme)
}
