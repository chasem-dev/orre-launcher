// The launcher's window in another language. The page and main.js write English, as they always have; this translates
// what they show, from the texts in launcher-text-<code>.js, and leaves a text without a translation in English. So new
// texts need nothing here to work: they show in English until someone adds them to the language's file.
//
// In the page it watches the document and translates texts and attributes (title, placeholder, ...) as they change; in
// main.js, translate() is for the system's own dialogs. English, the default, watches and changes nothing.
(function () {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  const LANGUAGES = node ? { es: require('./launcher-text-es') } : window.launcherLanguages || {};
  const DEFAULT = 'en';
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const normalize = code => typeof code === 'string' && has(LANGUAGES, code) ? code : DEFAULT;

  const SLOT = /\{(#?)(\d+)\}/;
  // Between two sentences, but not after "Mt." and the like.
  const SENTENCES = /((?<!\b(?:Mt|Sp|Lv|Nv|B|St|At|Def|Esp)\.)(?<=[.!?…]) (?=[\p{Lu}\d"«¡¿{]))/u;
  const SEPARATORS = [SENTENCES, /( · )/, /(, )/, /(: )/];
  const MAX_LENGTH = 4000, MAX_DEPTH = 4, CACHED = 5000;

  const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const slotsIn = text => [...text.matchAll(/\{#?(\d+)\}/g)].map(match => match[1]);

  // A language's texts ready to look up: the exact ones, and the patterns with the most words of their own first.
  function prepare({ texts }) {
    const exact = new Map(Object.entries(texts));
    for (const [english, translated] of Object.entries(texts)) {
      const from = english.split(SENTENCES), to = translated.split(SENTENCES);
      if (from.length < 3 || from.length !== to.length) continue;
      for (let i = 0; i < from.length; i += 2) {
        const known = slotsIn(from[i]);
        if (from[i].replace(/\{#?\d+\}/g, '').length > 8 && !exact.has(from[i]) && slotsIn(to[i]).every(slot => known.includes(slot)))
          exact.set(from[i], to[i]);
      }
    }
    const patterns = [];
    for (const [english, translated] of exact) {
      if (!SLOT.test(english)) continue;
      const words = english.replace(/\{#?\d+\}/g, '');
      if ((words.match(/[A-Za-z]/g) || []).length < 2) continue;
      const slots = [];
      const body = english.split(/(\{#?\d+\})/).map(part => {
        const slot = part.match(/^\{(#?)(\d+)\}$/);
        if (!slot) return literal(part);
        slots.push(slot[2]);
        return slot[1] ? '(\\d[\\d.,:]*)' : '(.*?)';
      }).join('');
      patterns.push({ match: new RegExp(`^${body}$`, 's'), start: english.slice(0, english.indexOf('{')), translated, slots, size: words.length });
    }
    patterns.sort((a, b) => b.size - a.size);
    return { exact, patterns, cache: new Map() };
  }

  const prepared = new Map();
  function language(code) {
    if (!prepared.has(code)) prepared.set(code, prepare(LANGUAGES[code]));
    return prepared.get(code);
  }

  // The translation, or null without one.
  function lookUp(words, text, depth) {
    if (words.exact.has(text)) return words.exact.get(text);
    if (depth > MAX_DEPTH || !/[A-Za-z]{2}/.test(text)) return null;
    for (const pattern of words.patterns) {
      if (!text.startsWith(pattern.start)) continue;
      const match = pattern.match.exec(text);
      if (!match || match.slice(1).some(part => SENTENCES.test(part))) continue;
      const values = {};
      pattern.slots.forEach((slot, i) => { values[slot] = translated(words, match[i + 1], depth + 1); });
      return pattern.translated.replace(/\{(\d+)\}/g, (_, slot) => values[slot] ?? '');
    }
    // Texts the launcher joins: sentences, then "a · b", lists and "label: value".
    for (const separator of SEPARATORS) {
      const parts = text.split(separator);
      if (parts.length < 3) continue;
      const done = parts.map((part, i) => i % 2 ? null : lookUp(words, part, depth + 1));
      if (done.some(part => part !== null)) return parts.map((part, i) => done[i] ?? part).join('');
    }
    return null;
  }

  function translated(words, text, depth = 0) {
    if (text.length > MAX_LENGTH) return text;
    const [, before, inner, after] = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!inner) return text;
    const key = inner.replace(/\s+/g, ' ');
    // Only whole texts are kept: a part's answer depends on how deep it was.
    let found = depth ? undefined : words.cache.get(key);
    if (found === undefined) {
      found = lookUp(words, key, depth);
      if (!depth) {
        if (words.cache.size >= CACHED) words.cache.clear();
        words.cache.set(key, found);
      }
    }
    return found === null ? text : before + found + after;
  }

  function translate(text, code) {
    const chosen = normalize(code);
    return chosen === DEFAULT || typeof text !== 'string' ? text : translated(language(chosen), text);
  }

  // The options of a dialog of the system's (Electron's dialog.show...), translated.
  function dialogOptions(options, code) {
    if (normalize(code) === DEFAULT) return options;
    const lines = text => text.split('\n').map(line => translate(line, code)).join('\n');
    const result = { ...options };
    for (const key of ['title', 'message', 'detail', 'buttonLabel', 'checkboxLabel']) if (result[key]) result[key] = lines(result[key]);
    if (result.buttons) result.buttons = result.buttons.map(text => translate(text, code));
    if (result.filters) result.filters = result.filters.map(filter => ({ ...filter, name: translate(filter.name, code) }));
    return result;
  }

  // Electron's dialog, its boxes in the language `code()` gives as each opens.
  function dialogs(dialog, code) {
    const inLanguage = name => (...args) => dialog[name](...args.slice(0, -1), dialogOptions(args.at(-1), code()));
    return Object.fromEntries(['showMessageBox', 'showOpenDialog', 'showSaveDialog'].map(name => [name, inLanguage(name)]));
  }

  if (node) {
    module.exports = { DEFAULT, LANGUAGES, normalize, translate, dialogs };
    return;
  }

  const ATTRIBUTES = ['title', 'placeholder', 'aria-label', 'alt', 'label'];
  // The activity log is for reports, and the changelog's lines are written per release: both stay in English.
  const LEFT_ALONE = 'script, style, textarea, code, [translate="no"], #log, #changelog-columns .changelog-details, #changelog-columns li, #changelog-columns p';
  const STORED = 'launcherLanguage';
  let current = DEFAULT;
  // What each text and attribute shows once translated, so that its own change isn't taken for a new text.
  const texts = new WeakMap(), attributes = new WeakMap();

  function shownIn(element, english) {
    const key = english.trim();
    for (const [selector, from, to] of LANGUAGES[current].contexts)
      if (key === from && element.closest(selector)) return english.replace(from, to);
    return translate(english, current);
  }

  function updateText(text) {
    const element = text.parentElement;
    if (!element || texts.get(text) === text.data || element.closest(LEFT_ALONE)) return;
    const shown = shownIn(element, text.data);
    texts.set(text, shown);
    if (shown !== text.data) text.data = shown;
  }

  function updateAttributes(element, names = ATTRIBUTES) {
    if (element.closest(LEFT_ALONE)) return;
    for (const name of names) {
      const value = element.getAttribute(name);
      if (!value) continue;
      if (!attributes.has(element)) attributes.set(element, {});
      const seen = attributes.get(element);
      if (seen[name] === value) continue;
      seen[name] = shownIn(element, value);
      if (seen[name] !== value) element.setAttribute(name, seen[name]);
    }
  }

  function updateTree(root) {
    if (root.nodeType === Node.TEXT_NODE) { updateText(root); return; }
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    updateAttributes(root);
    for (const element of root.querySelectorAll(ATTRIBUTES.map(name => `[${name}]`).join())) updateAttributes(element);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), found = [];
    while (walker.nextNode()) found.push(walker.currentNode);
    found.forEach(updateText);
  }

  function changed(records) {
    for (const record of records) {
      if (record.type === 'characterData') updateText(record.target);
      else if (record.type === 'attributes') updateAttributes(record.target, [record.attributeName]);
      else for (const added of record.addedNodes) if (added.isConnected) updateTree(added);
    }
  }

  // The language of the settings, once they're saved. A page that was in another one starts again: the launcher keeps
  // some of the texts it reads from the page, and those are in the language it had.
  function use(code) {
    const next = normalize(code);
    // Kept in the page too, so that it doesn't start in English and change when the settings arrive.
    try { localStorage.setItem(STORED, next); } catch (_) { /* only the first moment is in English */ }
    if (next === current) return;
    if (current !== DEFAULT) { location.reload(); return; }
    current = next;
    document.documentElement.lang = next;
    updateTree(document.documentElement);
    new MutationObserver(changed).observe(document.documentElement,
      { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  }

  window.launcherText = { use, choices: () => [[DEFAULT, 'English'], ...Object.entries(LANGUAGES).map(([code, each]) => [code, each.name])] };
  try { use(localStorage.getItem(STORED)); } catch (_) { /* English until the settings arrive */ }
})();
