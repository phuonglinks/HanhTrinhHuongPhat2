import React, { useRef, useEffect, useState } from 'react';
import {
  View, Text, TouchableWithoutFeedback, TouchableOpacity,
  Dimensions, StyleSheet, Share, Animated, Alert,
} from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import { Ionicons, FontAwesome } from '@expo/vector-icons';
import { parseVideoTitle, likeVideo, shareVideo } from '../api/videoApi';
import { getCachedPath, downloadVideo, deleteVideo } from '../services/videoCache';

const { width, height } = Dimensions.get('window');

/*
  3 nút: Heart + Share + Download
    Heart    36+4+15 = 55px
    gap 24
    Share    32+4+15 = 51px
    gap 24
    Download 28+4+15 = 47px
  COL_H = 55+24+51+24+47 = 201px
  marginTop = -(201/2) = -100.5
*/
const COL_H = 201;

export default function VideoItem({ item, isActive, musicOpen, isBackground }) {
  const videoRef = useRef(null);
  const [paused,     setPaused]     = useState(false);
  const [iconType,   setIconType]   = useState(null);
  const [liked,      setLiked]      = useState(false);
  const [likes,      setLikes]      = useState(item.likes || 0);
  const [shares,     setShares]     = useState(item.shares || 0);
  const [loaded,     setLoaded]     = useState(false);
  const [cacheState, setCacheState] = useState('idle'); // idle|downloading|cached
  const [videoError, setVideoError]  = useState(false);
  const [localUri,   setLocalUri]   = useState(null);

  // Reset khi đổi video hoặc khi _refreshKey thay đổi (online lại)
  useEffect(() => {
    setVideoError(false);
    setLoaded(false);
  }, [item.key, item._refreshKey]);

  // Kiểm tra cache khi mount — chỉ update localUri/cacheState, KHÔNG reset video
  useEffect(() => {
    let cancelled = false;
    getCachedPath(item.key).then(path => {
      if (cancelled) return;
      if (path) {
        setLocalUri(path);
        setCacheState('cached');
      } else if (item.url && (item.url.startsWith('file://') || item.url.startsWith('/'))) {
        setLocalUri(item.url);
        setCacheState('cached');
      }
      // Nếu không có cache → giữ nguyên idle, không set gì → video không bị reset
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [item.key]);

  // Auto play/pause — dừng khi background hoặc musicOpen, tiếp tục khi active
  useEffect(() => {
    if (!videoRef.current) return;
    const shouldPlay = isActive && !paused && !musicOpen && !isBackground;
    if (shouldPlay) {
      videoRef.current.playAsync().catch(()=>{});
    } else {
      videoRef.current.pauseAsync().catch(()=>{});
      if (!isActive) {
        videoRef.current.setPositionAsync(0).catch(()=>{});
        setPaused(false);
      }
    }
  }, [isActive, paused, musicOpen, isBackground]);

  const handleTap = () => {
    if (paused) { videoRef.current?.playAsync().catch(()=>{}); setPaused(false); flash('play'); }
    else        { videoRef.current?.pauseAsync().catch(()=>{}); setPaused(true);  flash('pause'); }
  };
  const flash = (t) => { setIconType(t); setTimeout(()=>setIconType(null),600); };

  const handleLike = async () => {
    if (liked) return;
    setLiked(true); setLikes(l=>l+1);
    const n = await likeVideo(item.key);
    if (n!=null) setLikes(n);
  };

  const handleShare = async () => {
    const url = `https://hanhtrinhhuongphat.com?v=${encodeURIComponent(item.key)}`;
    try {
      const r = await Share.share({ message: url, url });
      if (r.action === Share.sharedAction) {
        setShares(s=>s+1);
        const n = await shareVideo(item.key);
        if (n!=null) setShares(n);
      }
    } catch {}
  };

  // ===== TẢI VIDEO =====
  const handleDownload = async () => {
    if (cacheState === 'downloading') return;

    if (cacheState === 'cached') {
      Alert.alert(
        'Xóa video đã lưu?',
        'Video sẽ bị xóa khỏi bộ nhớ máy.',
        [
          { text: 'Hủy', style: 'cancel' },
          {
            text: 'Xóa', style: 'destructive',
            onPress: async () => {
              await deleteVideo(item.key);
              setLocalUri(null);
              setCacheState('idle');
            }
          }
        ]
      );
      return;
    }

    // Bắt đầu tải
    setCacheState('downloading');
    try {
      await downloadVideo(item.key, item.url, ()=>{});
      // KHÔNG setLocalUri → không thay đổi videoSource → video không reset
      // localUri sẽ được load từ cache ở lần mount tiếp theo
      setCacheState('cached');
    } catch (e) {
      console.log('Download error:', e);
      setCacheState('idle');
      Alert.alert('Lỗi', 'Không tải được video. Vui lòng thử lại.');
    }
  };

  const fmt = (n) => (!n||n<1000)?String(n||0):(n/1000).toFixed(1)+'K';

  // videoSource: dùng item.url trực tiếp
  // - Khi online: item.url = URL server
  // - Khi offline: App.js đã thay item.url = local path (file://)
  // KHÔNG dùng localUri để tránh re-render video đang phát
  const videoSource = { uri: item.url };

  return (
    <TouchableWithoutFeedback onPress={handleTap}>
      <View style={styles.container}>
        <Video
          ref={videoRef}
          source={videoSource}
          style={styles.video}
          resizeMode={ResizeMode.COVER}
          shouldPlay={isActive && !paused && !musicOpen && !isBackground}
          isLooping
          isMuted={musicOpen}      // ← mute khi nhạc đang phát để không tranh audio focus
          onLoad={() => { setLoaded(true); setVideoError(false); }}
          onError={() => setVideoError(true)}
        />

        {!loaded && (
          <View style={styles.loadingOverlay}>
            <SpinIcon />
            <Text style={styles.loadingText}>Đang tải, xin đợi chút! 🙏</Text>
          </View>
        )}

        {/* Video lỗi (mất mạng, không có cache) */}
        {videoError && !localUri && (
          <View style={styles.errorOverlay}>
            <Ionicons name="wifi-outline" size={48} color="rgba(255,255,255,0.5)" />
            <Text style={styles.errorText}>Không tải được video</Text>
            <Text style={styles.errorSub}>Kiểm tra kết nối mạng hoặc tải về để xem offline</Text>
          </View>
        )}

        {iconType && (
          <View style={styles.flashIcon}>
            <Ionicons name={iconType==='play'?'play':'pause'} size={32} color="white" />
          </View>
        )}

        <View style={styles.bottomOverlay} pointerEvents="none">
          <Text style={styles.title} numberOfLines={3}>{parseVideoTitle(item.key)}</Text>
        </View>

        {/* 3 nút: Like / Share / Lưu */}
        <View style={styles.actions}>
          {/* Like */}
          <TouchableOpacity style={styles.actionBtn} onPress={handleLike} activeOpacity={0.75}>
            <FontAwesome name="heart" size={36} color={liked?'red':'white'} />
            <Text style={styles.actionLabel}>{fmt(likes)}</Text>
          </TouchableOpacity>

          {/* Share */}
          <TouchableOpacity style={styles.actionBtn} onPress={handleShare} activeOpacity={0.75}>
            <FontAwesome name="share" size={32} color="white" />
            <Text style={styles.actionLabel}>{fmt(shares)}</Text>
          </TouchableOpacity>

          {/* Lưu / Tải */}
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={handleDownload}
            activeOpacity={0.75}
            hitSlop={{top:12,bottom:12,left:12,right:12}}
          >
            {cacheState === 'downloading'
              ? <DownloadSpinner />
              : <Ionicons
                  name="arrow-down-circle"
                  size={32}
                  color={cacheState==='cached' ? '#4caf50' : 'white'}
                />
            }
            <Text style={[styles.actionLabel, cacheState==='cached' && {color:'#4caf50'}]}>
              {cacheState==='cached' ? 'Đã lưu' : 'Lưu'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </TouchableWithoutFeedback>
  );
}

function SpinIcon() {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(
      Animated.timing(spin, { toValue:1, duration:900, useNativeDriver:true })
    ).start();
  }, []);
  const rotate = spin.interpolate({ inputRange:[0,1], outputRange:['0deg','360deg'] });
  return (
    <Animated.View style={{transform:[{rotate}]}}>
      <Ionicons name="refresh" size={44} color="rgba(255,255,255,0.8)" />
    </Animated.View>
  );
}

function DownloadSpinner() {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(
      Animated.timing(spin, { toValue:1, duration:800, useNativeDriver:true })
    ).start();
  }, []);
  const rotate = spin.interpolate({ inputRange:[0,1], outputRange:['0deg','360deg'] });
  return (
    <Animated.View style={{transform:[{rotate}]}}>
      <Ionicons name="arrow-down-circle-outline" size={32} color="white" />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { width, height, backgroundColor:'#000' },
  video:     { width:'100%', height:'100%' },

  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor:'rgba(0,0,0,0.55)',
    justifyContent:'center', alignItems:'center', gap:16,
  },
  loadingText: { color:'rgba(255,255,255,0.85)', fontSize:15, fontWeight:'500' },

  flashIcon: {
    position:'absolute', top:'50%', left:'50%',
    marginTop:-40, marginLeft:-40,
    width:80, height:80, borderRadius:40,
    backgroundColor:'rgba(0,0,0,0.45)',
    justifyContent:'center', alignItems:'center',
  },

  bottomOverlay: {
    position:'absolute', bottom:0, left:0, right:80,
    paddingBottom:80, paddingHorizontal:16, paddingTop:80,
    justifyContent:'flex-end',
  },
  title: {
    color:'white', fontSize:15, fontWeight:'500', lineHeight:23,
    textShadowColor:'rgba(0,0,0,0.9)',
    textShadowOffset:{width:0,height:1}, textShadowRadius:8,
  },

  actions: {
    position:'absolute', right:16,
    top:'50%', marginTop:-(COL_H/2),
    alignItems:'center', gap:24,
  },
  actionBtn:   { alignItems:'center', gap:4 },
  actionLabel: { color:'white', fontSize:12, fontWeight:'500' },

  errorOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center', alignItems: 'center', gap: 12,
    paddingHorizontal: 40,
  },
  errorText: { color: 'rgba(255,255,255,0.8)', fontSize: 17, fontWeight: '600', textAlign: 'center' },
  errorSub:  { color: 'rgba(255,255,255,0.45)', fontSize: 13, textAlign: 'center', lineHeight: 20 },
});
