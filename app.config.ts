import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json stays the source of truth. The EAS Hosting mirror (EXPO_HOSTING=1, see `npm run deploy:expo`)
 * switches the web export to "server" output so the /api proxy route is bundled; the Netlify and native
 * builds keep the single-page export, where API routes are ignored.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  if (process.env.EXPO_HOSTING !== '1') return config as ExpoConfig;
  return { ...config, web: { ...config.web, output: 'server' } } as ExpoConfig;
};
