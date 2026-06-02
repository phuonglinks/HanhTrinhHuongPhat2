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
  const filename = key.split('/').pop() || key;
  // yy-mm-dd_CATEGORY_anything
  const m = filename.match(/^\d{2,4}-\d{1,2}-\d{1,2}_([^_]+)_/);
  return m ? m[1].toLowerCase().trim() : null;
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
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(v);
    }
  }
  return groups;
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

    if (lastCat && this.groups[lastCat]?.length) {
      // Phiên trước có category → 2 video đầu từ category đó
      this._addSlot(null, lastCat); // slot 0 từ category phiên trước
      this._addSlot(null, lastCat); // slot 1 cùng
    } else {
      this._addSlot(null, null); // random
      this._addSlot(null, null);
    }

    return [this.slots[0].video, this.slots[1].video].filter(Boolean);
  }

  // ─── Thêm 1 slot (chọn video ngay) ───────────────────────
  _addSlot(forcedCategory = null, reservedCategory = null) {
    const cat = forcedCategory
      ?? reservedCategory
      ?? this.reserved[this.slots.length]
      ?? null;

    let video;
    if (cat && this.groups[cat]?.length) {
      // Chọn từ đúng category, không lẫn noCategory
      video = pickRandom(this.groups[cat], this.usedKeys);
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
  }

  // ─── Gọi khi video bị rời ────────────────────────────────
  onVideoHidden(index) {
    if (this.watchStart[index]) {
      const ms = Date.now() - this.watchStart[index];
      this.watchedMs[index] = (this.watchedMs[index] || 0) + ms;
      delete this.watchStart[index];

      // Nếu xem đủ 10s → đặt trước 2 slot sau nó 1 vị trí
      const total = this.watchedMs[index];
      if (total >= WATCH_THRESHOLD) {
        const cat = this.slots[index]?.category;
        if (cat) {
          // Slot index+2 và index+3 sẽ dùng category này
          const s2 = index + 2;
          const s3 = index + 3;
          // Chỉ đặt nếu chưa có reservation
          if (!this.reserved[s2]) this.reserved[s2] = cat;
          if (!this.reserved[s3]) this.reserved[s3] = cat;
        }
      }
    }
  }

  // ─── Gọi khi cần append video (khi gần cuối list) ────────
  // Trả về 1-2 video cần thêm vào FlatList
  getNextVideos(currentIndex) {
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
