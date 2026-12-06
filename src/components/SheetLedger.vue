<script setup lang="ts">
import { computed, ref } from 'vue'
import { clockLabel } from '../core/workspace'
import { SLOT_LABEL, type SlotId } from '../domain/clips'
import type { AttemptState, ListenEvent, SheetDoc } from '../core/sheets'

const props = defineProps<{ sheet: SheetDoc; attempt: AttemptState; current: number }>()
const emit = defineEmits<{ select: [index: number] }>()

const reveal = ref(true)

const EVENT_LABEL: Record<ListenEvent['kind'], string> = {
  start: '起播',
  disconnect: '耳机断开',
  resume: '恢复续听',
  complete: '播完',
  exclude: '标记排除',
  restore: '恢复状态',
}

function eventTone(kind: ListenEvent['kind']): string {
  if (kind === 'disconnect' || kind === 'exclude') return 'warn'
  if (kind === 'complete') return 'good'
  return 'neutral'
}

function coverage(round: AttemptState['rounds'][number]): string {
  const disconnect = round.events.find(event => event.kind === 'disconnect')
  const complete = round.events.find(event => event.kind === 'complete')
  const parts: string[] = []
  if (round.events.some(event => event.kind === 'start')) {
    const cut = disconnect ? disconnect.pos : Math.min(round.duration || 0, round.position || 0)
    parts.push(`前半 [0–${clockLabel(cut)}]${disconnect ? ' 断线处停' : ' 已播'}`)
  }
  if (round.events.some(event => event.kind === 'resume')) {
    const from = disconnect ? disconnect.pos : 0
    const to = complete ? complete.pos : round.position
    parts.push(`后半 [${clockLabel(from)}–${clockLabel(to)}]${complete ? ' 续听完成' : ' 续听中'}`)
  }
  if (round.excluded) parts.push('已排除')
  return parts.join('；') || '尚未播放'
}

interface SlotAggregate {
  slot: SlotId
  drawn: number
  passes: number
  cluePlays: number
  repeatedRounds: number
}

const aggregates = computed<SlotAggregate[]>(() => {
  const map: Record<SlotId, SlotAggregate> = {
    A: { slot: 'A', drawn: 0, passes: 0, cluePlays: 0, repeatedRounds: 0 },
    B: { slot: 'B', drawn: 0, passes: 0, cluePlays: 0, repeatedRounds: 0 },
  }
  for (const round of props.attempt.rounds) {
    const seed = props.sheet.rounds[round.index]
    if (!seed) continue
    const agg = map[seed.x]
    agg.drawn += 1
    agg.passes += round.passes
    agg.cluePlays += round.cluePlays
    if (round.cluePlays > 1) agg.repeatedRounds += 1
  }
  return [map.A, map.B]
})

const playedRounds = computed(() => props.attempt.rounds.filter(round => round.events.length > 0).length)
</script>

<template>
  <aside class="abx-ledger panel" aria-label="老师听况台账">
    <div class="abx-ledger-head">
      <div>
        <h2>老师听况台账</h2>
        <p>逐轮记录 X 的抽段、断点与遍数；恢复续听始终沿用原 X。</p>
      </div>
      <label class="abx-reveal"><input type="checkbox" v-model="reveal" />显示 X 身份</label>
    </div>

    <div class="abx-aggregates">
      <div v-for="agg in aggregates" :key="agg.slot" class="abx-agg" :class="{ 'is-repeat': agg.repeatedRounds > 0 }">
        <span class="abx-agg-key">{{ SLOT_LABEL[agg.slot] }}段</span>
        <strong>{{ agg.drawn }} 轮</strong>
        <small>抽中轮次 · 起播 {{ agg.passes }} 遍 · 线索前半 {{ agg.cluePlays }} 次</small>
        <span v-if="agg.repeatedRounds" class="pill warn">有 {{ agg.repeatedRounds }} 轮重听两遍以上</span>
      </div>
    </div>

    <p class="abx-ledger-progress">已产生听况记录：{{ playedRounds }} / {{ sheet.roundsTotal }} 轮</p>

    <ol class="abx-ledger-list">
      <li v-for="round in attempt.rounds" :key="round.index">
        <button type="button" class="abx-ledger-row" :class="{ current: round.index === current }" @click="emit('select', round.index)">
          <div class="abx-ledger-row-top">
            <span class="abx-ledger-round">第 {{ round.index + 1 }} 轮</span>
            <span class="abx-x-truth">
              X = <template v-if="reveal">{{ SLOT_LABEL[sheet.rounds[round.index]?.x ?? 'A'] }}</template><template v-else>？？（已遮挡）</template>
            </span>
            <span class="pill" :class="round.excluded ? 'warn' : round.answer ? 'good' : 'neutral'">
              {{ round.excluded ? '中断排除' : round.answer ? `已答 ${SLOT_LABEL[round.answer]}` : '待作答' }}
            </span>
            <span class="pill" :class="round.cluePlays > 1 ? 'warn' : 'neutral'">{{ round.passes }} 遍</span>
          </div>
          <p class="abx-coverage">{{ coverage(round) }}</p>
          <div v-if="round.events.length" class="abx-events">
            <span v-for="event in round.events" :key="event.id" class="abx-event" :data-tone="eventTone(event.kind)">
              <em>{{ clockLabel(event.pos) }}</em>{{ EVENT_LABEL[event.kind] }}<template v-if="event.note"> · {{ event.note }}</template>
            </span>
          </div>
          <p v-if="round.answer && reveal" class="abx-verdict" :class="round.answer === sheet.rounds[round.index]?.x ? 'good' : 'bad'">
            老师核对：{{ round.answer === sheet.rounds[round.index]?.x ? '判断正确' : '判断与 X 身份不符' }}
          </p>
        </button>
      </li>
    </ol>

    <p class="abx-ledger-note">
      规则：自动断线发生在 50% 处；「恢复试听」只从断点接续后半段，不重新抽 X、不重播前半线索。
      老师主动「再听一遍」会从开头重播，台账会把该段计为第二遍并标黄。
    </p>
  </aside>
</template>
