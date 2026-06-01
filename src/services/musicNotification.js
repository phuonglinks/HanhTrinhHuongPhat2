import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const MUSIC_TASK = 'HTPP_MUSIC_TASK';
const CHANNEL_ID = 'htpp_music_channel';

// ===== Cấu hình notification channel =====
export async function setupMusicNotification() {
  if (Platform.OS !== 'android') return;

  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Nhạc Không Lời',
    importance: Notifications.AndroidImportance.LOW,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    sound: null,
    vibrationPattern: null,
    showBadge: false,
  });

  // Xin quyền notification
  await Notifications.requestPermissionsAsync();
}

// ===== Hiện notification player =====
export async function showMusicNotification({ title, isPlaying, index, total }) {
  if (Platform.OS !== 'android') return;

  await Notifications.scheduleNotificationAsync({
    identifier: 'music_player',
    content: {
      title: '🎵 Hành Trình Hướng Phật',
      body: title || 'Nhạc không lời',
      data: { type: 'music' },
      sticky: true,         // không tự tắt
      autoDismiss: false,
      priority: 'low',
      android: {
        channelId: CHANNEL_ID,
        smallIcon: 'ic_launcher',
        color: '#ffd700',
        ongoing: true,      // foreground service notification
        showWhen: false,
        actions: [
          {
            identifier: 'prev',
            buttonTitle: '⏮',
            options: { opensAppToForeground: false },
          },
          {
            identifier: isPlaying ? 'pause' : 'play',
            buttonTitle: isPlaying ? '⏸' : '▶',
            options: { opensAppToForeground: false },
          },
          {
            identifier: 'next',
            buttonTitle: '⏭',
            options: { opensAppToForeground: false },
          },
        ],
        style: {
          type: Notifications.AndroidNotificationStyle.DEFAULT,
        },
        // Hiện trên màn hình khóa
        visibility: 'public',
        category: 'transport',
        // Subtitle: thứ tự bài
        subText: `${index + 1} / ${total}`,
      },
    },
    trigger: null, // hiện ngay
  });
}

// ===== Ẩn notification =====
export async function hideMusicNotification() {
  await Notifications.dismissNotificationAsync('music_player').catch(() => {});
  await Notifications.cancelScheduledNotificationAsync('music_player').catch(() => {});
}

// ===== Lắng nghe action từ notification =====
export function addNotificationActionListener(callback) {
  return Notifications.addNotificationResponseReceivedListener(response => {
    const action = response.actionIdentifier;
    if (['prev', 'play', 'pause', 'next'].includes(action)) {
      callback(action);
    }
  });
}
