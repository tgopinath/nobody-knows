import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { Platform } from 'react-native';
import { env } from './env';

export const app = getApps().length ? getApp() : initializeApp(env.firebase.apiKey ? env.firebase : { apiKey: 'missing', projectId: 'missing', appId: 'missing' });

function makeAuth() {
  if (Platform.OS === 'web') return FirebaseAuth.getAuth(app);
  // getReactNativePersistence exists only in the React Native build of firebase/auth.
  const getRNPersistence = (FirebaseAuth as unknown as { getReactNativePersistence: (s: unknown) => FirebaseAuth.Persistence }).getReactNativePersistence;
  try {
    return FirebaseAuth.initializeAuth(app, { persistence: getRNPersistence(AsyncStorage) });
  } catch {
    return FirebaseAuth.getAuth(app);
  }
}

export const auth = makeAuth();
// Shared project: Nobody Knows lives in the default database under nk_* collections.
export const db = getFirestore(app);

// Local development and screenshots only: never set in a release build.
if (env.emulatorHost) {
  connectFirestoreEmulator(db, env.emulatorHost, 8180);
  FirebaseAuth.connectAuthEmulator(auth, `http://${env.emulatorHost}:9099`, { disableWarnings: true });
}

export const C = {
  config: 'nk_config', categories: 'nk_categories', badges: 'nk_badges', users: 'nk_users', admins: 'nk_admins', premium: 'nk_premium',
  questions: 'nk_questions', tallies: 'nk_tallies', answers: 'nk_answers', pollAuthors: 'nk_pollAuthors',
  confessions: 'nk_confessions', confessionAuthors: 'nk_confessionAuthors', reactions: 'nk_reactions', reports: 'nk_reports',
  groups: 'nk_groups', groupCodes: 'nk_groupCodes', inboxes: 'nk_inboxes', inboxOwners: 'nk_inboxOwners',
  profiles: 'nk_profiles', handles: 'nk_handles', chats: 'nk_chats',
} as const;
