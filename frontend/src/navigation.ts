let navigationGuard: (() => boolean) | undefined

export function setNavigationGuard(guard: (() => boolean) | undefined) {
  navigationGuard = guard
}

export function confirmNavigation() {
  return navigationGuard?.() ?? true
}

export function navigate(path: string, replace = false, skipGuard = false) {
  if (!skipGuard && !confirmNavigation()) return false
  if (replace) {
    window.history.replaceState({}, '', path)
  } else {
    window.history.pushState({}, '', path)
  }
  window.dispatchEvent(
    new PopStateEvent('popstate', { state: { navigationApproved: true } }),
  )
  return true
}
