/**
 * smartQueue.js — v2
 *
 * Tên file format:
 *   yy-mm-dd_CATEGORY_title  → có category
 *   yy-mm-dd_title           → không category → random
 *
 * Logic:
 *   - 2 video đầu: random (hoặc theo category phiên trước)
 *   - Video nào được xem >= 10s: schedule 2 video SAU NÓ 1 slot cùng category
 *     ví dụ: video 0 xem đủ → video 2,3 cùng category video 0
 *            video 1 xem đủ → video 3,4 cùng category video 1
 *   - Video nào xem < 10s: slot tiếp theo random
 *   - Khi tắt app: lưu category video đang xem
 *   - Mở lại app: 2 video đầu từ category đó
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY    = 'smartqueue_last_category';
const WATCH_THRESHOLD = 10000; // 10 giây

// ─── Parse category từ key ───────────────────────────────────
export function parseCategory(key) {
  if (!key) return null;
  // Decode URL encoding nếu có (%C3%A1 → á)
  let decoded = key;
  try { decoded = decodeURIComponent(key); } catch {}

  // Lấy tên file, bỏ path
  const filename = decoded.split('/').pop() || decoded;

  // Format: yy-mm-dd_CATEGORY_title
  // Category là tiếng Việt, có thể chứa dấu cách và ký tự đặc biệt
  const m = filename.match(/^\d{2,4}-\d{1,2}-\d{1,2}_([^_]+)_/);
  if (m) return m[1].trim(); // giữ nguyên tiếng Việt, không toLowerCase

  // Format: yy-mm-dd title (space thay _) → không có category
  return null;
}

// So sánh category (không phân biệt hoa thường, trim space)
export function isSameCategory(cat1, cat2) {
  if (!cat1 || !cat2) return false;
  return cat1.trim().toLowerCase() === cat2.trim().toLowerCase();
}

// ─── Lưu / đọc phiên cuối ────────────────────────────────────
export async function saveLastCategory(playlist, category) {
  if (!category) return;
  try {
    await AsyncStorage.setItem(STORAGE_KEY,
      JSON.stringify({ playlist, category }));
  } catch {}
}

export async function loadLastCategory(playlist) {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return obj.playlist === playlist ? (obj.category || null) : null;
  } catch { return null; }
}

// ─── Helpers ─────────────────────────────────────────────────
function pickRandom(pool, usedKeys) {
  const avail = pool.filter(v => !usedKeys.has(v.key));
  const src   = avail.length ? avail : pool; // nếu hết thì dùng lại
  return src[Math.floor(Math.random() * src.length)];
}

function groupByCategory(videos) {
  const groups = {};
  for (const v of videos) {
    const cat = parseCategory(v.key);
    if (cat) {
      // Normalize key: lowercase + trim để gom đúng category
      const normCat = cat.trim().toLowerCase();
      if (!groups[normCat]) groups[normCat] = [];
      groups[normCat].push(v);
    }
  }
  return groups;
}

// Normalize category để dùng làm key trong groups
function normCat(cat) {
  return cat ? cat.trim().toLowerCase() : null;
}

// ─── SmartQueue ───────────────────────────────────────────────
export class SmartQueue {
  constructor(sortedVideos, playlist) {
    this.playlist   = playlist;
    this.allVideos  = sortedVideos;
    this.groups     = groupByCategory(sortedVideos);
    this.usedKeys   = new Set();

    // Mảng "slot" — mỗi phần tử là { video, category }
    // Khi cần video ở slot i, gọi _resolveSlot(i)
    this.slots = []; // [{ video, category }]

    // Slot nào đã được "đặt trước" category (do video trước xem đủ 10s)
    // reserved[i] = category string
    this.reserved = {};

    // Theo dõi thời gian xem
    this.watchStart = {}; // { slotIndex: timestamp }
    this.watchedMs  = {}; // { slotIndex: ms }
  }

  // ─── Khởi tạo ─────────────────────────────────────────────
  async init() {
    const lastCat = await loadLastCategory(this.playlist);

    // DEBUG: log groups để kiểm tra parse category
    console.log('[SmartQueue] groups:', Object.keys(this.groups));
    console.log('[SmartQueue] total videos:', this.allVideos.length);
    console.log('[SmartQueue] lastCat:', lastCat);

    const lastCatNorm = normCat(lastCat);
    if (lastCatNorm && this.groups[lastCatNorm]?.length) {
      // Phiên trước có category → 2 video đầu từ category đó
      this._addSlot(null, lastCatNorm); // slot 0 từ category phiên trước
      this._addSlot(null, lastCatNorm); // slot 1 cùng
    } else {
      this._addSlot(null, null); // random
      this._addSlot(null, null);
    }

    return [this.slots[0].video, this.slots[1].video].filter(Boolean);
  }

  // ─── Thêm 1 slot (chọn video ngay) ───────────────────────
  _addSlot(forcedCategory = null, reservedCategory = null) {
    const cat = normCat(
      forcedCategory
      ?? reservedCategory
      ?? this.reserved[this.slots.length]
      ?? null
    );

    let video;
    const catKey = normCat(cat);
    if (catKey && this.groups[catKey]?.length) {
      // Chọn từ đúng category, không lẫn noCategory
      video = pickRandom(this.groups[catKey], this.usedKeys);
    } else {
      // Random toàn bộ
      video = pickRandom(this.allVideos, this.usedKeys);
    }

    if (video) this.usedKeys.add(video.key);

    const actualCat = video ? parseCategory(video.key) : null;
    this.slots.push({ video, category: actualCat });
    return video;
  }

  // ─── Gọi khi video hiển thị ──────────────────────────────
  onVideoVisible(index) {
    this.watchStart[index] = Date.now();
    // Đặt timer: sau 10s tự động set reservation
    if (this._reserveTimers) clearTimeout(this._reserveTimers[index]);
    if (!this._reserveTimers) this._reserveTimers = {};
    this._reserveTimers[index] = setTimeout(() => {
      this._setReservation(index);
    }, WATCH_THRESHOLD);
  }

  // ─── Set reservation cho index (gọi sau 10s hoặc khi rời màn hình) ──
  _setReservation(index) {
    const cat = normCat(this.slots[index]?.category);
    if (cat) {
      const s2 = index + 2;
      const s3 = index + 3;
      if (!this.reserved[s2]) {
        this.reserved[s2] = cat;
        console.log('[SmartQueue] reserved slot', s2, '=', cat);
      }
      if (!this.reserved[s3]) {
        this.reserved[s3] = cat;
        console.log('[SmartQueue] reserved slot', s3, '=', cat);
      }
    }
  }

  // ─── Gọi khi video bị rời ────────────────────────────────
  onVideoHidden(index) {
    // Hủy timer nếu còn
    if (this._reserveTimers?.[index]) {
      clearTimeout(this._reserveTimers[index]);
      delete this._reserveTimers[index];
    }
    if (this.watchStart[index]) {
      const ms = Date.now() - this.watchStart[index];
      this.watchedMs[index] = (this.watchedMs[index] || 0) + ms;
      delete this.watchStart[index];
      // Nếu xem đủ 10s (tính cả lần trước) → set reservation
      if (this.watchedMs[index] >= WATCH_THRESHOLD) {
        this._setReservation(index);
      }
    }
  }

  // ─── Gọi khi cần append video (khi gần cuối list) ────────
  // Trả về 1-2 video cần thêm vào FlatList
  getNextVideos(currentIndex) {
    console.log('[SmartQueue] getNextVideos idx:', currentIndex,
      'reserved:', JSON.stringify(this.reserved),
      'slots:', this.slots.length);
    // Đảm bảo luôn có ít nhất 2 slot phía trước currentIndex
    const needed = currentIndex + 2;
    const toReturn = [];
    while (this.slots.length <= needed) {
      const v = this._addSlot();
      if (v) toReturn.push(v);
    }
    return toReturn;
  }

  // ─── Tổng thời gian xem ──────────────────────────────────
  getWatchedMs(index) {
    let total = this.watchedMs[index] || 0;
    if (this.watchStart[index]) total += Date.now() - this.watchStart[index];
    return total;
  }

  // ─── Lưu phiên ───────────────────────────────────────────
  async saveSession(lastIndex) {
    const cat = this.slots[lastIndex]?.category;
    if (cat) await saveLastCategory(this.playlist, cat);
  }
}
