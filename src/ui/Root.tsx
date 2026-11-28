import { useEffect, useState } from 'react';
import App from './App';
import { Landing } from './Landing';
import { Mark } from './Logo';

type View = 'site' | 'app';
const fromHash = (): View => (location.hash.startsWith('#/app') ? 'app' : 'site');

/** Site <-> dashboard, with an airlock-door transition: doors close, swap, doors open. */
export default function Root() {
  const [view, setView] = useState<View>(fromHash);
  const [closed, setClosed] = useState(false);
  const [target, setTarget] = useState<View>('app');

  useEffect(() => {
    const f = () => setView(fromHash());
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);

  const go = (to: View) => {
    if (closed || to === view) return;
    setTarget(to);
    setClosed(true);
    window.setTimeout(() => {
      history.pushState(null, '', to === 'app' ? '#/app' : '#/');
      setView(to);
      scrollTo(0, 0);
      window.setTimeout(() => setClosed(false), 520);
    }, 640);
  };

  return (
    <>
      {view === 'site' ? <Landing onEnter={() => go('app')} /> : <App onExit={() => go('site')} />}
      <div className={`doors ${closed ? 'closed' : ''}`} aria-hidden>
        <div className="door l" />
        <div className="door r" />
        <div className="seal">
          <Mark size={44} />
          <span>{target === 'app' ? 'SEALING YOUR SESSION' : 'BACK TO THE SITE'}</span>
          <i />
        </div>
      </div>
    </>
  );
}
