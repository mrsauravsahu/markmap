import type { Markmap } from '@markmap/view';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A button of your own, or a changed built-in: `{ ...builtinButtons.fit, label: 'Reset' }`. */
export interface ToolbarButton {
  /** Names the button for screen readers and in its tooltip. Shown if there is no `icon`. */
  label: string;
  /** Path data of a line drawing in a 16 × 16 box. */
  icon?: string;
  /** URL of a full-color image, such as a logo, shown at icon size. Wins over `icon`. */
  image?: string;
  /** Checked whenever the map changes. */
  disabled?: (mm: Markmap) => boolean;
  onClick: (mm: Markmap) => void;
}

/** Built-in buttons, usable by name in `items`. */
export const builtinButtons = {
  'zoom-in': {
    label: 'Zoom in',
    icon: 'M8 3v10M3 8h10',
    disabled: (mm) => !mm.result || atLimit(mm.transform.k, mm.scaleLimits[1]),
    onClick: (mm) => {
      mm.zoomIn();
    },
  },
  'zoom-out': {
    label: 'Zoom out',
    icon: 'M3 8h10',
    disabled: (mm) => !mm.result || atLimit(mm.transform.k, mm.scaleLimits[0]),
    onClick: (mm) => {
      mm.zoomOut();
    },
  },
  fit: {
    label: 'Fit to view',
    icon: 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4',
    disabled: (mm) => !mm.result,
    onClick: (mm) => {
      mm.fit();
    },
  },
  'expand-all': {
    label: 'Expand all',
    icon: 'M4 6l4-4 4 4M4 10l4 4 4-4',
    disabled: (mm) => !mm.foldedIds.size,
    onClick: (mm) => {
      mm.expandAll();
    },
  },
} satisfies Record<string, ToolbarButton>;

/**
 * A built-in by name, `fold-level` for the level menu, `search` for the search box, or a
 * button of your own.
 */
export type ToolbarItem = keyof typeof builtinButtons | 'fold-level' | 'search' | ToolbarButton;

export const defaultToolbarItems: readonly ToolbarItem[] = [
  'zoom-in',
  'zoom-out',
  'fit',
  'expand-all',
  'fold-level',
  'search',
];

export interface ToolbarOptions {
  /** What to show, in order. Defaults to `defaultToolbarItems`. */
  items?: readonly ToolbarItem[];
}

export interface Toolbar {
  /** Put this on the page. It is not positioned; style `.markmap-toolbar` to place it. */
  readonly element: HTMLDivElement;
  /** Check what is enabled now. Needed only when a custom `disabled` depends on other things. */
  update(): void;
  /** Stop following the map and remove the element. */
  destroy(): void;
}

const CSS = `
.markmap-toolbar {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid color-mix(in srgb, var(--mm-text, #333) 20%, transparent);
  border-radius: 999px;
  background: var(--mm-bg, #fff);
  color: var(--mm-text, #333);
  font: 13px system-ui, sans-serif;
}
.markmap-toolbar button, .markmap-toolbar select {
  height: 26px;
  border: 0;
  border-radius: 4px;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.markmap-toolbar button { min-width: 26px; padding: 0 5px; border-radius: 999px; }
.markmap-toolbar button:hover:enabled, .markmap-toolbar select:hover:enabled {
  background: color-mix(in srgb, var(--mm-text, #333) 12%, transparent);
}
.markmap-toolbar input {
  box-sizing: border-box;
  flex: 1 1 120px;
  min-width: 0;
  height: 26px;
  padding: 0 12px;
  border: 1px solid color-mix(in srgb, var(--mm-text, #333) 20%, transparent);
  border-radius: 999px;
  background: none;
  color: inherit;
  font: inherit;
}
.markmap-toolbar .markmap-search-count { min-width: 3ch; padding: 0 4px; font-size: 12px; opacity: 0.7; white-space: nowrap; }
.markmap-toolbar .markmap-search-count:empty { display: none; }
.markmap-toolbar button:disabled, .markmap-toolbar select:disabled { opacity: 0.35; cursor: default; }
.markmap-toolbar :focus-visible { outline: 2px solid var(--mm-link, #0097e6); outline-offset: -2px; }
.markmap-toolbar option { background: Canvas; color: CanvasText; }
.markmap-toolbar img { display: block; margin: auto; width: 16px; height: 16px; }
.markmap-toolbar svg { display: block; margin: auto; width: 16px; height: 16px; }
.markmap-toolbar path { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
`;

/** Scales only get close to a limit once animations and floats are done with them. */
const atLimit = (scale: number, limit: number) => Math.abs(scale / limit - 1) < 1e-6;

function createIcon(doc: Document, path: string) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const shape = doc.createElementNS(SVG_NS, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

function createImage(doc: Document, src: string) {
  const img = doc.createElement('img');
  img.src = src;
  img.alt = '';
  return img;
}

/** Plain text of a node's label, for matching. */
function textOf(content: readonly unknown[]): string {
  let text = '';
  for (const part of content as {
    type?: string;
    value?: string;
    alt?: string;
    children?: unknown[];
  }[]) {
    if (typeof part.value === 'string') text += part.value;
    else if (part.type === 'image' || part.type === 'imageReference') text += part.alt ?? '';
    else if (part.children) text += textOf(part.children);
  }
  return text;
}

/** Ids of the nodes whose label contains `query`, ignoring case, in reading order. */
function findMatches(root: Markmap['tree'], query: string): string[] {
  const needle = query.trim().toLowerCase();
  const ids: string[] = [];
  if (!root || !needle) return ids;
  const visit = (node: NonNullable<Markmap['tree']>) => {
    if (textOf(node.content).toLowerCase().includes(needle)) ids.push(node.id);
    node.children.forEach(visit);
  };
  visit(root);
  return ids;
}

/** Depth of the deepest node with children: folding deeper than that does nothing. */
function deepestParent(node: Markmap['tree'], depth = 0): number {
  if (!node?.children.length) return 0;
  return Math.max(depth, ...node.children.map((child) => deepestParent(child, depth + 1)));
}

/**
 * A search box. Typing jumps to the first node whose label matches, unfolding what hides
 * it; Enter and Shift+Enter step through the matches, Escape clears the box.
 */
function createSearch(mm: Markmap, doc: Document): { element: HTMLElement; destroy: () => void } {
  const wrap = doc.createElement('span');
  wrap.style.display = 'inline-flex';
  wrap.style.alignItems = 'center';
  // Takes what the toolbar has left, so a wide toolbar ends in a long search box.
  wrap.style.flex = '1 1 auto';
  wrap.style.minWidth = '0';
  const input = doc.createElement('input');
  input.type = 'search';
  input.placeholder = 'Search';
  input.title = 'Search the map';
  input.setAttribute('aria-label', input.title);
  const count = doc.createElement('span');
  count.className = 'markmap-search-count';
  count.setAttribute('aria-live', 'polite');
  wrap.append(input, count);

  let matches: string[] = [];
  let at = 0;

  // A ring around the current match, drawn from where the view says the node is.
  const ring = doc.createElement('div');
  ring.setAttribute('aria-hidden', 'true');
  ring.style.cssText =
    'position:fixed;display:none;pointer-events:none;z-index:1;box-sizing:border-box;' +
    'border:2px solid var(--mm-link, #0097e6);border-radius:6px;' +
    'box-shadow:0 0 0 3px color-mix(in srgb, var(--mm-link, #0097e6) 25%, transparent)';
  const placeRing = () => {
    const rect = matches.length ? mm.screenRect(matches[at]) : undefined;
    if (!rect) {
      ring.style.display = 'none';
      return;
    }
    // The toolbar is not on the page when it is made, so find where it went.
    if (!ring.isConnected) {
      const root = wrap.getRootNode() as Document | ShadowRoot;
      (root instanceof ShadowRoot ? root : doc.body).append(ring);
    }
    const pad = 3;
    ring.style.display = 'block';
    ring.style.left = `${rect.x - pad}px`;
    ring.style.top = `${rect.y - pad}px`;
    ring.style.width = `${rect.width + pad * 2}px`;
    ring.style.height = `${rect.height + pad * 2}px`;
  };

  const show = () => {
    if (!input.value.trim()) count.textContent = '';
    else count.textContent = matches.length ? `${at + 1}/${matches.length}` : '0';
    // Keep a readable size: a map fitted to the page is too small to see a match in.
    if (matches.length) mm.focusNode(matches[at], { scale: Math.max(mm.transform.k, 1) });
    placeRing();
  };

  input.addEventListener('input', () => {
    matches = findMatches(mm.tree, input.value);
    at = 0;
    show();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      input.value = '';
      matches = [];
      show();
    } else if (event.key === 'Enter' && matches.length) {
      event.preventDefault();
      at = (at + (event.shiftKey ? -1 : 1) + matches.length) % matches.length;
      show();
    }
  });
  // Ctrl+F or Cmd+F searches the map instead of the browser's page search.
  const onFind = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f')
      return;
    if (!wrap.isConnected) return;
    event.preventDefault();
    input.focus();
    input.select();
  };
  doc.addEventListener('keydown', onFind);
  mm.on('zoom', placeRing);
  // A new tree can drop or rename the matches.
  mm.on('render', () => {
    placeRing();
    if (!input.value.trim()) return;
    const ids = findMatches(mm.tree, input.value);
    if (ids.length === matches.length && ids.every((id, i) => id === matches[i])) return;
    matches = ids;
    at = Math.min(at, Math.max(0, ids.length - 1));
    count.textContent = ids.length ? `${at + 1}/${ids.length}` : '0';
  });
  return {
    element: wrap,
    destroy() {
      doc.removeEventListener('keydown', onFind);
      ring.remove();
    },
  };
}

/**
 * Controls for a map, in plain DOM. They use the public view API, follow its events, and
 * take their colors from the map's theme.
 */
export function createToolbar(mm: Markmap, options: ToolbarOptions = {}): Toolbar {
  const doc = mm.element.ownerDocument;
  const element = doc.createElement('div');
  element.className = `markmap-toolbar ${mm.themeClass}`;
  element.setAttribute('role', 'toolbar');
  element.setAttribute('aria-label', 'Map controls');
  element.setAttribute('part', 'toolbar');
  const style = doc.createElement('style');
  style.textContent = CSS;
  element.append(style);

  const buttons: { el: HTMLButtonElement; item: ToolbarButton }[] = [];
  const cleanups: (() => void)[] = [];
  let levels: HTMLSelectElement | undefined;

  const updateButtons = () => {
    for (const { el, item } of buttons) el.disabled = item.disabled?.(mm) ?? false;
  };

  const updateLevels = () => {
    if (!levels) return;
    const deepest = deepestParent(mm.tree);
    levels.disabled = !deepest;
    if (levels.options.length === deepest + 1) return;
    const choices = Array.from({ length: deepest + 1 }, (_, i) => {
      const option = doc.createElement('option');
      option.value = i ? `${i}` : '';
      option.textContent = i ? `${i}` : 'Level';
      return option;
    });
    levels.replaceChildren(...choices);
  };

  const update = () => {
    updateButtons();
    updateLevels();
  };

  for (const entry of options.items ?? defaultToolbarItems) {
    if (entry === 'search') {
      const search = createSearch(mm, doc);
      element.append(search.element);
      cleanups.push(search.destroy);
      continue;
    }
    if (entry === 'fold-level') {
      const select = doc.createElement('select');
      select.title = 'Fold to level';
      select.setAttribute('aria-label', select.title);
      select.addEventListener('change', () => {
        if (select.value) mm.foldToLevel(Number(select.value));
        // A menu of actions, not a setting: folding by hand would make it wrong.
        select.value = '';
      });
      levels = select;
      element.append(select);
      continue;
    }
    const item: ToolbarButton = typeof entry === 'string' ? builtinButtons[entry] : entry;
    const el = doc.createElement('button');
    el.type = 'button';
    el.title = item.label;
    el.setAttribute('aria-label', item.label);
    if (item.image) el.append(createImage(doc, item.image));
    else if (item.icon) el.append(createIcon(doc, item.icon));
    else el.textContent = item.label;
    el.addEventListener('click', () => {
      item.onClick(mm);
      update();
    });
    buttons.push({ el, item });
    element.append(el);
  }

  const stop = [
    mm.on('zoom', updateButtons),
    mm.on('fold', updateButtons),
    mm.on('render', update),
  ];
  update();

  return {
    element,
    update,
    destroy() {
      for (const off of stop) off();
      for (const cleanup of cleanups) cleanup();
      element.remove();
    },
  };
}
