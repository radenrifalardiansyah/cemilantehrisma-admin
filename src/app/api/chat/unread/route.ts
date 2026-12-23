import { NextRequest } from 'next/server';
import { requireSession } from '@/lib/rbac';
import { getUnreadRoomIds } from '@/lib/chat-unread';

// Muat ulang badge belum dibaca sesuai permintaan (mis. setelah membaca ruang). Polling rutinnya ikut di /api/chat/heartbeat.
export async function GET(req: NextRequest) {
  const authUser = await requireSession(req);
  if (authUser instanceof Response) return authUser;

  const unreadRoomIds = await getUnreadRoomIds(authUser.username);
  return Response.json({ totalUnread: unreadRoomIds.length, unreadRoomIds });
}
