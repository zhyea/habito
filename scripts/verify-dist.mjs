/**
 * 构建产物契约校验：不启动浏览器，直接检查 dist/ 是否是一个可被 Chrome 加载的 MV3 扩展。
 * 用法：npm run verify（需先 npm run build）
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = resolve(ROOT, 'dist')

const failures = []
const checks = []

function check(name, condition, detail = '') {
  checks.push({ name, ok: !!condition, detail })
  if (!condition) failures.push(`${name}${detail ? ` → ${detail}` : ''}`)
}

check('dist/ 目录存在', existsSync(DIST), DIST)

if (existsSync(DIST)) {
  const manifestPath = resolve(DIST, 'manifest.json')
  check('manifest.json 存在', existsSync(manifestPath))

  if (existsSync(manifestPath)) {
    let manifest = null
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    } catch (error) {
      check('manifest.json 可解析', false, String(error))
    }

    if (manifest) {
      check('manifest_version 为 3', manifest.manifest_version === 3, String(manifest.manifest_version))
      check('名称与版本存在', !!manifest.name && !!manifest.version)
      check(
        'chrome_url_overrides.newtab 指向 newtab.html',
        manifest.chrome_url_overrides?.newtab === 'newtab.html',
        String(manifest.chrome_url_overrides?.newtab),
      )

      const newtabPath = resolve(DIST, 'newtab.html')
      check('newtab.html 存在', existsSync(newtabPath))

      if (existsSync(newtabPath)) {
        const html = readFileSync(newtabPath, 'utf8')
        const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)].map(m => m[1])
        check('无内联 script（MV3 CSP）', scripts.every(attrs => /\bsrc=/.test(attrs)), `${scripts.length} 个 script`)
        check('入口脚本使用相对路径', /src="\.\/assets\//.test(html))
        check('样式表使用相对路径', /href="\.\/assets\//.test(html))
      }

      const icons = Object.entries(manifest.icons ?? {})
      check('声明了图标', icons.length > 0, `${icons.length} 个`)
      icons.forEach(([size, rel]) => {
        const iconPath = resolve(DIST, rel)
        check(
          `图标 ${size} 存在`,
          existsSync(iconPath) && statSync(iconPath).size > 100,
          rel,
        )
      })

      const perms = manifest.permissions ?? []
      check('声明 storage 权限', perms.includes('storage'), perms.join(','))
      check('声明 alarms 权限', perms.includes('alarms'), perms.join(','))
      check('声明 notifications 权限', perms.includes('notifications'), perms.join(','))

      const hosts = manifest.host_permissions ?? []
      // 图标已随包内置：不再为 favicon 申请 <all_urls>，打开目录也不访问未添加的站点
      check('不申请 <all_urls> 全站权限', !hosts.includes('<all_urls>') && hosts.length === 0, hosts.join(','))

      const bundledEngines = ['baidu.ico', 'bing.ico', 'yandex.ico', 'yandexru.ico', 'so360.png', 'sogou.png']
      bundledEngines.forEach(name => {
        const engineIcon = resolve(DIST, 'icons/engines', name)
        check(`内置引擎图标随包：${name}`, existsSync(engineIcon) && statSync(engineIcon).size > 100, engineIcon)
      })

      /* ---- 后台 service worker ---- */

      const workerRel = manifest.background?.service_worker
      check('声明 background.service_worker', !!workerRel, String(workerRel))

      if (workerRel) {
        const workerPath = resolve(DIST, workerRel)
        check('service worker 文件存在', existsSync(workerPath), workerRel)

        if (existsSync(workerPath)) {
          const code = readFileSync(workerPath, 'utf8')
          // MV3 的 SW 里动态 import 相对 chunk 会失败：必须打包成单文件。
          // 覆盖带 from 的静态导入/导出、纯副作用 import './x'、以及动态 import('./x')。
          const hasRelativeImport = text =>
            /(?:^|[;{}\s])(?:import|export)\b[^;]*?\bfrom\s*['"]\.\.?\//.test(text) ||
            /(?:^|[;{}\s])import\s*['"]\.\.?\//.test(text) ||
            /\bimport\s*\(\s*['"`]\.\.?\//.test(text)
          // 先自检断言器本身：这些写法必须被识别出来
          const samples = [
            "import{a}from'./chunk.js'",
            'export * from "../x.js"',
            "import './side.js'",
            "const p=import('./lazy.js')",
          ]
          check('相对导入检测样例全部命中', samples.every(hasRelativeImport), JSON.stringify(samples.filter(s => !hasRelativeImport)))
          check('非相对导入不被误判', !hasRelativeImport('export const a=1;const b=import(url);const s="import \'./x\'"'))
          check('service worker 为单文件（无相对/动态 import）', !hasRelativeImport(code))
          check('service worker 内联了提醒逻辑', /habito:tick/.test(code) && /notifications\.create/.test(code))
        }
      }
    }
  }

  const assetsDir = resolve(DIST, 'assets')
  check('assets/ 存在', existsSync(assetsDir))

  if (existsSync(assetsDir)) {
    const cssName = readdirSync(assetsDir).find(name => /^newtab-.*\.css$/.test(name))
    check('界面样式产物存在', !!cssName, cssName ?? '')

    if (cssName) {
      const css = readFileSync(resolve(assetsDir, cssName), 'utf8')
      check(
        '样式含搜索按钮配色变量与 hover/active 状态',
        css.includes('--search-action-bg') && css.includes('--search-action-bg-hover') && css.includes('--search-action-bg-active'),
      )
      check('样式含贴末端按钮规则', css.includes('has-submit'))
      check('样式含 RTL 按钮圆角规则', css.includes(':dir(rtl)'))
      check('样式含胶囊圆角变量', css.includes('--search-radius'))
      check('按钮 hover 不再用 brightness', !/\.submit:hover[^}]*brightness/.test(css))
      check('引擎选择条允许换行（窄屏/多引擎不挤出容器）', /\.engines\[[^\]]*\]\{[^}]*flex-wrap:\s*wrap/.test(css))
      check('引擎项保留最小可点击宽度 56px', /\.engine-item\[[^\]]*\]\{[^}]*min-width:\s*56px/.test(css))
    }
  }
}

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
