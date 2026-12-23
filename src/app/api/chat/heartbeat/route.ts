import { NextRequest } from 'next/server';
import { getAuthUser, unauthorized } from '@/lib/admin-auth';
import { getSql } from '@/lib/db';
import { staleSessionReason, sessionExpired } from '@/lib/rbac';
import { getPendingRequestForUser } from '@/lib/login-requests';
import { getUnreadRoomIds } from '@/lib/chat-unread';

// Heartbeat dipakai untuk empat hal sekaligus, semuanya numpang di satu polling yang memang
// SUDAH jalan untuk setiap sesi yang login (90 detik, hanya saat admin dipakai; lihat ChatWidget.tsx) — supaya
// tidak menambah endpoint/poll baru yang menambah beban Vercel/Supabase:
// 1. Presence "online" untuk fitur chat (tujuan aslinya).
// 2. Deteksi kick/force-logout dan login-baru-disetujui (staleSessionReason).
// 3. "Ada yang mau login" untuk sesi ini — awalnya endpoint/poll terpisah (15 detik, lihat riwayat
//    LoginRequestWatcher.tsx), digabung ke sini karena poll terpisah itu jalan 24 jam untuk semua
//    sesi padahal insiden login konkuren jarang terjadi.
// 4. Badge chat belum dibaca (dulu polling /api/chat/unread tiap 45 detik). Digabung ke sini supaya
//    chat yang tidak dipakai tidak menambah pemanggilan fungsi Vercel sama sekali.
// Sengaja tidak lewat requirePermission (itu juga mensyaratkan suatu featureKey) — presence tidak
// terikat permission apa pun.
export async function POST(req: NextRequest) {
  const authUser = getAuthUser(req);
  if (!authUser) return unauthorized();

  const staleReason = await staleSessionReason(authUser);
  if (staleReason !== false) return sessionExpired(staleReason);

  const sql = getSql();
  const [, pendingRequest] = await Promise.all([
    sql`
      insert into presence (username, last_seen) values (${authUser.username}, now())
      on conflict (username) do update set last_seen = now()
    `,
    getPendingRequestForUser(authUser.username),
  ]);
  // Berurutan setelah query di atas (pola PgBouncer proyek ini, lihat db-seq.ts); di-cache 10 dtk per username.
  const unreadRoomIds = await getUnreadRoomIds(authUser.username).catch(err => { console.error('Heartbeat: unread gagal', err); return null; });

  return Response.json({
    ok: true,
    pendingLoginRequest: pendingRequest
      ? { id: pendingRequest.id, deviceLabel: pendingRequest.device_label, ip: pendingRequest.ip }
      : null,
    // null = gagal dihitung (klien mempertahankan badge lama)
    unreadRoomIds,
  });
}
