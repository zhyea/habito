/**
 * Habito 回归脚本：每条断言对应审查报告里的一个问题（或验收标准）。
 * 修复后应全部 PASS；任何 FAIL 都表示对应问题仍然存在。
 *
 * node scripts/verify-regressions.mjs [项目根目录]
 *
 * 脚本不改仓库、不访问浏览器或网络：在隔离 vm 里加载真实源码（esbuild + Vue SFC 编译器）
 * 与 dist/background.js，用内存磁盘 + 模拟 chrome API + 冻结时钟驱动。
 * 依赖内部实现细节（存储键名、组件结构），重构后需要同步调整。
 */
import { createRequire } from 'node:module'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { isDeepStrictEqual } from 'node:util'

let root = resolve(process.argv[2] || process.cwd())
if (!existsSync(resolve(root, 'src/store/habito.ts'))) root = resolve(root, '..')
const use = createRequire(resolve(root, 'package.json'))
const { build } = use('esbuild')
const { parse, compileScript } = use('@vue/compiler-sfc')
const STATE = 'habito:state:v1'
const D = '2026-12-30'
const NEXT = '2026-12-31'
const worker = readFileSync(resolve(root, 'dist/background.js'), 'utf8')
const bundle = await build({
  absWorkingDir: root, write: false, bundle: true, format: 'cjs', platform: 'node', external: ['vue'],
  stdin: { resolveDir: root, contents: [
    "export * from './src/store/habito'",
    "export * from './src/lib/search'",
    "export * from './src/lib/share'",
    "export * from './src/lib/date'",
    "export * from './src/lib/heat'",
    "export * from './src/lib/import'",
    "export * from './src/composables/useHeatTip'",
    "export { default as Drawer } from './src/components/SettingsDrawer.vue'",
    "export { default as Chips } from './src/components/HabitChips.vue'",
  ].join('\n') },
  plugins: [{name:'vue-setup', setup(b) {
    b.onLoad({filter:/\.vue$/}, ({path}) => {
      const {descriptor} = parse(readFileSync(path,'utf8'), {filename:path})
      return {loader:'ts', contents:compileScript(descriptor, {
        id:'review', inlineTemplate:path.endsWith('HabitChips.vue'),
      }).content}
    })
  }}],
})
const source = bundle.outputFiles[0].text
let total = 0, failed = 0
function check(label, actual, expected) {
  total++
  const clean = v => JSON.parse(JSON.stringify(v))
  const ok = isDeepStrictEqual(clean(actual), clean(expected))
  if (!ok) failed++
  console.log(ok ? 'PASS' : 'FAIL', label, '| 实际', JSON.stringify(actual), '| 期望', JSON.stringify(expected))
}
const settle = () => new Promise(resolve => setImmediate(resolve))
function habit(id) {
  return {id, name:id, goal:3, createdAt:D, color:'#4f7cff',
    reminder:{enabled:true, times:['09:00'], leadMinutes:5}}
}
function fresh() {
  return {
    disk:{[STATE]:{habits:[habit('A'),habit('B')], records:{[D]:{A:1}},
      settings:{locale:'zh-CN', reminder:{enabled:true, windowStart:'08:00',windowEnd:'22:30'}}}},
    time: +new Date(D+'T23:59:45'), readsFail:false, writeFail:'', listeners:[],
    cleared:[], alarmCleared:[], requests:[], warnings:[],
    // 跨上下文 Web Locks 的模拟：同一 env 下的页面与后台共享同一条锁队列
    lockChain: Promise.resolve(),
  }
}
// 每个页面独立加载模块，共享模拟磁盘。存储回调和 Promise 分别走 Chrome 对应的错误分支。
function page(env, background=false) {
  const timers = new Map()
  const events = {}
  const register = name => ({addListener:fn=>{ events[name]=fn }})
  const runtime = {getURL:x=>x, onStartup:register('startup'), onInstalled:register('install')}
  const local = {
    get(key, cb) {
      const error = env.readsFail && key === STATE
      const result = key in env.disk ? {[key]:structuredClone(env.disk[key])} : {}
      if (!cb) return error ? Promise.reject(Error('模拟读取失败')) : Promise.resolve(result)
      queueMicrotask(() => {
        if (error) runtime.lastError={message:'模拟读取失败'}
        cb(error ? undefined : result)
        delete runtime.lastError
      })
    },
    set(items, cb) {
      const error = env.writeFail in items
      if (!error) {
        const changes = {}
        for (const [key,val] of Object.entries(items)) {
          const oldValue = env.disk[key]
          const newValue = structuredClone(val)
          env.disk[key] = newValue
          if (JSON.stringify(oldValue)!==JSON.stringify(newValue)) changes[key]={oldValue,newValue}
        }
        if (Object.keys(changes).length) queueMicrotask(()=>env.listeners.forEach(fn=>fn(structuredClone(changes),'local')))
      }
      if (!cb) return error ? Promise.reject(Error('模拟写入失败')) : Promise.resolve()
      queueMicrotask(() => {
        if (error) runtime.lastError={message:'模拟写入失败'}
        cb()
        delete runtime.lastError
      })
    }
  }
  let timerId = 0
  const context = {
    module:{exports:{}}, require:use, console:{warn:(...a)=>env.warnings.push(a.join(' '))},
    Date:class extends Date {
      constructor(...args){ super(...(args.length ? args : [env.time])) }
      static now(){ return env.time }
    },
    window:{addEventListener(){}, clearTimeout(){}, setTimeout(){}, confirm:()=>true},
    setTimeout(fn){timers.set(++timerId,fn);return timerId}, clearTimeout:id=>timers.delete(id),
    FileReader:class { readAsText(file){this.result=file;this.onload()} },
    navigator:{locks:{request(name, cb){
      const run = env.lockChain.then(cb, cb)
      env.lockChain = run.then(() => undefined, () => undefined)
      return run
    }}},
    URL, btoa, fetch:async url=>{
      env.requests.push(url)
      return {ok:true,blob:async()=>new Blob(['mock'],{type:'image/x-icon'})}
    },
    chrome:{
      storage:{local,onChanged:{addListener:fn=>env.listeners.push(fn)}}, runtime,
      notifications:{onButtonClicked:register('button'),onClicked:register('click'),
        clear:async id=>env.cleared.push(id),create:async()=>{}},
      alarms:{onAlarm:register('alarm'), get:async()=>({}),create(){},clear:async id=>env.alarmCleared.push(id)}
    }
  }
  runInNewContext(background ? worker : source,context)
  const api = context.module.exports
  async function flush(){
    await settle()
    const pending = Array.from(timers.values())
    timers.clear()
    for (const run of pending) run()
    await settle()
  }
  return {api, events, flush, async init(){await api.initHabito();await flush()}}
}

/* #1 多标签页互相覆盖 */
{
  const env=fresh(), a=page(env), b=page(env)
  await a.init()
  await b.init()
  a.api.bump('A',D,1)
  await a.flush()
  check('单页打卡基线',env.disk[STATE].records[D].A,2)
  b.api.state.settings.showClock=false
  await b.flush()
  check('旧标签改时钟不应回滚记录',env.disk[STATE].records[D].A,2)
}
{
  const env=fresh(), a=page(env), b=page(env)
  await a.init()
  await b.init()
  a.api.bump('A',D,1)
  b.api.bump('A',D,1)
  await a.flush()
  await b.flush()
  check('两页同时给同一天同一习惯各加一次，结果累加两次',env.disk[STATE].records[D].A,3)
  a.api.state.settings.showClock=false
  b.api.state.settings.surfaceOpacity=0.5
  await a.flush()
  await b.flush()
  await a.flush()
  await b.flush()
  const saved=env.disk[STATE].settings
  check('两页分别改不同设置字段，两项都保留',[saved.showClock,saved.surfaceOpacity],[false,0.5])
}
{
  const env=fresh(), a=page(env), b=page(env)
  await a.init()
  await b.init()
  a.api.clearAllRecords()
  await a.flush()
  await b.flush()
  b.api.state.settings.showClock=false
  await b.flush()
  check('清空后从旧页修改外观，记录保持为空',env.disk[STATE].records,{})
}

/* #2 读取失败覆盖 / #11 提醒被误关 */
{
  const env=fresh()
  env.readsFail=true
  const a=page(env)
  await a.init()
  check('读取失败不得替换原习惯',env.disk[STATE].habits.map(h=>h.id),['A','B'])
  const bg=page(env,true)
  await bg.flush()
  check('读取失败保留已开启的提醒',env.alarmCleared,[])
}

/* #4 / #5 通知增量、幂等与原子性 */
for (const fail of ['',STATE,'habito:bumps:v1']){
  const env=fresh()
  env.disk['habito:bumps:v1']={date:D,counts:{A:1}}
  env.writeFail=fail
  const a=page(env)
  await a.init()
  env.writeFail=''
  const b=page(env)
  await b.init()
  check('重开后一次通知只加一次，'+(fail ? '模拟写入失败 '+fail : '正常基线'),env.disk[STATE].records[D].A,2)
}
for(const mode of ['跨日','并发','写失败']){
  const env=fresh(), bg=page(env,true)
  const click=(date,id)=>bg.events.button('habito:'+date+':'+id+':09:00',0)
  // 新架构下通知按钮落盘的是主状态（op 与主状态同键），写失败注入 STATE 键
  if (mode==='写失败') env.writeFail=STATE
  click(D,'A')
  if (mode==='跨日') { await bg.flush(); env.time+=86400000 }
  if (mode!=='写失败') click(mode==='跨日'?NEXT:D,'B')
  await bg.flush()
  if(mode==='写失败') {
    check('通知写入失败时不应确认完成',env.cleared.length,0)
    continue
  }
  const a=page(env)
  await a.init()
  const r=env.disk[STATE].records
  check(mode+'点击通知后两个操作都生效',[r[D].A,r[mode==='跨日'?NEXT:D]?.B??0],[2,1])
}

/* #6 跨午夜今日 +1 记到新日期 */
{
  const env=fresh(), a=page(env)
  await a.init()
  const render=a.api.Chips.setup({}, {expose(){}, emit(){}})
  function firstPlus(node) {
    if(!node || typeof node!=='object')return
    if(node.props?.class==='plus')return node
    if(Array.isArray(node.children))for(const child of node.children) {
      const found=firstPlus(child)
      if(found)return found
    }
  }
  const plus=firstPlus(render({},[]))
  env.time=+new Date(NEXT+'T00:02:01')
  plus.props.onClick({stopPropagation(){}})
  await a.flush()
  check('过夜后点今日 +1',env.disk[STATE].records,{[D]:{A:1},[NEXT]:{A:1}})
}

/* #3 导入校验 */
for(const type of ['null','array','string']){
  const env=fresh(), a=page(env)
  await a.init()
  const settings=a.api.Drawer.setup({open:true},{expose(){},emit(){}})
  const data={version:1, habits:type==='null'?[null]:[habit('A')],
    records:type==='array'?[]:type==='string'?{[D]:{A:'2'}}:{}}
  await settings.onImportFile({target:{files:[JSON.stringify(data)]}})
  await a.flush()
  if(type==='null'){
    const b=page(env)
    let ready=false
    try{await b.init();ready=b.api.loaded.value}catch{}
    check('损坏的习惯项不应使重开失败',ready,true)
  } else {
    const previous=Number(a.api.countOf('A',D))
    a.api.bump('A',D,1)
    await a.flush()
    check('异常导入后仍应能正常累加并保存 '+type,env.disk[STATE].records[D]?.A??null,previous+1)
  }
}

/* #6 年末跨日：12-31 23:59 点击 → 记到 2027-01-01（P0 验收补齐） */
{
  const env=fresh()
  env.time=+new Date('2026-12-31T23:59:45')
  const a=page(env)
  await a.init()
  const render=a.api.Chips.setup({}, {expose(){}, emit(){}})
  const findPlus=node=>{
    if(!node||typeof node!=='object')return
    if(node.props?.class==='plus')return node
    if(Array.isArray(node.children))for(const child of node.children){const f=findPlus(child);if(f)return f}
  }
  const plus=findPlus(render({},[]))
  plus.props.onClick({stopPropagation(){}})
  await a.flush()
  env.time=+new Date('2027-01-01T00:00:30')
  plus.props.onClick({stopPropagation(){}})
  await a.flush()
  check('年末跨日两次 +1 分别记到 12-31 与 01-01',['2026-12-31','2027-01-01'].every(k=>env.disk[STATE].records[k]?.A===1),true)
}

/* #12 重置设置拆分与备份含设置（P3） */
{
  const env=fresh(), a=page(env)
  await a.init()
  const x=a.api
  const engine={id:'custom-my',name:'My',url:'https://example.com/search?q=%s',color:'#123456',glyph:'M'}
  x.state.settings.customEngines=[engine]
  x.state.settings.searchEngine='custom-my'
  x.state.settings.locale='en'
  x.state.settings.showClock=false
  x.state.settings.reminder.enabled=true
  await a.flush()
  x.resetAppearance()
  await a.flush()
  const appearance=env.disk[STATE].settings
  check('恢复外观保留搜索引擎/语言/提醒',[appearance.customEngines.length,appearance.searchEngine,appearance.locale,appearance.reminder.enabled],[1,'custom-my','en',true])
  const backup=JSON.stringify({version:1,habits:JSON.parse(JSON.stringify(x.state.habits)),records:JSON.parse(JSON.stringify(x.state.records)),settings:JSON.parse(JSON.stringify(x.state.settings))})
  const drawer=a.api.Drawer.setup({open:true},{expose(){},emit(){}})
  // 非法 settings 结构整份拒绝，不触碰现有设置
  await drawer.onImportFile({target:{files:[JSON.stringify({version:1,habits:[],records:{},settings:[]})]}})
  await a.flush()
  check('非法 settings 备份被拒绝',env.disk[STATE].settings.customEngines.length,1)
  x.resetSettings()
  await a.flush()
  check('重置全部设置清掉自定义引擎并回默认语言',[env.disk[STATE].settings.customEngines.length,env.disk[STATE].settings.locale,env.disk[STATE].settings.showClock],[0,'auto',true])
  await drawer.onImportFile({target:{files:[backup]}})
  await a.flush()
  const restored=env.disk[STATE].settings
  check('导出→重置→导入含设置的备份全量还原',[restored.customEngines.length,restored.searchEngine,restored.locale,restored.showClock,restored.reminder.enabled],[1,'custom-my','en',false,true])
}

/* #3 备份校验边界：重复 id / 非法日期 / 超过 8 个习惯（P0 验收补齐） */
{
  const x=page(fresh()).api
  const bad=(label,data,code)=>{
    const r=x.parseBackup(JSON.stringify(data))
    check(label, r.ok===false&&r.code===code, true)
  }
  bad('重复习惯 id 拒绝',{version:1,habits:[habit('A'),habit('A')],records:{}},'bad-habit')
  bad('非法日期键拒绝',{version:1,habits:[habit('A')],records:{'2026-02-30':{A:1}}},'bad-date')
  bad('记录次数为字符串拒绝',{version:1,habits:[habit('A')],records:{[D]:{A:'2'}}},'bad-record')
  bad('超过 8 个习惯拒绝而非截断',{version:1,habits:Array.from({length:9},(_,i)=>habit('H'+i)),records:{}},'too-many-habits')
  const good=x.parseBackup(JSON.stringify({version:1,habits:[habit('A')],records:{[D]:{A:1},'2026-12-31':{ghost:2}}}))
  check('合法备份解析并丢弃孤儿记录',good.ok&&good.data.habits.length===1&&good.data.days===1&&good.data.dropped===1,true)
}

/* #13 筛选口径（P3）与 #7 网址识别（P2） */
{
  const env=fresh(), a=page(env)
  await a.init()
  const x=a.api
  x.state.settings.activeHabitId='A'
  x.state.records[D]={B:3}
  const tip=x.useHeatTip()
  tip.tip.value={key:D}
  check('筛选 A 时格子次数',x.totalOn(D),0)
  check('按同一筛选口径显示悬浮详情',tip.rows.value.map(r=>r.id),[])
  for(const input of ['example.org:8080/account','example.org?x=demo','example.org#sample']){
    const url = new URL(x.buildTarget(input,'bing'))
    check('网址直达 '+input,url.host,'example.org'+(input.includes(':8080')?':8080':''))
  }
  check('小数作为关键词',new URL(x.buildTarget('3.14','bing')).searchParams.get('q'),'3.14')
}

/* #9 权限放宽与图标来源：#10 的图标缓存缺陷随「取消联网抓取 + 图标随包」一并消除 */
{
  const manifest = JSON.parse(readFileSync(resolve(root, 'public/manifest.json'), 'utf8'))
  const hosts = manifest.host_permissions ?? []
  check('manifest 不再申请 <all_urls>', !hosts.includes('<all_urls>') && hosts.length === 0, true)
  const env=fresh(), a=page(env)
  await a.init()
  const engines = a.api.SEARCH_ENGINES
  check('内置引擎图标全部随包或回退字形', engines.every(e => !e.icon || /^icons\/engines\//.test(e.icon)), true)
  check('联网 favicon 抓取能力已移除', typeof a.api.resolveIcon === 'undefined', true)
  check('加载页面不发出任何外站请求', env.requests.length === 0, true)
}
console.log('全部 '+total+' 项，符合预期 '+(total-failed)+' 项，触发差异 '+failed+' 项')
process.exitCode=failed ? 1 : 0
