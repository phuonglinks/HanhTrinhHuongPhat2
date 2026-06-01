const BASE = 'https://hanhtrinhhuongphat.com';
const R2   = 'https://pub-133494b4fd5f4858ba0f2bb83a87ccc2.r2.dev';

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export async function fetchHomeVideos() {
  const res  = await fetch(`${BASE}/api/videos?folders=nhom1,nhom3`);
  const data = await res.json();
  return shuffle(data.videos || []);
}

export async function fetchPlaylistVideos(folder) {
  const res  = await fetch(`${BASE}/api/videos?folder=${encodeURIComponent(folder)}`);
  const data = await res.json();
  return data.videos || [];
}

export async function fetchMusicTracks() {
  const res  = await fetch(`${BASE}/api/videos?folder=nhac-khong-loi`);
  const data = await res.json();
  return (data.videos || [])
    .filter(v => v.key.toLowerCase().endsWith('.mp3'))
    .map(v => ({ key: v.key, url: `${R2}/${v.key}`, title: parseMusicTitle(v.key) }))
    .sort((a, b) => {
      const na = parseInt(a.title.match(/(\d+)/)?.[1] ?? '9999');
      const nb = parseInt(b.title.match(/(\d+)/)?.[1] ?? '9999');
      return na !== nb ? na - nb : a.title.localeCompare(b.title, 'vi');
    });
}

export function parseMusicTitle(key) {
  let n = key.split('/').pop().replace(/\.mp3$/i, '');
  n = n.replace(/^\d{2,4}-\d{1,2}-\d{1,2}[\s_-]*/, '');
  return n.trim();
}

export function parseVideoTitle(key) {
  let n = key.split('/').pop().replace(/\.mp4$/i, '');
  n = n.replace(/^\d{2,4}-\d{1,2}-\d{1,2}[\s_-]*/, '');
  return n.trim();
}

export async function likeVideo(key) {
  try {
    const res  = await fetch(`${BASE}/api/like`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ video_id: key }),
    });
    const data = await res.json();
    return data.likes ?? null;
  } catch { return null; }
}

export async function shareVideo(key) {
  try {
    const res  = await fetch(`${BASE}/api/share`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ video_id: key }),
    });
    const data = await res.json();
    return data.shares ?? null;
  } catch { return null; }
}
