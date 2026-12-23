// 极简 CDP 求值工具：连接 Electron 的远程调试端口，在页面里执行一段表达式并返回结果。
// 仅依赖 Node 22 内置的 fetch 与 WebSocket，不引入第三方依赖。
//
// 用法（命令行）：
//   node scripts/dev/cdp.mjs <port> '<表达式>'
// 用法（作为模块）：
//   import { evaluate, waitForPage } from './cdp.mjs'
//
// 注意：所有等待都有超时。对方可能在响应前直接关闭连接（例如被 DevTools 的 Origin 校验拒绝），
// 这种情况必须当成失败而不是无限等待。

import { pathToFileURL } from 'node:url'

/** 请求序号：进程内自增，保证是 32 位整数 */
let requestSeq = 0

/** 调试日志：设置环境变量 ONCEPAD_CDP_DEBUG=1 时把每一步打到 stderr */
const debug = (...args) => {
  if (process.env.ONCEPAD_CDP_DEBUG) console.error('[cdp]', ...args)
}

/** 轮询直到 CDP 端点出现 page 类型的目标；超时返回 null。 */
export async function waitForPage(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(3000) })
      if (res.ok) {
        const page = (await res.json()).find((t) => t.type === 'page')
        if (page) { debug('找到 page 目标', page.url); return page }
      }
    } catch {
      // 端点尚未就绪
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  return null
}

/** 在页面主上下文里执行表达式（awaitPromise + returnByValue），返回 JSON 可序列化的值。 */
export function evaluate(port, expression, timeoutMs = 15000) {
  return new Promise(async (resolve, reject) => {
    const page = await waitForPage(port)
    if (!page) {
      reject(new Error(`CDP 端口 ${port} 上没有 page 目标`))
      return
    }
    debug('创建 WebSocket，id =', requestSeq + 1)
    const ws = new WebSocket(page.webSocketDebuggerUrl)
    // DevTools 协议要求 id 是 32 位整数（用 Date.now() 这类大数会被拒绝），这里用自增序号。
    const id = ++requestSeq
    let settled = false
    const finish = (fn, arg) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        ws.close()
      } catch {
        // 已关闭
      }
      fn(arg)
    }
    const timer = setTimeout(
      () => finish(reject, new Error(`CDP 求值超时（${timeoutMs}ms）：${expression.slice(0, 80)}`)),
      timeoutMs
    )
    // 事件处理器必须在 open 之前挂好
    ws.onopen = () => {
      debug('EVENT open')
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }))
    }
    ws.onerror = (e) => { debug('EVENT error', e?.message); finish(reject, new Error(`CDP WebSocket 错误：${e?.message || e?.error?.message || '未知'}`)) }
    ws.onclose = (e) => { debug('EVENT close', e.code); finish(reject, new Error(`CDP WebSocket 在收到响应前被关闭（code ${e.code}）`)) }
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data)
      debug('EVENT message', JSON.stringify(msg).slice(0, 120))
      // 被拒绝的请求（例如 id 非法）会收到一条不带 id 的错误响应，必须当失败处理，不能忽略
      if (msg.id !== id) {
        if (msg.error) finish(reject, new Error(`CDP 返回错误：${JSON.stringify(msg.error)}`))
        return
      }
      if (msg.error) {
        finish(reject, new Error(JSON.stringify(msg.error)))
      } else if (msg.result.exceptionDetails) {
        const detail = msg.result.exceptionDetails
        finish(reject, new Error(detail.exception?.description || detail.text || JSON.stringify(detail)))
      } else {
        finish(resolve, msg.result.result.value)
      }
    }
  })
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [port, expression] = process.argv.slice(2)
  if (!port || !expression) {
    console.error("用法：node scripts/dev/cdp.mjs <port> '<表达式>'")
    process.exit(2)
  }
  try {
    debug('命令行入口：开始求值')
    const value = await evaluate(Number(port), expression)
    debug('命令行入口：拿到结果，准备输出')
    console.log(JSON.stringify(value))
    debug('命令行入口：已输出')
  } catch (e) {
    console.error(`求值失败：${e.message}`)
    process.exit(1)
  }
}
