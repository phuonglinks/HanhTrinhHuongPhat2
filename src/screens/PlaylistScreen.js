import React, { useState, useCallback, useRef } from 'react';
import {
  View, Text, FlatList, TouchableOpacity,
  Dimensions, StyleSheet, ActivityIndicator,
} from 'react-native';
import VideoItem from '../components/VideoItem';
import { fetchPlaylistVideos } from '../api/videoApi';

const { height } = Dimensions.get('window');

const PLAYLISTS = [
  { id: 'cauchuyencuocsong', label: '📖 Câu Chuyện Cuộc Sống' },
  { id: 'nhom3', label: '🙏 Video Phật Giáo' },
];

export default function PlaylistScreen() {
  const [selectedPlaylist, setSelectedPlaylist] = useState(null);
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 });

  const loadPlaylist = async (playlist) => {
    setSelectedPlaylist(playlist);
    setLoading(true);
    setVideos([]);
    try {
      const data = await fetchPlaylistVideos(playlist.id);
      setVideos(data);
    } catch {
      setVideos([]);
    }
    setLoading(false);
  };

  const onViewableItemsChanged = useCallback(({ viewableItems }) => {
    if (viewableItems.length > 0) {
      setActiveIndex(viewableItems[0].index);
    }
  }, []);

  // Màn hình chọn playlist
  if (!selectedPlaylist) {
    return (
      <View style={styles.menuContainer}>
        <Text style={styles.menuTitle}>Danh Sách Phát 🙏</Text>
        {PLAYLISTS.map(pl => (
          <TouchableOpacity
            key={pl.id}
            style={styles.menuItem}
            onPress={() => loadPlaylist(pl)}
          >
            <Text style={styles.menuItemText}>{pl.label}</Text>
            <Text style={styles.menuArrow}>›</Text>
          </TouchableOpacity>
        ))}
      </View>
    );
  }

  // Loading
  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="white" />
        <Text style={styles.loadingText}>Đang tải... 🙏</Text>
      </View>
    );
  }

  // Feed video của playlist
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {/* Nút quay lại */}
      <TouchableOpacity
        style={styles.backBtn}
        onPress={() => { setSelectedPlaylist(null); setVideos([]); }}
      >
        <Text style={styles.backText}>‹ Quay lại</Text>
      </TouchableOpacity>

      <FlatList
        data={videos}
        keyExtractor={(item, idx) => item.key + idx}
        renderItem={({ item, index }) => (
          <VideoItem
            item={item}
            isActive={index === activeIndex}
            isMuted={isMuted}
            onMuteToggle={() => setIsMuted(m => !m)}
          />
        )}
        pagingEnabled
        snapToInterval={height}
        snapToAlignment="start"
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig.current}
        getItemLayout={(_, index) => ({
          length: height,
          offset: height * index,
          index,
        })}
        windowSize={3}
        maxToRenderPerBatch={2}
        removeClippedSubviews
        ListEmptyComponent={
          <View style={styles.loading}>
            <Text style={styles.loadingText}>Chưa có video trong danh sách này</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  menuContainer: {
    flex: 1, backgroundColor: '#000', paddingTop: 80, paddingHorizontal: 20,
  },
  menuTitle: {
    color: 'white', fontSize: 24, fontWeight: '700', marginBottom: 32,
  },
  menuItem: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 18, paddingHorizontal: 20,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12, marginBottom: 12,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
  },
  menuItemText: { color: 'white', fontSize: 16, fontWeight: '500' },
  menuArrow: { color: 'rgba(255,255,255,0.4)', fontSize: 22 },
  loading: {
    flex: 1, backgroundColor: '#000',
    justifyContent: 'center', alignItems: 'center', gap: 12,
  },
  loadingText: { color: 'rgba(255,255,255,0.6)', fontSize: 16 },
  backBtn: {
    position: 'absolute', top: 0, left: 0, right: 0, zIndex: 50,
    height: 52,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'center',
    paddingLeft: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  backText: { color: 'white', fontSize: 16, fontWeight: '600' },
});
