import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { workspace } from './core/state'
import { sheetWorkspace } from './core/sheets'
import type { SheetDoc } from './core/sheets'

export const useWorkspace = defineStore('workspace', () => {
  const state = shallowRef(workspace.state())
  workspace.subscribe(() => { state.value = workspace.state() })
  return { state }
})

export const useSheets = defineStore('sheets', () => {
  const registry = shallowRef<Record<string, SheetDoc>>(sheetWorkspace.snapshot())
  sheetWorkspace.subscribe(() => { registry.value = sheetWorkspace.snapshot() })
  return { registry }
})

export { workspace, sheetWorkspace }
