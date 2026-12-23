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

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const args = process.argv.slice(2)
const platforms = args.filter((a) => ['--win', '--mac', '--linux', '--dir'].includes(a))
const skipTests = args.includes('--skip-tests')

function run(label, cmd, cmdArgs, env = {}) {
  process.stdout.write(`\n▶ ${label}\n  ${cmd} ${cmdArgs.join(' ')}\n`)
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } })
  if (r.status !== 0) {
    process.stderr.write(`\n✗ ${label} 失败（退出码 ${r.status}）\n`)
    process.exit(r.status ?? 1)
  }
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'

// 测试版图标是生成产物，缺失时先再生成一次（需要 Pillow；CI 里由单独的步骤保证）
if (!existsSync(path.join(root, 'build/test/icon.ico'))) {
  run('生成测试版图标', 'python3', ['scripts/dev/gen-test-icons.py'])
}

run('类型检查', npm, ['run', 'typecheck'])
if (!skipTests) run('单元测试', npm, ['test'])
// ONCEPAD_CHANNEL=test 让 vite 把渠道常量注入 main / preload / renderer
run('构建（测试渠道）', npm, ['run', 'build'], { ONCEPAD_CHANNEL: 'test' })

const builderArgs = ['electron-builder', '--config', 'electron-builder.test.config.cjs', '--publish', 'never', ...(platforms.length ? platforms : [])]
run('打包（测试版配置）', npx, builderArgs)

// 构建目录里的产物现在是测试渠道——恢复为正式渠道，避免之后误把测试版产物当正式版打包
run('恢复正式渠道产物', npm, ['run', 'build'])

process.stdout.write(`\n✓ 测试版打包完成：${path.join(root, 'release-test')}\n`)
