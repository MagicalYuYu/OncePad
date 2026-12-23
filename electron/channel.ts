// 发布渠道常量。
// 由构建时的环境变量 ONCEPAD_CHANNEL 决定（见 vite.config.ts 的 define 注入）：
//   不设置或为其它值 → stable（正式版）
//   ONCEPAD_CHANNEL=test → test（测试版）
//
// 测试版的设计目标：与正式版在同一台机器上并存、互不干扰。
//   - 独立的应用标识与安装目录（打包配置，见 scripts/build-test.mjs）
//   - 独立的数据目录（下方 USER_DATA_DIR_NAME），绝不读写正式版数据
//   - 不占用正式版的系统级资源：全局快捷键默认值不同、不注册开机自启、不注册文件关联
//   - 不执行任何「从旧目录导入数据」的迁移
// 背景与验收标准见 docs/测试版通道.md。

export type AppChannel = 'stable' | 'test'

export const APP_CHANNEL: AppChannel = __ONCEPAD_CHANNEL__
export const IS_TEST_CHANNEL: boolean = APP_CHANNEL === 'test'

/** 显示名：应用名、托盘提示 */
export const APP_DISPLAY_NAME = IS_TEST_CHANNEL ? 'OncePad Test' : 'OncePad'

/** 测试版的数据目录名（位于系统 appData 目录下）。正式版不在此处指定，沿用 Electron 默认行为。 */
export const TEST_USER_DATA_DIR_NAME = 'OncePad-Test'

/**
 * 测试版绝不允许使用的数据目录名（不分大小写）。
 * 'oncepad' 是正式版在部分平台上的默认目录名，'one-time-editor' 是更早的旧品牌目录。
 */
export const FORBIDDEN_USER_DATA_DIR_NAMES_IN_TEST = ['oncepad', 'one-time-editor']

/**
 * 唤起/隐藏窗口的全局快捷键默认值。
 * 全局快捷键在系统内独占：测试版若与正式版用同一组合键，后启动的一方会注册失败。
 */
export const DEFAULT_TOGGLE_SHORTCUT = IS_TEST_CHANNEL ? 'Alt+Shift+Q' : 'Alt+Q'

/** 测试版启动时的硬护栏：解析到的数据目录若落在禁止名单上，返回该目录名，否则返回 null。 */
export function forbiddenUserDataDirNameInTest(userDataPath: string, basename: (p: string) => string): string | null {
  if (!IS_TEST_CHANNEL) return null
  const name = basename(userDataPath).toLowerCase()
  return FORBIDDEN_USER_DATA_DIR_NAMES_IN_TEST.includes(name) ? name : null
}
