import { seedRecords } from '../domain/records'
import { meta } from './workspace'
import { WORKSPACE_KEY } from './storage'
import type { ClipRef, SlotId } from '../domain/clips'
import type { Item, State } from './types'

// 盲听答卷：老师配置甲乙录音与轮数，系统一次性抽出每轮的 X（身份对听者隐藏）。
// 答卷文档持久化在当前站点的 localStorage，因此同一浏览器的多个窗口共享同一份
// 抽题结果；交卷时用 Web Locks 把“检查是否已交 + 登记记录 + 写回答卷”做成
// 跨窗口临界区，保证两个窗口同时交不同答案时只认先交的一份。

export const SHEETS_KEY = meta.slug + ':sheets:v1'
export const ACTIVE_SHEET_KEY = meta.slug + ':active-sheet:v1'
export const TAB_ID_KEY = meta.slug + ':tab-id:v1'

export type PlayPhase = 'idle' | 'first' | 'interrupted' | 'resume' | 'complete'

export interface ListenEvent {
  id: string
  kind: 'start' | 'disconnect' | 'resume' | 'complete' | 'exclude' | 'restore'
  at: string
  pos: number
  note?: string
}

export interface RoundAttempt {
  index: number
  answer: SlotId | null
  excluded: boolean
  play: PlayPhase
  position: number
  duration: number
  events: ListenEvent[]
  /** 从片段开头起播的次数（首次播放 + 老师主动重听）。 */
  passes: number
  /** 覆盖前半线索区间的起播次数；断点续听不重复计线索。 */
  cluePlays: number
}

export interface AttemptState {
  sheetId: string
  current: number
  rounds: RoundAttempt[]
}

export interface AnswerRow {
  index: number
  x: SlotId
  answer: SlotId | null
  correct: boolean
  excluded: boolean
  passes: number
  cluePlays: number
  events: ListenEvent[]
}

export interface SheetSubmission {
  claimId: string
  tabId: string
  at: string
  valid: number
  correct: number
  omitted: number
  itemId: string
  answers: AnswerRow[]
}

export interface SheetSeedRound {
  index: number
  x: SlotId
}

export interface SheetDoc {
  id: string
  createdAt: string
  listener: string
  comparison: string
  group: string
  roundsTotal: number
  disconnectRatio: number
  slots: Record<SlotId, ClipRef>
  rounds: SheetSeedRound[]
  status: 'active' | 'submitted'
  submission?: SheetSubmission
  updatedAt: string
}

export interface SheetInput {
  listener: string
  comparison: string
  roundsTotal: number
  slots: Record<SlotId, ClipRef>
}

export type SubmitOutcome =
  | { ok: true; submission: SheetSubmission; item: Item; doc: SheetDoc }
  | { ok: false; reason: 'already-submitted'; winner: SheetSubmission; doc: SheetDoc }
  | { ok: false; reason: 'missing' | 'incomplete'; message: string }

type AttemptPayload = {
  rounds: Array<Pick<RoundAttempt, 'index' | 'answer' | 'excluded' | 'events' | 'passes' | 'cluePlays'>>
}

function randomSlot(): SlotId {
  const value = new Uint32Array(1)
  crypto.getRandomValues(value)
  return value[0] % 2 === 0 ? 'A' : 'B'
}

function readRegistry(): Record<string, SheetDoc> {
  try {
    const data = JSON.parse(localStorage.getItem(SHEETS_KEY) ?? '{}')
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
    return data as Record<string, SheetDoc>
  } catch {
    return {}
  }
}

function writeRegistry(registry: Record<string, SheetDoc>) {
  localStorage.setItem(SHEETS_KEY, JSON.stringify(registry))
}

function readWorkspaceState(): State {
  try {
    const data = JSON.parse(localStorage.getItem(WORKSPACE_KEY) ?? 'null') as State | null
    if (data && Array.isArray(data.items) && Array.isArray(data.runs) && Array.isArray(data.handoffs) && ['operator', 'reviewer', 'reader'].includes(data.role)) {
      return data
    }
  } catch {
    // 落到初始样例状态
  }
  return { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator' }
}

export function getTabId(): string {
  try {
    let id = sessionStorage.getItem(TAB_ID_KEY)
    if (!id) {
      id = crypto.randomUUID()
      sessionStorage.setItem(TAB_ID_KEY, id)
    }
    return id
  } catch {
    return 'tab-' + Math.random().toString(36).slice(2, 10)
  }
}

export function sheetLink(id: string, mode: 'teach' | 'listen' = 'teach'): string {
  const query = `sheet=${encodeURIComponent(id)}&mode=${mode}`
  return `${window.location.origin}${window.location.pathname}?${query}`
}

function createSheetWorkspace() {
  let cache: Record<string, SheetDoc> = readRegistry()
  const observers = new Set<() => void>()

  function notify() {
    for (const refresh of observers) refresh()
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', event => {
      if (event.key !== SHEETS_KEY) return
      cache = readRegistry()
      notify()
    })
  }

  return {
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    snapshot(): Record<string, SheetDoc> {
      return cache
    },
    reload() {
      cache = readRegistry()
      notify()
    },
    get(id: string): SheetDoc | undefined {
      return cache[id] ?? readRegistry()[id]
    },
    list(): SheetDoc[] {
      return Object.values(cache).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    },
    activeId(): string {
      try { return localStorage.getItem(ACTIVE_SHEET_KEY) ?? '' } catch { return '' }
    },
    create(input: SheetInput): SheetDoc {
      const now = new Date().toISOString()
      const doc: SheetDoc = {
        id: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
        listener: input.listener.trim(),
        comparison: input.comparison,
        group: '试听位',
        roundsTotal: input.roundsTotal,
        disconnectRatio: 0.5,
        slots: { A: input.slots.A, B: input.slots.B },
        rounds: Array.from({ length: input.roundsTotal }, (_, index) => ({ index, x: randomSlot() })),
        status: 'active',
      }
      const registry = readRegistry()
      registry[doc.id] = doc
      writeRegistry(registry)
      try { localStorage.setItem(ACTIVE_SHEET_KEY, doc.id) } catch { /* 忽略 */ }
      cache = { ...registry }
      notify()
      return doc
    },
    openExisting(id: string): SheetDoc | undefined {
      const doc = this.get(id)
      if (doc) {
        try { localStorage.setItem(ACTIVE_SHEET_KEY, id) } catch { /* 忽略 */ }
      }
      return doc
    },
    /**
     * 跨窗口先交先得。整个判定与登记在 Web Locks 临界区内同步完成，
     * 没有 await 穿插，避免两个窗口同时通过“未交卷”检查。
     */
    submitAttempt(sheetId: string, payload: AttemptPayload): Promise<SubmitOutcome> {
      const commit = (): SubmitOutcome => {
        const registry = readRegistry()
        const doc = registry[sheetId]
        if (!doc) return { ok: false, reason: 'missing', message: '这份答卷不存在，可能已被浏览器存储清理。' }
        if (doc.status === 'submitted' && doc.submission) {
          return { ok: false, reason: 'already-submitted', winner: doc.submission, doc }
        }

        const incoming = new Map(payload.rounds.map(round => [round.index, round]))
        const answers: AnswerRow[] = doc.rounds.map(seed => {
          const attempt = incoming.get(seed.index)
          const excluded = Boolean(attempt?.excluded)
          const answer: SlotId | null = excluded ? null : (attempt?.answer ?? null)
          return {
            index: seed.index,
            x: seed.x,
            answer,
            correct: !excluded && answer === seed.x,
            excluded,
            passes: attempt?.passes ?? 1,
            cluePlays: attempt?.cluePlays ?? 1,
            events: attempt?.events ?? [],
          }
        })

        const resolved = answers.filter(row => row.excluded || row.answer !== null).length
        if (resolved !== doc.roundsTotal) {
          return { ok: false, reason: 'incomplete', message: `还有 ${doc.roundsTotal - resolved} 轮未作答或未标记排除，不能交卷。` }
        }

        const omitted = answers.filter(row => row.excluded).length
        const valid = answers.length - omitted
        const correct = answers.filter(row => row.correct).length
        const at = new Date().toISOString()
        const itemId = crypto.randomUUID()
        const item: Item = {
          id: itemId,
          name: `${doc.listener} · ${doc.comparison}（试听位答卷）`,
          group: doc.group,
          values: { comparison: doc.comparison, valid, correct, omitted },
          note: `盲听答卷 ${doc.id.slice(0, 8)} 于 ${new Date(at).toLocaleString('zh-CN')} 先交登记；每轮在 ${Math.round(doc.disconnectRatio * 100)}% 处模拟耳机断开，恢复时沿用同一 X 从断点续听。`,
        }

        // 直接在存储层追加记录，避免本窗口 Pinia 内存中的旧 State 覆盖其他写入。
        const workspace = readWorkspaceState()
        workspace.items = [item, ...workspace.items]
        localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace))

        const submission: SheetSubmission = {
          claimId: crypto.randomUUID(),
          tabId: getTabId(),
          at,
          valid,
          correct,
          omitted,
          itemId,
          answers,
        }
        doc.status = 'submitted'
        doc.submission = submission
        doc.updatedAt = at
        registry[doc.id] = doc
        writeRegistry(registry)
        cache = { ...registry }
        notify()
        window.dispatchEvent(new Event('abx:workspace-changed'))
        return { ok: true, submission, item, doc }
      }

      if (typeof navigator !== 'undefined' && navigator.locks?.request) {
        return navigator.locks.request(`abx-sheet-submit:${sheetId}`, () => commit()) as Promise<SubmitOutcome>
      }
      return Promise.resolve(commit())
    },
  }
}

export const sheetWorkspace = createSheetWorkspace()
