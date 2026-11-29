// Reading and replacing the site's own prompt box (textarea or contenteditable: ProseMirror,
// Quill) in a way the site's framework notices. Only SEALED text is ever written here.

const BLOCK = /^(P|DIV|LI|UL|OL|H[1-6]|PRE|BLOCKQUOTE|TR|TABLE|SECTION|ARTICLE)$/;

/** Text of a rich editor, one line per paragraph / <br>, the same in every browser and layout
 *  (innerText depends on CSS and drops line breaks in some editors: a fake would then touch the
 *  next word and could not be found again). */
export function editableText(el: Element): string {
  let out = '';
  const walk = (n: Node) => {
    for (const c of Array.from(n.childNodes)) {
      if (c.nodeType === 3) out += (c as Text).data;
      else if (c.nodeType === 1) {
        const tag = (c as Element).tagName;
        if (tag === 'BR') out += '\n';
        else {
          const block = BLOCK.test(tag);
          if (block && out && !out.endsWith('\n')) out += '\n';
          walk(c);
          if (block && !out.endsWith('\n')) out += '\n';
        }
      }
    }
  };
  walk(el);
  return out.replace(/\n$/, '');
}

export function readTextbox(el: Element): string {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el.value;
  return editableText(el);
}

function setNativeValue(el: HTMLTextAreaElement | HTMLInputElement, text: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, text);
  else el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function setEditableText(el: HTMLElement, text: string): void {
  el.focus();
  const doc = el.ownerDocument;
  doc.getSelection()?.selectAllChildren(el);
  let inserted = false;
  try {
    inserted = text ? doc.execCommand('insertText', false, text) : doc.execCommand('delete', false);
  } catch {
    inserted = false;
  }
  if (!inserted) {
    // fallback: one paragraph per line, as ProseMirror and Quill expect
    el.replaceChildren(
      ...(text ? text.split('\n') : ['']).map((line) => {
        const p = doc.createElement('p');
        if (line) p.textContent = line;
        else p.append(doc.createElement('br'));
        return p;
      }),
    );
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  }
}

export function writeTextbox(el: Element, text: string): void {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) setNativeValue(el, text);
  else setEditableText(el as HTMLElement, text);
}

export const clearTextbox = (el: Element) => writeTextbox(el, '');

/** Same text, ignoring how the editor laid out spaces and line breaks. */
export const sameText = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
