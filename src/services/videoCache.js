// Dùng expo-file-system/legacy — lưu metadata thành file JSON, không dùng AsyncStorage
import * as FileSystem from 'expo-file-system/legacy';

const CACHE_DIR  = FileSystem.documentDirectory + 'htpp_videos/';
const META_FILE  = FileSystem.documentDirectory + 'htpp_cache_meta.json';

async function ensureDir() {
  const info = await FileSystem.getInfoAsync(CACHE_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(CACHE_DIR, { intermediates: true });
  }
}

async function getMeta() {
  try {
    const info = await FileSystem.getInfoAsync(META_FILE);
    if (!info.exists) return {};
    const raw = await FileSystem.readAsStringAsync(META_FILE);
    return JSON.parse(raw);
  } catch { return {}; }
}

async function saveMeta(meta) {
  try {
    await FileSystem.writeAsStringAsync(META_FILE, JSON.stringify(meta));
  } catch {}
}

// Kiểm tra video đã lưu chưa → trả về path local hoặc null
export async function getCachedPath(videoKey) {
  try {
    const meta = await getMeta();
    const entry = meta[videoKey];
    if (!entry) return null;
    const info = await FileSystem.getInfoAsync(entry.localPath);
    if (!info.exists) {
      delete meta[videoKey];
      await saveMeta(meta);
      return null;
    }
    return entry.localPath;
  } catch { return null; }
}

// Tải video về — lưu trong app, không hiện thư viện điện thoại
export async function downloadVideo(videoKey, url, onProgress) {
  await ensureDir();

  const filename = videoKey.replace(/[^\w]/g, '_') + '.mp4';
  const localPath = CACHE_DIR + filename;

  const downloadResumable = FileSystem.createDownloadResumable(
    url,
    localPath,
    {},
    ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
      if (onProgress && totalBytesExpectedToWrite > 0) {
        onProgress(totalBytesWritten / totalBytesExpectedToWrite);
      }
    }
  );

  const result = await downloadResumable.downloadAsync();
  if (!result?.uri) throw new Error('Download failed');

  // Lưu metadata vào file JSON
  const info = await FileSystem.getInfoAsync(result.uri);
  const meta = await getMeta();
  meta[videoKey] = {
    localPath: result.uri,
    size: info.size || 0,
    savedAt: Date.now(),
    folder: videoKey.split('/')[0], // lưu folder: nhom1, nhom3, cauchuyencuocsong, nhac-khong-loi...
  };
  await saveMeta(meta);
  return result.uri;
}

// Xóa video
export async function deleteVideo(videoKey) {
  try {
    const meta = await getMeta();
    const entry = meta[videoKey];
    if (entry) {
      await FileSystem.deleteAsync(entry.localPath, { idempotent: true });
      delete meta[videoKey];
      await saveMeta(meta);
    }
  } catch {}
}

// Lấy danh sách đã lưu
export async function getCachedList() {
  return await getMeta();
}

// Format dung lượng
export function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}
