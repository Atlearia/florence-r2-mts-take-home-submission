const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const esc = (x) =>
  String(x)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const icon = (n, s = 21) =>
  `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${icons[n]}</svg>`;
function flower(s = 26) {
  return `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 40 40" fill="currentColor">${Array.from({ length: 9 }, (_, i) => `<ellipse cx="20" cy="9" rx="4.05" ry="8.8" transform="rotate(${40 * i} 20 20)"/>`).join('')}<circle cx="20" cy="20" r="3.2"/></svg>`;
}
const brand = `<span class="brand">${flower(29)}Florence</span>`;
