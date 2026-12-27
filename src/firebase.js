import { initializeApp } from 'firebase/app';

const useEmulators = import.meta.env.DEV;

let appPromise;

// Firebase Hosting serves the project's settings at /__/firebase/init.json,
// so no keys need to be kept in this repository.
export function getFirebaseApp() {
  appPromise ??= loadConfig().then(initializeApp);
  appPromise.catch(() => { appPromise = undefined; });
  return appPromise;
}

async function loadConfig() {
  if (useEmulators) return { projectId: 'demo-elladarcyart', apiKey: 'demo' };
  const response = await fetch('/__/firebase/init.json');
  if (!response.ok) throw new Error(`Firebase settings unavailable (${response.status})`);
  return response.json();
}

// Orders need no live updates on the public page, so callers pick the
// "lite" or full Firestore build and pass its functions in.
export async function getDb({ getFirestore, connectFirestoreEmulator }) {
  const db = getFirestore(await getFirebaseApp());
  if (useEmulators) connectFirestoreEmulator(db, '127.0.0.1', 8080);
  return db;
}

export async function getAdminAuth({ getAuth, connectAuthEmulator }) {
  const auth = getAuth(await getFirebaseApp());
  if (useEmulators) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  return auth;
}
