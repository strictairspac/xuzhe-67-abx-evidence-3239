import { meta } from './workspace'
import { findLibraryClip } from '../domain/clips'
import type { AttemptState, RoundAttempt, SheetDoc } from './sheets'

const ATTEMPT_KEY = meta.slug + ':attempt:v1:'

export function createAttempt(doc: SheetDoc): AttemptState {
  const rounds: RoundAttempt[] = doc.rounds.map(seed => {
    const ref = doc.slots[seed.x]
    const knownDuration = ref.kind === 'library' ? findLibraryClip(ref.id)?.duration ?? 0 : 0
    return {
      index: seed.index,
      answer: null,
      excluded: false,
      play: 'idle',
      position: 0,
      duration: knownDuration,
      events: [],
      passes: 0,
      cluePlays: 0,
    }
  })
  return { sheetId: doc.id, current: 0, rounds }
}

export function saveAttempt(attempt: AttemptState) {
  try {
    sessionStorage.setItem(ATTEMPT_KEY + attempt.sheetId, JSON.stringify(attempt))
  } catch {
    // 会话存储不可用时仅保留内存状态
  }
}

export function loadAttempt(sheetId: string): AttemptState | null {
  try {
    const raw = sessionStorage.getItem(ATTEMPT_KEY + sheetId)
    if (!raw) return null
    const data = JSON.parse(raw) as AttemptState
    if (!data || data.sheetId !== sheetId || !Array.isArray(data.rounds)) return null
    return data
  } catch {
    return null
  }
}

export function clearAttempt(sheetId: string) {
  try { sessionStorage.removeItem(ATTEMPT_KEY + sheetId) } catch { /* 忽略 */ }
}

export function makeEvent(kind: RoundAttempt['events'][number]['kind'], pos: number, note?: string) {
  return { id: crypto.randomUUID(), kind, at: new Date().toISOString(), pos: Math.max(0, pos), note }
}

/**
 * 刷新或从新窗口复制会话后，音频元素已经不在原播放位置：
 * 把“正在播放”的中间态收敛回“中断待恢复”，保留断点位置，
 * 让恢复按钮仍从同一 X 的断点续听，而不是重新抽题或从头播放。
 */
export function normalizeRestoredAttempt(attempt: AttemptState): AttemptState {
  for (const round of attempt.rounds) {
    if (round.play === 'first' || round.play === 'resume') {
      round.play = 'interrupted'
      if (!round.events.some(event => event.kind === 'disconnect')) {
        round.events.push(makeEvent('restore', round.position, '页面恢复后回到断点'))
      }
    }
  }
  if (!Number.isInteger(attempt.current) || attempt.current < 0 || attempt.current >= attempt.rounds.length) {
    attempt.current = 0
  }
  return attempt
}
