<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { resolveClip, type ClipRef } from '../domain/clips'

const props = defineProps<{ clip: ClipRef }>()
const audio = new Audio()
const playing = ref(false)
const busy = ref(false)
const error = ref('')

function stop() {
  audio.pause()
  audio.currentTime = 0
  playing.value = false
}

async function toggle() {
  if (playing.value) {
    stop()
    return
  }
  error.value = ''
  busy.value = true
  try {
    if (!audio.src) {
      const resolved = await resolveClip(props.clip)
      audio.src = resolved.url
    }
    audio.onended = () => { playing.value = false }
    await audio.play()
    playing.value = true
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '录音预览失败'
    playing.value = false
  } finally {
    busy.value = false
  }
}

onBeforeUnmount(() => {
  audio.pause()
  audio.removeAttribute('src')
})
</script>

<template>
  <span class="clip-preview">
    <button type="button" class="abx-mini" :class="{ 'is-playing': playing }" :aria-pressed="playing" :disabled="busy" @click="toggle">
      <svg v-if="!playing" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 3.2v9.6L13 8z" fill="currentColor" /></svg>
      <svg v-else viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3" width="3.4" height="10" fill="currentColor" /><rect x="9.1" y="3" width="3.4" height="10" fill="currentColor" /></svg>
      {{ busy ? '准备' : playing ? '停止' : '试听' }}
    </button>
    <small v-if="error" class="feedback">{{ error }}</small>
  </span>
</template>
