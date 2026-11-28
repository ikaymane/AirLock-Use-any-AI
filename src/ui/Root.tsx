import { useEffect, useState } from 'react';
import App from './App';
import { Landing } from './Landing';
import { Mark } from './Logo';
import Chat from './chat/Chat';

type View = 'site' | 'app' | 'chat';
const fromHash = (): View => (location.hash.startsWith('#/app') ? 'app' : location.hash.startsWith('#/chat') ? 'chat' : 'site');
const HASH: Record<View, string> = { site: '#/', app: '#/app', chat: '#/chat' };
const DOOR_LABEL: Record<View, string> = { site: 'BACK TO THE SITE', app: 'SEALING YOUR SESSION', chat: 'OPENING CHATLOCK' };

/** Site <-> dashboard <-> ChatLock, with an airlock-door transition: doors close, swap, doors open. */
export default function Root() {
  const [view, setView] = useState<View>(fromHash);
  const [closed, setClosed] = useState(false);
  const [target, setTarget] = useState<View>('app');

  useEffect(() => {
    const f = () => setView(fromHash());
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);

  useEffect(() => {
    document.title = view === 'chat' ? 'ChatLock — by Airlock' : 'Airlock — the on-device security layer for generative AI';
  }, [view]);

  const go = (to: View) => {
    if (closed || to === view) return;
    setTarget(to);
    setClosed(true);
    window.setTimeout(() => {
      history.pushState(null, '', HASH[to]);
      setView(to);
      scrollTo(0, 0);
      window.setTimeout(() => setClosed(false), 520);
    }, 640);
  };

  return (
    <>
      {view === 'site' ? (
        <Landing onEnter={() => go('app')} onChat={() => go('chat')} />
      ) : view === 'app' ? (
        <App onExit={() => go('site')} onChat={() => go('chat')} />
      ) : (
        <Chat onDashboard={() => go('app')} />
      )}
      <div className={`doors ${closed ? 'closed' : ''}`} aria-hidden>
        <div className="door l" />
        <div className="door r" />
        <div className="seal">
          <Mark size={44} />
          <span>{DOOR_LABEL[target]}</span>
          <i />
        </div>
      </div>
    </>
  );
}
