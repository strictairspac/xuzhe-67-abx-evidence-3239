import config from '../../brief.json'

export const meta = config
export const routes = ['/', '/answer', '/records', '/workbench', '/handoff'] as const
export const navItems = [
  { path: '/', label: meta.modules[0] },
  { path: '/answer', label: meta.modules[1] },
  { path: '/records', label: meta.modules[2] },
  { path: '/workbench', label: meta.modules[3] },
  { path: '/handoff', label: meta.modules[4] },
] as const
export const moduleLabel = {
  overview: meta.modules[0],
  answer: meta.modules[1],
  records: meta.modules[2],
  workbench: meta.modules[3],
  handoff: meta.modules[4],
} as const
export const roles = [
  { value: 'operator', label: '录入员' },
  { value: 'reviewer', label: '复核员' },
  { value: 'reader', label: '访客' },
] as const

export function numberLabel(value: number) {
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value)
}

export function rowTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
}

export function clockLabel(seconds: number) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  const minutes = Math.floor(safe / 60)
  const rest = safe - minutes * 60
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`
}

export function applyTheme() {
  const { hue, surface, ink, chroma } = meta.palette
  const root = document.documentElement
  for (const [key, value] of Object.entries({ hue, surface, ink, chroma })) {
    root.style.setProperty('--' + key, String(value))
  }
  root.dataset.layout = meta.layout
  root.dataset.dark = String(surface < .5)
  root.dataset.industry = String(meta.port % 4)
  document.title = meta.title
}
