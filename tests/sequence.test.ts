import { describe, it, expect } from 'vitest'
import { parseListPrefix, nextListPrefix } from '../src/lib/sequence'

// 序号补全的「解析」与「递增」是两段纯函数，这里是它们的行为规格。
// 标注【现状】的用例记录的是当前实现的真实行为；标【现状·缺陷】的是已确认的缺陷（批次 5 重做时修正，届时翻转预期即为验收）；
// 重做时这些用例就是回归清单：改变行为的diff必须是有意的。

describe('parseListPrefix：从行文本里识别序号前缀', () => {
  const cases: Array<[string, string | null, string?]> = [
    // —— 阿拉伯数字 ——
    ['1. 内容', '1. '],
    ['12. 内容', '12. '],
    ['1.内容', '1. '], // 无空格写法也识别，返回时补上空格
    ['1) 内容', '1) '],
    ['12) 内容', '12) '],
    // —— 圆圈数字 ——
    ['① 内容', '① '],
    ['⑳ 内容', '⑳ '],
    ['㉑ 内容', '㉑ '],
    ['㊿ 内容', '㊿ '],
    // —— 中文数字 ——
    ['一、内容', '一、 '],
    ['一，内容', '一， '],
    ['一. 内容', '一. '],
    ['一 内容', '一 '],
    ['十、内容', '十、 '],
    ['二十一、内容', '二十一、 '],
    // ——「第」/「其」前缀 ——
    ['第一、内容', '第一、 '],
    ['第一 内容', '第一 '],
    ['其一、内容', '其一、 '],
    // —— 字母 ——
    ['a. 内容', 'a. '],
    ['A. 内容', 'A. '],
    ['a) 内容', 'a) '],
    // —— 项目符号 ——
    ['- 内容', '- '],
    ['* 内容', '* '],
    ['+ 内容', '+ '],
    // —— 带缩进 ——【现状】缩进被丢弃：parseListPrefix 内部 trimStart() 后只返回序号本身。
    //    这是「嵌套列表续行后顶格」的根因之一（批次 5 重做时修正，届时把预期改回带缩进）。
    ['  - 内容', '- '],
    ['    1. 内容', '1. '],
    // —— 不应识别 ——
    ['', null],
    ['   ', null],
    ['普通文本', null],
    ['1.5 是小数不是序号', null],
    ['2026.12.23 是日期', null], // 日期不会被误判（正则要求序号后面不能紧跟数字）
    ['1.. 内容', null],
    ['v1.2 版本号', null],
    ['3.14', null],
  ]
  for (const [input, expected] of cases) {
    const label = input === '' ? '(空串)' : input
    it(`${JSON.stringify(label)} → ${expected === null ? '不识别' : JSON.stringify(expected)}`, () => {
      expect(parseListPrefix(input)).toBe(expected)
    })
  }
})

describe('parseListPrefix：边界行为', () => {
  it('日期与版本号不会被误判为序号', () => {
    expect(parseListPrefix('2026.12.23 是日期')).toBeNull()
    expect(parseListPrefix('v1.2 版本号')).toBeNull()
    expect(parseListPrefix('1.5 是小数')).toBeNull()
  })

  it('【现状·缺陷】前导缩进被丢弃——嵌套列表续行后会顶格', () => {
    expect(parseListPrefix('    - 内容')).toBe('- ')
    expect(parseListPrefix('    1. 内容')).toBe('1. ')
  })

  it('"一 内容"（中文数字 + 空格）会匹配，以「一」开头的普通句子不会', () => {
    expect(parseListPrefix('一起吃饭吧')).toBeNull()
    expect(parseListPrefix('一 会就散')).toBe('一 ')
  })
})

describe('nextListPrefix：生成下一个序号', () => {
  const cases: Array<[string, string | null]> = [
    ['1. ', '2. '],
    ['9. ', '10. '],
    ['99. ', '100. '],
    ['1) ', '2) '],
    ['① ', '② '],
    ['⑲ ', '⑳ '],
    ['⑳ ', '㉑ '],
    ['㉟ ', '㊱ '],
    ['㊾ ', '㊿ '],
    ['㊿ ', '51. '], // 超过 ㊿ 降级为阿拉伯数字
    ['一、 ', '二、 '],
    ['九、 ', '十、 '],
    ['十、 ', '十一、 '],
    ['十九、 ', '二十、 '],
    ['二十、 ', '二十一、 '],
    ['九十八、 ', '九十九、 '],
    ['九十九、 ', null], // 上限 99
    ['一， ', '二， '], // 保留原分隔符
    ['一. ', '二. '],
    ['一 ', '二 '],
    ['第一、 ', '第二、 '],
    ['第一 ', '第二 '],
    ['其一、 ', '其二、 '],
    ['a. ', 'b. '],
    ['y. ', 'z. '],
    ['z. ', null], // 字母到 z 终止
    ['A. ', 'B. '],
    ['Z. ', null],
    ['a) ', 'b) '],
    ['- ', '- '],
    ['* ', '* '],
    ['+ ', '+ '],
    // 无法生成
    ['普通', null],
    ['', null],
  ]
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} → ${expected === null ? '无法生成' : JSON.stringify(expected)}`, () => {
      expect(nextListPrefix(input)).toBe(expected)
    })
  }
})

describe('nextListPrefix：【现状·缺陷】带缩进的前缀直接返回 null', () => {
  it('缩进 + 数字序号', () => {
    expect(nextListPrefix('  1. ')).toBeNull()
  })
  it('缩进 + 项目符号', () => {
    expect(nextListPrefix('    - ')).toBeNull()
  })
})

describe('parse → next 串联：模拟一次回车续行', () => {
  const cases: Array<[string, string]> = [
    ['1. 第一项', '2. '],
    ['  2. 缩进项', '3. '], // 【现状】缩进丢失
    ['三、中文', '四、 '],
    ['③ 圆圈', '④ '],
    ['- 无序', '- '],
    ['第五、带前缀', '第六、 '],
  ]
  for (const [line, expected] of cases) {
    it(`${JSON.stringify(line)} 续行为 ${JSON.stringify(expected)}`, () => {
      const prefix = parseListPrefix(line)
      expect(prefix).not.toBeNull()
      expect(nextListPrefix(prefix!)).toBe(expected)
    })
  }
})
