import { initializeApp, getApps, getApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage, type Storage } from 'firebase-admin/storage';
import firebaseConfig from '../../../firebase-applet-config.json' with { type: 'json' };

if (typeof window !== 'undefined') {
  throw new Error('SECURITY VIOLATION: firebase-admin cannot be imported in browser bundles.');
}

function getOrInitAdminApp(): App {
  if (
    firebaseConfig.projectId === 'remixed-project-id' ||
    firebaseConfig.firestoreDatabaseId === 'remixed-firestore-database-id'
  ) {
    throw new Error('Firebase is not provisioned: placeholder config detected.');
  }

  return getApps().length
    ? getApp()
    : initializeApp({
        projectId: firebaseConfig.projectId,
        storageBucket: firebaseConfig.storageBucket,
      });
}

export const adminApp: App = getOrInitAdminApp();
export const adminAuth: Auth = getAuth(adminApp);
export const adminDb: Firestore =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(adminApp, firebaseConfig.firestoreDatabaseId)
    : getFirestore(adminApp);
export const adminStorage: Storage = getStorage(adminApp);
export const serverFirebaseConfig = {
  projectId: firebaseConfig.projectId,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
  storageBucket: firebaseConfig.storageBucket,
} as const;
