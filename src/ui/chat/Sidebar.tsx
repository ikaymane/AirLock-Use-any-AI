import { useEffect, useRef, useState } from 'react';
import type { ChatMeta } from '../../core/chatStore';
import { Mark } from '../Logo';
import { Close, Dots, PanelLeft, Pencil, Plus, Trash } from './icons';

interface Props {
  chats: ChatMeta[];
  activeId: string | null;
  open: boolean;
  tierLabel: string;
  nanoAction?: { label: string; run(): void };
  onClose(): void;
  onCollapse(): void;
  onNew(): void;
  onSelect(id: string): void;
  onRename(id: string, title: string): void;
  onDelete(id: string): void;
  onForget(): void;
  onDashboard(): void;
}

const DAY = 24 * 60 * 60 * 1000;

function groups(chats: ChatMeta[]) {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const out: { label: string; items: ChatMeta[] }[] = [
    { label: 'Today', items: [] },
    { label: 'Yesterday', items: [] },
    { label: 'Previous 7 days', items: [] },
  ];
  for (const c of chats) {
    if (c.updatedAt >= startOfToday) out[0].items.push(c);
    else if (c.updatedAt >= startOfToday - DAY) out[1].items.push(c);
    else out[2].items.push(c);
  }
  return out.filter((g) => g.items.length);
}

function Row({ c, active, onSelect, onRename, onDelete }: { c: ChatMeta; active: boolean; onSelect(): void; onRename(t: string): void; onDelete(): void }) {
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(c.title);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMenu(false);
    addEventListener('mousedown', close);
    return () => removeEventListener('mousedown', close);
  }, [menu]);
  if (editing)
    return (
      <form
        className="cl-chat-row editing"
        onSubmit={(e) => {
          e.preventDefault();
          onRename(title);
          setEditing(false);
        }}
      >
        <input
          autoFocus
          value={title}
          maxLength={80}
          aria-label="Chat name"
          spellCheck={false}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => (onRename(title), setEditing(false))}
          onKeyDown={(e) => e.key === 'Escape' && (setTitle(c.title), setEditing(false))}
        />
      </form>
    );
  // a chat born in the last moments slides in (not the whole list on load)
  const born = Date.now() - c.createdAt < 2500;
  return (
    <div ref={box} className={`cl-chat-row ${active ? 'on' : ''} ${menu ? 'menu' : ''} ${born ? 'born' : ''}`}>
      <button type="button" className="cl-chat-title" onClick={onSelect} onDoubleClick={() => setEditing(true)} title={c.title}>
        {c.title}
      </button>
      <button type="button" className="cl-row-more" aria-label="Chat options" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
        <Dots width={16} height={16} />
      </button>
      {menu && (
        <div className="cl-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => (setMenu(false), setTitle(c.title), setEditing(true))}>
            <Pencil width={15} height={15} /> Rename
          </button>
          <button type="button" role="menuitem" className="danger" onClick={() => (setMenu(false), onDelete())}>
            <Trash width={15} height={15} /> Delete
          </button>
        </div>
      )}
    </div>
  );
}

export function Sidebar(p: Props) {
  return (
    <>
      <div className={`cl-scrim ${p.open ? 'show' : ''}`} onClick={p.onClose} aria-hidden />
      <aside className={`cl-side ${p.open ? 'open' : ''}`} aria-label="Chats">
        <div className="cl-brand">
          <span className="cl-brand-mark">
            <Mark size={22} />
          </span>
          <span className="cl-brand-name">
            CHATLOCK
            <small>by Airlock</small>
          </span>
          <button type="button" className="cl-icon-btn cl-only-mobile" aria-label="Close menu" onClick={p.onClose}>
            <Close />
          </button>
          <button type="button" className="cl-icon-btn cl-only-desktop" aria-label="Close sidebar" title="Close sidebar (Ctrl+Shift+S)" onClick={p.onCollapse}>
            <PanelLeft />
          </button>
        </div>
        <button type="button" className="cl-new" onClick={p.onNew} title="New chat (Ctrl+Shift+O)">
          <Plus width={17} height={17} /> New chat
          <kbd>Ctrl ⇧ O</kbd>
        </button>
        <nav className="cl-chats">
          {p.chats.length === 0 && <p className="cl-empty-list">Your chats appear here. They stay on this device, encrypted.</p>}
          {groups(p.chats).map((g) => (
            <section key={g.label}>
              <h3>{g.label}</h3>
              {g.items.map((c) => (
                <Row key={c.id} c={c} active={c.id === p.activeId} onSelect={() => p.onSelect(c.id)} onRename={(t) => p.onRename(c.id, t)} onDelete={() => p.onDelete(c.id)} />
              ))}
            </section>
          ))}
        </nav>
        <div className="cl-side-foot">
          <div className="cl-protect">
            <span className="cl-placard ok">On-device protection</span>
            <small>{p.tierLabel}</small>
          </div>
          {p.nanoAction && (
            <button type="button" className="cl-foot-btn accent" onClick={p.nanoAction.run}>
              {p.nanoAction.label}
            </button>
          )}
          <button type="button" className="cl-foot-btn" onClick={p.onDashboard}>
            Security dashboard ↗
          </button>
          <button type="button" className="cl-foot-btn danger" onClick={p.onForget}>
            Forget everything
          </button>
        </div>
      </aside>
    </>
  );
}
