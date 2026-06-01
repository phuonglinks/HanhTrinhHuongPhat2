import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, FlatList, Dimensions, Text, StyleSheet, ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import VideoItem from '../components/VideoItem';
import { fetchHomeVideos } from '../api/videoApi';
import { useWatchHistory } from '../hooks/useWatchHistory';
import { useAppContext } from '../context/AppContext';

const { height } = Dimensions.get('window');

export default function HomeScreen() {
  const [videos, setVideos] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const { addToHistory } = useWatchHistory();
  const { videoPauseRef } = useAppContext();
  const videoRefs = useRef({});
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 });

  useEffect(() => {
    fetchHomeVideos().then(data => {
      setVideos(data);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  // Cho MusicScreen gọi để pause tất cả video
  useEffect(() => {
    videoPauseRef.current = () => {
      Object.values(videoRefs.current).forEach(ref => {
        ref?.current?.pauseAsync().catch(() => {});
      });
    };
  }, []);

  const onViewableItemsChanged = useCallback(({ viewableItems }) => {
    if (viewableItems.length > 0) {
      const idx = viewableItems[0].index;
      setActiveIndex(idx);
      if (videos[idx]) addToHistory(videos[idx].key);
    }
  }, [videos]);

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="white" />
        <Text style={styles.loadingText}>Đang tải video... 🙏</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header logo */}
      <View style={styles.header}>
        <Image
          source={{ uri: 'https://pub-133494b4fd5f4858ba0f2bb83a87ccc2.r2.dev/logo.jpg' }}
          style={styles.logo}
          contentFit="contain"
        />
      </View>

      <FlatList
        data={videos}
        keyExtractor={(item, idx) => item.key + idx}
        renderItem={({ item, index }) => (
          <VideoItem
            item={item}
            isActive={index === activeIndex}
            registerRef={(ref) => { videoRefs.current[index] = ref; }}
          />
        )}
        pagingEnabled
        snapToInterval={height}
        snapToAlignment="start"
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig.current}
        getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
        windowSize={3}
        maxToRenderPerBatch={2}
        removeClippedSubviews
        ListEmptyComponent={
          <View style={styles.loading}>
            <Text style={styles.loadingText}>Chưa có video 🙏</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  loading: { flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center', gap: 16 },
  loadingText: { color: 'rgba(255,255,255,0.6)', fontSize: 16 },
  header: {
    position: 'absolute', top: 0, left: 0, right: 0, zIndex: 50,
    backgroundColor: 'rgba(0,0,0,0.92)',
    height: 52, justifyContent: 'center', paddingLeft: 12,
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  logo: { width: 120, height: 40 },
});
