import { beforeEach } from 'vitest';
import { resetUserActivityForTests } from '@/lib/user-activity';

// Deteksi aktivitas pengguna (user-activity.ts) berupa state modul: direset tiap tes, tanpa ambang idle kecuali tes idle mengaturnya sendiri.
beforeEach(() => { resetUserActivityForTests(); });
