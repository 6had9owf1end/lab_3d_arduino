import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { ArduinoProjectFile, ProjectDoc, UserProfile } from '../types/models';
import { db } from './firebase';

function requireDb() {
  if (!db) {
    throw new Error('Firebase не настроен. Заполните файл .env по образцу .env.example.');
  }
  return db;
}

export function projectDocId(uid: string, missionId: string): string {
  return `${uid}_${missionId}`;
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const firestore = requireDb();
  const snap = await getDoc(doc(firestore, 'users', uid));
  if (!snap.exists()) return null;
  return snap.data() as UserProfile;
}

export async function createUserProfile(profile: UserProfile): Promise<void> {
  const firestore = requireDb();
  await setDoc(doc(firestore, 'users', profile.uid), profile);
}

export async function listAllUsers(): Promise<UserProfile[]> {
  const firestore = requireDb();
  const snap = await getDocs(collection(firestore, 'users'));
  const list: UserProfile[] = [];
  snap.forEach((d) => {
    list.push(d.data() as UserProfile);
  });
  return list.sort((a, b) => a.displayName.localeCompare(b.displayName, 'ru'));
}

export async function setUserVerified(uid: string, verified: boolean): Promise<void> {
  const firestore = requireDb();
  await updateDoc(doc(firestore, 'users', uid), { verified });
}

export async function getUserProjects(uid: string): Promise<Record<string, ProjectDoc>> {
  const firestore = requireDb();
  const q = query(collection(firestore, 'projects'), where('uid', '==', uid));
  const snap = await getDocs(q);
  const map: Record<string, ProjectDoc> = {};
  snap.forEach((d) => {
    const data = d.data() as ProjectDoc;
    map[data.missionId] = { ...data, id: d.id };
  });
  return map;
}

export async function saveProjectProgress(
  uid: string,
  missionId: string,
  project: ArduinoProjectFile,
  existingStatus?: 'in_progress' | 'passed',
): Promise<ProjectDoc> {
  const firestore = requireDb();
  const id = projectDocId(uid, missionId);
  const status: 'in_progress' | 'passed' =
    existingStatus === 'passed' ? 'passed' : 'in_progress';
  const payload: ProjectDoc = {
    id,
    uid,
    missionId,
    status,
    project,
    updatedAt: new Date().toISOString(),
  };
  await setDoc(doc(firestore, 'projects', id), payload, { merge: true });
  return payload;
}

export async function markMissionPassed(
  uid: string,
  missionId: string,
  project: ArduinoProjectFile,
): Promise<ProjectDoc> {
  const firestore = requireDb();
  const id = projectDocId(uid, missionId);
  const payload: ProjectDoc = {
    id,
    uid,
    missionId,
    status: 'passed',
    project,
    updatedAt: new Date().toISOString(),
  };
  await setDoc(doc(firestore, 'projects', id), payload, { merge: true });
  return payload;
}
