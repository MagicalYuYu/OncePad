// 现版（v1.3.2 架构）性能基线：在真实运行的渲染进程里量 IPC 往返与列表 DOM 规模。
// 由 bench-baseline.sh 调用；只读，不修改应用代码。
//
// 用法：node scripts/dev/bench-baseline.mjs <cdp-port> <条数>
import { evaluate } from './cdp.mjs'

const port = Number(process.argv[2])
const count = Number(process.argv[3] || 1000)

// 在页面里计时：每个场景跑 reps 次取中位数，避免首次调用的抖动
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}
const fmt = (ms) => (ms >= 100 ? `${ms.toFixed(0)}` : ms.toFixed(1)).padStart(7)

async function timeIpc(expression, reps = 5) {
  const samples = await evaluate(
    port,
    `(async () => {
      const out = []
      for (let i = 0; i < ${reps}; i++) {
        const t0 = performance.now()
        await ${expression}
        out.push(performance.now() - t0)
      }
      return out
    })()`
  )
  return median(samples)
}

// 等到列表里出现第 n 个条目（或超时）
async function waitForItems(n, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const c = await evaluate(port, "document.querySelectorAll('.notes-content .note-item').length")
    if (c >= Math.min(n, 1)) return c
    await new Promise((r) => setTimeout(r, 200))
  }
  return -1
}

console.log(`\n===== 现版性能基线（${count.toLocaleString()} 条草稿）=====`)

// ---- 1. 打开面板 + 列表渲染 ----
await evaluate(port, "document.querySelector('.btn.btn-notes').click(); true")
const t0 = Date.now()
const items = await waitForItems(1, 60000)
await new Promise((r) => setTimeout(r, 1500)) // 等渲染稳定
const dom = await evaluate(port, 'document.querySelectorAll("*").length')
const itemDom = await evaluate(port, "document.querySelectorAll('.notes-content .note-item').length")
console.log(`打开笔记面板至列表出现        ${String(Date.now() - t0).padStart(6)} ms`)
console.log(`列表条目 DOM 数               ${String(itemDom).padStart(7)}  （渲染出的 .note-item）`)
console.log(`整页 DOM 节点总数             ${String(dom).padStart(7)}  （web.dev：>800 警告、>1400 不合格）`)

// ---- 2. IPC：取全表 / 全文搜索 / 保存 ----
const tGet = await timeIpc("window.electronAPI.getNotes({ type: 'draft' })")
console.log(`get-notes 取全表（中位数）     ${fmt(tGet)} ms`)

// 搜索一个不会命中任何标题、但会在正文里出现的词 → 走「逐文件读盘」分支
const tSearchMiss = await timeIpc("window.electronAPI.searchNotes('基准测试正文命中词')", 3)
console.log(`search-notes 全文搜索（中位数）${fmt(tSearchMiss)} ms  ← 逐文件读盘路径`)
const tSearchHit = await timeIpc("window.electronAPI.searchNotes('草稿')", 3)
console.log(`search-notes 标题命中（中位数） ${fmt(tSearchHit)} ms  ← 标题命中即返回`)

// 保存一篇已有笔记（内容不变）：走 saveNote 的「读索引 → 改一条 → 写索引」
const anyId = await evaluate(port, "window.electronAPI.getNotes({ type: 'draft' }).then(l => l[l.length - 1].id)")
const tSave = await evaluate(
  port,
  `(async () => {
    const note = await window.electronAPI.getNote(${JSON.stringify(anyId)})
    const out = []
    for (let i = 0; i < 3; i++) {
      note.updatedAt = new Date().toISOString()
      const t0 = performance.now()
      await window.electronAPI.saveNote(note)
      out.push(performance.now() - t0)
    }
    return out
  })()`
).then(median)
console.log(`save-note 保存一篇（中位数）  ${fmt(tSave)} ms  ← 含重写整个 index.json`)

// ---- 3. 关闭面板 ----
await evaluate(port, "document.querySelector('.btn.btn-notes').click(); true")

// 机器可读的一行，便于跨版本比较
console.log(
  `\nBENCH_JSON ${JSON.stringify({ count, itemsRendered: itemDom, domNodes: dom, getNotesMs: +tGet.toFixed(1), searchMissMs: +tSearchMiss.toFixed(1), searchHitMs: +tSearchHit.toFixed(1), saveNoteMs: +tSave.toFixed(1) })}`
)
