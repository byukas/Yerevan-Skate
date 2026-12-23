// Lighting is a presentation preference, never part of a run, save or difficulty.
export const periodKey = 'yerevan.afterdark.light.v1'
export function readPeriod() {
  try {
    return localStorage.getItem(periodKey) === 'day'
  } catch {
    return false
  }
}
export function savePeriod(day: boolean) {
  try {
    localStorage.setItem(periodKey, day ? 'day' : 'night')
  } catch {
    /* Private browsing: session only */
  }
}
