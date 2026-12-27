import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  type User,
} from 'firebase/auth';
import {
  isSchoolCodeValid,
  loginToSyntheticEmail,
  mapFirebaseAuthError,
  normalizeLogin,
  validateLogin,
  wrapPasswordForFirebase,
} from '../lib/authHelpers';
import { auth, isFirebaseConfigured, SCHOOL_ACCESS_CODE } from '../lib/firebase';
import { createUserProfile, getUserProfile } from '../lib/firestoreService';
import type { UserProfile } from '../types/models';

export interface RegisterInput {
  login: string;
  password: string;
  displayName: string;
  schoolCode: string;
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  configured: boolean;
  signIn: (login: string, password: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(isFirebaseConfigured);

  const loadProfile = useCallback(async (u: User | null) => {
    if (!u) {
      setProfile(null);
      return;
    }
    const existing = await getUserProfile(u.uid);
    if (existing) {
      setProfile(existing);
      return;
    }
    const fallbackLogin = (u.email ?? u.uid).split('@')[0];
    setProfile({
      uid: u.uid,
      login: fallbackLogin,
      displayName: fallbackLogin,
      role: 'student',
      verified: false,
      createdAt: new Date().toISOString(),
    });
  }, []);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }
    return onAuthStateChanged(auth, async (u) => {
      setUser(u);
      try {
        await loadProfile(u);
      } catch (err) {
        console.error('[AuthContext] Failed to load profile:', err);
      } finally {
        setLoading(false);
      }
    });
  }, [loadProfile]);

  const signIn = useCallback(async (login: string, password: string) => {
    if (!auth) throw new Error('Firebase не настроен. Заполните .env.');
    const loginErr = validateLogin(login);
    if (loginErr) throw new Error(loginErr);
    if (!password) throw new Error('Введите пароль.');

    try {
      const cred = await signInWithEmailAndPassword(
        auth,
        loginToSyntheticEmail(login),
        wrapPasswordForFirebase(password),
      );
      await loadProfile(cred.user);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      throw new Error(mapFirebaseAuthError(code));
    }
  }, [loadProfile]);

  const register = useCallback(async (input: RegisterInput) => {
    if (!auth) throw new Error('Firebase не настроен. Заполните .env.');
    const name = input.displayName.trim();
    if (name.length < 2) throw new Error('Введите имя (минимум 2 символа).');
    const loginErr = validateLogin(input.login);
    if (loginErr) throw new Error(loginErr);
    if (input.password.length < 2) {
      throw new Error('Пароль должен содержать минимум 2 символа.');
    }

    const autoVerified = isSchoolCodeValid(input.schoolCode, SCHOOL_ACCESS_CODE);
    try {
      const cred = await createUserWithEmailAndPassword(
        auth,
        loginToSyntheticEmail(input.login),
        wrapPasswordForFirebase(input.password),
      );
      const newProfile: UserProfile = {
        uid: cred.user.uid,
        login: normalizeLogin(input.login),
        displayName: name,
        role: 'student',
        verified: autoVerified,
        createdAt: new Date().toISOString(),
      };
      await createUserProfile(newProfile);
      setProfile(newProfile);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code) throw new Error(mapFirebaseAuthError(code));
      throw err;
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!auth) return;
    await firebaseSignOut(auth);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadProfile(user);
  }, [loadProfile, user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        configured: isFirebaseConfigured,
        signIn,
        register,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
