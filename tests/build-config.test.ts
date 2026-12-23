import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// 构建配置的守卫：把「与正式版并存」依赖的每一个不变量钉成断言。
// 起因（2026-12-23 红队审计批次 0）：两处配置错误都源于对 electron-builder 语义的误读，且产物能正常打包、
// 冒烟测试全过——只有读 electron-builder 源码才看得出来。这类问题靠注释挡不住，靠断言。
const require = createRequire(import.meta.url)
const ROOT = join(__dirname, '..')
const test = require('../electron-builder.test.config.cjs')
const stable = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8')).build

describe('测试版构建配置：与正式版的系统层隔离', () => {
  it('卸载时绝不删除 AppData（deleteAppDataOnUninstall 必须为 false）', () => {
    // electron-builder 的卸载模板在它为 true 时 RMDir /r $APPDATA\<package.json name>，
    // 而 name 两个渠道相同 = 正式版的数据目录。红队 B-1。
    expect(test.nsis.deleteAppDataOnUninstall).toBe(false)
  })

  it('不使用自定义安装脚本（nsis.include 必须是 null，不能是 undefined）', () => {
    // undefined 会让 electron-builder 回落到 build/installer.nsh，其 customUnInstall 会清掉正式版的文件关联。红队 B-2。
    expect(test.nsis.include).toBeNull()
    expect('include' in test.nsis).toBe(true)
  })

  it('正式版的自定义安装脚本确实存在（上面那条断言因此才有意义）', () => {
    expect(stable.nsis.include).toBe('build/installer.nsh')
    expect(existsSync(join(ROOT, 'build/installer.nsh'))).toBe(true)
  })

  it('不注册任何文件关联', () => {
    expect(test.fileAssociations).toEqual([])
    // 对照：正式版确实有静态关联，说明这条断言不是空转
    expect(stable.fileAssociations.length).toBeGreaterThan(0)
  })

  it('应用标识与产品名都与正式版不同', () => {
    expect(test.appId).not.toBe(stable.appId)
    expect(test.productName).not.toBe(stable.productName)
    expect(test.executableName).not.toBe('oncepad')
  })

  it('可执行文件名与 package.json 的 name 不同（Linux 上不显式指定就会相同）', () => {
    const pkgName = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8')).name
    expect(test.executableName).not.toBe(pkgName)
  })

  it('产物文件名带 Test；安装包与便携版的文件名不同（否则互相覆盖）', () => {
    expect(test.artifactName).toContain('Test')
    // electron-builder 的宏没有「安装包/便携版」维度，必须在各目标上分别指定
    // nsis / portable 是顶层配置，不是 win 的子项（放错位置会被 schema 校验拒绝）
    expect(test.win).not.toHaveProperty('nsis')
    expect(test.win).not.toHaveProperty('portable')
    const nsis = test.nsis.artifactName
    const portable = test.portable.artifactName
    expect(nsis).toContain('-Setup')
    expect(portable).toContain('-Portable')
    expect(nsis).not.toBe(portable)
    // 宏只允许 electron-builder 认识的变量，写错会原样留在文件名里
    for (const v of ['${name}', '${target}', '${type}']) {
      expect(nsis).not.toContain(v)
      expect(portable).not.toContain(v)
    }
  })

  it('输出目录与正式版分开', () => {
    expect(test.directories.output).not.toBe(stable.directories.output)
  })

  it('引用的图标资源都存在（不存在的 .icns 会静默回落到 Electron 默认图标）', () => {
    expect(existsSync(test.win.icon)).toBe(true)
    expect(existsSync(test.linux.icon)).toBe(true)
    // macOS 接受 PNG 目录，由 electron-builder 合成 icns
    expect(existsSync(test.mac.icon)).toBe(true)
    expect(existsSync(test.nsis.installerIcon)).toBe(true)
    expect(existsSync(test.nsis.uninstallerIcon)).toBe(true)
  })

  it('托盘图标：只有一条 extraResources、源文件存在、且不与 mac 图标目录共用', () => {
    expect(test.extraResources).toHaveLength(1)
    const [res] = test.extraResources
    expect(res.to).toBe('tray-icon.png')
    expect(existsSync(join(ROOT, res.from))).toBe(true)
    // 不得引用 icon.iconset（与 mac.icon 同目录，Windows 上会 EBUSY）；也不得带正式版图标进来
    expect(res.from).not.toContain('icon.iconset')
    expect(res.from).not.toMatch(/^build\/icon\./)
    expect(res.from).toContain('build/test/')
    // 内容确实与正式版托盘图标不同（否则测试版托盘和正式版长得一样）
    const testTray = readFileSync(join(ROOT, res.from))
    const stableTray = readFileSync(join(ROOT, 'build/icon.iconset/icon_32x32.png'))
    expect(testTray.equals(stableTray)).toBe(false)
  })

  it('渠道常量模块与构建配置说的是同一件事', () => {
    // 两处各写了一遍测试版的身份信息，漂移时这里会响
    const channel = readFileSync(join(ROOT, 'electron/channel.ts'), 'utf-8')
    expect(channel).toContain("'OncePad Test'")
    expect(channel).toContain("'OncePad-Test'")
    expect(channel).toContain("'Alt+Shift+Q'")
    expect(test.productName).toBe('OncePad Test')
  })
})

describe('正式版构建配置：不被测试版改动波及', () => {
  it('正式版仍然保留用户数据、仍然使用自定义安装脚本', () => {
    expect(stable.nsis.deleteAppDataOnUninstall).toBe(false)
    expect(stable.appId).toBe('com.oncepad.app')
    expect(stable.productName).toBe('OncePad')
  })
})
