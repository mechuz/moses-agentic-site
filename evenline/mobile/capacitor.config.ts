import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Evenline for iOS and Android.
 *
 * Default: the PWA ships inside the app (www/, built by scripts/sync-web.sh from
 * public/evenline/app + public/evenline/assets), so it opens instantly and works offline.
 *
 * Hosted mode (optional): uncomment `server.url` to load the live console from
 * mosesagentic.com instead. Faster iteration, but App Review is stricter about apps that
 * are only a website (guideline 4.2), and the app then needs the network to start.
 */
const config: CapacitorConfig = {
  appId: 'com.mosesagentic.evenline',
  appName: 'Evenline',
  webDir: 'www',
  backgroundColor: '#0A0E1A',
  loggingBehavior: 'debug',

  server: {
    androidScheme: 'https',
    hostname: 'localhost',
    // Hosted mode: load the console from the web instead of the bundled copy.
    // url: 'https://mosesagentic.com/evenline/app/',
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
    StatusBar: {
      style: 'DARK',                    // light text on the night background; the bridge follows the app theme
      backgroundColor: '#0A0E1A',
      overlaysWebView: false,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
