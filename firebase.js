// Firebase initialization - Clean, working configuration
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore, setLogLevel } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';

// Pull configuration from environment so we can retarget builds without code edits
const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const missingConfigKeys = Object.entries(firebaseConfig)
    .filter(([, value]) => !value)
    .map(([key]) => key);

if (missingConfigKeys.length > 0) {
    throw new Error(
        `Missing Firebase environment variable(s): ${missingConfigKeys.join(', ')}. ` +
        'Check your VITE_FIREBASE_* values in the active .env file.'
    );
}

const databaseId = import.meta.env.VITE_FIREBASE_DATABASE_ID || '(default)';

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize services
export const auth = getAuth(app);

// More robust Firestore initialization to avoid 400 Listen/channel errors in some networks/browsers
// - experimentalAutoDetectLongPolling: true lets SDK pick long-polling when needed
// - useFetchStreams: false disables fetch-based streaming that can be blocked by proxies
export const db = initializeFirestore(app, {
    // Allow the SDK to auto-select the best transport (long polling when needed)
    experimentalAutoDetectLongPolling: true,
    useFetchStreams: false,
    ignoreUndefinedProperties: true,
}, databaseId);

// Enable verbose logging only when explicitly requested
const debugLogging = (import.meta.env.VITE_FIREBASE_DEBUG || '').toLowerCase() === 'true';
setLogLevel(debugLogging ? 'debug' : 'error');

// Explicit Functions region (matches default deploy region)
export const functions = getFunctions(app, 'us-central1');

// Development emulator connection (commented out for production)
// if (location.hostname === 'localhost') {
//     const { connectFirestoreEmulator } = await import('firebase/firestore');
//     const { connectFunctionsEmulator } = await import('firebase/functions');
//     connectFirestoreEmulator(db, 'localhost', 8080);
//     connectFunctionsEmulator(functions, 'localhost', 5001);
// }

export default app;
