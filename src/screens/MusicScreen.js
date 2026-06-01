import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, TouchableOpacity, FlatList,
  StyleSheet, ActivityIndicator, Animated, Easing,
} from 'react-native';
import { Audio } from 'expo-av';
import { fetchMusicTracks } from '../api/videoApi';
import { useAppContext } from '../context/AppContext';

export default function MusicScreen() {
  const [tracks, setTracks] = useState([]);
  const [index, setIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState(0); // 0=off 1=all 2=one
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showTrackList, setShowTrackList] = useState(false);

  const soundRef = useRef(null);
  const spinValue = useRef(new Animated.Value(0)).current;
  const spinAnim = useRef(null);
  const { setMusicPlayerOpen, videoPauseRef } = useAppContext();

  // Load nhạc
  useEffect(() => {
    Audio.setAudioModeAsync({
      staysActiveInBackground: true,
      playsInSilentModeIOS: true,
    });
    fetchMusicTracks().then(data => {
      setTracks(data);
      const randomIdx = Math.floor(Math.random() * data.length);
      setIndex(randomIdx);
      setLoading(false);
    });
    return () => { soundRef.current?.unloadAsync(); };
  }, []);

  // Khi tab Music được focus → báo cho video dừng lại
  useEffect(() => {
    setMusicPlayerOpen(true);
    videoPauseRef.current?.();
    return () => setMusicPlayerOpen(false);
  }, []);

  // Đĩa quay
  useEffect(() => {
    if (isPlaying) {
      spinAnim.current = Animated.loop(
        Animated.timing(spinValue, {
          toValue: 1, duration: 8000,
          easing: Easing.linear, useNativeDriver: true,
        })
      );
      spinAnim.current.start();
    } else {
      spinAnim.current?.stop();
    }
  }, [isPlaying]);

  const spin = spinValue.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  const onPlaybackStatusUpdate = (status) => {
    if (!status.isLoaded) return;
    setPosition(status.positionMillis || 0);
    setDuration(status.durationMillis || 0);
    if (status.didJustFinish) handleTrackEnd();
  };

  const handleTrackEnd = () => {
    if (repeatMode === 2) { playTrack(index); return; }
    if (repeatMode === 1 || isShuffle) { nextTrack(); return; }
    if (index < tracks.length - 1) nextTrack();
    else setIsPlaying(false);
  };

  const playTrack = async (trackIdx) => {
    if (!tracks.length) return;
    try {
      if (soundRef.current) await soundRef.current.unloadAsync();
      const { sound } = await Audio.Sound.createAsync(
        { uri: tracks[trackIdx].url },
        { shouldPlay: true },
        onPlaybackStatusUpdate,
      );
      soundRef.current = sound;
      setIsPlaying(true);
    } catch (e) { console.error('Lỗi phát nhạc:', e); }
  };

  useEffect(() => {
    if (tracks.length > 0) playTrack(index);
  }, [index, tracks.length]);

  const togglePlay = async () => {
    if (!soundRef.current) return;
    if (isPlaying) { await soundRef.current.pauseAsync(); setIsPlaying(false); }
    else { await soundRef.current.playAsync(); setIsPlaying(true); }
  };

  const nextTrack = () => {
    setIndex(i => isShuffle
      ? Math.floor(Math.random() * tracks.length)
      : (i + 1) % tracks.length
    );
  };

  const prevTrack = async () => {
    if (position > 3000) { await soundRef.current?.setPositionAsync(0); }
    else { setIndex(i => (i - 1 + tracks.length) % tracks.length); }
  };

  const fmtTime = (ms) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="white" />
        <Text style={styles.loadingText}>Đang tải nhạc... 🎵</Text>
      </View>
    );
  }

  const currentTrack = tracks[index];

  return (
    <View style={styles.container}>
      <Text style={styles.screenTitle}>Nhạc Không Lời 🎵</Text>

      {/* Đĩa quay */}
      <Animated.View style={[styles.disc, { transform: [{ rotate: spin }] }]}>
        <Text style={{ fontSize: 64 }}>☸️</Text>
      </Animated.View>

      {/* Tên bài */}
      <Text style={styles.trackTitle} numberOfLines={2}>{currentTrack?.title || ''}</Text>
      <Text style={styles.trackSub}>Hành Trình Hướng Phật</Text>

      {/* Progress bar */}
      <View style={styles.progressWrap}>
        <View style={styles.progressBg}>
          <View style={[styles.progressFill, {
            width: `${duration ? (position / duration) * 100 : 0}%`
          }]} />
        </View>
        <View style={styles.timeRow}>
          <Text style={styles.timeText}>{fmtTime(position)}</Text>
          <Text style={styles.timeText}>{fmtTime(duration)}</Text>
        </View>
      </View>

      {/* Controls */}
      <View style={styles.controls}>
        <TouchableOpacity onPress={() => {
          setIsShuffle(s => !s);
          if (!isShuffle && repeatMode !== 0) setRepeatMode(0);
        }}>
          <Text style={[styles.ctrlIcon, isShuffle && styles.activeIcon]}>🔀</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={prevTrack}>
          <Text style={styles.ctrlIcon}>⏮</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.playBtn} onPress={togglePlay}>
          <Text style={{ fontSize: 34, color: 'white' }}>{isPlaying ? '⏸' : '▶'}</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={nextTrack}>
          <Text style={styles.ctrlIcon}>⏭</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setRepeatMode(m => (m + 1) % 3)}>
          <Text style={[styles.ctrlIcon, repeatMode > 0 && styles.activeIcon]}>
            {repeatMode === 2 ? '🔂' : '🔁'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Nút danh sách */}
      <TouchableOpacity style={styles.trackListBtn} onPress={() => setShowTrackList(v => !v)}>
        <Text style={styles.trackListBtnText}>
          {showTrackList ? '▼ Ẩn danh sách' : '▲ Xem danh sách bài'}
        </Text>
      </TouchableOpacity>

      {/* Danh sách bài nhạc */}
      {showTrackList && (
        <View style={styles.trackList}>
          <FlatList
            data={tracks}
            keyExtractor={(item, i) => item.key + i}
            renderItem={({ item, index: i }) => (
              <TouchableOpacity style={styles.trackItem} onPress={() => setIndex(i)}>
                <Text style={[styles.trackNum, i === index && styles.activeText]}>
                  {i === index ? '▶' : i + 1}
                </Text>
                <Text style={[styles.trackName, i === index && styles.activeText]} numberOfLines={1}>
                  {item.title}
                </Text>
              </TouchableOpacity>
            )}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1, backgroundColor: '#000',
    alignItems: 'center', paddingTop: 60, paddingHorizontal: 24,
  },
  loading: { flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center', gap: 12 },
  loadingText: { color: 'rgba(255,255,255,0.6)', fontSize: 16 },
  screenTitle: { color: 'white', fontSize: 20, fontWeight: '700', marginBottom: 28 },
  disc: {
    width: 160, height: 160, borderRadius: 80,
    backgroundColor: '#1a1a1a',
    borderWidth: 3, borderColor: 'rgba(255,255,255,0.1)',
    justifyContent: 'center', alignItems: 'center', marginBottom: 28,
  },
  trackTitle: {
    color: 'white', fontSize: 17, fontWeight: '600',
    textAlign: 'center', paddingHorizontal: 20, lineHeight: 26,
  },
  trackSub: { color: 'rgba(255,255,255,0.4)', fontSize: 13, marginTop: 6, marginBottom: 24 },
  progressWrap: { width: '100%', marginBottom: 24 },
  progressBg: { height: 3, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 2 },
  progressFill: { height: 3, backgroundColor: 'white', borderRadius: 2 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  timeText: { color: 'rgba(255,255,255,0.4)', fontSize: 12 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 28, marginBottom: 28 },
  ctrlIcon: { fontSize: 26, color: 'rgba(255,255,255,0.6)', opacity: 0.7 },
  activeIcon: { opacity: 1, color: '#ffd700' },
  playBtn: {
    width: 68, height: 68, borderRadius: 34,
    backgroundColor: 'rgba(255,190,50,0.9)',
    justifyContent: 'center', alignItems: 'center',
  },
  trackListBtn: {
    paddingVertical: 10, paddingHorizontal: 20,
    borderRadius: 20, borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)', marginBottom: 12,
  },
  trackListBtnText: { color: 'rgba(255,255,255,0.7)', fontSize: 13 },
  trackList: {
    width: '100%', maxHeight: 280,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 12, overflow: 'hidden',
  },
  trackItem: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 12, paddingHorizontal: 16,
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  trackNum: { color: 'rgba(255,255,255,0.3)', fontSize: 12, width: 24, textAlign: 'right' },
  trackName: { color: 'rgba(255,255,255,0.75)', fontSize: 14, flex: 1 },
  activeText: { color: '#ffd700' },
});
