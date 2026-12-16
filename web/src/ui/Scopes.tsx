import { useLayoutEffect, useRef } from 'react';

import { useScheme } from '../appearance';

import { scopeBox, type ScopeBox, type ScopeView } from './scopeBox';

/** The graph's place in the card. `scopeBox.ts` draws in it. */
export function Scope(view: Omit<ScopeView, 'scheme'>) {
  const scheme = useScheme();
  const box = useRef<HTMLDivElement>(null);
  const scope = useRef<ScopeBox | null>(null);
  useLayoutEffect(() => {
    if (!box.current) return;
    scope.current = scopeBox(box.current);
    return () => {
      scope.current?.stop();
      scope.current = null;
    };
  }, []);
  // Every render: what it is told is what it shows.
  useLayoutEffect(() => scope.current?.show({ ...view, scheme }));
  return <div ref={box} className="scope" aria-hidden="true" />;
}
