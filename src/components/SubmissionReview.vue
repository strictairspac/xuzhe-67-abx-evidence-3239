<script setup lang="ts">
import { computed } from 'vue'
import { rowTime } from '../core/workspace'
import { SLOT_LABEL } from '../domain/clips'
import type { SheetDoc } from '../core/sheets'

const props = defineProps<{ sheet: SheetDoc; raceNotice?: string }>()
const submission = computed(() => props.sheet.submission)
const claimShort = computed(() => submission.value?.claimId.slice(0, 8) ?? '')
</script>

<template>
  <section class="abx-review panel" aria-label="答卷交卷结果">
    <div class="abx-review-head">
      <div>
        <span class="hero-kicker">答卷已封存 · X 身份揭晓</span>
        <h2>「{{ sheet.listener }}」的盲听答卷</h2>
        <p>{{ sheet.comparison }} · 共 {{ sheet.roundsTotal }} 轮 · 交卷时间 {{ submission ? rowTime(submission.at) : '—' }} · 受理凭证 {{ claimShort }}</p>
      </div>
      <StatusPill tone="good">已按先交窗口登记</StatusPill>
    </div>

    <p v-if="raceNotice" class="abx-race-notice" role="alert">{{ raceNotice }}</p>

    <div v-if="submission" class="abx-review-metrics">
      <div class="abx-review-metric"><strong>{{ submission.valid }}</strong><span>有效轮数</span></div>
      <div class="abx-review-metric"><strong>{{ submission.correct }}</strong><span>答对轮数</span></div>
      <div class="abx-review-metric"><strong>{{ submission.omitted }}</strong><span>中断排除轮</span></div>
      <div class="abx-review-metric"><strong>{{ submission.valid - submission.correct }}</strong><span>答错轮数</span></div>
    </div>

    <div class="table-scroll abx-review-table">
      <table>
        <thead>
          <tr><th>轮次</th><th>X 身份（交卷后揭晓）</th><th>本份答案</th><th>判定</th><th>听况</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in submission?.answers ?? []" :key="row.index" :class="{ 'row-correct': row.correct, 'row-wrong': !row.excluded && !row.correct }">
            <td>第 {{ row.index + 1 }} 轮</td>
            <td><strong>X = {{ SLOT_LABEL[row.x] }}</strong></td>
            <td>{{ row.excluded ? '中断排除' : row.answer ? SLOT_LABEL[row.answer] : '—' }}</td>
            <td>
              <StatusPill v-if="row.excluded" tone="warn">不计入有效轮</StatusPill>
              <StatusPill v-else-if="row.correct" tone="good">答对</StatusPill>
              <StatusPill v-else tone="warn">答错</StatusPill>
            </td>
            <td class="abx-cell-ledger">{{ row.passes }} 遍起播 · 线索前半 {{ row.cluePlays }} 次<template v-if="row.cluePlays > 1">（有重复收听）</template></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="actions action-row">
      <RouterLink class="app-button primary" to="/records">在听者试次中查看登记记录</RouterLink>
      <RouterLink class="app-link" to="/workbench">前往统计判读 →</RouterLink>
    </div>
    <p class="muted">两个窗口同时提交不同答案时，系统只受理最先交卷的一份；有效轮数与答对轮数均按该份登记，后交窗口的答案不会重复入账。</p>
  </section>
</template>
