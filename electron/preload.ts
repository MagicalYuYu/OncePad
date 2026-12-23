import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { Note, NoteQuery } from '../src/types'
import { APP_CHANNEL } from './channel'

contextBridge.exposeInMainWorld('electronAPI', {
  // 发布渠道（'stable' | 'test'）：测试版的界面据此显示标识、隐藏不适用的设置项
  appChannel: APP_CHANNEL,
  getHistory: () => ipcRenderer.invoke('get-history'),
  saveToHistory: (text: string) => ipcRenderer.invoke('save-to-history', text),
  deleteHistoryEntry: (id: string) => ipcRenderer.invoke('delete-history-entry', id),
  copyToClipboard: (text: string) => ipcRenderer.invoke('copy-to-clipboard', text),
  syncText: (text: string) => ipcRenderer.invoke('sync-text', text),
  getConfig: () => ipcRenderer.invoke('get-config'),
  setShortcut: (shortcut: string) => ipcRenderer.invoke('set-shortcut', shortcut),
  resetShortcut: () => ipcRenderer.invoke('reset-shortcut'),
  setLocalShortcut: (name: 'new' | 'copy' | 'recentFiles', shortcut: string) => ipcRenderer.invoke('set-local-shortcut', name, shortcut),
  setAlwaysOnTop: (alwaysOnTop: boolean) => ipcRenderer.invoke('set-always-on-top', alwaysOnTop),
  setIndent: (indentType: string, indentSize: number) => ipcRenderer.invoke('set-indent', indentType, indentSize),
  getSystemFonts: () => ipcRenderer.invoke('get-system-fonts'),
  setFontEn: (fontEn: string) => ipcRenderer.invoke('set-font-en', fontEn),
  setFontCn: (fontCn: string) => ipcRenderer.invoke('set-font-cn', fontCn),
  setFontSize: (fontSize: number) => ipcRenderer.invoke('set-font-size', fontSize),
  setFontSplit: (fontSplit: boolean) => ipcRenderer.invoke('set-font-split', fontSplit),
  setUiScale: (uiScale: number) => ipcRenderer.invoke('set-ui-scale', uiScale),
  setLanguage: (language: string) => ipcRenderer.invoke('set-language', language),
  hideWindow: () => ipcRenderer.invoke('hide-window'),
  closeWindow: () => ipcRenderer.invoke('close-window'),
  setCloseLastWindowBehavior: (behavior: string) => ipcRenderer.invoke('set-close-last-window-behavior', behavior),

  // ===== Task 4: 笔记相关 IPC 方法 =====
  getNotes: (query?: NoteQuery) => ipcRenderer.invoke('get-notes', query),
  getNote: (id: string) => ipcRenderer.invoke('get-note', id),
  saveNote: (note: Note) => ipcRenderer.invoke('save-note', note),
  // v1.1.2 修复 Bug S-1：同步保存笔记（beforeunload 场景使用）
  saveNoteSync: (note: Note) => ipcRenderer.sendSync('save-note-sync', note),
  deleteNote: (id: string) => ipcRenderer.invoke('delete-note', id),
  pinNote: (id: string) => ipcRenderer.invoke('pin-note', id),
  setNotePinned: (id: string, pinned: boolean) => ipcRenderer.invoke('set-note-pinned', id, pinned),

  // ===== 回收站相关 IPC 方法（回收站机制新增） =====
  getTrashNotes: () => ipcRenderer.invoke('get-trash-notes'),
  restoreNote: (id: string) => ipcRenderer.invoke('restore-note', id),
  permanentlyDeleteNote: (id: string) => ipcRenderer.invoke('permanently-delete-note', id),
  emptyTrash: () => ipcRenderer.invoke('empty-trash'),
  setDraftTtlDays: (days: number) => ipcRenderer.invoke('set-draft-ttl-days', days),
  setAutoLaunch: (enabled: boolean, hidden: boolean) => ipcRenderer.invoke('set-auto-launch', enabled, hidden),
  setBlurToHide: (enabled: boolean) => ipcRenderer.invoke('set-blur-to-hide', enabled),
  // v1.3.2：隐藏时自动复制开关（默认开启）
  setCopyOnHide: (enabled: boolean) => ipcRenderer.invoke('set-copy-on-hide', enabled),
  // v1.4.0：显示系统原生标题栏开关（重启生效）
  setShowSystemWindow: (enabled: boolean) => ipcRenderer.invoke('set-show-system-window', enabled),
  // v1.4.0：WinUI 3 内置标题栏窗口控制
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('toggle-maximize-window'),
  isWindowMaximized: () => ipcRenderer.invoke('is-maximized') as Promise<boolean>,
  onWindowMaximizeChange: (callback: (maximized: boolean) => void) => {
    const listener = (_e: IpcRendererEvent, maximized: boolean) => callback(maximized)
    ipcRenderer.on('window:maximize-changed', listener)
    return () => ipcRenderer.removeListener('window:maximize-changed', listener)
  },
  // v1.4.1：同步 WCO 原生窗口按钮配色（跟随主题）
  setTitleBarOverlay: (colors: { color?: string; symbolColor?: string; height?: number }) => ipcRenderer.invoke('set-title-bar-overlay', colors),
  setShowLineNumbers: (enabled: boolean) => ipcRenderer.invoke('set-show-line-numbers', enabled),
  setLineNumberMode: (mode: 'logical' | 'visual') => ipcRenderer.invoke('set-line-number-mode', mode),
  setEditorLineHeight: (value: number) => ipcRenderer.invoke('set-editor-line-height', value),
  setEditorPadding: (value: number) => ipcRenderer.invoke('set-editor-padding', value),
  setShowMinimap: (enabled: boolean) => ipcRenderer.invoke('set-show-minimap', enabled),
  // 导航栏按钮显示/隐藏（key: pin/color/newBtn/copy/notes/settings）
  setNavbarButton: (key: string, enabled: boolean) => ipcRenderer.invoke('set-navbar-button', key, enabled),
  // v1.1.0：显示/隐藏调试面板
  setShowDebugTab: (enabled: boolean) => ipcRenderer.invoke('set-show-debug-tab', enabled),
  // v1.1.0：序号补全开关（VS Code 风格 inline suggestion）
  setEnableSequenceSuggestion: (enabled: boolean) => ipcRenderer.invoke('set-enable-sequence-suggestion', enabled),
  // v1.1.0：序号补全接受方式（key: seqAcceptOnType / seqAcceptOnTab / seqAcceptOnEnter）
  setSeqAcceptMode: (key: string, enabled: boolean) => ipcRenderer.invoke('set-seq-accept-mode', key, enabled),
  // v1.2.0 P0-A：链接点击行为设置（direct=直接打开，ask=弹窗询问）
  setLinkClickBehavior: (behavior: 'direct' | 'ask') => ipcRenderer.invoke('set-link-click-behavior', behavior),
  // v1.2.0 P0-B：获取可选文件关联分组列表及当前启用状态
  getFileAssociationGroups: () => ipcRenderer.invoke('get-file-association-groups'),
  // v1.2.0 P0-B：设置文件关联分组（动态注册/注销 Windows 注册表）
  setFileAssociationGroup: (groupId: string, enabled: boolean) => ipcRenderer.invoke('set-file-association-group', groupId, enabled),

  // ===== 工作区相关 IPC 方法 =====
  getWorkspaces: () => ipcRenderer.invoke('get-workspaces'),
  createWorkspace: (name: string, icon: string) => ipcRenderer.invoke('create-workspace', name, icon),
  deleteWorkspace: (id: string) => ipcRenderer.invoke('delete-workspace', id),
  renameWorkspace: (id: string, name: string) => ipcRenderer.invoke('rename-workspace', id, name),
  updateWorkspaceIcon: (id: string, icon: string) => ipcRenderer.invoke('update-workspace-icon', id, icon),
  moveNoteToWorkspace: (noteId: string, workspaceId: string) => ipcRenderer.invoke('move-note-to-workspace', noteId, workspaceId),
  setDefaultWorkspace: (workspaceId: string) => ipcRenderer.invoke('set-default-workspace', workspaceId),

  // ===== 标签相关 IPC 方法 =====
  getTags: () => ipcRenderer.invoke('get-tags'),
  createTag: (name: string, color: string) => ipcRenderer.invoke('create-tag', name, color),
  deleteTag: (id: string) => ipcRenderer.invoke('delete-tag', id),
  renameTag: (id: string, name: string) => ipcRenderer.invoke('rename-tag', id, name),
  updateTagColor: (id: string, color: string) => ipcRenderer.invoke('update-tag-color', id, color),

  // ===== 搜索 IPC 方法 =====
  searchNotes: (keyword: string) => ipcRenderer.invoke('search-notes', keyword),

  // ===== Task 12: 文件打开/保存 IPC 方法 =====
  // 打开文件：读取 .md/.markdown 文件内容，返回 { content, fileName, filePath } 或 null
  openFile: (filePath: string) => ipcRenderer.invoke('open-file', filePath),
  // 保存文件：将内容写入指定路径，返回 { success: boolean, error?: string }
  saveFile: (filePath: string, content: string) => ipcRenderer.invoke('save-file', filePath, content),
  // v1.1.0：设置窗口关联文件（打开/关闭文件时同步主进程状态）
  setWindowFile: (filePath: string | null) => ipcRenderer.invoke('set-window-file', filePath),
  // v1.1.0：打开文件对话框（弹出系统选择框）
  openFileDialog: () => ipcRenderer.invoke('open-file-dialog'),
  // v1.1.0：另存为（弹出系统保存框，返回 { success, filePath?, fileName?, error? }）
  saveFileAs: (content: string, suggestedName?: string) => ipcRenderer.invoke('save-file-as', content, suggestedName),
  // v1.1.0：获取应用信息（关于对话框使用）
  getAppInfo: () => ipcRenderer.invoke('get-app-info'),
  // v1.1.0：使用系统默认浏览器打开外部链接（避免在 Electron 内部打开）
  openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
  // v1.1.0：强制关闭窗口（跳过未保存检查）
  forceCloseWindow: () => ipcRenderer.invoke('force-close-window'),
  // v1.1.0：监听主进程的关闭请求（Alt+F4 / 系统关闭时触发）
  // v1.1.3 修复 Bug M-2：返回移除函数，避免 ipcRenderer.on 监听器累积
  // 根因：ipcRenderer.on() 每次调用都注册新监听器，useEffect 重新执行时旧监听器不会被移除，
  //       导致 loadFileFromExternal 被多次调用，且旧监听器闭包捕获过期 state 触发误弹窗
  onRequestClose: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('request-close', listener)
    return () => ipcRenderer.removeListener('request-close', listener)
  },
  // v1.1.1：监听主进程的"在已有窗口加载文件"请求（双击文件时复用已有窗口）
  // v1.1.3 修复 Bug M-2：返回移除函数，避免监听器累积（同上）
  onLoadFileInWindow: (callback: (filePath: string) => void) => {
    const listener = (_e: IpcRendererEvent, filePath: string) => callback(filePath)
    ipcRenderer.on('load-file-in-window', listener)
    return () => ipcRenderer.removeListener('load-file-in-window', listener)
  },
  // v1.1.1：打开日志文件夹（设置界面"打开日志文件夹"按钮）
  openLogsFolder: () => ipcRenderer.invoke('open-logs-folder'),
  // v1.2.0 #7：在系统资源管理器中显示文件所在文件夹（高亮选中文件）
  showFileInFolder: (filePath: string) => ipcRenderer.invoke('show-file-in-folder', filePath),
  // v1.1.1：获取日志存储路径（设置界面显示）
  getLogsPath: () => ipcRenderer.invoke('get-logs-path'),
  // v1.1.1：渲染进程写入错误日志（前端 window.onerror 捕获后通过 IPC 发送）
  writeErrorLog: (message: string) => ipcRenderer.invoke('write-error-log', message),

  // ===== v1.3.0 需求 2：文件外部变更 =====
  // 读取最新文件内容（外部变更弹窗"重载"按钮调）
  reloadFile: (filePath: string) => ipcRenderer.invoke('reload-file', filePath),
  // 监听主进程发来的"文件被外部修改"事件
  onFileExternalChange: (callback: (info: { filePath: string; eventType: string }) => void) => {
    const listener = (_e: IpcRendererEvent, info: { filePath: string; eventType: string }) => callback(info)
    ipcRenderer.on('file:external-change', listener)
    return () => ipcRenderer.removeListener('file:external-change', listener)
  },

  // ===== v1.3.0 需求 3：历史打开文件记录 =====
  addRecentFile: (filePath: string, preview: string) => ipcRenderer.invoke('add-recent-file', filePath, preview),
  getRecentFiles: () => ipcRenderer.invoke('get-recent-files'),
  clearRecentFiles: () => ipcRenderer.invoke('clear-recent-files'),

  // ===== 调试日志 IPC 方法 =====
  writeDebugLog: (message: string) => ipcRenderer.invoke('write-debug-log', message),
  readDebugLog: () => ipcRenderer.invoke('read-debug-log'),
  clearDebugLog: () => ipcRenderer.invoke('clear-debug-log'),
})
