import type { NoteColor } from '../types'

// 本地快捷键（新建/复制）的默认值：默认为空，用户按需配置。
// 唤起/隐藏窗口的全局快捷键默认值**不在这里**——它按渠道不同（正式版 Alt+Q / 测试版 Alt+Shift+Q），
// 唯一出处是 electron/channel.ts；渲染层通过 electronAPI.resetShortcut() 让主进程按渠道重置。
// （此前这里有一份写死 Alt+Q 的副本，测试版里点「恢复默认」会抢正式版的组合键。2026-12-23 红队 H-2。）
export const DEFAULT_NEW_SHORTCUT = ''
export const DEFAULT_COPY_SHORTCUT = ''

// 笔记颜色配置：值与对应十六进制色值
export const NOTE_COLORS: NoteColor[] = ['default', 'red', 'orange', 'yellow', 'green', 'blue', 'purple']
export const COLOR_HEX: Record<NoteColor, string> = {
  default: 'transparent',
  red: '#f38ba8',
  orange: '#fab387',
  yellow: '#f9e2af',
  green: '#a6e3a1',
  blue: '#89b4fa',
  purple: '#cba6f7',
}
