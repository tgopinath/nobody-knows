import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

type ThemePref = 'system' | 'dark' | 'light';

type PrefsState = {
  theme: ThemePref;
  onboardingSeen: boolean;
  analyticsId: string;
  setTheme: (t: ThemePref) => void;
  setOnboardingSeen: () => void;
};

const randomId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      theme: 'dark',
      onboardingSeen: false,
      analyticsId: randomId(),
      setTheme: (theme) => set({ theme }),
      setOnboardingSeen: () => set({ onboardingSeen: true }),
    }),
    { name: 'nk-prefs', storage: createJSONStorage(() => AsyncStorage) },
  ),
);
