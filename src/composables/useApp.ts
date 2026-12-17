import { ref } from 'vue'
import { todayBJ, shiftDate } from '../api'

const qsDate = new URLSearchParams(location.search).get('date') || ''
const initial = /^\d{4}-\d{2}-\d{2}$/.test(qsDate) ? qsDate : todayBJ()

export const activeDate = ref(initial)
export const dateSheetOpen = ref(false)

export function setActiveDate(d: string): void {
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) activeDate.value = d
  dateSheetOpen.value = false
}

export function openDateSheet(): void {
  dateSheetOpen.value = true
}

export function closeDateSheet(): void {
  dateSheetOpen.value = false
}

export { todayBJ, shiftDate }
