import * as FileSystem from 'expo-file-system/legacy';
import * as Network from 'expo-network';
import { getCachedList } from './videoCache';

const HISTORY_FILE = FileSystem.documentDirectory + 'htpp_watch_history.json';

async function getHistory() {
  try {
    const info = await FileSystem.getInfoAsync(HISTORY_FILE);
    if (!info.exists) return {};
    const raw = await FileSystem.readAsStringAsync(HISTORY_FILE);
    return JSON.parse(raw);
  } catch { return {}; }
}

async function saveHistory(history) {
  try {
    await FileSystem.writeAsStringAsync(HISTORY_FILE, JSON.stringify(history));
  } catch {}
}

// Kiểm tra có mạng không
export async function isOnline() {
  try {
    const state = await Network.getNetworkStateAsync();
    return state.isConnected && state.isInternetReachable;
  } catch { return true; } // mặc định coi là có mạng
}

// Ghi nhận đã xem video
export async function recordWatch(videoKey) {
  try {
    const history = await getHistory();
    const prev = history[videoKey] || { count: 0, lastWatched: 0 };
    history[videoKey] = {
      count: prev.count + 1,
      lastWatched: Date.now(),
    };
    const entries = Object.entries(history)
      .sort((a, b) => b[1].lastWatched - a[1].lastWatched)
      .slice(0, 1000);
    await saveHistory(Object.fromEntries(entries));
  } catch {}
}

// Sắp xếp online: chưa xem → xem ít nhất → xem lâu nhất trước
export async function sortVideosByHistory(videos) {
  try {
    const history = await getHistory();
    return [...videos].sort((a, b) => {
      const ha = history[a.key] || { count: 0, lastWatched: 0 };
      const hb = history[b.key] || { count: 0, lastWatched: 0 };
      if (ha.count !== hb.count) return ha.count - hb.count; // ít xem hơn → lên trước
      return ha.lastWatched - hb.lastWatched;               // xem lâu hơn → lên trước
    });
  } catch { return videos; }
}

// Lấy danh sách video offline theo playlist
// playlistId: 'home' | 'cauchuyencuocsong' | null (tất cả)
export async function getOfflineVideos(playlistId = null) {
  try {
    const meta = await getCachedList();

    // Folder thuộc trang chủ (nhom1, nhom3)
    const HOME_FOLDERS = ['nhom1', 'nhom3'];
    // Folder nhạc — loại ra khỏi video
    const MUSIC_FOLDERS = ['nhac-khong-loi'];

    const videos = Object.entries(meta)
      .filter(([key, entry]) => {
        const folder = entry.folder || key.split('/')[0];
        // Loại nhạc ra khỏi video offline
        if (MUSIC_FOLDERS.includes(folder)) return false;
        // Lọc theo playlist
        if (playlistId === 'home') {
          return HOME_FOLDERS.includes(folder);
        }
        if (playlistId === 'cauchuyencuocsong') {
          return folder === 'cauchuyencuocsong';
        }
        // null → tất cả video (trừ nhạc)
        return true;
      })
      .map(([key, entry]) => ({
        key,
        url: entry.localPath,
        likes: 0,
        shares: 0,
      }));

    // Sắp xếp theo tên
    return videos.sort((a, b) => {
      const nameA = a.key.split('/').pop().replace(/\.mp4$/i, '').toLowerCase();
      const nameB = b.key.split('/').pop().replace(/\.mp4$/i, '').toLowerCase();
      return nameA.localeCompare(nameB, 'vi');
    });
  } catch { return []; }
}
