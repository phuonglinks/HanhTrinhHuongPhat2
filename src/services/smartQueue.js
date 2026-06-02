/**
 * smartQueue.js
 * Logic chọn video thông minh — chạy SAU khi logic gốc đã sort xong.
 *
 * Phân loại video theo tên file:
 *   yy-mm-dd_CATEGORY_title  → có category
 *   yy-mm-dd_title           → không có category → random
 *   yy-m-d_title             → không có category → random
 *
 * Trang chủ (home) categories:
 *   1-nhan-qua, 2-chanh-niem, 3-phap-thoai, 4-lich-su,
 *   5-phat-trien, 6-vo-thuong, 7-cuoc-doi, 8-giai-dap
 *
 * Câu chuyện cuộc sống categories:
 *   1-cong-viec, 2-gia-dinh, 3-suc-khoe, 4-loi-song,
 *   5-tim-kiem, 6-tien-bac
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'smartqueue_last_category';
const WATCH_THRESHOLD_MS = 10000; // 10 giây
const FAST_SWIPE_MS = 10000;      // dưới 10s = vuốt nhanh

// ============================================================
// Parse category từ tên file
// ============================================================
export function parseCategory(key) {
  // Lấy tên file, bỏ path
  const filename = key.split('/').pop() || key;

  // Format: yy-mm-dd_CATEGORY_title  hoặc  yy-m-d_CATEGORY_title
  const match = filename.match(/^\d{2,4}-\d{1,2}-\d{1,2}_([^_]+)_/);
  if (match) {
    return match[1].toLowerCase().trim();
  }

  // Format: yy-mm-dd_title (không có category) → random
  const dateOnly = filename.match(/^\d{2,4}-\d{1,2}-\d{1,2}_/);
  if (dateOnly) return null;

  return null;
}

// ============================================================
// Lưu / đọc category phiên cuối
// ============================================================
export async function saveLastCategory(playlist, category) {
  if (!category) return;
  try {
    await AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ playlist, category, ts: Date.now() })
    );
  } catch {}
}

export async function loadLastCategory(playlist) {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    // Chỉ dùng nếu cùng playlist
    if (obj.playlist !== playlist) return null;
    return obj.category || null;
  } catch {
    return null;
  }
}

// ============================================================
// Tách pool theo category
// ============================================================
function groupByCategory(videos) {
  const groups = {}; // { category: [video,...] }
  const noCategory = [];
  for (const v of videos) {
    const cat = parseCategory(v.key);
    if (cat) {
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(v);
    } else {
      noCategory.push(v);
    }
  }
  return { groups, noCategory };
}

// Shuffle mảng (Fisher-Yates)
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Lấy 1 video ngẫu nhiên từ pool, tránh key đã dùng
function pickRandom(pool, usedKeys) {
  const avail = pool.filter(v => !usedKeys.has(v.key));
  if (!avail.length) return pool[Math.floor(Math.random() * pool.length)];
  return avail[Math.floor(Math.random() * avail.length)];
}

// Lấy n video từ category, tránh đã dùng
function pickFromCategory(groups, noCategory, category, n, usedKeys) {
  const pool = category && groups[category]
    ? [...(groups[category] || []), ...noCategory]
    : noCategory;
  const result = [];
  const localUsed = new Set(usedKeys);
  for (let i = 0; i < n; i++) {
    const v = pickRandom(pool, localUsed);
    if (v) { result.push(v); localUsed.add(v.key); }
  }
  return result;
}

// ============================================================
// SmartQueue class — dùng trong App.js
// ============================================================
export class SmartQueue {
  constructor(sortedVideos, playlist) {
    this.playlist    = playlist;
    this.allVideos   = sortedVideos;
    this.usedKeys    = new Set();
    this.displayList = []; // danh sách video đã add vào FlatList

    const { groups, noCategory } = groupByCategory(sortedVideos);
    this.groups     = groups;
    this.noCategory = noCategory;

    // Bộ đếm thời gian xem cho từng index
    this.watchStart  = {}; // { index: timestamp }
    this.watchedMs   = {}; // { index: ms }

    // Category của từng video đã add vào displayList
    this.videoCategories = {}; // { index: category|null }

    // Index nào sẽ "trigger" load 2 video tiếp, và category của nó
    this.pendingTrigger = {}; // { triggerIndex: category }
  }

  // ===== Khởi tạo 2 video đầu =====
  async init() {
    const lastCat = await loadLastCategory(this.playlist);

    let v1, v2;
    if (lastCat && this.groups[lastCat]?.length) {
      // Mở app lại → bắt đầu từ category phiên trước
      v1 = pickRandom(this.groups[lastCat], this.usedKeys);
      this.usedKeys.add(v1.key);
      v2 = pickRandom(
        [...(this.groups[lastCat] || []), ...this.noCategory],
        this.usedKeys
      );
      this.usedKeys.add(v2.key);
    } else {
      // Lần đầu → random
      v1 = pickRandom(this.allVideos, this.usedKeys);
      this.usedKeys.add(v1.key);
      v2 = pickRandom(this.allVideos, this.usedKeys);
      this.usedKeys.add(v2.key);
    }

    this.displayList = [v1, v2];
    this.videoCategories[0] = parseCategory(v1.key);
    this.videoCategories[1] = parseCategory(v2.key);

    return [v1, v2];
  }

  // ===== Gọi khi video bắt đầu hiển thị =====
  onVideoVisible(index) {
    this.watchStart[index] = Date.now();
  }

  // ===== Gọi khi video bị rời khỏi màn hình =====
  onVideoHidden(index) {
    if (this.watchStart[index]) {
      const ms = Date.now() - this.watchStart[index];
      this.watchedMs[index] = (this.watchedMs[index] || 0) + ms;
      delete this.watchStart[index];
    }
  }

  // Tổng thời gian xem video ở index
  getWatchedMs(index) {
    let total = this.watchedMs[index] || 0;
    if (this.watchStart[index]) {
      total += Date.now() - this.watchStart[index];
    }
    return total;
  }

  // ===== Logic chính: gọi khi cần thêm video =====
  // currentIndex: index đang xem
  // Trả về mảng video cần append
  getNextVideos(currentIndex) {
    const watched = this.getWatchedMs(currentIndex);
    const currentCat = this.videoCategories[currentIndex];

    let toAdd = [];

    if (watched >= WATCH_THRESHOLD_MS && currentCat) {
      // Xem đủ 10 giây + có category → 2 video tiếp cùng category
      const two = pickFromCategory(
        this.groups, this.noCategory, currentCat, 2, this.usedKeys
      );
      toAdd = two;
    } else {
      // Vuốt nhanh hoặc không có category → random
      const one = pickRandom(this.allVideos, this.usedKeys);
      toAdd = one ? [one] : [];
    }

    // Đăng ký vào displayList và lưu category
    for (const v of toAdd) {
      const idx = this.displayList.length;
      this.displayList.push(v);
      this.videoCategories[idx] = parseCategory(v.key);
      this.usedKeys.add(v.key);
    }

    return toAdd;
  }

  // ===== Lưu category cuối khi thoát =====
  async saveSession(lastVisibleIndex) {
    const cat = this.videoCategories[lastVisibleIndex];
    if (cat) await saveLastCategory(this.playlist, cat);
  }
}
