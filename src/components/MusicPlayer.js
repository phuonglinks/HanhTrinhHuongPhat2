import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, TouchableOpacity, Modal, FlatList,
  StyleSheet, Animated, Easing, ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Network from 'expo-network';
import TrackPlayer, {
  usePlaybackState,
  useProgress,
  useActiveTrack,
  State,
  RepeatMode,
} from 'react-native-track-player';
import { fetchMusicTracks } from '../api/videoApi';
import { getCachedPath as getCached, downloadVideo as downloadFile, deleteVideo as deleteFile, getCachedList as getCachedMeta } from '../services/videoCache';

export default function MusicPlayer({ visible, onClose }) {
  const [tracks,       setTracks]       = useState([]);
  const [index,        setIndex]        = useState(0);
  const [isShuffle,    setIsShuffle]    = useState(false);
  const [repeatMode,   setRepeatMode]   = useState(0); // 0=off 1=all 2=one
  const [loading,      setLoading]      = useState(true);
  const [listOpen,     setListOpen]     = useState(false);
  const [cachedTracks, setCachedTracks] = useState({});
  const [isDragging,   setIsDragging]   = useState(false);
  const [dragPct,      setDragPct]      = useState(0);
  const [toast,        setToast]        = useState({ msg:'', visible:false });
  const [isSetup,      setIsSetup]      = useState(false);

  const toastAnim  = useRef(new Animated.Value(0)).current;
  const spinValue  = useRef(new Animated.Value(0)).current;
  const spinAnim   = useRef(null);
  const listAnim   = useRef(new Animated.Value(0)).current;
  const barWRef    = useRef(280);
  const tracksRef  = useRef([]);
  const indexRef   = useRef(0);

  // TrackPlayer hooks
  const playbackState = usePlaybackState();
  const progress      = useProgress(300);
  const activeTrack   = useActiveTrack();

  const isPlaying = playbackState.state === State.Playing ||
                    playbackState.state === State.Buffering ||
                    playbackState.state === State.Loading;

  // ===== Setup TrackPlayer một lần =====
  useEffect(() => {
    const setup = async () => {
      try {
        await TrackPlayer.setupPlayer({ waitForBuffer: true });
        setIsSetup(true);
      } catch (e) {
        // Đã setup rồi thì bỏ qua
        if (e.message?.includes('already')) setIsSetup(true);
      }
    };
    setup();
  }, []);

  // ===== Spinner khi đang phát =====
  useEffect(() => {
    if (isPlaying) {
      spinAnim.current = Animated.loop(
        Animated.timing(spinValue, { toValue:1, duration:8000, easing:Easing.linear, useNativeDriver:true })
      );
      spinAnim.current.start();
    } else {
      spinAnim.current?.stop();
    }
  }, [isPlaying]);

  const spin = spinValue.interpolate({ inputRange:[0,1], outputRange:['0deg','360deg'] });

  // ===== Load nhạc khi mở player =====
  useEffect(() => {
    if (!visible || !isSetup) return;
    setLoading(true);
    setTracks([]); tracksRef.current = [];

    const doLoad = async () => {
      // Bước 1: Load offline ngay
      try {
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
          await applyTracks(musicTracks);
        }
      } catch {}

      // Bước 2: Fetch online
      try {
        const data = await fetchMusicTracks();
        if (data && data.length > 0) {
          await applyTracks(data);
        }
      } catch {}

      setLoading(false);
    };

    doLoad();
  }, [visible, isSetup]);

  // ===== Áp dụng danh sách nhạc vào TrackPlayer =====
  const applyTracks = async (data) => {
    setTracks(data);
    tracksRef.current = data;

    // Check cache cho từng bài
    const cacheMap = {};
    for (const t of data) {
      const p = await getCached(t.key).catch(() => null);
      if (p) cacheMap[t.key] = 'cached';
    }
    setCachedTracks(cacheMap);

    // Load vào TrackPlayer queue
    await TrackPlayer.reset();
    const tpTracks = await Promise.all(data.map(async (t) => {
      const localPath = await getCached(t.key).catch(() => null);
      return {
        id:      t.key,
        url:     localPath || t.url,
        title:   t.title,
        artist:  'Hành Trình Hướng Phật',
        artwork: 'https://pub-133494b4fd5f4858ba0f2bb83a87ccc2.r2.dev/logo.jpg',
      };
    }));
    await TrackPlayer.add(tpTracks);
    setIndex(0); indexRef.current = 0;
    setLoading(false);
  };

  // ===== Dừng nhạc khi đóng player =====
  useEffect(() => {
    if (!visible) {
      TrackPlayer.pause().catch(() => {});
    }
  }, [visible]);

  // ===== Theo dõi track đang phát để sync index =====
  useEffect(() => {
    if (!activeTrack) return;
    const idx = tracksRef.current.findIndex(t => t.key === activeTrack.id);
    if (idx >= 0 && idx !== indexRef.current) {
      setIndex(idx);
      indexRef.current = idx;
    }
  }, [activeTrack]);

  // ===== Repeat mode =====
  useEffect(() => {
    const modes = [RepeatMode.Off, RepeatMode.Queue, RepeatMode.Track];
    TrackPlayer.setRepeatMode(modes[repeatMode]).catch(() => {});
  }, [repeatMode]);

  // ===== Toast =====
  const showToast = (msg, duration = 3000) => {
    setToast({ msg, visible: true });
    toastAnim.setValue(0);
    Animated.sequence([
      Animated.timing(toastAnim, { toValue:1, duration:300, useNativeDriver:true }),
      Animated.delay(duration),
      Animated.timing(toastAnim, { toValue:0, duration:400, useNativeDriver:true }),
    ]).start(() => setToast(t => ({ ...t, visible:false })));
  };

  // ===== Theo dõi online/offline =====
  useEffect(() => {
    if (!visible) return;
    let wasOnline = true;
    const check = setInterval(async () => {
      try {
        const state = await Network.getNetworkStateAsync();
        const online = state.isConnected && state.isInternetReachable;
        if (!online && wasOnline) showToast('📵 Mất kết nối mạng!', 3500);
        if (online && !wasOnline)  showToast('✅ Đã kết nối lại!', 3000);
        wasOnline = online;
      } catch {}
    }, 4000);
    return () => clearInterval(check);
  }, [visible]);

  // ===== Controls =====
  const togglePlay = async () => {
    if (isPlaying) {
      await TrackPlayer.pause();
    } else {
      await TrackPlayer.play();
    }
  };

  const doNext = async () => {
    if (isShuffle) {
      const len = tracksRef.current.length;
      const next = Math.floor(Math.random() * len);
      await TrackPlayer.skip(next);
    } else {
      await TrackPlayer.skipToNext().catch(() => {});
    }
  };

  const doPrev = async () => {
    if (progress.position > 3) {
      await TrackPlayer.seekTo(0);
    } else {
      await TrackPlayer.skipToPrevious().catch(() => {});
    }
  };

  const doSeek = async (locationX) => {
    const w   = barWRef.current;
    const dur = progress.duration;
    if (w <= 1 || dur <= 0) return;
    const ratio = Math.max(0, Math.min(1, locationX / w));
    await TrackPlayer.seekTo(ratio * dur);
  };

  // ===== Download/xóa nhạc =====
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

  // ===== Seek responder =====
  const seekResponder = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder:  () => true,
    onResponderGrant: (e) => {
      setIsDragging(true);
      const r = Math.max(0, Math.min(1, e.nativeEvent.locationX / barWRef.current));
      setDragPct(r);
    },
    onResponderMove: (e) => {
      const r = Math.max(0, Math.min(1, e.nativeEvent.locationX / barWRef.current));
      setDragPct(r);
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

  const fmt = (sec) => {
    const s = Math.floor(sec || 0);
    return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
  };

  const displayPct = isDragging
    ? dragPct
    : (progress.duration > 0 ? progress.position / progress.duration : 0);

  const MusicDownloadSpinner = () => {
    const sp = React.useRef(new Animated.Value(0)).current;
    React.useEffect(() => {
      Animated.loop(Animated.timing(sp, { toValue:1, duration:800, useNativeDriver:true })).start();
    }, []);
    const r = sp.interpolate({ inputRange:[0,1], outputRange:['0deg','360deg'] });
    return (
      <Animated.View style={{transform:[{rotate:r}]}}>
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
              <Text style={s.timeText}>{fmt(progress.position)}</Text>
              <Text style={s.timeText}>{fmt(progress.duration)}</Text>
            </View>
          </View>

          <View style={s.controls}>
            <TouchableOpacity onPress={()=>{
              const n=(repeatMode+1)%3; setRepeatMode(n);
              if(isShuffle&&n!==0){setIsShuffle(false);}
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
              const n=!isShuffle; setIsShuffle(n);
              if(n&&repeatMode!==0){setRepeatMode(0);}
            }}>
              <Ionicons name="shuffle" size={24} color={isShuffle?'#ffd700':'rgba(255,255,255,0.4)'} />
            </TouchableOpacity>
          </View>

          <View style={{flexDirection:'row', gap:12, marginTop:20}}>
            <TouchableOpacity style={s.listBtn} onPress={toggleList}>
              <Ionicons name="list" size={16} color="white" style={{marginRight:6}} />
              <Text style={s.listBtnText}>Danh sách bài nhạc</Text>
            </TouchableOpacity>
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
                <TouchableOpacity style={s.trackItem} onPress={async ()=>{
                  setIndex(i); indexRef.current=i;
                  await TrackPlayer.skip(i);
                  await TrackPlayer.play();
                }}>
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
