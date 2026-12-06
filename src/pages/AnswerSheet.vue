<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { moduleLabel, rowTime } from '../core/workspace'
import { useSheets } from '../store'
import { fields } from '../domain/records'
import {
  defaultSlots,
  LIBRARY_CLIPS,
  registerFileClip,
  SLOT_LABEL,
  type ClipRef,
  type SlotId,
} from '../domain/clips'
import { sheetLink, sheetWorkspace, getTabId, type SheetSubmission } from '../core/sheets'
import SectionHead from '../components/SectionHead.vue'
import ClipPreview from '../components/ClipPreview.vue'
import AnswerBooth from '../components/AnswerBooth.vue'
import SubmissionReview from '../components/SubmissionReview.vue'

const route = useRoute()
const router = useRouter()
const sheets = useSheets()

const sheetId = computed(() => (typeof route.query.sheet === 'string' ? route.query.sheet : ''))
const viewMode = computed<'teach' | 'listen'>(() => (route.query.mode === 'listen' ? 'listen' : 'teach'))
const sheet = computed(() => (sheetId.value ? sheets.registry[sheetId.value] : undefined))
const raceNotice = ref('')
const copiedId = ref('')
// 每个窗口有稳定的会话标签；受理凭证里记录的是先交窗口的 tabId，
// 据此让后到窗口（包括被跨窗口同步直接切到回顾页的窗口）稳定显示拒收说明。
const currentTabId = getTabId()
const reviewNotice = computed(() => {
  if (raceNotice.value) return raceNotice.value
  const submission = sheet.value?.submission
  if (sheet.value?.status === 'submitted' && submission && submission.tabId !== currentTabId) {
    return `本窗口未取得受理：这份答卷已由另一个窗口最先交卷（凭证 ${submission.claimId.slice(0, 8)}，${rowTime(submission.at)}），按先交那份登记有效 ${submission.valid} 轮、答对 ${submission.correct} 轮、排除 ${submission.omitted} 轮；本窗口的答案不再重复登记。`
  }
  return ''
})

// —— 老师配置 ——
const listener = ref('听者 01')
const comparison = ref<string>(fields[0]?.options?.[0] ?? '人声码率')
const roundsTotal = ref(12)
const slots = reactive<Record<SlotId, ClipRef>>(defaultSlots(comparison.value))
const libraryChoice = reactive<Record<SlotId, string>>({
  A: slots.A.kind === 'library' ? 'lib:' + slots.A.id : '',
  B: slots.B.kind === 'library' ? 'lib:' + slots.B.id : '',
})
const startError = ref('')

watch(comparison, value => {
  const pair = defaultSlots(value)
  slots.A = pair.A
  slots.B = pair.B
  libraryChoice.A = pair.A.kind === 'library' ? 'lib:' + pair.A.id : ''
  libraryChoice.B = pair.B.kind === 'library' ? 'lib:' + pair.B.id : ''
})

const clipGroups = computed(() => {
  const map = new Map<string, typeof LIBRARY_CLIPS>()
  for (const clip of LIBRARY_CLIPS) {
    const list = map.get(clip.pair) ?? []
    list.push(clip)
    map.set(clip.pair, list)
  }
  return [...map.entries()]
})

function onLibraryChange(slot: SlotId, event: Event) {
  const value = (event.target as HTMLSelectElement).value
  libraryChoice[slot] = value
  if (!value.startsWith('lib:')) return
  const id = value.slice(4)
  const clip = LIBRARY_CLIPS.find(item => item.id === id)
  if (clip) slots[slot] = { kind: 'library', id: clip.id, name: clip.name }
}

function onFileChange(slot: SlotId, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    slots[slot] = registerFileClip(file)
    libraryChoice[slot] = ''
  }
  input.value = ''
}

function start() {
  startError.value = ''
  const name = listener.value.trim()
  if (!name) {
    startError.value = '请填写听者称呼，便于在记录中区分答卷。'
    return
  }
  const count = Number(roundsTotal.value)
  if (!Number.isInteger(count) || count < 1 || count > 24) {
    startError.value = '每轮数须为 1–24 的整数。'
    return
  }
  if (!slots.A || !slots.B) {
    startError.value = '请为甲、乙两个槽位各选一段录音。'
    return
  }
  const doc = sheetWorkspace.create({
    listener: name,
    comparison: comparison.value,
    roundsTotal: count,
    slots: { A: { ...slots.A }, B: { ...slots.B } },
  })
  raceNotice.value = ''
  void router.replace({ path: '/answer', query: { sheet: doc.id, mode: 'teach' } })
}

function openNewWindow(id: string) {
  window.open(sheetLink(id, 'listen'), 'abx-sheet-' + id.slice(0, 8), 'noopener')
}

function switchMode(mode: 'teach' | 'listen') {
  void router.replace({ path: '/answer', query: { sheet: sheetId.value, mode } })
}

async function copyLink(id: string) {
  const link = sheetLink(id, 'listen')
  try {
    await navigator.clipboard.writeText(link)
  } catch {
    const area = document.createElement('textarea')
    area.value = link
    document.body.append(area)
    area.select()
    document.execCommand('copy')
    area.remove()
  }
  copiedId.value = id
  window.setTimeout(() => { copiedId.value = '' }, 1800)
}

function onRejected(winner: SheetSubmission) {
  raceNotice.value = `本窗口的提交晚于另一窗口：先交凭证 ${winner.claimId.slice(0, 8)}（${rowTime(winner.at)}）登记有效 ${winner.valid} 轮、答对 ${winner.correct} 轮、排除 ${winner.omitted} 轮；本窗口答案不重复登记。`
}

const recentSheets = computed(() => Object.values(sheets.registry).sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
</script>

<template>
  <main>
    <SectionHead :title="moduleLabel.answer" hint="老师选定甲乙两段录音，每轮随机抽一段当 X；X 在一半处模拟耳机断开，恢复后沿用原 X 从断点续听。交卷前听者席只显示 X。">
      <RouterLink v-if="sheetId" class="app-button secondary" to="/answer">配置 / 全部答卷</RouterLink>
    </SectionHead>

    <!-- 查看指定答卷：试听位 + 老师台账 / 交卷回顾 -->
    <template v-if="sheetId && sheet">
      <section class="abx-sheet-bar panel">
        <div class="abx-sheet-meta">
          <h2>{{ sheet.listener }} 的盲听答卷</h2>
          <div class="abx-sheet-tags">
            <StatusPill :tone="sheet.status === 'submitted' ? 'good' : 'neutral'">{{ sheet.status === 'submitted' ? '已交卷' : '进行中' }}</StatusPill>
            <span class="pill">{{ sheet.comparison }}</span>
            <span class="pill">{{ sheet.roundsTotal }} 轮 · 断线点 {{ Math.round(sheet.disconnectRatio * 100) }}%</span>
            <span class="pill">甲：{{ sheet.slots.A.name }}</span>
            <span class="pill">乙：{{ sheet.slots.B.name }}</span>
          </div>
        </div>
        <div class="abx-sheet-actions">
          <div class="abx-mode-switch" role="group" aria-label="听者席与老师台切换">
            <button type="button" :class="{ active: viewMode === 'listen' }" :aria-pressed="viewMode === 'listen'" @click="switchMode('listen')">听者席 · 隐藏身份</button>
            <button type="button" :class="{ active: viewMode === 'teach' }" :aria-pressed="viewMode === 'teach'" @click="switchMode('teach')">老师台 · 听况台账</button>
          </div>
          <AppButton secondary @click="copyLink(sheet.id)">{{ copiedId === sheet.id ? '链接已复制' : '复制听者席链接' }}</AppButton>
          <AppButton primary @click="openNewWindow(sheet.id)">在新窗口打开听者席</AppButton>
        </div>
      </section>

      <SubmissionReview v-if="sheet.status === 'submitted' && sheet.submission" :sheet="sheet" :race-notice="reviewNotice" />
      <AnswerBooth v-else :key="sheet.id" :sheet-id="sheet.id" :show-ledger="viewMode === 'teach'" @rejected="onRejected" />
    </template>

    <section v-else-if="sheetId" class="panel abx-missing">
      <h2>找不到这份答卷</h2>
      <p>链接中的答卷不在当前浏览器存储里。答卷按站点保存在本地，跨浏览器或清理存储后无法读取。</p>
      <RouterLink class="app-button primary" to="/answer">返回老师配置台</RouterLink>
    </section>

    <!-- 老师配置台 -->
    <div v-else class="abx-setup-grid">
      <form class="panel abx-config" novalidate @submit.prevent="start">
        <h2>第一步 · 选定甲乙两段录音</h2>
        <p class="muted">内置三组成对演示样段（同一动机的不同处理），也可以上传本地音频。甲、乙必须是同一比较组下的两个对照版本。</p>

        <div class="abx-slot-grid">
          <div v-for="slot in (['A', 'B'] as SlotId[])" :key="slot" class="abx-slot-card" :data-slot="slot">
            <div class="abx-slot-head">
              <span class="abx-slot-badge">{{ SLOT_LABEL[slot] }}段</span>
              <label class="field abx-slot-select">
                <span>{{ SLOT_LABEL[slot] }} 段录音</span>
                <select :value="libraryChoice[slot]" :aria-label="`选择${SLOT_LABEL[slot]}段录音`" @change="onLibraryChange(slot, $event)">
                  <option value="" disabled>{{ slots[slot].kind === 'file' ? '已上传：' + slots[slot].name : '请选择录音' }}</option>
                  <optgroup v-for="[group, clips] in clipGroups" :key="group" :label="group">
                    <option v-for="clip in clips" :key="clip.id" :value="'lib:' + clip.id">{{ clip.name }}（{{ clip.treatment }} · {{ clip.duration.toFixed(1) }}s）</option>
                  </optgroup>
                </select>
              </label>
            </div>
            <p v-if="slots[slot].kind === 'library'" class="abx-clip-summary">{{ LIBRARY_CLIPS.find(c => c.id === (slots[slot].kind === 'library' ? slots[slot].id : ''))?.summary }}</p>
            <div class="abx-slot-tools">
              <ClipPreview :clip="slots[slot]" />
              <label class="abx-upload">
                <input type="file" accept="audio/*" :aria-label="`上传${SLOT_LABEL[slot]}段本地录音`" @change="onFileChange(slot, $event)" />
                <span class="abx-upload-btn">上传本地录音</span>
              </label>
              <small v-if="slots[slot].kind === 'file'" class="abx-file-name">本窗口文件：{{ slots[slot].name }}（其他窗口无法读取）</small>
            </div>
          </div>
        </div>

        <h2 class="abx-step-title">第二步 · 安排本轮答卷</h2>
        <div class="form-grid compact abx-config-fields">
          <label class="field"><span>听者称呼</span><input v-model="listener" type="text" maxlength="40" aria-label="听者称呼" placeholder="如：听者 冬遥" /></label>
          <label class="field"><span>预设比较组</span>
            <select v-model="comparison" aria-label="预设比较组">
              <option v-for="option in (fields[0]?.options ?? [])" :key="option" :value="option">{{ option }}</option>
            </select>
          </label>
          <label class="field"><span>轮数（每轮随机抽 X）</span><input v-model.number="roundsTotal" type="number" min="1" max="24" step="1" aria-label="轮数" /></label>
        </div>

        <div class="abx-rule-strip">
          <span><strong>50% 断线</strong>X 播到一半模拟耳机断开，线索在前半段</span>
          <span><strong>断点续听</strong>恢复沿用同一 X，只接续后半段，线索不重播</span>
          <span><strong>交卷保密</strong>提交前听者席只显示 X，交卷后才揭晓身份</span>
          <span><strong>先交为准</strong>多窗口同交一份答卷，只认最先提交的计数</span>
        </div>

        <p v-if="startError" class="feedback" role="alert">{{ startError }}</p>
        <div class="actions action-row">
          <AppButton primary type="submit">开始盲听 · 生成 {{ Number(roundsTotal) || 0 }} 轮答卷</AppButton>
          <RouterLink class="app-link" to="/records">先去{{ moduleLabel.records }}看已有记录 →</RouterLink>
        </div>
      </form>

      <aside class="abx-setup-side">
        <section class="panel abx-howto">
          <h2>试听位怎么用</h2>
          <ol class="abx-howto-list">
            <li><strong>老师选段：</strong>为甲、乙槽位各选一段对照录音（默认已配好「人声码率」成对样段）。</li>
            <li><strong>开卷抽题：</strong>系统按轮随机把甲或乙设为 X，抽题结果随答卷保存，刷新与新窗口不变。</li>
            <li><strong>断线续听：</strong>X 播到 50% 自动断开；点「恢复试听」从断点接续同一 X，前半线索只听一遍。</li>
            <li><strong>判甲判乙：</strong>完整听完后听者选择 X 是甲还是乙；老师台账可看每轮听过的段与遍数。</li>
            <li><strong>交卷登记：</strong>全部轮次作答或排除后交卷，有效轮、答对轮自动写入「听者试次」。</li>
          </ol>
          <p class="muted">双窗口演练：开始后点「在新窗口打开听者席」，两个窗口可分别作答并同时交卷；只有先交的一份会登记。</p>
        </section>

        <section class="panel abx-sheet-list">
          <h2>本机答卷（{{ recentSheets.length }}）</h2>
          <p v-if="!recentSheets.length" class="empty">还没有答卷，填好左侧配置后开始第一份。</p>
          <ul v-else class="abx-sheet-items">
            <li v-for="item in recentSheets" :key="item.id">
              <button type="button" class="abx-sheet-item" @click="router.push({ path: '/answer', query: { sheet: item.id } })">
                <div class="abx-sheet-item-top">
                  <strong>{{ item.listener }}</strong>
                  <StatusPill :tone="item.status === 'submitted' ? 'good' : 'neutral'">{{ item.status === 'submitted' ? '已交卷' : '进行中' }}</StatusPill>
                </div>
                <small>{{ item.comparison }} · {{ item.roundsTotal }} 轮 · {{ rowTime(item.createdAt) }}</small>
                <small v-if="item.submission">有效 {{ item.submission.valid }} · 答对 {{ item.submission.correct }} · 排除 {{ item.submission.omitted }}</small>
                <span class="app-link">打开试听位 →</span>
              </button>
            </li>
          </ul>
        </section>
      </aside>
    </div>
  </main>
</template>
