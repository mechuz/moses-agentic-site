import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Family Concierge for iOS and Android (Capacitor 9).
 *
 * Default: the PWA ships inside the app (www/, built by scripts/sync-web.sh from
 * public/concierge/app + public/concierge/assets), so it opens instantly and works offline.
 *
 * Hosted mode (optional): uncomment `server.url` (and drop `appStartPath`) to load the live console from
 * mosesagentic.com instead. Faster iteration, but App Review is stricter about apps that are only a website
 * (guideline 4.2), and the app then needs the network to start.
 */
const config: CapacitorConfig = {
  appId: 'com.mosesagentic.familyconcierge',
  appName: 'Family Concierge',
  webDir: 'www',
  backgroundColor: '#0A0E1A',
  loggingBehavior: 'debug',

  server: {
    androidScheme: 'https',
    hostname: 'localhost',
    // Open the console itself. Capacitor answers any path without a file extension (/concierge/app/) with the
    // root www/index.html, so the start page has to name the file.
    appStartPath: '/concierge/app/index.html',
    // Hosted mode: load the console from the web instead of the bundled copy (remove appStartPath too).
    // url: 'https://mosesagentic.com/concierge/app/',
    // cleartext: false,
    // Hosts the web view may navigate to in-app. Anything else opens in the system browser.
    // allowNavigation: ['mosesagentic.com', '*.supabase.co'],
  },

  ios: {
    contentInset: 'never',            // the PWA handles safe areas (viewport-fit=cover + env())
    backgroundColor: '#0A0E1A',
    limitsNavigationsToAppBoundDomains: false,
  },

  android: {
    backgroundColor: '#0A0E1A',
    allowMixedContent: false,
    // webContentsDebuggingEnabled: defaults to on for debug builds (chrome://inspect), off for release
  },

  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,         // native-bridge.js hides it as soon as the console paints
      launchAutoHide: true,
      launchFadeOutDuration: 250,
      backgroundColor: '#0A0E1A',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    // Built into Capacitor. Android 15+ draws apps edge to edge (enforced when targeting API 36+), so the
    // console draws under the status and navigation bars and pads itself with env(safe-area-inset-*).
    // 'native': on Android WebView 140+ the env() values are correct; on older WebViews Capacitor pads the
    // WebView instead and the bars sit on the night window background. native-bridge.js sets the icon colours.
    SystemBars: {
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
      style: 'DARK',                    // light icons over the night splash; the bridge follows the page after
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'banner', 'list'],
    },
  },
};

export default config;
