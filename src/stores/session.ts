import type { Session } from '@supabase/supabase-js';
import { create } from 'zustand';
import { api } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { Profile } from '../lib/types';

type SessionState = {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  init: () => () => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

export const useSession = create<SessionState>((set, get) => ({
  ready: false,
  session: null,
  profile: null,
  init: () => {
    supabase.auth.getSession().then(async ({ data }) => {
      set({ session: data.session });
      if (data.session) await get().refreshProfile().catch(() => {});
      set({ ready: true });
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const changedUser = session?.user.id !== get().session?.user.id;
      set({ session });
      if (!session) set({ profile: null });
      else if (changedUser) get().refreshProfile().catch(() => {});
    });
    return () => data.subscription.unsubscribe();
  },
  refreshProfile: async () => {
    // The profile row is created by a trigger; retry briefly right after sign-up.
    for (let i = 0; i < 4; i++) {
      const profile = await api.profile();
      if (profile) return set({ profile });
      await new Promise((r) => setTimeout(r, 400));
    }
  },
  signOut: async () => {
    await supabase.auth.signOut();
    set({ session: null, profile: null });
  },
}));
