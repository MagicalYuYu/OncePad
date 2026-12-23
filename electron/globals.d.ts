// 主进程全局类型声明（当前 electron/ 目录不在 tsconfig 的检查范围内，这里先行声明，供批次 1 纳入类型检查时使用）

/** 构建期常量：由 vite.config.ts 的 define 注入；ONCEPAD_CHANNEL=test 时为 'test'，否则为 'stable'。 */
declare const __ONCEPAD_CHANNEL__: 'stable' | 'test'
