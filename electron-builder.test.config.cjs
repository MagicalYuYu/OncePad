// 测试版打包配置（electron-builder）。由主配置 package.json 的 build 段派生，只覆盖「必须与正式版不同」的字段，
// 其余保持一致，避免两份配置漂移。
//
// 用法：ONCEPAD_CHANNEL=test npm run build && npx electron-builder --config electron-builder.test.config.cjs --win --publish never
//       （见 scripts/build-test.mjs，它会同时设置渠道常量）
//
// 测试版必须与正式版并存、互不干扰。本配置负责「系统层面」的隔离；「数据层面」的隔离在 electron/channel.ts。
//   - appId 不同 → 安装目录、注册表卸载项、开始菜单互不覆盖
//   - productName 不同 → 可执行文件名、窗口标题、快捷方式名一眼可分
//   - fileAssociations 置空 → 安装程序不注册任何文件关联（否则会抢占正式版的 md/txt/json/yaml 关联）
//   - 不引用 installer.nsh → 该脚本会清理 OncePad.* 的 ProgID，测试版执行它会删掉正式版的关联
//   - 独立图标 → 任务栏与开始菜单里能区分
//   - 独立 artifactName → 产物文件名带 test 字样，不会被当成正式安装包
//   - 输出目录 release-test/ → 不与正式产物混放

'use strict'
const pkg = require('./package.json')
const path = require('node:path')

const base = pkg.build
if (!base) throw new Error('package.json 缺少 build 段')

const TEST_APP_ID = 'com.oncepad.app.test'
const TEST_PRODUCT_NAME = 'OncePad Test'

module.exports = {
  ...base,

  appId: TEST_APP_ID,
  productName: TEST_PRODUCT_NAME,
  // 可执行文件名。electron-builder 在 Windows/macOS 默认取 productName，但 Linux 出于兼容仍取 package.json
  // 的 name 小写（app-builder-lib/linuxPackager.js）——不显式指定的话，Linux 上测试版与正式版的可执行文件同名。
  executableName: 'oncepad-test',
  artifactName: 'OncePad-Test-${version}-${os}.${ext}',
  directories: { ...base.directories, output: 'release-test' },

  // 不注册文件关联（含安装时的静态关联）
  fileAssociations: [],

  nsis: {
    ...base.nsis,
    // 不引用会清理正式版 ProgID 的自定义脚本
    include: undefined,
    shortcutName: TEST_PRODUCT_NAME,
    installerIcon: path.join(__dirname, 'build/test/icon.ico'),
    uninstallerIcon: path.join(__dirname, 'build/test/icon.ico'),
    // 测试版卸载时连同自己的数据目录一起删除（正式版刻意保留用户数据；测试版数据可丢弃）
    deleteAppDataOnUninstall: true,
  },

  win: { ...base.win, icon: path.join(__dirname, 'build/test/icon.ico') },
  mac: { ...base.mac, icon: path.join(__dirname, 'build/test/icon.icns') },
  linux: { ...base.linux, icon: path.join(__dirname, 'build/test/icon.png') },

  extraResources: [
    ...base.extraResources,
    { from: 'build/test/icon.iconset/icon_32x32.png', to: 'tray-icon.png' },
  ],
}
