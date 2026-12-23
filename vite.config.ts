import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'
import renderer from 'vite-plugin-electron-renderer'

// 发布渠道：构建时设置环境变量 ONCEPAD_CHANNEL=test 生成「测试版」，否则为正式版。
// 测试版与正式版并存（独立应用标识、独立数据目录、不抢全局快捷键、不注册文件关联与开机自启）。
// 渠道以构建期常量 __ONCEPAD_CHANNEL__ 的形式注入，主进程、预加载脚本、渲染进程三处都要注入——
// vite-plugin-electron 为 main/preload 单独建立构建配置，不会继承根配置里的 define。
// 说明文档：docs/测试版通道.md
const APP_CHANNEL = process.env.ONCEPAD_CHANNEL === 'test' ? 'test' : 'stable'
const channelDefine = { __ONCEPAD_CHANNEL__: JSON.stringify(APP_CHANNEL) }

export default defineConfig({
  // 渲染进程
  define: channelDefine,
  build: {
    outDir: 'dist-renderer',
  },
  plugins: [
    react(),
    electron([
      {
        entry: 'electron/main.ts',
        onstart(args) {
          args.startup()
        },
        vite: {
          define: channelDefine,
          build: {
            rollupOptions: {
              external: ['font-list', 'uuid'],
            },
          },
        },
      },
      {
        entry: 'electron/preload.ts',
        onstart(args) {
          args.reload()
        },
        vite: {
          define: channelDefine,
        },
      },
    ]),
    renderer(),
  ],
})
