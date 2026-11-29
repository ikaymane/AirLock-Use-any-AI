import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { EntityType } from '../../types';
import { TYPE_LABEL } from '../../types';
import { ArrowUp, Close, FileText, Paperclip, StopSq } from './icons';
import { ATTACH_ACCEPT } from '../../core/attachments';

/** Something the gate wants a decision on before this message can leave. */
export interface StopItem {
  text: string;
  type: EntityType;
}

export interface StopState {
  /** true: a lock failed (only Protect or Edit). false: a second look suggests something. */
  hard: boolean;
  items: StopItem[];
}

export interface ComposerHandle {
  focus(): void;
}

interface Props {
  value: string;
  onChange(v: string): void;
  onSend(): void;
  onStop(): void;
  streaming: boolean;
  preparing: boolean;
  disabledReason?: string;
  shieldCount: number;
  /** Shown while the message is checked: with Nano and files this can take a minute. */
  busyNote: string;
  stop: StopState | null;
  /** Health details in this message: they leave as another one unless the user keeps them. */
  health: { swapped: string[]; kept: string[] };
  onKeepHealth(keep: boolean): void;
  onProtect(): void;
  onSendAsIs(): void;
  onEdit(): void;
  /** Files attached to the next message (read on this device; only their sealed text is sent). */
  files: { id: string; name: string; size: number; note?: string; hidden?: number }[];
  /** Documents still being read on this device. */
  reading: { id: string; name: string; step: string }[];
  /** Images being read / ready: a painted-over copy, or text only. */
  images: ComposerImage[];
  onToggleImageMode(id: string): void;
  onAttach(files: File[]): void;
  onRemoveFile(id: string): void;
}

export interface ComposerImage {
  id: string;
  name: string;
  status: 'reading' | 'ready' | 'error';
  step?: string;
  error?: string;
  mode: 'image' | 'text';
  thumb?: string;
  covered: number;
  leftover: number;
  canImage: boolean;
  canText: boolean;
  nano: boolean;
}

const kb = (n: number) => (n < 1024 ? `${n} B` : `${Math.max(1, Math.round(n / 1024))} KB`);

const quoted = (xs: string[]) => xs.slice(0, 3).map((x) => `“${x}”`).join(', ') + (xs.length > 3 ? ` and ${xs.length - 3} more` : '');
const kindOf = (t: EntityType) => (t === 'PERSON' ? 'a name' : TYPE_LABEL[t].toLowerCase());

export const Composer = forwardRef<ComposerHandle, Props>(function Composer(p, ref) {
  const ta = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => ta.current?.focus() }), []);

  // auto-grow, up to ~10 lines
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 240) + 'px';
  }, [p.value]);

  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const reading = p.reading.length > 0 || p.images.some((i) => i.status === 'reading');
  const canSend = (!!p.value.trim() || p.files.length > 0 || p.images.some((i) => i.status === 'ready')) && !reading && !p.streaming && !p.preparing && !p.disabledReason;
  // Enter while a file is still being read: the message goes when it is. Not if one of them could not be read, or was
  // removed, or the message was changed meanwhile.
  const [soon, setSoon] = useState<number | null>(null);
  const attached = p.files.length + p.reading.length + p.images.filter((i) => i.status !== 'error').length;
  useEffect(() => {
    if (soon === null) return;
    if (attached < soon || !p.value.trim()) setSoon(null);
    else if (attached > soon) setSoon(attached); // the next of several files
    else if (canSend) {
      setSoon(null);
      p.onSend();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soon, attached, canSend, p.value]);
  const take = (list: FileList | null | undefined) => {
    const files = [...(list ?? [])];
    if (files.length) p.onAttach(files);
  };

  return (
    <div className="cl-composer-wrap">
      {p.stop && (
        <div className={`cl-stopbar ${p.stop.hard ? 'hard' : ''}`} role="alertdialog" aria-label="Needs a look before sending">
          <div className="cl-stop-text">
            <span className="cl-placard">{p.stop.hard ? 'Blocked before sending' : 'Needs a look'}</span>
            {p.stop.items.length === 1 ? (
              <>
                <b>“{p.stop.items[0].text}”</b> {p.stop.hard ? `is ${kindOf(p.stop.items[0].type)} that isn't protected yet.` : `might be ${kindOf(p.stop.items[0].type)}.`}
              </>
            ) : (
              <>
                {p.stop.items.length} things need a look:{' '}
                {p.stop.items.map((it, i) => (
                  <b key={i}>
                    {i ? ', ' : ''}“{it.text}”
                  </b>
                ))}
              </>
            )}
          </div>
          <div className="cl-stop-actions">
            <button type="button" className="cl-btn primary" onClick={p.onProtect} autoFocus>
              Protect &amp; send
            </button>
            {!p.stop.hard && (
              <button type="button" className="cl-btn" onClick={p.onSendAsIs}>
                Send as is
              </button>
            )}
            <button type="button" className="cl-btn ghost" onClick={p.onEdit}>
              Edit
            </button>
          </div>
        </div>
      )}
      {!p.stop && p.health.swapped.length + p.health.kept.length > 0 && (
        <div className="cl-health" role="status">
          <span>
            {p.health.swapped.length > 0 ? (
              <>
                <b>{quoted(p.health.swapped)}</b> will leave as another health detail, so advice about {p.health.swapped.length > 1 ? 'them' : 'it'} could be wrong.
              </>
            ) : (
              <>
                <b>{quoted(p.health.kept)}</b> will be sent as written. Names and numbers stay protected.
              </>
            )}
          </span>
          <button type="button" className="cl-link-btn" onClick={() => p.onKeepHealth(p.health.swapped.length > 0)}>
            {p.health.swapped.length > 0 ? (p.health.swapped.length > 1 ? 'Keep them' : 'Keep it') : 'Swap again'}
          </button>
        </div>
      )}
      <form
        className={`cl-composer ${dragging ? 'is-drop' : ''}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) p.onSend();
        }}
        onDragOver={(e) => {
          if (p.disabledReason || ![...e.dataTransfer.types].includes('Files')) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          if (p.disabledReason) return;
          e.preventDefault();
          setDragging(false);
          take(e.dataTransfer.files);
        }}
      >
        {p.images.length > 0 && (
          <ul className="cl-files" aria-label="Attached images">
            {p.images.map((im) => (
              <li key={im.id} className={`cl-file cl-img ${im.status}`} aria-busy={im.status === 'reading'}>
                {im.thumb ? <img src={im.thumb} alt="" className="cl-img-thumb" /> : <span className="cl-img-thumb cl-img-wait">{im.status === 'reading' && <span className="cl-spin" />}</span>}
                <span className="cl-img-meta">
                  <span className="cl-file-name">{im.name}</span>
                  <span className={`cl-file-size ${im.status === 'error' || im.leftover ? 'bad' : ''}`}>
                    {im.status === 'reading'
                      ? `${im.step ?? 'Reading'}…`
                      : im.status === 'error'
                        ? im.error
                        : im.mode === 'image'
                          ? im.leftover
                            ? `${im.leftover} still legible: blocked`
                            : `Redacted copy · ${im.covered} covered`
                          : `Text only · image stays here${im.nano ? ' · read by Nano' : ''}`}
                  </span>
                  {im.status === 'ready' && im.canImage && im.canText && (
                    <button type="button" className="cl-mode" onClick={() => p.onToggleImageMode(im.id)}>
                      {im.mode === 'image' ? 'Send text only' : 'Send redacted copy'}
                    </button>
                  )}
                </span>
                <button type="button" className="cl-file-x" aria-label={`Remove ${im.name}`} onClick={() => p.onRemoveFile(im.id)}>
                  <Close width={13} height={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {p.files.length + p.reading.length > 0 && (
          <ul className="cl-files" aria-label="Attached files">
            {p.files.map((f) => (
              <li key={f.id} className="cl-file" title={`${f.name}: read on this device; only its protected text is sent`}>
                <FileText width={15} height={15} />
                <span className="cl-file-name">{f.name}</span>
                <span className="cl-file-size">{f.note ?? kb(f.size)}</span>
                {f.hidden ? (
                  <span className="cl-file-size" title="Text that cannot be seen in the document (covered, white on white, hidden rows or slides…) was left out: it is not sent.">
                    {f.hidden} hidden left out
                  </span>
                ) : null}
                <button type="button" className="cl-file-x" aria-label={`Remove ${f.name}`} onClick={() => p.onRemoveFile(f.id)}>
                  <Close width={13} height={13} />
                </button>
              </li>
            ))}
            {p.reading.map((r) => (
              <li key={r.id} className="cl-file" aria-busy="true">
                <span className="cl-spin" />
                <span className="cl-file-name">{r.name}</span>
                <span className="cl-file-size" role="status">
                  {r.step}…
                </span>
                <button type="button" className="cl-file-x" aria-label={`Stop reading ${r.name}`} onClick={() => p.onRemoveFile(r.id)}>
                  <Close width={13} height={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={ta}
          rows={1}
          value={p.value}
          placeholder={p.disabledReason ?? 'Message ChatLock'}
          aria-label="Message"
          disabled={!!p.disabledReason}
          // typed text must not reach any other service: no browser spell-check upload, no writing assistants
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="sentences"
          data-gramm="false"
          data-gramm_editor="false"
          data-enable-grammarly="false"
          onChange={(e) => (setSoon(null), p.onChange(e.target.value))}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              take(e.clipboardData.files);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (p.stop) p.onProtect();
              else if (canSend) p.onSend();
              else if (reading && p.value.trim() && !p.streaming && !p.preparing && !p.disabledReason) setSoon(attached);
            } else if (e.key === 'Escape' && p.streaming) {
              e.preventDefault();
              p.onStop();
            }
          }}
        />
        <div className="cl-composer-bar">
          <div className="cl-bar-left">
            <button
              type="button"
              className="cl-icon-btn cl-attach"
              aria-label="Attach a file or image"
              title="Attach a PDF, Office or text file, an email, or an image. It is read and protected on this device."
              disabled={!!p.disabledReason || p.streaming}
              onClick={() => picker.current?.click()}
            >
              <Paperclip width={17} height={17} />
            </button>
            <input
              ref={picker}
              type="file"
              multiple
              accept={`${ATTACH_ACCEPT},image/png,image/jpeg,image/webp,image/gif,image/bmp`}
              hidden
              onChange={(e) => {
                take(e.target.files);
                e.target.value = '';
              }}
            />
            <span className={`cl-placard cl-live ${p.shieldCount ? 'ok' : ''}`} title="Protected on this device before anything is sent">
            {p.preparing ? p.busyNote : soon !== null ? 'Sends when the files are read' : p.shieldCount ? `${p.shieldCount} will be protected` : 'Protected on device'}
            </span>
          </div>
          <button
            type={p.streaming ? 'button' : 'submit'}
            className={`cl-send ${p.streaming ? 'is-stop' : p.preparing ? 'is-busy' : 'is-send'}`}
            disabled={!p.streaming && !canSend}
            onClick={p.streaming ? p.onStop : undefined}
            aria-label={p.streaming ? 'Stop generating' : 'Send message'}
            title={p.streaming ? 'Stop (Esc)' : 'Send (Enter)'}
          >
            <span className="cl-swap s-send">
              <ArrowUp width={17} height={17} />
            </span>
            <span className="cl-swap s-busy">
              <span className="cl-spin" />
            </span>
            <span className="cl-swap s-stop">
              <StopSq width={14} height={14} />
            </span>
          </button>
        </div>
      </form>
      <p className="cl-disclaimer">ChatLock can make mistakes. Names, numbers and IDs stay on this device; only protected text reaches the AI.</p>
    </div>
  );
});
