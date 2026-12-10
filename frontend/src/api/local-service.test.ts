// @ts-nocheck
/**
 * 样品追溯 / 分析交接 关键链路断言测试
 *
 * 覆盖本次修复的行为：
 * 1. 查询过滤按完整编号精确匹配：S-1 不带出 S-10
 * 2. 确认交接必须能对回已签收（已确认）的追溯节点，否则拦截
 * 3. 跨模块核对同样精确匹配，开头相同的其他编号不能带入
 * 4. 已撤回的旧节点是终态，只留回执可查，不能再办理
 * 5. 本地数据层每次读取最新 localStorage，交班人的撤回/补录对接班人可见
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { listRows, saveRows, storageKey } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import { createEntry, filterRows, listEntries, runAction } from './local-service'

function makeRow(overrides: Partial<EntryRow> & Record<string, unknown>): EntryRow {
  return {
    id: overrides.id ?? 1,
    status: overrides.status ?? '待确认',
    pending: overrides.pending ?? true,
    abnormal: overrides.abnormal ?? false,
    ...overrides,
  } as EntryRow
}

function seedTraceAndHandover() {
  saveRows('trace', [
    makeRow({ id: 1, status: '已撤回', pending: false, '样品编号': 'S-1', '流转节点': 'N1', '登记编号': 'TRAC-0001', '负责人': '张三' }),
    makeRow({ id: 2, status: '待确认', '样品编号': 'S-1', '流转节点': 'N2', '登记编号': 'TRAC-0002', '负责人': '李四' }),
    makeRow({ id: 3, status: '已确认', pending: false, '样品编号': 'S-10', '流转节点': 'N1', '登记编号': 'TRAC-0003', '负责人': '王五' }),
  ])
  saveRows('handover', [
    makeRow({ id: 1, status: '待确认', '交班人员': '张三', '接班人员': '赵六', '待检样品': 'S-1', '登记编号': 'H-1' }),
  ])
}

beforeEach(() => {
  window.localStorage.clear()
})

describe('filterRows 完整编号精确匹配', () => {
  it('查 S-1 不应带出 S-10、S-100、S-11 等开头相同的记录', () => {
    const rows = ['S-1', 'S-10', 'S-100', 'S-11', 'S-2'].map((no, i) =>
      makeRow({ id: i + 1, '样品编号': no }),
    )
    const matched = filterRows(rows, { '样品编号': 'S-1' })
    expect(matched.map((row) => row['样品编号'])).toEqual(['S-1'])
  })

  it('条件前后有空格时仍按完整编号匹配', () => {
    const rows = [makeRow({ id: 1, '样品编号': 'S-1' }), makeRow({ id: 2, '样品编号': 'S-10' })]
    expect(filterRows(rows, { '样品编号': '  S-1  ' }).map((row) => row.id)).toEqual([1])
  })

  it('256 笔流转记录中按完整编号只定位同一样品的节点', () => {
    const rows = Array.from({ length: 256 }, (_, i) =>
      makeRow({
        id: i + 1,
        '样品编号': i === 255 ? 'S-1' : `S-1${String(i % 10)}`,
        '流转节点': i === 255 ? 'N2' : `N${i}`,
      }),
    )
    const matched = filterRows(rows, { '样品编号': 'S-1' })
    expect(matched.length).toBe(1)
    expect(matched[0].id).toBe(256)
    expect(matched[0]['流转节点']).toBe('N2')
  })

  it('listEntries 走同一套精确过滤', () => {
    seedTraceAndHandover()
    const page = listEntries('trace', { '样品编号': 'S-1' })
    expect(page.total).toBe(2)
    expect(page.items.every((row) => row['样品编号'] === 'S-1')).toBe(true)
  })
})

describe('分析交接确认交接的签收门槛', () => {
  it('只查得到样品、尚无实际签收时不能确认', () => {
    seedTraceAndHandover()
    const result = runAction('handover', 1, '确认交接')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('S-1')
    expect(result.message).toContain('签收')
    expect(listRows('handover')[0].status).toBe('待确认')
  })

  it('已撤回的旧节点不算实际签收', () => {
    saveRows('trace', [
      makeRow({ id: 1, status: '已撤回', pending: false, '样品编号': 'S-1', '流转节点': 'N1' }),
    ])
    saveRows('handover', [makeRow({ id: 1, '待检样品': 'S-1' })])
    expect(runAction('handover', 1, '确认交接').ok).toBe(false)
  })

  it('开头相同的其他编号已签收也不能带入本次交接', () => {
    saveRows('trace', [
      makeRow({ id: 3, status: '已确认', pending: false, '样品编号': 'S-10', '流转节点': 'N1' }),
    ])
    saveRows('handover', [makeRow({ id: 1, '待检样品': 'S-1' })])
    expect(runAction('handover', 1, '确认交接').ok).toBe(false)
  })

  it('签收 N2 后确认交接通过，回执对回签收节点、签收人与签收回执', () => {
    seedTraceAndHandover()
    const sign = runAction('trace', 2, '记录追溯')
    expect(sign.ok).toBe(true)
    expect(listRows('trace')[1].status).toBe('已确认')

    const confirm = runAction('handover', 1, '确认交接')
    expect(confirm.ok).toBe(true)
    expect(confirm.message).toContain('签收节点「N2」')
    expect(confirm.message).toContain('签收人「李四」')
    expect(confirm.message).toContain('签收回执「TRAC-0002」')
    expect(listRows('handover')[0].status).toBe('已确认')
  })

  it('待检样品为空的交接单不能确认', () => {
    saveRows('handover', [makeRow({ id: 1, '待检样品': '' })])
    expect(runAction('handover', 1, '确认交接').ok).toBe(false)
  })
})

describe('已撤回节点是终态', () => {
  it('已撤回的旧节点不能再办理，原回执保持可查', () => {
    seedTraceAndHandover()
    const result = runAction('trace', 1, '记录追溯')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('已撤回')
    const oldNode = listRows('trace')[0]
    expect(oldNode.status).toBe('已撤回')
    expect(oldNode['登记编号']).toBe('TRAC-0001')
  })

  it('未签收节点被撤回后，新补的可领节点仍可签收', () => {
    seedTraceAndHandover()
    // 交班人撤回尚未签收的 N2，再补一条新的可领节点 N3
    expect(runAction('trace', 2, '撤回记录').ok).toBe(true)
    const created = createEntry('trace', {
      '样品编号': 'S-1',
      '流转节点': 'N3',
      '当前状态': '待领',
      '登记编号': 'TRAC-0004',
      '负责人': '李四',
    })
    expect(created.ok).toBe(true)
    const n3 = listRows('trace').find((row) => row['流转节点'] === 'N3')
    expect(runAction('trace', Number(n3.id), '记录追溯').ok).toBe(true)
    expect(runAction('handover', 1, '确认交接').ok).toBe(true)
  })
})

describe('本地数据层读取最新持久化内容', () => {
  it('页面外写入 localStorage 的改动，重新查询即可见', () => {
    saveRows('trace', [
      makeRow({ id: 1, status: '待确认', '样品编号': 'S-1', '流转节点': 'N1', '登记编号': 'TRAC-0001' }),
    ])
    // 模拟另一经办在原查询还开着时直接改了持久化数据：撤回未签收的 N1，补了可领节点 N2
    const raw = JSON.parse(window.localStorage.getItem(storageKey()))
    raw.trace[0].status = '已撤回'
    raw.trace.push(
      makeRow({ id: 2, status: '待确认', '样品编号': 'S-1', '流转节点': 'N2', '登记编号': 'TRAC-0002' }),
    )
    window.localStorage.setItem(storageKey(), JSON.stringify(raw))

    const page = listEntries('trace', { '样品编号': 'S-1' })
    expect(page.total).toBe(2)
    const oldNode = page.items.find((row) => row['流转节点'] === 'N1')
    const current = page.items.find((row) => row['流转节点'] === 'N2')
    expect(oldNode.status).toBe('已撤回')
    expect(current.status).toBe('待确认')
    expect(runAction('trace', Number(current.id), '记录追溯').ok).toBe(true)
  })
})
