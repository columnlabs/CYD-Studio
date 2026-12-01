/** Shared DOM, colour and formatting helpers. */
const Utils = (() => {
  const $ = (selector) => document.querySelector(selector);

  /** Build an <svg><use> icon from the inline sprite in template.html. */
  const icon = (name, className = 'ico') => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-' + name);
    svg.appendChild(use);
    return svg;
  };

  /** Escape text for safe interpolation into innerHTML. */
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  /** Turn a user-facing name into a valid Python identifier. */
  const pid = (s) => String(s ?? '').replace(/\W+/g, '_');
  const hx = (colour) => '0x' + colour.slice(1).toUpperCase();

  // LVGL fonts only exist in even steps between 8 and 48.
  const FONT_SIZES = [8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48];
  const fnt = (size) =>
    FONT_SIZES.reduce((best, candidate) =>
      Math.abs(candidate - size) < Math.abs(best - size) ? candidate : best
    );

  /** Darken a #rrggbb colour by a percentage. */
  const dk = (colour, percent) =>
    '#' + [1, 3, 5]
      .map((i) => Math.round(parseInt(colour.substr(i, 2), 16) * (1 - percent / 100)).toString(16).padStart(2, '0'))
      .join('');

  /** Blend a #rrggbb colour towards another colour by a percentage. */
  const mixc = (colour, target, percent) => {
    const v = parseInt(colour.slice(1), 16);
    return '#' + [v >> 16, (v >> 8) & 255, v & 255]
      .map((x) => Math.round(x + (target - x) * percent / 100).toString(16).padStart(2, '0'))
      .join('');
  };

  const rgba = (colour, alpha) => {
    const v = parseInt(colour.slice(1), 16);
    return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${alpha / 100})`;
  };

  const st = (message) => { $('#st').textContent = message; };

  /** Reflect that the project was just persisted to localStorage. */
  const markSaved = () => {
    const item = $('#save-state');
    if (!item) return;
    const label = item.querySelector('span') || item;
    label.textContent = 'Saved';
    item.classList.remove('just-saved');
    void item.offsetWidth;
    item.classList.add('just-saved');
  };

  const flash = (message) => {
    const button = $('#cp');
    if (!button) return;
    const label = button.querySelector('span') || button;
    const previous = label.dataset.label || label.textContent;
    label.dataset.label = previous;
    label.textContent = message;
    clearTimeout(button._flashTimer);
    button._flashTimer = setTimeout(() => { label.textContent = previous; }, 1800);
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  return { $, icon, esc, pid, hx, fnt, dk, mixc, rgba, st, markSaved, flash, sleep };
})();
