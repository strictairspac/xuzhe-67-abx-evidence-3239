<script setup lang="ts">
import { computed } from 'vue'
import { meta, moduleLabel } from '../core/workspace'
import { evaluate } from '../domain/analysis'
import { scenarios } from '../domain/controls'
import { useWorkspace, useSheets } from '../store'
import PlotPanel from '../components/PlotPanel.vue'

const app = useWorkspace()
const sheets = useSheets()
const current = computed(() => app.state.runs[0]?.result ?? evaluate(app.state.items, scenarios[0].values))
const sheetCount = computed(() => Object.keys(sheets.registry).length)
const submittedCount = computed(() => Object.values(sheets.registry).filter(sheet => sheet.status === 'submitted').length)
</script>

<template>
  <main>
    <section class="hero">
      <div class="hero-copy">
        <span class="hero-kicker">{{ meta.direction }}</span>
        <h1>{{ meta.title.split('·').at(-1) }}</h1><p>{{ meta.intro }}</p>
        <div class="actions">
          <RouterLink class="app-button primary abx-cta" to="/answer">打开{{ moduleLabel.answer }}·试听位 →</RouterLink>
          <RouterLink class="app-link" to="/records">{{ moduleLabel.records }}</RouterLink>
          <RouterLink class="app-link" to="/workbench">{{ moduleLabel.workbench }} →</RouterLink>
        </div>
      </div>
      <div class="hero-figure"><PlotPanel :plot="current.plot" /></div>
    </section>
    <div class="overview-grid">
      <section class="panel"><h2>今日工作</h2><p>{{ meta.scenario }}</p><ol class="inline-list"><li v-for="step in meta.playbook.slice(0, 3)" :key="step">{{ step }}</li></ol></section>
      <section class="panel"><h2>工作区进度</h2><p>{{ app.state.items.length }} 条听者记录 · {{ sheetCount }} 份盲听答卷（{{ submittedCount }} 份已交卷） · {{ app.state.runs.length }} 份演算 · {{ app.state.handoffs.length }} 份已签发交接凭证</p>
        <RouterLink class="app-link" to="/answer">进入{{ moduleLabel.answer }}</RouterLink>　<RouterLink class="app-link" to="/handoff">查看{{ moduleLabel.handoff }}</RouterLink>
      </section>
    </div>
  </main>
</template>
