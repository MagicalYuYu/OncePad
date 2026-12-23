// 构建测试版安装包。一条命令完成：渠道常量 → 类型检查 → 单元测试 → 构建 → electron-builder（测试版配置）。
//
// 用法：node scripts/build-test.mjs [--win|--mac|--linux|--dir] [--skip-tests]
//   不带平台参数时使用当前平台。--skip-tests 仅用于本地反复试打包，CI 不使用。
//
// 为什么要有这个脚本：测试版需要「渠道常量 + 测试版 builder 配置」两者同时到位。
// 只设其一都会产出一个「叫测试版、但用正式版数据目录」或「用测试版数据目录、但注册了正式版文件关联」的半吊子包。
// 渠道隔离的系统层见 electron-builder.test.config.cjs，数据层见 electron/channel.ts。

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

// 必须用 fileURLToPath：import.meta.url.pathname 在 Windows 上是 "/C:/…"（多一个前导斜杠）且空格等字符是百分号编码，
// 直接当路径用会得到非法的 cwd，spawnSync 会失败——Windows 测试包在 CI 上根本打不出来（2026-12-23 红队 H-1）。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const args = process.argv.slice(2)
const platforms = args.filter((a) => ['--win', '--mac', '--linux', '--dir'].includes(a))
const skipTests = args.includes('--skip-tests')

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'

/** 运行子命令；失败时不直接退出，而是抛出带退出码的错误，由顶层统一收尾。 */
function run(label, cmd, cmdArgs, env = {}) {
  process.stdout.write(`\n▶ ${label}\n  ${cmd} ${cmdArgs.join(' ')}\n`)
  const r = spawnSync(cmd, cmdArgs, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...env },
  })
  if (r.error) {
    throw new Error(`${label} 无法启动 ${cmd}：${r.error.message}`)
  }
  if (r.status !== 0) {
    const e = new Error(`${label} 失败（退出码 ${r.status}${r.signal ? `，信号 ${r.signal}` : ''}）`)
    e.exitCode = r.status ?? 1
    throw e
  }
}

let exitCode = 0
let distIsTestChannel = false // dist-* 是否已被构建成测试渠道
try {
  // 测试版图标是生成产物，缺失时先再生成一次（需要 Pillow；CI 里由单独的步骤保证）
  if (!existsSync(path.join(root, 'build/test/icon.ico'))) {
    run('生成测试版图标', 'python3', ['scripts/dev/gen-test-icons.py'])
  }

  run('类型检查', npm, ['run', 'typecheck'])
  if (!skipTests) run('单元测试', npm, ['test'])

  // ONCEPAD_CHANNEL=test 让 vite 把渠道常量注入 main / preload / renderer
  distIsTestChannel = true
  run('构建（测试渠道）', npm, ['run', 'build'], { ONCEPAD_CHANNEL: 'test' })

  const builderArgs = ['electron-builder', '--config', 'electron-builder.test.config.cjs', '--publish', 'never', ...(platforms.length ? platforms : [])]
  run('打包（测试版配置）', npx, builderArgs)

  process.stdout.write(`\n✓ 测试版打包完成：${path.join(root, 'release-test')}\n`)
} catch (e) {
  process.stderr.write(`\n✗ ${e.message}\n`)
  exitCode = e.exitCode ?? 1
} finally {
  // 构建目录里的 dist-* 现在是测试渠道。无论上面成功、失败还是哪一步中断，都要恢复成正式渠道——
  // 残留的测试渠道产物之后可能被直接打成「正式包」（2026-12-23 红队 M-8）。
  if (distIsTestChannel) {
    try {
      run('恢复正式渠道产物', npm, ['run', 'build'])
    } catch (e) {
      process.stderr.write(`\n✗ 未能恢复正式渠道产物：${e.message}\n  → 打包前请手动执行 npm run build\n`)
      exitCode = exitCode || 1
    }
  }
}
process.exit(exitCode)
