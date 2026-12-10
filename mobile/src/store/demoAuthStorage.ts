import AsyncStorage from '@react-native-async-storage/async-storage';
import { uuid } from 'expo';
import * as SecureStore from 'expo-secure-store';
import type { MasterService, RegisteredUser, SalonBranch, StaffMember } from './mockAppStore';

// Use the PBKDF2 implementation already included in the Expo lockfile.
const pbkdf2 = require('node-forge/lib/pbkdf2') as (
  password: string, salt: string, iterations: number, bytes: number, digest: 'sha256',
) => string;
require('node-forge/lib/sha256');
const { encodeUtf8, bytesToHex } = require('node-forge/lib/util') as {
  encodeUtf8: (text: string) => string;
  bytesToHex: (bytes: string) => string;
};

const DIRECTORY_KEY = 'bookee.demo.directory.v1';
const SESSION_KEY = 'bookee.demo.remembered.v1';
const ACCESS_VALID_FOR = 15 * 60_000;
const PASSWORD_ROUNDS = 100_000;
const secureOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const DEMO_ACCOUNT_PASSWORD = 'BookeeDemo26';
export const DEMO_PASSWORD_MIN_LENGTH = 8;
export const DEMO_PASSWORD_MAX_LENGTH = 128;

export interface DemoPasswordVerifier {
  salt: string;
  digest: string;
}

interface RememberedDemoSession {
  userId: string;
  refreshId: string;
}

export interface DemoSession {
  userId: string;
  accessId: string;
  expiresAt: number;
  refreshId?: string;
}

export interface DemoDirectory {
  registeredUsers: RegisteredUser[];
  branches: SalonBranch[];
  staff: StaffMember[];
  formerStaff: Record<string, StaffMember>;
  masterServices: MasterService[];
}

let rememberedWrite: Promise<void> = Promise.resolve();
let directoryWrite: Promise<void> = Promise.resolve();

function credentialKey(userId: string) {
  return `bookee.demo.password.${userId}`;
}

function derive(password: string, salt: string) {
  return bytesToHex(pbkdf2(encodeUtf8(password), salt, PASSWORD_ROUNDS, 32, 'sha256'));
}

export function makeDemoPasswordVerifier(password: string): DemoPasswordVerifier {
  const salt = uuid.v4();
  return { salt, digest: derive(password, salt) };
}

export async function verifyDemoPassword(userId: string, password: string) {
  const stored = await SecureStore.getItemAsync(credentialKey(userId), secureOptions);
  if (stored === null) return null;
  const verifier = JSON.parse(stored) as DemoPasswordVerifier;
  if (typeof verifier.salt !== 'string' || !/^[0-9a-f]{64}$/.test(verifier.digest)) return false;
  return derive(password, verifier.salt) === verifier.digest;
}

export function saveDemoPassword(userId: string, verifier: DemoPasswordVerifier) {
  return SecureStore.setItemAsync(credentialKey(userId), JSON.stringify(verifier), secureOptions);
}

export function createDemoUserId() {
  return `usr-${uuid.v4()}`;
}

export function issueDemoSession(userId: string, remember: boolean): DemoSession {
  return { userId, accessId: uuid.v4(), expiresAt: Date.now() + ACCESS_VALID_FOR, refreshId: remember ? uuid.v4() : undefined };
}

export async function readRememberedDemoSession(): Promise<RememberedDemoSession | null> {
  await rememberedWrite;
  const raw = await SecureStore.getItemAsync(SESSION_KEY, secureOptions);
  if (!raw) return null;
  const saved = JSON.parse(raw) as Partial<RememberedDemoSession>;
  return typeof saved.userId === 'string' && typeof saved.refreshId === 'string' && saved.refreshId.length > 0
    ? { userId: saved.userId, refreshId: saved.refreshId } : null;
}

export function saveRememberedDemoSession(session: DemoSession | null) {
  const operation = rememberedWrite.then(() => session?.refreshId
    ? SecureStore.setItemAsync(SESSION_KEY, JSON.stringify({ userId: session.userId, refreshId: session.refreshId }), secureOptions)
    : SecureStore.deleteItemAsync(SESSION_KEY, secureOptions));
  rememberedWrite = operation.catch(() => {});
  return operation;
}

export async function readDemoDirectory(): Promise<DemoDirectory | null> {
  await directoryWrite;
  const raw = await AsyncStorage.getItem(DIRECTORY_KEY);
  if (!raw) return null;
  const data = JSON.parse(raw) as Partial<DemoDirectory>;
  return Array.isArray(data.registeredUsers) && Array.isArray(data.branches) && Array.isArray(data.staff) &&
    Array.isArray(data.masterServices) && data.formerStaff ? data as DemoDirectory : null;
}

function keepUri(uri?: string) {
  return uri?.startsWith('data:') ? undefined : uri;
}

export function saveDemoDirectory({ registeredUsers, branches, staff, formerStaff, masterServices }: DemoDirectory) {
  const data = JSON.stringify({
    registeredUsers: registeredUsers.map((user) => ({ ...user, avatarUrl: keepUri(user.avatarUrl) })),
    branches: branches.map((branch) => ({
      ...branch, coverUri: keepUri(branch.coverUri),
      gallery: branch.gallery.map((item) => ({ ...item, imageUri: keepUri(item.imageUri) })),
    })),
    staff: staff.map((member) => ({ ...member, avatarUrl: keepUri(member.avatarUrl) })),
    formerStaff: Object.fromEntries(Object.entries(formerStaff).map(([id, member]) =>
      [id, { ...member, avatarUrl: keepUri(member.avatarUrl) }])),
    masterServices,
  });
  const operation = directoryWrite.then(() => AsyncStorage.setItem(DIRECTORY_KEY, data));
  directoryWrite = operation.catch(() => {});
  return operation;
}
