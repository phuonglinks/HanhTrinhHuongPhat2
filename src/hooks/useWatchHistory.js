import AsyncStorage from '@react-native-async-storage/async-storage';

const HISTORY_KEY = 'htpp_watch_history';

export function useWatchHistory() {
  const getHistory = async () => {
    try {
      const raw = await AsyncStorage.getItem(HISTORY_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };

  const addToHistory = async (key) => {
    try {
      const history = await getHistory();
      history[key] = Date.now();
      // Giữ tối đa 500 video gần nhất
      const entries = Object.entries(history)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 500);
      await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {}
  };

  const isWatched = async (key) => {
    const history = await getHistory();
    return !!history[key];
  };

  return { getHistory, addToHistory, isWatched };
}
