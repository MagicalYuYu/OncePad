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
  // 产物文件名带 Test。注意 electron-builder 的宏里**没有**「安装包/便携版」这个维度（两个 Windows 目标的 ${ext} 都是 exe），
  // 所以不能靠一个全局模板区分——nsis 与 portable 各自在下面的 win.nsis / win.portable 里指定。红队 M-4。
  artifactName: 'OncePad-Test-${version}-${os}.${ext}',
  directories: { ...base.directories, output: 'release-test' },

  // 不注册文件关联（含安装时的静态关联）
  fileAssociations: [],

  nsis: {
    ...base.nsis,
    artifactName: 'OncePad-Test-${version}-${os}-Setup.${ext}',
    // 必须是 null，不能是 undefined。electron-builder 的 getResource()（platformPackager.js:582-592）
    // 对 undefined 的处理是「回落到 build/ 下的默认文件名 installer.nsh」——那个脚本会被照样打进包里，
    // 它的 customUnInstall 会删掉正式版动态注册的 5 组文件关联。只有 null 才让它返回 null（不使用任何脚本）。
    // 2026-12-23 红队审计 B-2。由 tests/build-config.test.ts 断言守住。
    include: null,
    shortcutName: TEST_PRODUCT_NAME,
    installerIcon: path.join(__dirname, 'build/test/icon.ico'),
    uninstallerIcon: path.join(__dirname, 'build/test/icon.ico'),
    // 必须为 false。electron-builder 的卸载模板在它为 true 时执行三条 RMDir /r：
    //   $APPDATA\<可执行文件名>、$APPDATA\<产品名>、$APPDATA\<package.json 的 name>
    // 最后一个是 "oncepad"——两个渠道相同——也就是**正式版**的数据目录（templates/nsis/uninstaller.nsh:232-245，
    // 且普通卸载时该开关被无条件置 1，没有勾选框）。而测试版真正的数据目录 OncePad-Test 根本不在这三条里。
    // 2026-12-23 红队审计 B-1。测试版数据如需清理，由用户手动删除 %APPDATA%\OncePad-Test。
    deleteAppDataOnUninstall: false,
  },

  win: { ...base.win, icon: path.join(__dirname, 'build/test/icon.ico') },

  // Windows 两个目标（nsis 安装包 / portable 便携版）的产物名必须不同，否则后打的覆盖先打的（红队 M-4）。
  // electron-builder 的宏没有「安装包/便携版」维度，只能在各目标上分别指定；nsis/portable 是**顶层**配置，
  // 不是 win 的子项（放进去会被 schema 校验拒绝，且报错只说 "configuration.win should be one of these: null"）。
  portable: {
    ...(base.portable || {}),
    artifactName: 'OncePad-Test-${version}-${os}-Portable.${ext}',
  },
  // macOS 图标：electron-builder 接受一个 PNG 目录，打包时自行合成 .icns
  // （直接指向不存在的 .icns 会静默回落到 Electron 默认图标——红队 M-5）
  mac: { ...base.mac, icon: path.join(__dirname, 'build/test/icon.iconset') },
  linux: { ...base.linux, icon: path.join(__dirname, 'build/test/icon.png') },

  // 不展开 base.extraResources：它那条把**正式版**的蓝色托盘图标复制为 tray-icon.png，
  // 和测试版的那条目标同名，两条并存时测试包里会带着正式版的托盘图标。
  // 源文件也不能与 mac.icon 指向的 icon.iconset 目录共用——Windows 上 electron-builder 读取图标目录期间
  // 再从同一目录 copyfile 会 EBUSY（2026-12-23 CI 首跑实测），所以托盘图标单独放一份。
  extraResources: [
    { from: 'build/test/tray-icon.png', to: 'tray-icon.png' },
  ],
}
