// 发布渠道的界面断言：通过 CDP 连接正在运行的应用，逐条检查「渠道常量 / 标题 / 徽标 / 默认快捷键 / 被隐藏的设置项」。
// 由 smoke-channel.sh 调用；任何一条断言失败则以非零状态退出。
//
// 用法：node scripts/dev/smoke-channel-assert.mjs <stable|test> <cdp-port>
import { evaluate } from './cdp.mjs'

const [channel, portStr] = process.argv.slice(2)
if (channel !== 'stable' && channel !== 'test') {
  console.error('渠道必须是 stable 或 test')
  process.exit(2)
}
const port = Number(portStr)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const results = []
async function check(name, fn) {
  try {
    const value = await fn()
    results.push({ name, ok: value === true, value })
  } catch (e) {
    results.push({ name, ok: false, value: `抛错：${e.message}` })
  }
}

await check('渲染进程拿到的渠道常量正确', async () => (await evaluate(port, 'window.electronAPI.appChannel')) === channel)
const title = await evaluate(port, 'document.title')
const badge = await evaluate(port, "(() => { const b = document.querySelector('.channel-badge'); return b ? b.textContent.trim() : null })()")

if (channel === 'stable') {
  await check('正式版窗口标题不带后缀', async () => title === 'OncePad')
  await check('正式版不显示测试版徽标', async () => badge === null)
} else {
  await check('测试版窗口标题带后缀', async () => title.startsWith('OncePad') && title.length > 'OncePad'.length)
  await check('标题栏显示测试版徽标', async () => typeof badge === 'string' && badge.length > 0)
  await check('默认快捷键与正式版不同（Alt+Shift+Q）', async () => (await evaluate(port, 'window.electronAPI.getConfig().then(c => c.shortcut)')) === 'Alt+Shift+Q')

  // 打开设置 → 通用页：不应出现「开机自启」
  await evaluate(port, "document.querySelector('.btn.btn-settings').click(); true")
  await sleep(600)
  const labels = await evaluate(port, "[...document.querySelectorAll('.settings-label')].map(e => e.textContent.trim())")
  await check('设置里不出现「开机自启」', async () => !labels.some((l) => /startup|开机自启|自启/i.test(l)))

  // 管理 → 不应出现「文件关联」子页签
  await evaluate(port, "[...document.querySelectorAll('.settings-tab')].find(b => /management|管理/i.test(b.textContent)).click(); true")
  await sleep(600)
  const subtabs = await evaluate(port, "[...document.querySelectorAll('.management-subtab')].map(e => e.textContent.trim())")
  await check('设置里不出现「文件关联」页签', async () => subtabs.length > 0 && !subtabs.some((s) => /association|关联/i.test(s)))
}

for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  → 实际值：${JSON.stringify(r.value)}`}`)
}
const failed = results.filter((r) => !r.ok).length
console.log(`断言 ${results.length - failed}/${results.length} 通过（渠道 ${channel}）`)
process.exit(failed ? 1 : 0)
