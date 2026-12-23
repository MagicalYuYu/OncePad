// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from 'vitest'
import createDOMPurify from 'dompurify'
import MarkdownIt from 'markdown-it'

// MD 渲染管线的行为规格。这里不走 Electron，而是在 jsdom 里复现 src/lib/markdown.ts 的同一套配置，
// 对渲染结果做断言。标注【现状·缺陷】的用例记录的是 v1.3.2 的真实输出（批次 6 修复时翻转预期即为验收）。
//
// 注意：这是「同配置复现」而不是直接 import 产品模块——产品模块依赖浏览器全局的 DOMPurify，
// 直接引入会让测试耦合进打包环境。若日后 src/lib/markdown.ts 的配置变了，这里的 md 配置必须同步。

const PAGE_URL = 'file:///C:/Program%20Files/OncePad/resources/app.asar/dist-renderer/index.html'
const MD_FILE_URL = 'file:///D:/Notes/proj/doc.md'

let md: MarkdownIt
let purify: (html: string) => string

beforeAll(() => {
  md = new MarkdownIt({ breaks: true, html: false, linkify: true })
  const domPurify = createDOMPurify(window)
  purify = (html) => domPurify.sanitize(html, { ADD_ATTR: ['data-source-line'] }) as string
})

const render = (src: string) => purify(md.render(src))
const srcOf = (html: string) => /<img[^>]*\bsrc="([^"]*)"/.exec(html)?.[1] ?? null

describe('图片：三种写法在管线各层的去向（2026-12-22 探针实证的行为规格）', () => {
  it('相对路径：两道净化都放行——但会被按「应用页面目录」解析，而不是 MD 所在目录【现状·缺陷】', () => {
    const html = render('![x](./img/a.png)')
    const src = srcOf(html)
    expect(src).toBe('./img/a.png')
    // 用户期望的地址：基于 MD 文件所在目录
    const expected = new URL('./img/a.png', MD_FILE_URL).href
    // 实际会被解析成的地址：基于页面自身
    const actual = new URL(src!, PAGE_URL).href
    expect(actual).not.toBe(expected)
    expect(actual).toContain('/app.asar/dist-renderer/img/a.png')
  })

  it('file:// 绝对路径：在 markdown-it 的 validateLink 处就被拦截，原样当文字输出【现状·缺陷】', () => {
    const html = render('![](file:///D:/Notes/proj/img/a.png)')
    expect(html).not.toContain('<img')
    expect(html).toContain('![](file:///D:/Notes/proj/img/a.png)')
  })

  it('Windows 盘符路径：反斜杠被转义成 %5C，随后 DOMPurify 删掉 src，只剩空 img【现状·缺陷】', () => {
    const raw = md.render('![](D:\\Notes\\proj\\img\\a.png)')
    expect(srcOf(raw)).toBe('D:%5CNotes%5Cproj%5Cimg%5Ca.png')
    const html = purify(raw)
    expect(html).toContain('<img')
    expect(srcOf(html)).toBeNull()
  })

  it('https 网络图片：正常放行', () => {
    expect(srcOf(render('![](https://example.com/a.png)'))).toBe('https://example.com/a.png')
  })

  it('data: 图片：只放行 gif/png/jpeg/webp（svg 被拦）', () => {
    expect(srcOf(render('![](data:image/png;base64,iVBORw0KGgo=)'))).toBe('data:image/png;base64,iVBORw0KGgo=')
    const svg = render('![](data:image/svg+xml;base64,PHN2Zz4=)')
    expect(srcOf(svg)).toBeNull()
  })

  it('javascript: 之类的危险协议被拦截', () => {
    expect(srcOf(render('![](javascript:alert(1))'))).toBeNull()
    const a = render('[x](javascript:alert(1))')
    expect(a).not.toContain('href="javascript')
  })
})

describe('基础语法：当前可用的能力', () => {
  const ok: Array<[string, string, RegExp]> = [
    ['表格', '| a | b |\n|---|---|\n| 1 | 2 |', /<table>/],
    ['删除线', '~~x~~', /<s>x<\/s>/],
    ['嵌套列表', '- a\n  - b', /<li>a\s*<ul>\s*<li>b<\/li>/],
    ['行尾两空格的硬换行', 'a  \nb', /a<br>\s*b/],
    ['裸 URL 自动链接', 'https://example.com', /<a href="https:\/\/example\.com">/],
    ['尖括号自动链接', '<https://example.com>', /<a href="https:\/\/example\.com">/],
    ['标题', '# 标题', /<h1>标题<\/h1>/],
    ['引用', '> 引用', /<blockquote>/],
    ['代码块（不高亮）', '```js\nconst a = 1\n```', /<pre><code class="language-js">/],
  ]
  for (const [name, src, re] of ok) {
    it(name, () => {
      expect(render(src)).toMatch(re)
    })
  }

  it('【现状·取舍】breaks:true —— 单个回车也会变成 <br>（CommonMark 与 VS Code 预览默认都当作软换行）', () => {
    expect(render('a\nb')).toMatch(/a<br>\s*b/)
  })
})

describe('兼容性缺口：当前不支持或渲染错误的语法【现状·缺陷】', () => {
  it('YAML frontmatter 被渲染成「一条横线 + 一个大标题」', () => {
    const html = render('---\ntitle: 我的文档\n---\n\n# 正文')
    expect(html).toMatch(/^<hr>\s*<h2>title: 我的文档<\/h2>/)
    expect(html).toContain('<h1>正文</h1>')
  })

  it('脚注被渲染成一个乱码链接', () => {
    const html = render('正文[^1]\n\n[^1]: 注释内容')
    expect(html).toContain('<a href="%E6%B3%A8%E9%87%8A%E5%86%85%E5%AE%B9">^1</a>')
    expect(html).not.toMatch(/<sup|class="footnotes?"/)
  })

  const missing: Array<[string, string, RegExp]> = [
    ['任务列表', '- [ ] 买菜', /<input|checkbox/],
    ['==高亮==', '==高亮==', /<mark>/],
    ['下标', 'H~2~O', /<sub>/],
    ['上标', 'x^2^', /<sup>/],
    ['++插入++', '++插入++', /<ins>/],
    ['定义列表', '术语\n: 定义', /<dl>/],
    ['缩写', '*[HTML]: 超文本\n\nHTML', /<abbr/],
    ['emoji 短代码', ':smile:', /😀/],
    ['标题锚点 id', '# 标题', /<h1[^>]*\sid=/],
    ['TOC', '[TOC]\n\n# 一', /<a[^>]*href="#/],
    ['数学公式', '$x^2$', /katex|<math/],
    ['Mermaid', '```mermaid\ngraph TD\n```', /<svg|class="mermaid"/],
  ]
  for (const [name, src, re] of missing) {
    it(`${name}：不支持`, () => {
      expect(render(src)).not.toMatch(re)
    })
  }

  it('代码块没有语法高亮 span', () => {
    expect(render('```js\nconst a = 1\n```')).not.toMatch(/<span class="token|hljs-/)
  })

  it('原始 HTML 被转义成纯文本（html:false）', () => {
    expect(render('<b>粗</b>')).toContain('&lt;b&gt;粗&lt;/b&gt;')
  })
})

describe('安全：XSS 防护', () => {
  it('script 标签被清除', () => {
    expect(render('text <script>alert(1)</script> more')).not.toContain('<script')
  })

  // 判定「属性注入是否成功」不能在 HTML 源码里 grep 关键字——被编码进属性值里的同样文字是无害的
  // （如 alt="x&quot; onerror=&quot;alert(1)" 只是 alt 文本）。正确做法：解析成 DOM，看真正出现了哪些属性名。
  function attributeNames(html: string, selector: string): string[] {
    const d = document.createElement('div')
    d.innerHTML = html
    return [...(d.querySelector(selector)?.attributes ?? [])].map((a) => a.name.toLowerCase()).sort()
  }
  const EVENT_ATTR = /^on/i

  it('图片属性注入：载荷只落在 alt 的值里，不产生新属性', () => {
    const html = render('![x" onerror="alert(1)](https://example.com/a.png)')
    expect(html).toContain('<img')
    const names = attributeNames(html, 'img')
    expect(names).toEqual(['alt', 'src'])
    expect(names.some((n) => EVENT_ATTR.test(n))).toBe(false)
    // 载荷确实到达了属性位置（证明这条用例测到了东西），只是被编码成了文本
    expect(html).toMatch(/alt="x&quot; onerror=/)
  })

  it('链接 title 属性注入：不产生事件属性', () => {
    const html = render('[x](https://example.com "title\" onclick=\"alert(1)")')
    const names = attributeNames(html, 'a')
    expect(names).toContain('href')
    expect(names.some((n) => EVENT_ATTR.test(n))).toBe(false)
  })

  it('把事件属性写进 URL：不产生新属性', () => {
    const html = render('![](https://x/a.png%22%20onerror=%22alert(1))')
    const names = attributeNames(html, 'img')
    expect(names).toEqual(['alt', 'src'])
  })

  it('对照实验：如果净化被绕过，上面的断言确实能抓到（直接喂未净化的 HTML 给解析器）', () => {
    const evil = '<img src="x" onerror="alert(1)">'
    const names = attributeNames(evil, 'img')
    expect(names.some((n) => EVENT_ATTR.test(n))).toBe(true)
  })

  it('净化后仍保留 data-source-line（预览滚动同步依赖它）', () => {
    // 产品代码通过自定义 render rule 加这个属性；此处只验证 DOMPurify 配置放行它
    const html = purify('<h1 data-source-line="3">标题</h1>')
    expect(html).toContain('data-source-line="3"')
  })
})
