import config from '../../brief.json'

export const WORKSPACE_KEY = config.slug + ':workspace:v1'

export function readState(): import('./types').State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(WORKSPACE_KEY) ?? 'null')
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    return data
  } catch {
    return undefined
  }
}

export function writeState(state: import('./types').State) {
  try {
    localStorage.setItem(WORKSPACE_KEY, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
