import { describe, it, expect } from 'vitest'
import { sortNotes, isExpiringSoon, getDraftTtlMs, type SortBy } from '../src/lib/notes'
import type { NoteIndexEntry } from '../src/types'

const DAY = 24 * 60 * 60 * 1000

function entry(partial: Partial<NoteIndexEntry> & { id: string }): NoteIndexEntry {
  return {
    title: partial.title ?? partial.id,
    type: partial.type ?? 'draft',
    color: partial.color ?? 'default',
    tags: partial.tags ?? [],
    workspace: partial.workspace ?? '',
    updatedAt: partial.updatedAt ?? new Date().toISOString(),
    expiresAt: partial.expiresAt === undefined ? new Date(Date.now() + 3 * DAY).toISOString() : partial.expiresAt,
    ...partial,
  }
}

describe('sortNotes', () => {
  const t = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()

  it('按更新时间倒序（默认）：最新在前', () => {
    const list = [entry({ id: 'a', updatedAt: t(30) }), entry({ id: 'b', updatedAt: t(1) }), entry({ id: 'c', updatedAt: t(10) })]
    expect(sortNotes(list, 'updated').map((e) => e.id)).toEqual(['b', 'c', 'a'])
  })

  it('按标题：中文用 locale 排序，不区分大小写', () => {
    const list = [entry({ id: 'a', title: 'zeta' }), entry({ id: 'b', title: 'Alpha' }), entry({ id: 'c', title: 'beta' })]
    expect(sortNotes(list, 'title').map((e) => e.id)).toEqual(['b', 'c', 'a'])
  })

  it('按颜色：按固定色序，未登记的颜色排在最后', () => {
    const list = [entry({ id: 'a', color: 'blue' }), entry({ id: 'b', color: 'red' }), entry({ id: 'c', color: 'default' })]
    expect(sortNotes(list, 'color').map((e) => e.id)).toEqual(['b', 'a', 'c'])
  })

  it('置顶的笔记在任何排序方式下都排在最前', () => {
    const list = [
      entry({ id: 'old-pinned', updatedAt: t(999), pinned: true }),
      entry({ id: 'newest', updatedAt: t(1) }),
      entry({ id: 'old', updatedAt: t(500) }),
    ]
    for (const by of ['updated', 'title', 'color'] as SortBy[]) {
      expect(sortNotes(list, by)[0].id).toBe('old-pinned')
    }
  })

  it('置顶之间仍按所选方式排序（二级排序稳定）', () => {
    const list = [
      entry({ id: 'p-old', updatedAt: t(500), pinned: true }),
      entry({ id: 'p-new', updatedAt: t(2), pinned: true }),
      entry({ id: 'plain', updatedAt: t(1) }),
    ]
    expect(sortNotes(list, 'updated').map((e) => e.id)).toEqual(['p-new', 'p-old', 'plain'])
  })

  it('不修改传入的数组', () => {
    const list = [entry({ id: 'a', updatedAt: t(30) }), entry({ id: 'b', updatedAt: t(1) })]
    const copy = [...list]
    sortNotes(list, 'updated')
    expect(list).toEqual(copy)
  })

  it('空列表与单元素', () => {
    expect(sortNotes([], 'updated')).toEqual([])
    expect(sortNotes([entry({ id: 'only' })], 'title').map((e) => e.id)).toEqual(['only'])
  })
})

describe('isExpiringSoon：草稿 24 小时内过期', () => {
  it('12 小时后过期的草稿 → true', () => {
    expect(isExpiringSoon(entry({ id: 'a', expiresAt: new Date(Date.now() + 12 * 3600_000).toISOString() }))).toBe(true)
  })

  it('3 天后过期的草稿 → false', () => {
    expect(isExpiringSoon(entry({ id: 'a', expiresAt: new Date(Date.now() + 3 * DAY).toISOString() }))).toBe(false)
  })

  it('收藏笔记永不过期 → false', () => {
    expect(isExpiringSoon(entry({ id: 'a', type: 'pin', expiresAt: null }))).toBe(false)
  })

  it('已经过期的草稿 → false（【现状】已过期的不算「即将过期」，由清理流程处理）', () => {
    expect(isExpiringSoon(entry({ id: 'a', expiresAt: new Date(Date.now() - 3600_000).toISOString() }))).toBe(false)
  })

  it('没有 expiresAt 的草稿 → false', () => {
    expect(isExpiringSoon(entry({ id: 'a', expiresAt: null }))).toBe(false)
  })
})

describe('getDraftTtlMs：草稿过期时长', () => {
  it('支持的档位：1/2/3/7/30/365 天', () => {
    for (const d of [1, 2, 3, 7, 30, 365]) {
      expect(getDraftTtlMs(d)).toBe(d * DAY)
    }
  })

  it('不支持的档位回退为默认 3 天', () => {
    for (const d of [0, -1, 5, 14, 100, 366, NaN]) {
      expect(getDraftTtlMs(d)).toBe(3 * DAY)
    }
  })
})
