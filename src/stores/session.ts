import { shellSignedOut } from '../lib/shell-sign-in';
import { onAuthStateChanged, signOut as fbSignOut, type User } from 'firebase/auth';
import { create } from 'zustand';
import { api, resetAnsweredCache } from '../lib/api';
import { auth } from '../lib/firebase';
import type { Profile } from '../lib/types';

type SessionState = {
  ready: boolean;
  user: User | null;
  /** kept for screens that only need "is signed in" */
  session: User | null;
  profile: Profile | null;
  init: () => () => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

export const useSession = create<SessionState>((set, get) => ({
  ready: false,
  user: null,
  session: null,
  profile: null,
  init: () =>
    onAuthStateChanged(auth, async (user) => {
      const changed = user?.uid !== get().user?.uid;
      set({ user, session: user });
      if (changed) resetAnsweredCache();
      if (!user) set({ profile: null });
      else if (changed || !get().profile) await get().refreshProfile().catch(() => {});
      set({ ready: true });
    }),
  refreshProfile: async () => {
    set({ profile: await api.profile() });
  },
  signOut: async () => {
    await shellSignedOut();
    await fbSignOut(auth);
    resetAnsweredCache();
    set({ user: null, session: null, profile: null });
  },
}));
