import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, TouchableOpacity, Modal, FlatList,
  StyleSheet, Animated, Easing, ActivityIndicator,
} from 'react-native';
import { Audio } from 'expo-av';
import { Ionicons } from '@expo/vector-icons';
import * as Network from 'expo-network';
import { fetchMusicTracks } from '../api/videoApi';
import { getCachedPath as getCached, downloadVideo as downloadFile, deleteVideo as deleteFile, getCachedList as getCachedMeta } from '../services/videoCache';

export default function MusicPlayer({ visible, onClose }) {
  const [tracks,     setTracks]     = useState([]);
  const [index,      setIndex]      = useState(0);
  const [isPlaying,  setIsPlaying]  = useState(false);
  const [isShuffle,  setIsShuffle]  = useState(false);
  const [repeatMode, setRepeatMode] = useState(0);
  const [position,   setPosition]   = useState(0);
  const [duration,   setDuration]   = useState(0);
  const [loading,    setLoading]    = useState(true);
  const [listOpen,   setListOpen]   = useState(false);
  const [cachedTracks, setCachedTracks] = useState({}); // {key: 'idle'|'downloading'|'cached'}
  const [isDragging,  setIsDragging]  = useState(false);
  const currentIndexRef  = useRef(0);    // giữ index khi online lại
  const isPlayingOkRef   = useRef(false); // bài đang phát được không
  const [toast,       setToast]       = useState({ msg:'', visible:false });
  const toastAnim = useRef(new Animated.Value(0)).current;
  const [dragMs,     setDragMs]     = useState(0);

  const soundRef      = useRef(null);
  const intervalRef   = useRef(null);
  const barWRef       = useRef(280);
  const durationRef   = useRef(0);
  const seekTargetRef = useRef(null);  // ms đang seek tới
  const seekTimerRef  = useRef(null);   // timeout để clear seekTarget
  const isPlayingRef  = useRef(false);
  const indexRef      = useRef(0);
  const repeatRef     = useRef(0);
  const shuffleRef    = useRef(false);
  const tracksRef     = useRef([]);
  const wasPlayingRef = useRef(false); // theo dõi finish

  const spinValue = useRef(new Animated.Value(0)).current;
  const spinAnim  = useRef(null);
  const listAnim  = useRef(new Animated.Value(0)).current;

  // sync state → ref
  useEffect(() => {
    indexRef.current = index;
    currentIndexRef.current = index; // giữ index hiện tại
  }, [index]);
  useEffect(() => { repeatRef.current  = repeatMode; }, [repeatMode]);
  useEffect(() => { shuffleRef.current = isShuffle;  }, [isShuffle]);
  useEffect(() => { tracksRef.current  = tracks;     }, [tracks]);
  useEffect(() => { isPlayingRef.current = isPlaying;}, [isPlaying]);

  // Load danh sách nhạc
  // Chiến lược: load offline NGAY nếu có, fetch online song song
  const loadTracks = async () => {
    setLoading(true);

    // Bước 1: Load offline ngay lập tức (không chờ mạng)
    const offlineLoaded = await loadOfflineTracks();

    // Bước 2: Thử fetch online trong nền (không block UI)
    fetchMusicTracks()
      .then(async data => {
        if (data && data.length > 0) {
          // Có data online → cập nhật, giữ nguyên bài đang phát nếu có
          const curKey = tracksRef.current[indexRef.current]?.key;
          await applyTracks(data);
          if (curKey) {
            const newIdx = data.findIndex(t => t.key === curKey);
            if (newIdx >= 0 && newIdx !== indexRef.current) {
              setIndex(newIdx); indexRef.current = newIdx;
            }
          }
        }
      })
      .catch(() => {}); // Offline → bỏ qua lỗi
  };

  // Áp dụng danh sách nhạc
  const applyTracks = async (data) => {
    setTracks(data); tracksRef.current = data;
    const idx = currentIndexRef.current > 0 && currentIndexRef.current < data.length
      ? currentIndexRef.current
      : 0;
    setIndex(idx); indexRef.current = idx;
    setLoading(false);
    // Check cache
    const cacheMap = {};
    for (const t of data) {
      const p = await getCached(t.key).catch(() => null);
      if (p) cacheMap[t.key] = 'cached';
    }
    setCachedTracks(cacheMap);
  };

  // Load nhạc đã tải — trả về true nếu có, false nếu không
  const loadOfflineTracks = async () => {
    try {
      const meta = await getCachedMeta();
      const musicTracks = Object.entries(meta)
        .filter(([key]) => {
          const k = key.toLowerCase();
          return k.includes('nhac-khong-loi') || k.endsWith('.mp3');
        })
        .map(([key, entry]) => ({
          key,
          url: entry.localPath,
          title: parseMusicTitleLocal(key),
        }))
        .sort((a, b) => a.title.localeCompare(b.title, 'vi'));

      if (musicTracks.length > 0) {
        setTracks(musicTracks); tracksRef.current = musicTracks;
        setIndex(0); indexRef.current = 0;
        const cacheMap = {};
        musicTracks.forEach(t => { cacheMap[t.key] = 'cached'; });
        setCachedTracks(cacheMap);
        setLoading(false);
        return true; // có nhạc offline
      }
    } catch {}
    // Không có nhạc offline → giữ loading=true, chờ fetch online
    return false;
  };

  function parseMusicTitleLocal(key) {
    let n = key.split('/').pop().replace(/\.mp3$/i, '');
    n = n.replace(/^\d{2,4}-\d{1,2}-\d{1,2}[\s_-]*/, '');
    return n.trim();
  }

  const showToast = (msg, duration = 3000) => {
    setToast({ msg, visible: true });
    toastAnim.setValue(0);
    Animated.sequence([
      Animated.timing(toastAnim, { toValue:1, duration:300, useNativeDriver:true }),
      Animated.delay(duration),
      Animated.timing(toastAnim, { toValue:0, duration:400, useNativeDriver:true }),
    ]).start(() => setToast(t => ({ ...t, visible:false })));
  };

  // Theo dõi online/offline khi music player mở
  useEffect(() => {
    if (!visible) return;
    let wasOnline = true;
    const check = setInterval(async () => {
      try {
        const state = await Network.getNetworkStateAsync();
        const online = state.isConnected && state.isInternetReachable;

        // Vừa mất mạng
        if (!online && wasOnline) {
          showToast('📵 Mất kết nối mạng!', 3500);
        }

        // Vừa có mạng trở lại
        if (online && !wasOnline) {
          if (!isPlayingOkRef.current) {
            // Bài hiện tại không phát được → về bài đầu
            const newIdx = 0;
            setIndex(newIdx);
            indexRef.current = newIdx;
            currentIndexRef.current = newIdx;
            showToast('✅ Bạn đã online! Chuyển về đầu danh sách phát.', 4000);
          } else {
            showToast('✅ Đã kết nối lại!', 3000);
            if (soundRef.current && !isPlayingRef.current) {
              soundRef.current.playAsync().catch(() => {});
              setIsPlaying(true);
              isPlayingRef.current = true;
            }
          }
          // Reload tracks từ server
          try {
            const freshTracks = await fetchMusicTracks();
            if (freshTracks && freshTracks.length > 0) {
              if (tracksRef.current.length === 0) {
                // Chưa load được lần nào (offline từ đầu) → load từ đầu
                await applyTracks(freshTracks);
              } else {
                // Đã có tracks, chỉ refresh danh sách, giữ nguyên bài
                const curKey = tracksRef.current[indexRef.current]?.key;
                setTracks(freshTracks); tracksRef.current = freshTracks;
                const newIdx = curKey
                  ? Math.max(0, freshTracks.findIndex(t => t.key === curKey))
                  : indexRef.current;
                if (newIdx !== indexRef.current) {
                  setIndex(newIdx); indexRef.current = newIdx;
                }
              }
            }
          } catch {}
        }

        wasOnline = online;
      } catch {}
    }, 4000);
    return () => clearInterval(check);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    Audio.setAudioModeAsync({ staysActiveInBackground: true, playsInSilentModeIOS: true });

    // Reset và load lại mỗi lần mở
    setTracks([]); tracksRef.current = [];
    setIndex(0); indexRef.current = 0;
    setLoading(true);

    const loadTimer = setTimeout(() => setLoading(false), 4000);

    const doLoad = async () => {
      try {
        // Bước 1: Đọc cache local NGAY
        const meta = await getCachedMeta();
        const musicTracks = Object.entries(meta)
          .filter(([key]) => {
            const k = key.toLowerCase();
            return k.includes('nhac') || k.endsWith('.mp3');
          })
          .map(([key, entry]) => {
            let title = key.split('/').pop().replace(/\.mp3$/i, '');
            title = title.replace(/^\d{2,4}-\d{1,2}-\d{1,2}[\s_-]*/, '').trim();
            return { key, url: entry.localPath, title };
          })
          .sort((a, b) => a.title.localeCompare(b.title, 'vi'));

        if (musicTracks.length > 0) {
          setTracks(musicTracks); tracksRef.current = musicTracks;
          setIndex(0); indexRef.current = 0;
          const cacheMap = {};
          musicTracks.forEach(t => { cacheMap[t.key] = 'cached'; });
          setCachedTracks(cacheMap);
          clearTimeout(loadTimer);
          setLoading(false);
        }
      } catch {}

      // Bước 2: Fetch online
      try {
        const data = await fetchMusicTracks();
        if (data && data.length > 0) {
          setTracks(data); tracksRef.current = data;
          const keepIdx = isPlayingOkRef.current &&
            currentIndexRef.current < data.length;
          const idx = keepIdx ? currentIndexRef.current : 0;
          setIndex(idx); indexRef.current = idx;
          const cacheMap = {};
          for (const t of data) {
            const p = await getCached(t.key).catch(() => null);
            if (p) cacheMap[t.key] = 'cached';
          }
          setCachedTracks(cacheMap);
          clearTimeout(loadTimer);
          setLoading(false);
        }
      } catch {}
    };

    doLoad();
    return () => clearTimeout(loadTimer);
  }, [visible]);

  useEffect(() => {
    if (!visible) {
      stopPolling();
      soundRef.current?.pauseAsync();
      setIsPlaying(false); isPlayingRef.current = false;
    }
  }, [visible]);

  useEffect(() => {
    if (isPlaying) {
      spinAnim.current = Animated.loop(
        Animated.timing(spinValue, { toValue:1, duration:8000, easing:Easing.linear, useNativeDriver:true })
      );
      spinAnim.current.start();
    } else { spinAnim.current?.stop(); }
  }, [isPlaying]);

  const spin = spinValue.interpolate({ inputRange:[0,1], outputRange:['0deg','360deg'] });

  // ===== POLLING thay vì callback — không bao giờ stale =====
  const stopPolling = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  const startPolling = (sound) => {
    stopPolling();
    wasPlayingRef.current = true;

    intervalRef.current = setInterval(async () => {
      if (!sound) return;
      try {
        const status = await sound.getStatusAsync();
        if (!status.isLoaded) return;

        const pos = status.positionMillis || 0;
        const dur = status.durationMillis || 0;

        durationRef.current = dur;
        setDuration(dur);

        // ===== SEEK TARGET LOGIC =====
        if (seekTargetRef.current !== null) {
          // Đang chờ audio seek xong → LUÔN hiển thị target, không bao giờ dùng pos
          // Chỉ clear bằng setTimeout trong doSeek, không clear ở đây
          setPosition(seekTargetRef.current);
        } else {
          setPosition(pos);
        }

        // Detect kết thúc bài
        if (wasPlayingRef.current && status.didJustFinish) {
          wasPlayingRef.current = false;
          stopPolling();
          handleTrackEnd();
        }

        // Cập nhật trạng thái play
        if (status.isPlaying !== isPlayingRef.current) {
          setIsPlaying(status.isPlaying);
          isPlayingRef.current = status.isPlaying;
        }
      } catch {}
    }, 300); // poll 300ms — nhanh hơn default 500ms
  };

  const handleTrackEnd = () => {
    const repeat  = repeatRef.current;
    const shuffle = shuffleRef.current;
    const idx     = indexRef.current;
    const len     = tracksRef.current.length;

    if (repeat === 2) { // lặp 1 bài
      playTrackAt(idx);
      return;
    }
    if (repeat === 1 || shuffle) { // lặp tất cả hoặc shuffle
      const next = shuffle ? Math.floor(Math.random()*len) : (idx+1)%len;
      setIndex(next); indexRef.current = next;
      return;
    }
    if (idx < len - 1) { // bài tiếp
      const next = idx + 1;
      setIndex(next); indexRef.current = next;
    } else {
      setIsPlaying(false); isPlayingRef.current = false;
    }
  };

  const playTrackAt = async (idx) => {
    if (!tracksRef.current.length) return;
    isPlayingOkRef.current = false;
    try {
      stopPolling();
      seekTargetRef.current = null;
      await soundRef.current?.unloadAsync();

      const track = tracksRef.current[idx];
      // Ưu tiên dùng file đã tải nếu có
      const localPath = await getCached(track.key).catch(()=>null);
      const uri = localPath || track.url;

      const { sound } = await Audio.Sound.createAsync(
        { uri },
        { shouldPlay: true }
      );
      soundRef.current = sound;
      setIsPlaying(true); isPlayingRef.current = true;
      isPlayingOkRef.current = true; // phát được
      setPosition(0);
      startPolling(sound);
    } catch {
      isPlayingOkRef.current = false; // phát thất bại
    }
  };

  useEffect(() => {
    if (tracks.length > 0 && visible) playTrackAt(index);
    return () => stopPolling();
  }, [index, tracks.length]);

  const togglePlay = async () => {
    if (!soundRef.current) return;
    if (isPlaying) {
      await soundRef.current.pauseAsync();
      setIsPlaying(false); isPlayingRef.current = false;
    } else {
      await soundRef.current.playAsync();
      setIsPlaying(true); isPlayingRef.current = true;
      if (!intervalRef.current) startPolling(soundRef.current);
    }
  };

  const doNext = () => {
    const len = tracksRef.current.length;
    const next = isShuffle ? Math.floor(Math.random()*len) : (index+1)%len;
    setIndex(next); indexRef.current = next;
  };
  const doPrev = async () => {
    if (position > 3000) {
      seekTargetRef.current = 0;
      setPosition(0);
      await soundRef.current?.setPositionAsync(0);
      seekTargetRef.current = null;
    } else {
      const prev = (index-1+tracksRef.current.length)%tracksRef.current.length;
      setIndex(prev); indexRef.current = prev;
    }
  };

  // ===== SEEK — đơn giản và chính xác =====
  // Download/xóa bài nhạc hiện tại
  const handleMusicDownload = async () => {
    const track = tracksRef.current[index];
    if (!track) return;
    const state = cachedTracks[track.key] || 'idle';
    if (state === 'downloading') return;
    if (state === 'cached') {
      await deleteFile(track.key);
      setCachedTracks(prev => { const n={...prev}; delete n[track.key]; return n; });
      return;
    }
    setCachedTracks(prev => ({...prev, [track.key]: 'downloading'}));
    try {
      await downloadFile(track.key, track.url, ()=>{});
      setCachedTracks(prev => ({...prev, [track.key]: 'cached'}));
    } catch {
      setCachedTracks(prev => { const n={...prev}; delete n[track.key]; return n; });
    }
  };

  const doSeek = async (locationX) => {
    const w   = barWRef.current;
    const dur = durationRef.current; // REF → luôn mới nhất
    if (w <= 1 || dur <= 0) return;

    const ratio = Math.max(0, Math.min(1, locationX / w));
    const ms    = ratio * dur;

    // 1. Đặt target TRƯỚC khi seek — polling giữ nguyên vị trí này
    seekTargetRef.current = ms;
    setPosition(ms);

    // 2. Seek audio
    if (soundRef.current) {
      await soundRef.current.setPositionAsync(ms);
    }

    // 3. Clear target sau 1.5s — đủ thời gian audio seek xong
    //    Không dùng proximity check (dễ bị clear sớm)
    clearTimeout(seekTimerRef.current);
    seekTimerRef.current = setTimeout(() => {
      seekTargetRef.current = null;
    }, 1500);
  };

  const seekResponder = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder:  () => true,
    onResponderGrant: (e) => {
      setIsDragging(true);
      const r = Math.max(0, Math.min(1, e.nativeEvent.locationX / barWRef.current));
      setDragMs(r * durationRef.current);
    },
    onResponderMove: (e) => {
      const r = Math.max(0, Math.min(1, e.nativeEvent.locationX / barWRef.current));
      setDragMs(r * durationRef.current);
    },
    onResponderRelease: async (e) => {
      setIsDragging(false);
      await doSeek(e.nativeEvent.locationX);
    },
  };

  const toggleList = () => {
    Animated.timing(listAnim, { toValue:listOpen?0:1, duration:280, useNativeDriver:false }).start();
    setListOpen(!listOpen);
  };
  const listHeight = listAnim.interpolate({ inputRange:[0,1], outputRange:[0,330] });

  const fmt = (ms) => {
    const s = Math.floor((ms||0)/1000);
    return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
  };

  const displayMs  = isDragging ? dragMs : position;
  const displayPct = durationRef.current > 0 ? displayMs / durationRef.current : 0;

  // Spinner cho nút tải nhạc
  const MusicDownloadSpinner = () => {
    const spin = React.useRef(new Animated.Value(0)).current;
    React.useEffect(() => {
      Animated.loop(
        Animated.timing(spin, { toValue:1, duration:800, useNativeDriver:true })
      ).start();
    }, []);
    const rotate = spin.interpolate({ inputRange:[0,1], outputRange:['0deg','360deg'] });
    return (
      <Animated.View style={{transform:[{rotate}]}}>
        <Ionicons name="arrow-down-circle-outline" size={22} color="white" />
      </Animated.View>
    );
  };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.overlay}>
        <TouchableOpacity style={s.closeBtn} onPress={onClose}>
          <Ionicons name="close" size={26} color="rgba(255,255,255,0.5)" />
        </TouchableOpacity>

        <Text style={s.introText}>
          Nếu bạn đã có một ngày vất vả mệt nhọc,{'\n'}
          hãy ngồi xuống và nghe những giai điệu nhẹ nhàng này nhé!
        </Text>

        <Animated.View style={[s.disc,{transform:[{rotate:spin}]}]}>
          <Ionicons name="musical-notes" size={52} color="rgba(255,255,255,0.15)" />
        </Animated.View>

        {loading ? <ActivityIndicator color="white" size="large" /> : (<>
          <Text style={s.trackTitle} numberOfLines={2}>{tracks[index]?.title||''}</Text>
          <Text style={s.trackSub}>{index+1} / {tracks.length}</Text>

          <View style={s.progressWrap}>
            <View
              style={s.progressTouch}
              onLayout={e => { barWRef.current = e.nativeEvent.layout.width; }}
              {...seekResponder}
            >
              <View style={s.trackBg} />
              <View style={[s.trackFill,{width:Math.max(0,displayPct*barWRef.current)}]} />
              <View style={[s.thumb,{left:Math.max(0,displayPct*barWRef.current-7)}]} />
            </View>
            <View style={s.timeRow}>
              <Text style={s.timeText}>{fmt(displayMs)}</Text>
              <Text style={s.timeText}>{fmt(duration)}</Text>
            </View>
          </View>

          <View style={s.controls}>
            <TouchableOpacity onPress={()=>{
              const n=(repeatMode+1)%3; setRepeatMode(n); repeatRef.current=n;
              if(isShuffle&&n!==0){setIsShuffle(false);shuffleRef.current=false;}
            }}>
              <View>
                <Ionicons name="repeat" size={24} color={repeatMode>0?'#ffd700':'rgba(255,255,255,0.4)'} />
                {repeatMode===2&&<Text style={s.repeatOne}>1</Text>}
              </View>
            </TouchableOpacity>
            <TouchableOpacity onPress={doPrev}>
              <Ionicons name="play-skip-back" size={28} color="rgba(255,255,255,0.8)" />
            </TouchableOpacity>
            <TouchableOpacity onPress={togglePlay}>
              <Ionicons name={isPlaying?'pause-circle':'play-circle'} size={64} color="white" />
            </TouchableOpacity>
            <TouchableOpacity onPress={doNext}>
              <Ionicons name="play-skip-forward" size={28} color="rgba(255,255,255,0.8)" />
            </TouchableOpacity>
            <TouchableOpacity onPress={()=>{
              const n=!isShuffle; setIsShuffle(n); shuffleRef.current=n;
              if(n&&repeatMode!==0){setRepeatMode(0);repeatRef.current=0;}
            }}>
              <Ionicons name="shuffle" size={24} color={isShuffle?'#ffd700':'rgba(255,255,255,0.4)'} />
            </TouchableOpacity>
          </View>

          {/* Hàng nút: Danh sách + Tải nhạc */}
          <View style={{flexDirection:'row', gap:12, marginTop:20}}>
            <TouchableOpacity style={s.listBtn} onPress={toggleList}>
              <Ionicons name="list" size={16} color="white" style={{marginRight:6}} />
              <Text style={s.listBtnText}>Danh sách bài nhạc</Text>
            </TouchableOpacity>

            {/* Nút tải bài hiện tại */}
            <TouchableOpacity
              style={[s.listBtn, {paddingHorizontal:14}]}
              onPress={handleMusicDownload}
            >
              {(cachedTracks[tracksRef.current[index]?.key] === 'downloading')
                ? <MusicDownloadSpinner />
                : <Ionicons
                    name="arrow-down-circle"
                    size={22}
                    color={cachedTracks[tracksRef.current[index]?.key]==='cached' ? '#4caf50' : 'white'}
                  />
              }
            </TouchableOpacity>
          </View>

          <Animated.View style={[s.trackPanel,{height:listHeight}]}>
            <View style={s.trackHeader}>
              <Text style={s.trackHeaderTitle}>Danh sách bài nhạc</Text>
              <TouchableOpacity onPress={toggleList}>
                <Ionicons name="chevron-down" size={20} color="rgba(255,255,255,0.5)" />
              </TouchableOpacity>
            </View>
            <FlatList data={tracks} keyExtractor={(item,i)=>item.key+i}
              renderItem={({item,index:i})=>(
                <TouchableOpacity style={s.trackItem} onPress={()=>{setIndex(i);indexRef.current=i;}}>
                  <Text style={[s.trackNum,i===index&&{color:'#ffd700'}]}>{i===index?'▶':i+1}</Text>
                  <Text style={[
                    s.trackName,
                    i===index && {color:'#ffd700'},
                    cachedTracks[item.key]==='cached' && i!==index && {color:'#4caf50'},
                  ]} numberOfLines={1}>{item.title}</Text>
                </TouchableOpacity>
              )}
            />
          </Animated.View>
        </>)}
        {/* Toast thông báo mạng */}
        {toast.visible && (
          <Animated.View style={{
            position:'absolute', top:60, alignSelf:'center',
            backgroundColor:'rgba(0,0,0,0.82)',
            paddingHorizontal:20, paddingVertical:10,
            borderRadius:24, zIndex:999, maxWidth:'85%',
            opacity: toastAnim,
            transform: [{ translateY: toastAnim.interpolate({
              inputRange:[0,1], outputRange:[-20,0]
            })}]
          }}>
            <Text style={{color:'white',fontSize:14,fontWeight:'500',textAlign:'center'}}>
              {toast.msg}
            </Text>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay:{flex:1,backgroundColor:'rgba(0,0,0,0.96)',alignItems:'center',justifyContent:'center'},
  closeBtn:{position:'absolute',top:20,right:20,padding:8},
  introText:{color:'rgba(255,255,255,0.45)',fontSize:13,fontStyle:'italic',textAlign:'center',lineHeight:20,paddingHorizontal:28,marginBottom:4},
  disc:{width:160,height:160,borderRadius:80,backgroundColor:'#111',borderWidth:3,borderColor:'rgba(255,255,255,0.1)',justifyContent:'center',alignItems:'center',marginVertical:28},
  trackTitle:{color:'white',fontSize:16,fontWeight:'500',textAlign:'center',paddingHorizontal:40,lineHeight:24,minHeight:48},
  trackSub:{color:'rgba(255,255,255,0.4)',fontSize:13,marginTop:6},
  progressWrap:{width:'80%',maxWidth:300,marginTop:20,marginBottom:8},
  progressTouch:{height:36,justifyContent:'center',position:'relative'},
  trackBg:{position:'absolute',left:0,right:0,height:3,backgroundColor:'rgba(255,255,255,0.15)',borderRadius:2,top:16},
  trackFill:{position:'absolute',left:0,height:3,backgroundColor:'white',borderRadius:2,top:16},
  thumb:{position:'absolute',top:11,width:14,height:14,borderRadius:7,backgroundColor:'white',elevation:4,shadowColor:'#000',shadowOpacity:0.4,shadowRadius:3},
  timeRow:{flexDirection:'row',justifyContent:'space-between',marginTop:4},
  timeText:{color:'rgba(255,255,255,0.4)',fontSize:12},
  controls:{flexDirection:'row',alignItems:'center',gap:24,marginTop:16},
  repeatOne:{position:'absolute',fontSize:9,fontWeight:'700',color:'#ffd700',top:-4,right:-4},
  listBtn:{marginTop:20,flexDirection:'row',alignItems:'center',backgroundColor:'rgba(255,255,255,0.12)',borderWidth:1,borderColor:'rgba(255,255,255,0.2)',paddingHorizontal:20,paddingVertical:8,borderRadius:20},
  listBtnText:{color:'white',fontSize:13},
  trackPanel:{position:'absolute',bottom:0,left:0,right:0,backgroundColor:'rgba(10,10,10,0.98)',borderRadius:16,overflow:'hidden'},
  trackHeader:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',padding:14,paddingHorizontal:20,borderBottomWidth:1,borderBottomColor:'rgba(255,255,255,0.08)'},
  trackHeaderTitle:{color:'white',fontSize:14,fontWeight:'600'},
  trackItem:{flexDirection:'row',alignItems:'center',gap:12,padding:11,paddingHorizontal:20,borderBottomWidth:1,borderBottomColor:'rgba(255,255,255,0.04)'},
  trackNum:{color:'rgba(255,255,255,0.3)',fontSize:12,width:20,textAlign:'right'},
  trackName:{color:'rgba(255,255,255,0.7)',fontSize:14,flex:1},
});
