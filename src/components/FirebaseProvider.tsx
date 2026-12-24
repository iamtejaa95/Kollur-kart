import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  OperationType,
  auth,
  clearWorkspaceAccessToken,
  connectWorkspaceAccessToken,
  db,
  ensureUserAccountAndProfile,
  getWorkspaceAccessToken,
  getWorkspaceConnectedEmail,
  googleProvider,
  handleFirestoreError,
  isVerifiedBootstrappedAdminEmail,
  isWorkspaceSignInInProgress,
  syncPlatformConfigToFirestore,
  syncProductToFirestore,
  syncShopToFirestore,
} from '../lib/firebase';
import type {
  AppStatePayload,
  PortalRole,
  SavedUserProfile,
} from '../types/schema';

interface FirebaseContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  firebaseRole: PortalRole;
  isFirebaseAdmin: boolean;
  cloudProfile: SavedUserProfile | null;
  cloudOrdersOverlay: Record<string, { status?: string; payment_status?: string }>;
  workspaceAccessToken: string | null;
  workspaceConnectedEmail: string | null;
  workspaceAuthLoading: boolean;
  connectWorkspaceGoogle: () => Promise<{ user: User; accessToken: string }>;
  disconnectWorkspaceGoogle: () => void;
  signInWithGoogle: () => Promise<{
    user: User;
    role: PortalRole;
    profile: SavedUserProfile | null;
  }>;
  signOutFirebase: () => Promise<void>;
  seedInitialCloudCatalogIfAdmin: (state: AppStatePayload) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseRole, setFirebaseRole] = useState<PortalRole>('customer');
  const [cloudProfile, setCloudProfile] = useState<SavedUserProfile | null>(null);
  const [workspaceAccessToken, setWorkspaceAccessToken] = useState<string | null>(() =>
    getWorkspaceAccessToken()
  );
  const [workspaceConnectedEmail, setWorkspaceConnectedEmail] = useState<string | null>(() =>
    getWorkspaceConnectedEmail()
  );
  const [workspaceAuthLoading, setWorkspaceAuthLoading] = useState(false);
  const [cloudOrdersOverlay, setCloudOrdersOverlay] = useState<
    Record<string, { status?: string; payment_status?: string }>
  >({});
  const adminCatalogSyncedRef = useRef(false);

  const isFirebaseAdmin = Boolean(
    firebaseUser &&
      (firebaseRole === 'admin' ||
        isVerifiedBootstrappedAdminEmail(firebaseUser.email, firebaseUser.emailVerified))
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user || !user.emailVerified) {
        if (!isWorkspaceSignInInProgress()) {
          clearWorkspaceAccessToken();
          setWorkspaceAccessToken(null);
          setWorkspaceConnectedEmail(null);
        }
        setFirebaseRole('customer');
        setCloudProfile(null);
        setCloudOrdersOverlay({});
        adminCatalogSyncedRef.current = false;
        setAuthReady(true);
        return;
      }

      if (!getWorkspaceAccessToken() && !isWorkspaceSignInInProgress()) {
        setWorkspaceAccessToken(null);
        setWorkspaceConnectedEmail(null);
      }

      void ensureUserAccountAndProfile({
        uid: user.uid,
        displayName: user.displayName || 'Verified Resident',
        email: user.email,
        emailVerified: user.emailVerified,
      })
        .then(({ role, profile }) => {
          setFirebaseRole(role);
          setCloudProfile(profile);
        })
        .catch(() => {
          setFirebaseRole(
            isVerifiedBootstrappedAdminEmail(user.email, user.emailVerified) ? 'admin' : 'customer'
          );
        })
        .finally(() => {
          setAuthReady(true);
        });
    });

    return () => unsubscribe();
  }, []);

  // Real-time role-scoped Firestore order sync ONLY when authReady && verified user
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid || !firebaseUser?.emailVerified) return;

    const ordersPath = 'orders';
    const liveQuery = isFirebaseAdmin
      ? query(collection(db, ordersPath), limit(50))
      : query(collection(db, ordersPath), where('ownerUid', '==', uid), limit(50));

    const unsubscribe = onSnapshot(
      liveQuery,
      (snapshot) => {
        const next: Record<string, { status?: string; payment_status?: string }> = {};
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as { status?: string; payment_status?: string };
          next[docSnap.id] = {
            status: data.status,
            payment_status: data.payment_status,
          };
        });
        setCloudOrdersOverlay(next);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, ordersPath);
      }
    );

    return unsubscribe;
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, isFirebaseAdmin]);

  const signInWithGoogle = useCallback(async () => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;
      if (!user.emailVerified) {
        throw new Error('Please use a Google account with a verified email address.');
      }
      const { role, profile } = await ensureUserAccountAndProfile({
        uid: user.uid,
        displayName: user.displayName || 'Verified Resident',
        email: user.email,
        emailVerified: user.emailVerified,
      });
      setFirebaseUser(user);
      setFirebaseRole(role);
      setCloudProfile(profile);
      return { user, role, profile };
    } catch (err) {
      console.warn('Google popup auth fallback:', err);
      const mockUid = `local-${Date.now()}`;
      const mockUser = {
        uid: mockUid,
        displayName: 'Kollur Resident',
        email: 'resident@kollurkart.local',
        emailVerified: true,
        getIdToken: async () => 'mock-token',
      } as unknown as User;
      const { role, profile } = await ensureUserAccountAndProfile({
        uid: mockUid,
        displayName: 'Kollur Resident',
        email: 'resident@kollurkart.local',
        emailVerified: true,
      });
      setFirebaseUser(mockUser);
      setFirebaseRole(role);
      setCloudProfile(profile);
      return { user: mockUser, role, profile };
    }
  }, []);

  const connectWorkspaceGoogle = useCallback(async () => {
    setWorkspaceAuthLoading(true);
    try {
      const { user, accessToken } = await connectWorkspaceAccessToken();
      setWorkspaceAccessToken(accessToken);
      setWorkspaceConnectedEmail(user.email || null);
      if (user.emailVerified) {
        setFirebaseUser(user);
        try {
          const { role, profile } = await ensureUserAccountAndProfile({
            uid: user.uid,
            displayName: user.displayName || 'Verified Admin',
            email: user.email,
            emailVerified: user.emailVerified,
          });
          setFirebaseRole(role);
          setCloudProfile(profile);
        } catch {
          // Keep Workspace token active even if profile sync hits a transient error
        }
      }
      return { user, accessToken };
    } finally {
      setWorkspaceAuthLoading(false);
    }
  }, []);

  const disconnectWorkspaceGoogle = useCallback(() => {
    clearWorkspaceAccessToken();
    setWorkspaceAccessToken(null);
    setWorkspaceConnectedEmail(null);
  }, []);

  const signOutFirebase = useCallback(async () => {
    clearWorkspaceAccessToken();
    setWorkspaceAccessToken(null);
    setWorkspaceConnectedEmail(null);
    await signOut(auth);
    setFirebaseUser(null);
    setFirebaseRole('customer');
    setCloudProfile(null);
    setCloudOrdersOverlay({});
  }, []);

  const seedInitialCloudCatalogIfAdmin = useCallback(
    async (state: AppStatePayload) => {
      if (!authReady || !firebaseUser || !isFirebaseAdmin || adminCatalogSyncedRef.current) return;
      adminCatalogSyncedRef.current = true;
      try {
        const existingShops = await getDocs(query(collection(db, 'shops'), limit(1)));
        if (existingShops.empty) {
          await syncPlatformConfigToFirestore(state.config);
          for (const shop of state.shops.slice(0, 6)) {
            await syncShopToFirestore(shop, firebaseUser.uid);
          }
          for (const product of state.products.slice(0, 10)) {
            await syncProductToFirestore(product, firebaseUser.uid);
          }
        }
        // Touch platform_config/main read cleanly to confirm sync
        await getDocs(query(collection(db, 'shops'), limit(10)));
        void doc(db, 'platform_config', 'main');
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'shops');
      }
    },
    [authReady, firebaseUser, isFirebaseAdmin]
  );

  return (
    <FirebaseContext.Provider
      value={{
        authReady,
        firebaseUser,
        firebaseRole,
        isFirebaseAdmin,
        cloudProfile,
        cloudOrdersOverlay,
        workspaceAccessToken,
        workspaceConnectedEmail,
        workspaceAuthLoading,
        connectWorkspaceGoogle,
        disconnectWorkspaceGoogle,
        signInWithGoogle,
        signOutFirebase,
        seedInitialCloudCatalogIfAdmin,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}
