import { useMemo, useState } from 'react';
import type { Vault } from '../../core/vault';
import { cleanAnswer } from '../../core/detect/normalize';
import { TYPE_LABEL, TYPE_SHIELD } from '../../types';
import { Markdown } from './markdown';
import { Alert, Check, ChevronRight, Copy, FileText } from './icons';
import type { ChatTurn } from './turn';

function CopyBtn({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="cl-icon-btn cl-copy"
      aria-label={label}
      title={label}
      onClick={() => {
        void navigator.clipboard?.writeText(text).catch(() => {});
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
    >
      <span className={`cl-swap ${done ? '' : 'on'}`}>
        <Copy width={16} height={16} />
      </span>
      <span className={`cl-swap ${done ? 'on' : ''}`}>
        <Check width={16} height={16} />
      </span>
    </button>
  );
}

/** "What left your device": the sealed text with every fake marked. No real value in here. */
function ShieldDrawer({ turn }: { turn: ChatTurn }) {
  const parts = useMemo(() => {
    const fakes = [...turn.fakes].filter((f) => f.text.length > 1).sort((a, b) => b.text.length - a.text.length);
    if (!fakes.length) return [turn.sealed];
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${fakes.map((f) => esc(f.text)).join('|')})`, 'gi');
    return turn.sealed.split(re).map((part, i) => {
      const f = fakes.find((x) => x.text.toLowerCase() === part.toLowerCase());
      return f ? (
        <mark key={i} className={`cl-fake cl-fake-${TYPE_SHIELD[f.type]}`} title={`${TYPE_LABEL[f.type]} · realistic stand-in`}>
          {part}
        </mark>
      ) : (
        part
      );
    });
  }, [turn]);
  return (
    <div className="cl-drawer">
      <div className="cl-drawer-head">
        <span>What left your device</span>
        <span className="cl-drawer-st">
          <i /> sealed
        </span>
      </div>
      <p className="cl-sealed">{parts}</p>
      {turn.images?.some((i) => i.thumb) && (
        <div className="cl-sealed-imgs">
          {turn.images.filter((i) => i.thumb).map((i, k) => (
            <img key={k} src={i.thumb} alt={`Redacted copy of image ${k + 1}, as sent`} />
          ))}
        </div>
      )}
      <dl className="cl-facts">
        <div>
          <dt>Protected</dt>
          <dd>
            {(() => {
              const painted = (turn.images ?? []).reduce((n, i) => n + (i.mode === 'image' ? i.covered : 0), 0);
              const swapped = Math.max(0, turn.protectedCount - painted);
              return `${swapped} ${swapped === 1 ? 'item' : 'items'} swapped for realistic stand-ins${painted ? `, ${painted} painted over on images` : ''}`;
            })()}
          </dd>
        </div>
        <div>
          <dt>Checked by</dt>
          <dd>{turn.tier === 'rules+nano' ? 'Gemini Nano + rules, on this device' : 'On-device rules'}</dd>
        </div>
        {turn.receiptHash && (
          <div>
            <dt>Receipt</dt>
            <dd className="cl-mono">{turn.receiptHash.slice(0, 16)}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

export function UserMessage({ turn, fresh }: { turn: ChatTurn; fresh?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`cl-row cl-row-user ${fresh ? 'fresh' : ''}`}>
      <div className="cl-user">
        {turn.files?.length ? (
          <ul className="cl-files cl-files-sent" aria-label="Attached files">
            {turn.files.map((f, i) => (
              <li key={i} className="cl-file" title={`Sent as protected text (file-${i + 1}.${f.ext}); the file and its name stayed on this device`}>
                <FileText width={15} height={15} />
                <span className="cl-file-name">{f.name}</span>
                <span className="cl-file-size">{f.size < 1024 ? `${f.size} B` : `${Math.max(1, Math.round(f.size / 1024))} KB`}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {turn.images?.length ? (
          <ul className="cl-files cl-files-sent" aria-label="Attached images">
            {turn.images.map((im, i) => (
              <li key={i} className="cl-file cl-img" title={im.mode === 'image' ? 'A painted-over copy was sent' : 'The image stayed on this device; only the text read from it was sent'}>
                {im.thumb ? <img src={im.thumb} alt="" className="cl-img-thumb" /> : <span className="cl-img-thumb cl-img-wait" />}
                <span className="cl-img-meta">
                  <span className="cl-file-name">{im.name}</span>
                  <span className="cl-file-size">{im.mode === 'image' ? `Redacted copy · ${im.covered} covered` : `Text only${im.reader === 'nano' ? ' · read by Nano' : ''}`}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {turn.user && <div className="cl-bubble">{turn.user}</div>}
        <div className="cl-under">
          {turn.user && <CopyBtn text={turn.user} label="Copy message" />}
          {(turn.protectedCount > 0 || !!turn.images?.length) && (
            <button type="button" className={`cl-shield-chip ${open ? 'on' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              {turn.protectedCount} protected
              <ChevronRight width={12} height={12} className="cl-chev" />
            </button>
          )}
        </div>
        {(turn.protectedCount > 0 || !!turn.images?.length) && (
          <div className={`cl-collapse ${open ? 'open' : ''}`} inert={!open}>
            <div>
              <ShieldDrawer turn={turn} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function AssistantMessage({ turn, vault, onRetry, fresh }: { turn: ChatTurn; vault: Vault; onRetry?: () => void; fresh?: boolean }) {
  const restore = (t: string) => vault.restore(t).text;
  const streaming = turn.status === 'streaming' || turn.status === 'thinking';
  const sealed = vault.mend(cleanAnswer(turn.answerSealed ?? ''));
  const source = streaming ? sealed.slice(0, vault.streamCut(sealed)) : sealed;
  const flags = turn.flags ?? [];
  return (
    <div className={`cl-row cl-row-ai ${fresh ? 'fresh' : ''}`}>
      <div className={`cl-ai ${streaming ? 'live' : ''}`}>
        {turn.status === 'error' ? (
          <div className="cl-error" role="alert">
            <Alert width={16} height={16} />
            <div>
              <p>{turn.error ?? 'Something went wrong.'}</p>
              {onRetry && (
                <button type="button" className="cl-link-btn" onClick={onRetry}>
                  Try again
                </button>
              )}
            </div>
          </div>
        ) : !source && streaming ? (
          <div className="cl-thinking" role="status">
            Thinking
          </div>
        ) : (
          <div aria-live={streaming ? 'polite' : undefined} aria-busy={streaming}>
            <Markdown source={source} restore={restore} linksLive={!streaming} sentText={turn.sealed} />
            {streaming && <span className="cl-caret" aria-hidden />}
          </div>
        )}
        {!streaming && turn.status !== 'error' && (
          <div className="cl-under">
            <CopyBtn text={turn.answer ?? restore(sealed)} label="Copy answer" />
            {turn.status === 'stopped' && <span className="cl-note">Stopped</span>}
          </div>
        )}
        {!streaming && flags.length > 0 && (
          <ul className="cl-flags">
            {flags.map((f, i) => (
              <li key={i} title={f.detail}>
                <Alert width={14} height={14} />
                {f.kind === 'link'
                  ? 'Link added by the AI. Check it before opening.'
                  : f.kind === 'unrestored'
                    ? `“${f.text.slice(0, 60)}” is a stand-in the AI reworded: it could not be swapped back. Double-check it.`
                    : f.kind === 'hidden'
                      ? 'Hidden characters were removed from this answer.'
                      : f.kind === 'secret'
                        ? 'The answer contains something that looks like a credential.'
                        : 'The answer contains a risky instruction. Be careful.'}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
