/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: {
    action: string
    source: string
    /** 本模块记录上用来对外的字段（如交接单的「待检样品」） */
    match_field: string
    /** 来源模块上参与比对的字段，缺省时与 match_field 同名 */
    source_match_field?: string
    source_status: string
    /** block：命中即拦截（旧语义）；require：来源模块没有达标记录就拦截 */
    mode?: 'block' | 'require'
    /** require 通过后要写进回执的来源记录字段：展示名 → 来源字段名 */
    receipt_fields?: Record<string, string>
    message: string
  } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
