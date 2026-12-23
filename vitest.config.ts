import { defineConfig } from 'vitest/config'

// 单元测试配置。只覆盖纯逻辑模块与 MD 渲染管线，不启动 Electron；
// 需要运行应用的验证走 scripts/dev/ 下的无头冒烟与基准脚本。
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // 需要 DOM 的测试在文件头用 // @vitest-environment jsdom 单独指定
  },
})
