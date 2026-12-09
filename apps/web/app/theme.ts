export const themeStorageKey = 'senduncut:theme';
export const themeEventName = 'senduncut-theme-change';
export const themeColors = { dark: '#090e19', light: '#f8fafc' } as const;

export type Theme = keyof typeof themeColors;

/**
 * Runs before first paint so the page never flashes the wrong theme. A saved choice wins;
 * otherwise the operating system preference is followed, including live changes to it.
 * The script owns the theme-color meta tag; React would re-insert a rendered one on hydration.
 */
export const themeInitScript = `(function(){var d=document.documentElement,k=${JSON.stringify(themeStorageKey)},c=${JSON.stringify(themeColors)},q=matchMedia('(prefers-color-scheme: light)');function s(){try{var v=localStorage.getItem(k);if(v==='light'||v==='dark')return v}catch(e){}}function m(){var e=document.querySelector('meta[name="theme-color"]');if(!e){e=document.createElement('meta');e.name='theme-color';document.head.appendChild(e)}e.setAttribute('content',c[d.dataset.theme]||c.dark)}function a(t){d.dataset.theme=t;m()}a(s()||(q.matches?'light':'dark'));q.addEventListener('change',function(e){if(!s()){a(e.matches?'light':'dark');dispatchEvent(new Event(${JSON.stringify(themeEventName)}))}})})()`;
