import { parseBlocks } from '@markmap/parse';
import { blocksToHtml } from '@markmap/view';

/**
 * What a link in a map points to:
 * - `markdown`: a relative path to a Markdown file, shown in the preview;
 * - `local`: any other relative path, which the page cannot serve and so ignores;
 * - `other`: anything with a scheme, such as `https:` or `mailto:`, and `#` anchors.
 */
export type LinkKind = 'markdown' | 'local' | 'other';

export function classifyLink(href: string): LinkKind {
  const url = href.trim();
  if (!url || url.startsWith('#') || url.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(url)) {
    return 'other';
  }
  return /\.(?:md|markdown)$/i.test(url.split(/[?#]/)[0]) ? 'markdown' : 'local';
}

const BORDER = 'color-mix(in srgb, var(--mm-text, #333) 25%, transparent)';

export const PREVIEW_CSS = `
:host { --mm-preview-panel: max(var(--mm-preview-width, 50%), 420px); }
.markmap-preview { position: absolute; inset: 0; z-index: 3; display: none; flex-direction: column; box-sizing: border-box; background: var(--mm-bg, #fff); color: var(--mm-text, #333); font: 15px/1.6 system-ui, sans-serif; }
.markmap-preview[data-open] { display: flex; }
.markmap-preview header { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid ${BORDER}; }
.markmap-preview .title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.markmap-preview button { font: inherit; line-height: 1; padding: 6px 10px; cursor: pointer; color: inherit; background: none; border: 1px solid ${BORDER}; border-radius: 6px; }
.markmap-preview button:hover { background: color-mix(in srgb, var(--mm-text, #333) 12%, transparent); }
.markmap-preview :focus-visible { outline: 2px solid var(--mm-link, #0097e6); outline-offset: 2px; }
.markmap-preview .body { flex: 1; overflow: auto; padding: 4px 20px 32px; overflow-wrap: anywhere; -webkit-overflow-scrolling: touch; }
.markmap-preview .body img { max-width: 100%; height: auto; }
.markmap-preview .body a { color: var(--mm-link, #0097e6); }
.markmap-preview .body pre { overflow: auto; padding: 12px; border-radius: 6px; background: var(--mm-code-bg, #f6f8fa); color: var(--mm-code-text, inherit); }
.markmap-preview .body code { font-family: ui-monospace, monospace; font-size: 0.875em; }
.markmap-preview .body table { border-collapse: collapse; display: block; overflow: auto; }
.markmap-preview .body th, .markmap-preview .body td { padding: 4px 10px; border: 1px solid ${BORDER}; }
.markmap-preview .body blockquote { margin-left: 0; padding-left: 14px; border-left: 4px solid ${BORDER}; }
.markmap-preview .status { opacity: 0.8; }
@media (min-width: 768px) {
  .markmap-preview { inset: 0 0 0 auto; width: var(--mm-preview-panel); border-left: 1px solid ${BORDER}; box-shadow: -4px 0 16px rgba(0, 0, 0, 0.12); }
  :host([data-preview-open]) .markmap-toolbar { left: calc((100% - var(--mm-preview-panel)) / 2); width: min(560px, calc(100% - var(--mm-preview-panel) - 24px)); }
}
`;

const fileName = (url: URL) => decodeURIComponent(url.pathname.split('/').pop() || url.href);

/**
 * A panel over a map that shows one Markdown file: full-screen on a phone, the right side of
 * the map on a larger screen.
 */
export class Preview {
  readonly element: HTMLElement;
  private title: HTMLElement;
  private body: HTMLElement;
  private closeButton: HTMLButtonElement;
  private request?: AbortController;
  private opener?: Element | null;

  constructor(
    private host: HTMLElement,
    private onChange: (url: URL | undefined) => void,
  ) {
    const doc = host.ownerDocument;
    const make = <T extends HTMLElement>(tag: string, className?: string) => {
      const element = doc.createElement(tag) as T;
      if (className) element.className = className;
      return element;
    };
    this.element = make('aside', 'markmap-preview');
    this.element.setAttribute('part', 'preview');
    this.element.setAttribute('aria-label', 'Markdown preview');
    const header = make('header');
    this.title = make('span', 'title');
    this.closeButton = make<HTMLButtonElement>('button');
    this.closeButton.type = 'button';
    this.closeButton.textContent = '✕';
    this.closeButton.title = 'Close preview';
    this.closeButton.setAttribute('aria-label', 'Close preview');
    this.closeButton.addEventListener('click', () => this.close());
    header.append(this.title, this.closeButton);
    this.body = make('div', 'body');
    this.body.tabIndex = 0;
    this.element.append(header, this.body);
    this.element.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      this.close();
    });
    this.body.addEventListener('click', (event) => this.followLink(event));
  }

  get isOpen(): boolean {
    return this.element.hasAttribute('data-open');
  }

  /** Show the file at `url`, or why it cannot be shown. */
  async open(url: URL): Promise<void> {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    if (!this.isOpen) this.opener = this.host.shadowRoot?.activeElement ?? null;
    this.element.setAttribute('data-open', '');
    this.host.setAttribute('data-preview-open', '');
    this.element.dataset.url = url.href;
    this.title.textContent = fileName(url);
    this.show('Loading…');
    this.closeButton.focus({ preventScroll: true });
    this.onChange(url);
    try {
      const response = await fetch(url, { signal: request.signal });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`.trim());
      const html = await blocksToHtml(parseBlocks(await response.text()));
      if (request.signal.aborted) return;
      this.body.innerHTML = html;
      this.resolveUrls(url);
      this.body.scrollTop = 0;
    } catch (error) {
      if (request.signal.aborted) return;
      const reason = error instanceof Error ? error.message : String(error);
      this.show(`Could not load ${url.pathname}: ${reason}.`);
      if (url.protocol === 'file:') {
        this.body.append(
          this.note(
            'Browsers block reading files from disk. Serve this folder instead, for example with npx http-server.',
          ),
        );
      }
    }
  }

  close(): void {
    if (!this.isOpen) return;
    this.request?.abort();
    this.element.removeAttribute('data-open');
    this.host.removeAttribute('data-preview-open');
    delete this.element.dataset.url;
    this.body.replaceChildren();
    (this.opener as HTMLElement | null)?.focus?.({ preventScroll: true });
    this.opener = undefined;
    this.onChange(undefined);
  }

  destroy(): void {
    this.request?.abort();
    this.element.remove();
  }

  private note(text: string) {
    const p = this.host.ownerDocument.createElement('p');
    p.className = 'status';
    p.textContent = text;
    return p;
  }

  private show(text: string) {
    this.body.replaceChildren(this.note(text));
  }

  /** Links and images in the file are relative to the file, not to the page. */
  private resolveUrls(file: URL) {
    for (const img of this.body.querySelectorAll('img[src]')) {
      const src = img.getAttribute('src')!;
      if (classifyLink(src) !== 'other') img.setAttribute('src', new URL(src, file).href);
    }
    for (const a of this.body.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href')!;
      if (classifyLink(href) === 'other') continue;
      a.setAttribute('href', new URL(href, file).href);
      a.setAttribute('data-local', classifyLink(href));
    }
  }

  /** Links to other Markdown files stay in the panel; other local files do nothing. */
  private followLink(event: Event) {
    const link = (event.target as Element).closest?.('a[href]');
    if (!link) return;
    const href = link.getAttribute('href')!;
    if (href.startsWith('#')) {
      event.preventDefault();
      const id = decodeURIComponent(href.slice(1));
      this.body.querySelector(`[id="${id.replace(/["\\]/g, '\\$&')}"]`)?.scrollIntoView();
      return;
    }
    const kind = link.getAttribute('data-local');
    if (!kind) return;
    event.preventDefault();
    if (kind === 'markdown') void this.open(new URL(href));
  }
}
