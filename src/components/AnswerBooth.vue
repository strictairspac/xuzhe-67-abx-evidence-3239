<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { clockLabel, rowTime } from '../core/workspace'
import { useSheets, useWorkspace, workspace } from '../store'
import { resolveClip, type ClipRef, type SlotId } from '../domain/clips'
import {
  sheetWorkspace,
  type AttemptState,
  type RoundAttempt,
  type SubmitOutcome,
} from '../core/sheets'
import { createAttempt, loadAttempt, makeEvent, normalizeRestoredAttempt, saveAttempt } from '../core/attempt'
import SheetLedger from './SheetLedger.vue'
import type { SheetDoc, SheetSubmission } from '../core/sheets'

const props = withDefaults(defineProps<{ sheetId: string; showLedger?: boolean }>(), { showLedger: true })
const emit = defineEmits<{ settled: [outcome: SubmitOutcome]; rejected: [winner: SheetSubmission] }>()

const sheets = useSheets()
const app = useWorkspace()
const sheet = computed(() => sheets.registry[props.sheetId])
const doc = computed<SheetDoc>(() => sheet.value as SheetDoc)

const restored = loadAttempt(props.sheetId)
const initialAttempt: AttemptState =
  restored && sheet.value && restored.rounds.length === sheet.value.roundsTotal
    ? normalizeRestoredAttempt(restored)
    : createAttempt(sheet.value!)
const attempt = reactive<AttemptState>(initialAttempt)
watch(attempt, () => saveAttempt(attempt), { deep: true })

const audioEl = ref<HTMLAudioElement | null>(null)
const submitRef = ref<HTMLElement | null>(null)
const position = ref(0)
const preparing = ref(false)
const playerError = ref('')
const submitting = ref(false)
const submitError = ref('')
const raceNotice = ref('')
let rafId = 0
let ticking = false

const currentRound = computed<RoundAttempt>(() => attempt.rounds[attempt.current])
const totalRounds = computed(() => sheet.value?.roundsTotal ?? attempt.rounds.length)
const midRatio = computed(() => sheet.value?.disconnectRatio ?? 0.5)
const midpoint = computed(() => (currentRound.value.duration || 0) * midRatio.value)
const progressPct = computed(() => {
  const duration = currentRound.value.duration
  return duration > 0 ? Math.max(0, Math.min(100, (position.value / duration) * 100)) : 0
})
const canAnswer = computed(() => currentRound.value.play === 'complete' && !currentRound.value.excluded)
const answeredCount = computed(() => attempt.rounds.filter(round => round.answer !== null).length)
const excludedCount = computed(() => attempt.rounds.filter(round => round.excluded).length)
const pendingCount = computed(() => totalRounds.value - answeredCount.value - excludedCount.value)
const allResolved = computed(() => pendingCount.value === 0)
const currentResolved = computed(() => currentRound.value.answer !== null || currentRound.value.excluded)
const roleBlocked = computed(() => app.state.role === 'reader')

const phaseText = computed(() => {
  const round = currentRound.value
  if (round.excluded) return '本轮已标记为中断排除，不计入有效轮。'
  switch (round.play) {
    case 'idle': return '准备就绪：点击播放，X 从开头播放；到达一半时将模拟耳机断开。'
    case 'first': return '正在播放 X 的前半段，辨别线索位于这一段…'
    case 'interrupted': return '耳机已断开，播放停在约一半处；前半段已听，后半段尚未播放。'
    case 'resume': return '耳机已恢复：沿用原来的 X，从断点继续播放后半段。'
    case 'complete': return 'X 已连贯听完（前半段 + 断点后续听的后半段），请判定甲或乙。'
  }
})

function clipToken(ref: ClipRef): string {
  return ref.kind === 'library' ? 'lib:' + ref.id : 'file:' + ref.token
}

function startTicking() {
  if (ticking) return
  ticking = true
  const tick = () => {
    const round = currentRound.value
    const audio = audioEl.value
    if (audio && (round.play === 'first' || round.play === 'resume')) {
      position.value = audio.currentTime
      round.position = audio.currentTime
      if (round.play === 'first' && round.duration > 0 && round.position >= round.duration * midRatio.value) {
        triggerDisconnect()
      } else if (round.play === 'resume' && (audio.ended || round.position >= round.duration - 0.05)) {
        completePlayback()
      }
    }
    rafId = requestAnimationFrame(tick)
  }
  rafId = requestAnimationFrame(tick)
}

async function ensureSource(round: RoundAttempt) {
  const audio = audioEl.value
  const doc = sheet.value
  if (!audio || !doc) return
  const seed = doc.rounds[attempt.current]
  const ref = doc.slots[seed.x]
  if (audio.dataset.clipToken !== clipToken(ref)) {
    preparing.value = true
    playerError.value = ''
    try {
      const resolved = await resolveClip(ref)
      audio.src = resolved.url
      audio.dataset.clipToken = clipToken(ref)
      round.duration = resolved.duration || round.duration
      await new Promise<void>((resolve, reject) => {
        if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
          resolve()
          return
        }
        audio.onloadedmetadata = () => resolve()
        audio.onerror = () => reject(new Error('录音加载失败，请换一段录音重试。'))
      })
      if (Number.isFinite(audio.duration) && audio.duration > 0) round.duration = audio.duration
    } finally {
      preparing.value = false
    }
  }
  if (!round.duration) round.duration = 3.2
}

async function playFirst() {
  const round = currentRound.value
  if (round.excluded || round.play === 'first' || round.play === 'resume') return
  const audio = audioEl.value
  if (!audio) return
  playerError.value = ''
  try {
    await ensureSource(round)
    round.position = 0
    position.value = 0
    audio.currentTime = 0
    round.passes += 1
    round.cluePlays += 1
    round.events.push(makeEvent('start', 0, round.passes > 1 ? '老师要求重听：从头再播一遍' : '开始播放 X'))
    round.play = 'first'
    startTicking()
    await audio.play()
  } catch (reason) {
    playerError.value = reason instanceof Error ? reason.message : '播放失败，请重试。'
  }
}

function triggerDisconnect(manual = false) {
  const round = currentRound.value
  if (round.play !== 'first' && round.play !== 'resume') return
  const audio = audioEl.value
  audio?.pause()
  const pos = audio && Number.isFinite(audio.currentTime) ? audio.currentTime : round.position
  round.position = Math.max(0, Math.min(pos, round.duration || pos))
  position.value = round.position
  round.play = 'interrupted'
  round.events.push(makeEvent('disconnect', round.position, manual ? '老师手动模拟耳机断开' : 'X 播到一半，耳机断开'))
}

function resumePlay() {
  const round = currentRound.value
  if (round.play !== 'interrupted') return
  const audio = audioEl.value
  // 关键：不重新抽题、不 seek 回开头，沿用本轮原来的 X 与断点位置。
  round.play = 'resume'
  round.events.push(makeEvent('resume', round.position, '恢复试听：沿用原 X，从断点续听'))
  startTicking()
  audio?.play().catch(() => { playerError.value = '恢复播放失败，请再次点击恢复试听。' })
}

function completePlayback() {
  const round = currentRound.value
  if (round.play === 'complete') return
  audioEl.value?.pause()
  round.position = round.duration
  position.value = round.duration
  round.play = 'complete'
  round.events.push(makeEvent('complete', round.duration, 'X 整段播放完成'))
}

function onAudioEnded() {
  if (currentRound.value.play === 'resume') completePlayback()
}

function replayX() {
  void playFirst()
}

function excludeRound() {
  const round = currentRound.value
  if (round.excluded) return
  audioEl.value?.pause()
  round.excluded = true
  round.events.push(makeEvent('exclude', round.position, '本轮中断未恢复，老师标记排除'))
}

function undoExclude() {
  const round = currentRound.value
  if (!round.excluded) return
  round.excluded = false
  if (round.play !== 'complete') {
    round.play = 'interrupted'
    round.events.push(makeEvent('restore', round.position, '撤销排除，回到中断待恢复'))
  }
}

function choose(slot: SlotId) {
  const round = currentRound.value
  if (!canAnswer.value) return
  round.answer = slot
}

function goTo(index: number) {
  if (index < 0 || index >= attempt.rounds.length) return
  audioEl.value?.pause()
  attempt.current = index
  position.value = attempt.rounds[index].position
}

function goNext() {
  if (attempt.current < totalRounds.value - 1) goTo(attempt.current + 1)
  else scrollToSubmit()
}

function scrollToSubmit() {
  submitRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

async function submit() {
  if (roleBlocked.value) {
    submitError.value = '访客身份仅可查看，请切换到录入员后交卷。'
    return
  }
  if (!allResolved.value || submitting.value) return
  submitting.value = true
  submitError.value = ''
  raceNotice.value = ''
  audioEl.value?.pause()
  const payload = {
    rounds: attempt.rounds.map(round => ({
      index: round.index,
      answer: round.answer,
      excluded: round.excluded,
      events: round.events,
      passes: round.passes,
      cluePlays: round.cluePlays,
    })),
  }
  try {
    const outcome = await sheetWorkspace.submitAttempt(props.sheetId, payload)
    if (outcome.ok) {
      workspace.refresh()
      emit('settled', outcome)
    } else if (outcome.reason === 'already-submitted') {
      sheetWorkspace.reload()
      raceNotice.value = `另一个窗口已于 ${rowTime(outcome.winner.at)} 先交卷：有效 ${outcome.winner.valid} 轮、答对 ${outcome.winner.correct} 轮、排除 ${outcome.winner.omitted} 轮。本窗口提交的答案不再登记。`
      emit('rejected', outcome.winner)
      emit('settled', outcome)
    } else {
      submitError.value = outcome.message
    }
  } finally {
    submitting.value = false
  }
}

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  ticking = false
  audioEl.value?.pause()
})
</script>

<template>
  <div class="abx-workspace" :class="{ 'abx-workspace--solo': !showLedger }">
  <section class="abx-booth panel" aria-label="盲听试听位" :data-phase="currentRound.play">
    <div class="abx-booth-head">
      <div>
        <span class="hero-kicker">试听位 · LISTENING BOOTH</span>
        <h2>第 {{ attempt.current + 1 }} 轮 <small>／ 共 {{ totalRounds }} 轮</small></h2>
      </div>
      <div class="abx-stepper" role="group" aria-label="轮次进度">
        <button v-for="round in attempt.rounds" :key="round.index" type="button" class="abx-step"
          :class="{
            current: round.index === attempt.current,
            done: round.answer !== null,
            excluded: round.excluded,
          }"
          :aria-label="`第 ${round.index + 1} 轮${round.excluded ? '（已排除）' : round.answer ? '（已作答）' : ''}`"
          @click="goTo(round.index)">
          <span>{{ round.index + 1 }}</span>
        </button>
      </div>
    </div>

    <audio ref="audioEl" class="abx-audio" preload="auto" @ended="onAudioEnded"></audio>

    <div class="abx-deck" :class="{ 'is-off': currentRound.play === 'interrupted' }">
      <div class="abx-stage">
        <svg class="abx-headphone" viewBox="0 0 64 64" aria-hidden="true">
          <path d="M12 38v-6a20 20 0 0 1 40 0v6" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" />
          <rect x="8" y="36" width="10" height="18" rx="4" fill="currentColor" />
          <rect x="46" y="36" width="10" height="18" rx="4" fill="currentColor" />
          <path v-if="currentRound.play === 'interrupted'" d="M10 10 L54 54" stroke="var(--warn)" stroke-width="5" stroke-linecap="round" />
        </svg>
        <div class="abx-x-badge" aria-hidden="true">X</div>
        <p class="abx-x-caption">本轮随机抽中的录音 · 交卷前不显示它是甲还是乙</p>
      </div>

      <div class="abx-timeline">
        <div class="abx-track" role="progressbar" :aria-valuenow="Math.round(progressPct)" aria-valuemin="0" aria-valuemax="100" :aria-label="`X 播放进度，断线点在 ${Math.round(midRatio * 100)}%`">
          <div class="abx-track-fill" :style="{ width: progressPct + '%' }"></div>
          <div class="abx-mid-tick" :style="{ left: midRatio * 100 + '%' }" :title="`${Math.round(midRatio * 100)}% 处耳机断开`"></div>
          <div v-if="progressPct > 0" class="abx-cursor" :style="{ left: progressPct + '%' }"></div>
        </div>
        <div class="abx-timeline-labels">
          <span>{{ clockLabel(0) }}</span>
          <span class="abx-mid-label">▲ {{ Math.round(midRatio * 100) }}% 耳机断开点 · 前半线索 / 后半未听</span>
          <span>{{ clockLabel(currentRound.duration) }}</span>
        </div>
      </div>

      <p class="abx-phase" role="status" aria-live="polite">{{ preparing ? '正在准备录音…' : phaseText }}</p>
      <p v-if="playerError" class="feedback" role="alert">{{ playerError }}</p>

      <div class="abx-player-actions">
        <AppButton v-if="currentRound.play === 'idle'" primary :disabled="preparing" @click="playFirst">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M4 3.2v9.6L13 8z" fill="currentColor" /></svg>
          播放 X
        </AppButton>
        <AppButton v-if="currentRound.play === 'interrupted'" primary @click="resumePlay">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8a5 5 0 0 1 9-3l1.4-1.4M13 8a5 5 0 0 1-9 3L2.6 12.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /><path d="M13 2v3.4H9.6M3 14v-3.4h3.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
          恢复试听 · 沿用原 X 从断点续听
        </AppButton>
        <AppButton v-if="currentRound.play === 'first' || currentRound.play === 'resume'" secondary @click="triggerDisconnect(true)">模拟耳机断开</AppButton>
        <AppButton v-if="currentRound.play === 'complete'" secondary @click="replayX">再听一遍 X</AppButton>
        <AppButton v-if="currentRound.play === 'interrupted' && !currentRound.excluded" class="abx-warn-btn" secondary @click="excludeRound">本轮记为中断排除</AppButton>
      </div>

      <div v-if="currentRound.play === 'interrupted' && !currentRound.excluded" class="abx-off-banner" role="alert">
        <strong>耳机断开</strong>
        <span>X 已在约一半处停止：辨别线索在前半段，后半段还没听。恢复后不会重新抽段、不会从头重播，而是沿用同一 X 接续后半段，让听者连贯听完整段，且前半线索只听一遍。</span>
      </div>

      <div v-if="currentRound.excluded" class="abx-excluded-banner">
        <strong>第 {{ attempt.current + 1 }} 轮已标记为中断排除</strong>
        <span>该轮不计入有效轮与答对轮，只计入排除记录。</span>
        <AppButton secondary @click="undoExclude">撤销排除并恢复续听</AppButton>
      </div>

      <fieldset class="abx-answer" :disabled="!canAnswer">
        <legend>X 与哪一段老师选定的录音一致？</legend>
        <div class="abx-answer-cards">
          <button type="button" class="abx-answer-card" :class="{ selected: currentRound.answer === 'A' }"
            :disabled="!canAnswer" :aria-pressed="currentRound.answer === 'A'" aria-label="回答：X 是甲段录音"
            @click="choose('A')">
            <span class="abx-answer-key">甲</span>
            <span class="abx-answer-name">X = 甲</span>
            <small>甲段录音候选</small>
          </button>
          <button type="button" class="abx-answer-card" :class="{ selected: currentRound.answer === 'B' }"
            :disabled="!canAnswer" :aria-pressed="currentRound.answer === 'B'" aria-label="回答：X 是乙段录音"
            @click="choose('B')">
            <span class="abx-answer-key">乙</span>
            <span class="abx-answer-name">X = 乙</span>
            <small>乙段录音候选</small>
          </button>
        </div>
        <p v-if="!canAnswer && !currentRound.excluded" class="abx-answer-hint">完整听完 X（含断线后的续听后半段）后才能作答。</p>
        <p v-else-if="currentRound.answer" class="abx-answer-hint">已记录「{{ currentRound.answer === 'A' ? '甲' : '乙' }}」，交卷前不显示对错；可在本轮改选。</p>
      </fieldset>

      <div class="abx-round-nav">
        <AppButton secondary :disabled="attempt.current === 0" @click="goTo(attempt.current - 1)">← 上一轮</AppButton>
        <AppButton v-if="attempt.current < totalRounds - 1" primary :disabled="!currentResolved" @click="goNext">下一轮 →</AppButton>
        <AppButton v-else primary :disabled="!allResolved" @click="scrollToSubmit">检查并交卷</AppButton>
      </div>
    </div>

    <div ref="submitRef" class="abx-submit-bar">
      <div class="abx-submit-summary">
        <StatusPill tone="good">已答 {{ answeredCount }} 轮</StatusPill>
        <StatusPill v-if="excludedCount" tone="warn">排除 {{ excludedCount }} 轮</StatusPill>
        <StatusPill v-if="pendingCount" tone="neutral">待完成 {{ pendingCount }} 轮</StatusPill>
        <span class="muted">有效轮与答对轮以最先交卷的窗口为准。</span>
      </div>
      <div class="abx-submit-actions">
        <AppButton primary :disabled="!allResolved || submitting || roleBlocked" @click="submit">
          {{ submitting ? '正在交卷…' : '交卷并登记有效轮 / 答对轮' }}
        </AppButton>
        <p v-if="roleBlocked" class="feedback">访客身份不能交卷，请在右上角切换到录入员。</p>
        <p v-if="submitError" class="feedback" role="alert">{{ submitError }}</p>
        <p v-if="raceNotice" class="feedback" role="status">{{ raceNotice }}</p>
      </div>
    </div>
  </section>
  <SheetLedger v-if="showLedger" :sheet="doc" :attempt="attempt" :current="attempt.current" @select="goTo" />
  </div>
</template>
