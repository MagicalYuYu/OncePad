import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// 语言包一致性护栏。起因：v1.3.2 的 zh-CN.json 比 en.json 少一个键（editor.linkOpenConfirm），
// 靠代码里的硬编码中文兜底才没暴露——切换到其它语言时同样的遗漏就会显示成键名。

const LOCALES = join(__dirname, '../src/locales')
const SRC = join(__dirname, '../src')

/** 读取 JSON 文件并容忍 UTF-8 BOM（Node 的 readFileSync 不认识 Python 的 'utf-8-sig'）。 */
function readJson(path: string): unknown {
  const text = readFileSync(path, 'utf-8').replace(/^\uFEFF/, '')
  return JSON.parse(text)
}

function flatten(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object') Object.assign(out, flatten(v as Record<string, unknown>, key))
    else out[key] = String(v)
  }
  return out
}

const files = readdirSync(LOCALES).filter((f) => f.endsWith('.json')).sort()
const packs: Record<string, Record<string, string>> = {}
for (const f of files) {
  packs[f.replace(/\.json$/, '')] = flatten(readJson(join(LOCALES, f)) as Record<string, unknown>)
}
const en = packs['en']
const KEYS = Object.keys(en).sort()

describe('语言包：结构一致性', () => {
  it('共有 11 种语言', () => {
    expect(files).toHaveLength(11)
  })

  it('以 en.json 为基准，各语言的键集合完全相同', () => {
    for (const [lang, pack] of Object.entries(packs)) {
      const missing = KEYS.filter((k) => !(k in pack))
      const extra = Object.keys(pack).filter((k) => !(k in en))
      expect(missing, `${lang} 缺少的键`).toEqual([])
      expect(extra, `${lang} 多出的键`).toEqual([])
    }
  })

  it('没有空字符串的译文（空值在界面上表现为什么都不显示）', () => {
    for (const [lang, pack] of Object.entries(packs)) {
      const empty = Object.entries(pack).filter(([, v]) => v.trim() === '').map(([k]) => k)
      expect(empty, `${lang} 的空译文`).toEqual([])
    }
  })

  it('译文里的插值占位符与英文一致（如 {{name}}、{{hours}}）', () => {
    const placeholders = (s: string) => (s.match(/\{\{\s*\w+\s*\}\}/g) ?? []).map((p) => p.replace(/\s/g, '')).sort()
    for (const [lang, pack] of Object.entries(packs)) {
      if (lang === 'en') continue
      for (const key of KEYS) {
        expect(placeholders(pack[key]), `${lang}:${key} 的占位符`).toEqual(placeholders(en[key]))
      }
    }
  })

  it('键名是合法的 i18next 路径（不含点号歧义：父子不同时存在）', () => {
    // 例如不能同时有 "a" 与 "a.b"——flatten 后会冲突
    for (const lang of Object.keys(packs)) {
      const raw = readJson(join(LOCALES, `${lang}.json`)) as Record<string, unknown>
      const walk = (o: Record<string, unknown>, prefix: string) => {
        for (const [k, v] of Object.entries(o)) {
          expect(k.includes('.')).toBe(false)
          if (v && typeof v === 'object') walk(v as Record<string, unknown>, prefix)
        }
      }
      walk(raw, '')
    }
  })
})

// 收集渲染层源码里所有 t('...') 的键，与 en.json 比对
function collectSource(): string {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (name === 'locales' || name === 'node_modules') continue
      if (name.endsWith('.ts') || name.endsWith('.tsx')) out.push(readFileSync(p, 'utf-8'))
      else {
        try {
          if (!name.includes('.')) walk(p)
        } catch {
          // 非目录
        }
      }
    }
  }
  walk(SRC)
  return out.join('\n')
}

describe('语言包：代码里用到的键都存在', () => {
  const source = collectSource()
  // 匹配 t('key') / t("key") / t('key', '兜底文案') / i18n.t('key') / t(`key`) 不计（动态键）
  const used = new Set<string>()
  for (const m of source.matchAll(/\bt\(\s*['"]([a-zA-Z0-9_.-]+)['"]/g)) used.add(m[1])

  it('源码里至少能收集到 200 个静态键（确认正则没有失效）', () => {
    expect(used.size).toBeGreaterThan(200)
  })

  it('每个静态键都在 en.json 里（拼错、漏加都会在这里暴露）', () => {
    const unknown = [...used].filter((k) => !(k in en)).sort()
    expect(unknown).toEqual([])
  })
})
