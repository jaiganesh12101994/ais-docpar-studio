/**
 * Must load before Casual Docs. It keeps one browser backup for the whole page, so with two
 * editors "Restore" could load English into the Tamil panel. This flag tells it that the host
 * app handles files itself. The app saves both documents in sessionStore.
 */
Object.assign(window, { __deskApp__: { isDesktop: true } });

/** Casual Docs reads its colours from the page, not from a prop. */
export function setEditorTheme(dark: boolean): void {
  const theme = dark ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem('casual-editor:color-theme', theme);
  } catch {
    // Storage may be blocked: the attribute above still applies until the page reloads.
  }
}
