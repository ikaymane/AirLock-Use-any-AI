// Reading and replacing the site's own prompt box (textarea or contenteditable: ProseMirror,
// Quill) in a way the site's framework notices. Only SEALED text is ever written here.

export function readTextbox(el: Element): string {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el.value;
  return (el as HTMLElement).innerText ?? el.textContent ?? '';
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
