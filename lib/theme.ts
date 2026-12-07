/** Light / dark theme. The "dark" class on <html> switches the colour variables in globals.css. */

export const THEME_KEY = "theme";
const COLORS = { light: "#F8F7F2", dark: "#14161E" };

export function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dark ? COLORS.dark : COLORS.light));
  try {
    localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
  } catch {
    /* private mode: the saved account setting still applies after login */
  }
}

/**
 * Runs in <head> before the page paints, so a dark phone never flashes white.
 * It only reads the copy kept on this device; the account's own setting replaces it after login.
 */
export const THEME_BOOT_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="dark"){document.documentElement.classList.add("dark");var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content","${COLORS.dark}")}}catch(e){}`;
