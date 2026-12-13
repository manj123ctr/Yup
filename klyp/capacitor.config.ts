import type { CapacitorConfig } from '@capacitor/cli';

// Native Android / iOS shells. Run `npm run cap:sync` after `npx cap add android` (or ios).
const config: CapacitorConfig = {
  appId: 'app.klyp.editor',
  appName: 'KLYP',
  webDir: 'dist',
  backgroundColor: '#0B0B0D',
  android: { allowMixedContent: false },
  ios: { contentInset: 'never' },
};

export default config;
