let closeDrawer = null

export function registerLauncherDrawerClose(handler) {
  closeDrawer = typeof handler === 'function' ? handler : null
  return () => {
    if (closeDrawer === handler) {
      closeDrawer = null
    }
  }
}

export function requestLauncherDrawerClose() {
  closeDrawer?.()
}

export function isLauncherDrawerOpen() {
  return document.body.classList.contains('launcher-drawer-open')
}
