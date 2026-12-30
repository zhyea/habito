/**
 * 搜索引擎图标与自定义引擎的断言：把纯函数打成 ESM 再 import。
 * 不碰 DOM、不发网络请求——只保证引擎目录、已添加引擎、favicon 地址、本地图标与存档清洗算得对。
 * 用法：npm run verify
 */
import { build } from 'esbuild'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = resolve(ROOT, 'node_modules/.cache/habito-verify-search')

const failures = []
const checks = []

function check(name, condition, detail = '') {
  checks.push({ name, ok: !!condition, detail })
  if (!condition) failures.push(`${name}${detail ? ` → ${detail}` : ''}`)
}

mkdirSync(CACHE, { recursive: true })

async function load(entry, outfile) {
  const out = resolve(CACHE, outfile)
  await build({
    entryPoints: [resolve(ROOT, entry)],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outfile: out,
    logLevel: 'silent',
  })
  return import(`${pathToFileURL(out).href}?t=${Date.now()}`)
}

const {
  DEFAULT_ADDED_ENGINES,
  DEFAULT_ENGINE_ID,
  MAX_CUSTOM_ENGINES,
  MAX_ICON_DATA_URL,
  SEARCH_ENGINES,
  SEARCH_STYLE_REVISION,
  allEngines,
  buildTarget,
  hasManualIcon,
  isBundledIcon,
  isLocalIcon,
  migrateSearchDefaults,
  normalizeAddedEngines,
  normalizeCustomEngine,
  normalizeCustomEngines,
} = await load('src/lib/search.ts', 'search.mjs')

const byId = id => SEARCH_ENGINES.find(engine => engine.id === id)

/* ---- 引擎目录 ---- */
check('内置目录 8 个', SEARCH_ENGINES.length === 8, String(SEARCH_ENGINES.length))
check('内置引擎 id 唯一', new Set(SEARCH_ENGINES.map(e => e.id)).size === 8)
check(
  '目录顺序与截图一致',
  SEARCH_ENGINES.map(e => e.id).join(',') === 'baidu,bing,yahoo,yandex,ddg,so360,sogou,yandexru',
  SEARCH_ENGINES.map(e => e.id).join(','),
)
check('已不含 Google', !byId('google'))
check('默认已添加只有百度、必应', DEFAULT_ADDED_ENGINES.join(',') === 'baidu,bing', DEFAULT_ADDED_ENGINES.join(','))
check('默认引擎为必应', DEFAULT_ENGINE_ID === 'bing', DEFAULT_ENGINE_ID)
check('目录内置地址都拼好了参数', SEARCH_ENGINES.every(e => /^https:\/\/.+\?/.test(e.url)))

const custom = normalizeCustomEngine({ name: 'DuckDuckGo Lite', url: 'https://lite.duckduckgo.com/lite/?q=%s' })
check('合法自定义引擎能建出来', !!custom && custom.custom === true, JSON.stringify(custom))
check('自定义引擎 id 带 custom 前缀', custom?.id.startsWith('custom-') === true, custom?.id)
check('自定义引擎 glyph 取名称首字', custom?.glyph === 'D', custom?.glyph)

const withCustom = allEngines([custom])
check('默认列表 = 已添加内置（百度、必应）+ 自定义', withCustom.length === 3 && withCustom[2] === custom, String(withCustom.length))
check('allEngines 默认顺序为百度、必应', allEngines().map(e => e.id).join(',') === 'baidu,bing')
const withAdded = allEngines([custom], ['sogou', 'baidu'])
check(
  'allEngines 只保留已添加项且按目录顺序排',
  withAdded.map(e => e.id).join(',') === `baidu,sogou,${custom.id}`,
  withAdded.map(e => e.id).join(','),
)
check('内置目录不被自定义污染', SEARCH_ENGINES.length === 8 && allEngines().length === 2)

/* ---- 已添加引擎存档清洗 ---- */
check('缺省 addedEngines 落回百度、必应', normalizeAddedEngines(undefined).join(',') === 'baidu,bing')
check('非法项与重复项被清掉', normalizeAddedEngines(['sogou', 'nope', 'sogou', 123, 'baidu']).join(',') === 'baidu,sogou')
check('显式空数组保留为空', normalizeAddedEngines([]).length === 0)
check('非数组落回默认', normalizeAddedEngines('baidu').join(',') === 'baidu,bing')

/* ---- 图标来源：全部随包或字形兜底，不再有远程 favicon ---- */
check('内置引擎图标只指向随包资源', SEARCH_ENGINES.every(e => !e.icon || isBundledIcon(e.icon)), SEARCH_ENGINES.map(e => e.icon).join(','))
check('内置引擎图标不再指向外站', SEARCH_ENGINES.every(e => !e.icon || !/^(https?:)?\/\//.test(e.icon)), SEARCH_ENGINES.map(e => e.icon).join(','))
check('必应图标指向随包资源', byId('bing').icon === 'icons/engines/bing.ico', String(byId('bing').icon))
check('没有随包图标的引擎回退字形', !byId('yahoo').icon && !!byId('yahoo').glyph, String(byId('yahoo').glyph))
check('本地 data URL 不算随包图标', !isBundledIcon('data:image/png;base64,AAAA'))
check('远程地址不算随包图标', !isBundledIcon('https://example.com/logo.svg'))
check('随包路径被识别为内置图标', isBundledIcon('icons/engines/bing.ico'))

/* ---- 搜索目标 ---- */
check('内置引擎用参数拼接', buildTarget('hello world', 'bing') === 'https://www.bing.com/search?q=hello%20world', buildTarget('hello world', 'bing'))
check('自定义引擎用 %s 替换', buildTarget('hello world', custom.id, [custom]) === 'https://lite.duckduckgo.com/lite/?q=hello%20world', buildTarget('hello world', custom.id, [custom]))
check('多个 %s 全部替换', buildTarget('a b', 'x', [{ ...custom, id: 'x', url: 'https://e.test/?a=%s&b=%s' }]) === 'https://e.test/?a=a%20b&b=a%20b')
check('新目录引擎默认未添加时不参与', buildTarget('x', 'sogou', [], ['baidu', 'bing']) === 'https://www.bing.com/search?q=x')
check('已添加后新目录引擎可用', buildTarget('x', 'sogou', [], ['baidu', 'bing', 'sogou']) === 'https://www.sogou.com/web?query=x')
check('未知引擎回落到默认', buildTarget('x', 'missing', [custom]) === 'https://www.bing.com/search?q=x')
check('完整 URL 直接跳转', buildTarget('https://example.com/a?b=1', custom.id, [custom]) === 'https://example.com/a?b=1')
check('域名直接补全 https', buildTarget('example.com/path', custom.id, [custom]) === 'https://example.com/path')
check('空输入不给目标', buildTarget('  ', 'bing') === '')
check('带端口的域名直接跳转', buildTarget('example.org:8080/account', 'bing') === 'https://example.org:8080/account', buildTarget('example.org:8080/account', 'bing'))
check('带查询参数的域名直接跳转且不泄漏给搜索', buildTarget('example.org?x=demo', 'bing') === 'https://example.org?x=demo', buildTarget('example.org?x=demo', 'bing'))
check('带片段的域名直接跳转', buildTarget('example.org#sample', 'bing') === 'https://example.org#sample', buildTarget('example.org#sample', 'bing'))
check('小数当关键词搜索', buildTarget('3.14', 'bing') === 'https://www.bing.com/search?q=3.14', buildTarget('3.14', 'bing'))
check('版本号当关键词搜索', buildTarget('v1.2.3', 'bing') === 'https://www.bing.com/search?q=v1.2.3', buildTarget('v1.2.3', 'bing'))
check('IPv4 地址直接跳转', buildTarget('192.168.1.1', 'bing') === 'https://192.168.1.1', buildTarget('192.168.1.1', 'bing'))
check('localhost 带端口直接跳转', buildTarget('localhost:3000', 'bing') === 'https://localhost:3000', buildTarget('localhost:3000', 'bing'))
check('含空格的地址当关键词', buildTarget('example.org foo', 'bing') === 'https://www.bing.com/search?q=example.org%20foo', buildTarget('example.org foo', 'bing'))

/* ---- 自定义引擎校验 ---- */
check('缺 %s 被拒', normalizeCustomEngine({ name: 'X', url: 'https://x.test/?q=' }) === null)
check('非 http(s) 被拒', normalizeCustomEngine({ name: 'X', url: 'javascript:alert(1)?q=%s' }) === null)
check('空名称被拒', normalizeCustomEngine({ name: '  ', url: 'https://x.test/?q=%s' }) === null)
check('畸形地址被拒', normalizeCustomEngine({ name: 'X', url: 'not a url %s' }) === null)
check('重名被拒', normalizeCustomEngine({ name: 'DuckDuckGo Lite', url: 'https://other.test/?q=%s' }, [custom]) === null)
check('重复地址被拒', normalizeCustomEngine({ name: 'Other', url: 'https://lite.duckduckgo.com/lite/?q=%s' }, [custom]) === null)
check('名称截断到 16 字', normalizeCustomEngine({ name: '一二三四五六七八九十一二三四五六七八', url: 'https://x.test/?q=%s' })?.name.length === 16)

/* ---- 手动图标（本地图片 / 文字 / 颜色优先于 favicon） ---- */
const manual = normalizeCustomEngine({
  name: '我的引擎',
  url: 'https://my.test/search?q=%s',
  iconText: '我',
  iconFontSize: 42,
  iconColor: '#ff5500',
})
check('手动图标被保留', manual.iconText === '我' && manual.iconColor === '#ff5500' && manual.iconFontSize === 42, JSON.stringify(manual))
check('手动图标优先于 favicon', hasManualIcon(manual))
check('纯颜色也算手动图标', hasManualIcon({ ...custom, iconColor: '#ff5500', iconText: '' }))
check('纯文字也算手动图标', hasManualIcon({ ...custom, iconText: 'X', iconColor: '' }))
check('未设置时走自动 favicon', !hasManualIcon(custom) && hasManualIcon({ ...custom, iconText: ' ' }) === false)
check('图标文字截断到 2 字', normalizeCustomEngine({ name: 'X', url: 'https://x.test/?q=%s', iconText: '一二三四' })?.iconText === '一二')
check('字号下界 12', normalizeCustomEngine({ name: 'X', url: 'https://x.test/?q=%s', iconFontSize: 5 })?.iconFontSize === 12)
check('字号上界 48', normalizeCustomEngine({ name: 'X', url: 'https://x.test/?q=%s', iconFontSize: 100 })?.iconFontSize === 48)
check('非法字号回落 30', normalizeCustomEngine({ name: 'X', url: 'https://x.test/?q=%s', iconFontSize: 'oops' })?.iconFontSize === 30)
check('非法颜色被丢弃', normalizeCustomEngine({ name: 'X', url: 'https://x.test/?q=%s', iconColor: 'red' })?.iconColor === undefined)

/* ---- 本地图标 ---- */
const PNG_ICON = 'data:image/png;base64,iVBORw0KGgo='
const SVG_ICON = 'data:image/svg+xml;base64,PHN2Zy8+'
check('PNG data URL 被识别为本地图标', isLocalIcon(PNG_ICON))
check('SVG data URL 被识别为本地图标', isLocalIcon(SVG_ICON))
check('远程 URL 不算本地图标', !isLocalIcon('https://example.com/icon.png'))
check('非图片 data URL 被拒', !isLocalIcon('data:text/html;base64,PHNjcmlwdD4='))
check('超过上限的 data URL 被拒', !isLocalIcon(`data:image/png;base64,${'A'.repeat(MAX_ICON_DATA_URL)}`))

const local = normalizeCustomEngine({
  name: '本地图',
  url: 'https://local.test/?q=%s',
  icon: PNG_ICON,
  iconText: '本',
  iconColor: '#ff5500',
  iconFontSize: 36,
})
check('本地图标被保留', local?.icon === PNG_ICON && isLocalIcon(local?.icon), JSON.stringify(local))
check('本地图标独占图标位', local?.iconText === undefined && local?.iconColor === undefined, JSON.stringify(local))
check('本地图标算手动图标', hasManualIcon(local))
const badIcon = normalizeCustomEngine({ name: '坏图', url: 'https://bad.test/?q=%s', icon: 'javascript:alert(1)' })
check('非法图标被丢弃', badIcon?.icon === undefined && badIcon?.iconColor === undefined, JSON.stringify(badIcon))
check('isLocalIcon 接受本地 data URL', isLocalIcon(local?.icon))

/* ---- 存档清洗 ---- */
const saved = normalizeCustomEngines([
  { id: 'custom-a', name: 'A', url: 'https://a.test/?q=%s', color: '#12b886', glyph: 'A', iconText: 'A', iconFontSize: 36, iconColor: '#ff0000' },
  { id: 'custom-b', name: 'B', url: 'https://b.test/?q=%s', icon: SVG_ICON },
  { id: 'custom-a', name: 'A2', url: 'https://a2.test/?q=%s' }, // id 重复
  { id: 'custom-c', name: 'C', url: 'https://c.test/?q=' }, // 缺 %s
  null,
  'oops',
])
check('存档清洗丢弃非法项', saved.length === 2, JSON.stringify(saved))
check('存档保留已存 id / color / glyph', saved[0].id === 'custom-a' && saved[0].color === '#12b886' && saved[0].glyph === 'A', JSON.stringify(saved[0]))
check('存档保留手动图标设置', saved[0].iconText === 'A' && saved[0].iconColor === '#ff0000' && saved[0].iconFontSize === 36, JSON.stringify(saved[0]))
check('存档保留本地图标', saved[1].icon === SVG_ICON && saved[1].iconColor === undefined, JSON.stringify(saved[1]))
check('存档丢弃坏图标', normalizeCustomEngines([{ name: 'D', url: 'https://d.test/?q=%s', icon: 'data:text/html;base64,QQ==' }])[0]?.icon === undefined)
check('存档为脏数组时返回空', normalizeCustomEngines({ 0: { name: 'A', url: 'https://a.test/?q=%s' } }).length === 0)
check('存档为 undefined 时返回空', normalizeCustomEngines(undefined).length === 0)

const many = Array.from({ length: MAX_CUSTOM_ENGINES + 5 }, (_, i) => ({
  name: `E${i}`,
  url: `https://e${i}.test/?q=%s`,
}))
check('存档最多保留 12 个', normalizeCustomEngines(many).length === MAX_CUSTOM_ENGINES)

/* ---- 旧存档搜索框默认值迁移 ---- */
const legacy = { radius: 50, opacity: 0.64, hideSubmit: true, hideCategories: true }
const migrated = migrateSearchDefaults(legacy, undefined)
check(
  '旧默认值一次性升级为胶囊纯白/显示按钮/显示引擎条',
  migrated === SEARCH_STYLE_REVISION && legacy.radius === 100 && legacy.opacity === 1 && legacy.hideSubmit === false && legacy.hideCategories === false,
  JSON.stringify(legacy),
)
check('迁移后 revision 已是最新，不再重复触发', migrateSearchDefaults(legacy, migrated) === null)

const tuned = { radius: 60, opacity: 0.7, hideSubmit: false, hideCategories: true }
const tunedRevision = migrateSearchDefaults(tuned, 0)
check('用户手动调过的圆角/不透明度不被覆盖', tuned.radius === 60 && tuned.opacity === 0.7, JSON.stringify(tuned))
check('未改过的开关仍随迁移对齐新默认', tuned.hideCategories === false && tunedRevision === SEARCH_STYLE_REVISION)

const fresh = { radius: 100, opacity: 1, hideSubmit: false, hideCategories: false }
check('新默认值不动且 revision 不重复触发', migrateSearchDefaults(fresh, SEARCH_STYLE_REVISION) === null)

rmSync(CACHE, { recursive: true, force: true })

const width = Math.max(...checks.map(item => item.name.length))
checks.forEach(item => {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name.padEnd(width)}  ${item.detail}`)
})
console.log(`\n${checks.filter(c => c.ok).length}/${checks.length} 项通过`)

if (failures.length) {
  console.error('\n失败项：')
  failures.forEach(item => console.error(`  - ${item}`))
  process.exit(1)
}
