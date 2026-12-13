import { lazy, Suspense, useEffect } from 'react';
import { useAuth } from './store/auth';
import { routeFromHash, useUI } from './store/ui';
import { SignIn } from './screens/auth/SignIn';
import { Home } from './screens/home/Home';
import { Toaster } from './components/ui/Overlay';
import { Splash } from './components/ui/Splash';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { injectFontCatalog, registerCustomFont } from './lib/fonts';
import { db } from './lib/db';

const Editor = lazy(() => import('./screens/editor/Editor'));

export default function App() {
  const status = useAuth((s) => s.status);
  const route = useUI((s) => s.route);

  useEffect(() => {
    useAuth.getState().init();
    useUI.setState({ route: routeFromHash() });
    const onPop = () => useUI.setState({ route: routeFromHash() });
    addEventListener('popstate', onPop);
    const idle = (cb: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(cb) : setTimeout(cb, 400));
    idle(() => {
      injectFontCatalog();
      db.listFonts()
        .then((fonts) => fonts.forEach((f) => registerCustomFont(f.family, f.data).catch(() => {})))
        .catch(() => {});
    });
    return () => removeEventListener('popstate', onPop);
  }, []);

  let screen;
  if (status === 'loading') screen = <Splash />;
  else if (status === 'signedOut') screen = <SignIn />;
  else if (route.name === 'editor')
    screen = (
      <Suspense fallback={<Splash label="Opening editor" />}>
        <Editor projectId={route.projectId} />
      </Suspense>
    );
  else screen = <Home />;

  return (
    <>
      <ErrorBoundary resetKey={route.name === 'editor' ? route.projectId : 'home'}>{screen}</ErrorBoundary>
      <Toaster />
    </>
  );
}
