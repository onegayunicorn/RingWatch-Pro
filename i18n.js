let catalog = {};

function lookup(key) {
  return key.split('.').reduce((value, part) => value && typeof value === 'object' ? value[part] : undefined, catalog);
}

function interpolate(template, values = {}) {
  return String(template).replace(/\{([A-Za-z0-9_]+)\}/g, (match, name) => values[name] ?? match);
}

function applyStaticCatalog() {
  document.querySelectorAll('[data-i18n]').forEach((element) => {
    const value = lookup(element.dataset.i18n);
    if (typeof value === 'string' && element.children.length === 0) element.textContent = value;
  });
  const attributes = { i18nPlaceholder: 'placeholder', i18nTitle: 'title', i18nAlt: 'alt', i18nAriaLabel: 'aria-label' };
  Object.entries(attributes).forEach(([dataKey, attribute]) => {
    document.querySelectorAll(`[data-${dataKey.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}]`).forEach((element) => {
      const key = element.dataset[dataKey];
      const value = lookup(key);
      if (typeof value === 'string') element.setAttribute(attribute, value);
    });
  });
}

export async function initI18n() {
  if (window.miniappI18n?.t) return true;
  try {
    const response = await fetch('./locales/en.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error('catalog-unavailable');
    catalog = await response.json();
    applyStaticCatalog();
    return true;
  } catch {
    return false;
  }
}

export function t(key, values) {
  if (window.miniappI18n?.t) {
    const translated = window.miniappI18n.t(key, values);
    if (translated && translated !== key) return translated;
  }
  const value = lookup(key);
  return interpolate(typeof value === 'string' ? value : key, values);
}
