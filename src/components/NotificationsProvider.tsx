'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { collection, onSnapshot, orderBy, query, limit } from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase-client';
import { useFirebaseSignIn } from '@/lib/useFirebaseSignIn';
import type { NotificationDoc } from '@/components/NotificationBell';

// NotificationBell (dropdown) and NotificationsTab (riwayat) berbagi SATU listener. Firestore menagih per dokumen yang
// dibaca, jadi default hanya BASE_LIMIT terbaru (dibaca tiap sesi); riwayat penuh (MAX_LIMIT) baru dimuat saat
// pengguna menekan "Muat lebih banyak" di tab Notifikasi (loadMore) — bukan 500 baca setiap kali halaman dibuka.
const BASE_LIMIT = 100;
const MAX_LIMIT = 500;

interface NotificationsContextValue {
  notifications: NotificationDoc[];
  loading: boolean;
  /** Masih ada notifikasi lebih lama yang bisa dimuat (jumlah termuat memenuhi batas dan belum MAX_LIMIT). */
  hasMore: boolean;
  loadMore: () => void;
}

const NotificationsContext = createContext<NotificationsContextValue>({ notifications: [], loading: true, hasMore: false, loadMore: () => {} });

export function useNotifications(): NotificationsContextValue {
  return useContext(NotificationsContext);
}

export function NotificationsProvider({ creds, children }: { creds: string; children: ReactNode }) {
  const signedIn = useFirebaseSignIn(creds);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchLimit, setFetchLimit] = useState(BASE_LIMIT);

  useEffect(() => {
    if (!signedIn) return;
    const q = query(collection(getClientDb(), 'notifications'), orderBy('createdAt', 'desc'), limit(fetchLimit));
    const unsub = onSnapshot(q, snap => {
      setNotifications(snap.docs.map(d => ({ id: d.id, ...d.data() }) as NotificationDoc));
      setLoading(false);
    }, err => { console.error('Notifications listener error', err); setLoading(false); });
    return unsub;
  }, [signedIn, fetchLimit]);

  return (
    <NotificationsContext.Provider value={{ notifications, loading, hasMore: fetchLimit < MAX_LIMIT && notifications.length >= fetchLimit, loadMore: () => setFetchLimit(MAX_LIMIT) }}>
      {children}
    </NotificationsContext.Provider>
  );
}
