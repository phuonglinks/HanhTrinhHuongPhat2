import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, FlatList, Dimensions, Text, StyleSheet,
  TouchableOpacity, TouchableWithoutFeedback,
  Animated, Image, StatusBar, Platform, Linking, AppState,
} from 'react-native';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Audio } from 'expo-av';
import VideoItem from './src/components/VideoItem';
import MusicPlayer from './src/components/MusicPlayer';
import { fetchHomeVideos, fetchPlaylistVideos } from './src/api/videoApi';
import { recordWatch, sortVideosByHistory, isOnline, getOfflineVideos } from './src/services/watchHistory';
import { SmartQueue } from './src/services/smartQueue';
import { getCachedPath } from './src/services/videoCache';

const { height } = Dimensions.get('window');
const STATUS_BAR_H = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 44;

function LoadingScreen({ text = 'Đang tải, xin đợi chút! 🙏' }) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(Animated.timing(spin, { toValue:1, duration:900, useNativeDriver:true })).start();
  }, []);
  const rotate = spin.interpolate({ inputRange:[0,1], outputRange:['0deg','360deg'] });
  return (
    <View style={ls.wrap}>
      <Animated.View style={{ transform:[{rotate}] }}>
        <Ionicons name="refresh" size={48} color="rgba(255,255,255,0.8)" />
      </Animated.View>
      <Text style={ls.text}>{text}</Text>
    </View>
  );
}
const ls = StyleSheet.create({
  wrap: { flex:1, backgroundColor:'#000', justifyContent:'center', alignItems:'center', gap:20 },
  text: { color:'rgba(255,255,255,0.7)', fontSize:16, fontWeight:'500' },
});

export default function App() {
  const allVideosRef  = useRef([]);
  const queueIndexRef = useRef(0);
  const smartQueueRef = useRef(null); // SmartQueue instance
  const [displayVideos, setDisplayVideos] = useState([]);
  const [activeIndex,   setActiveIndex]   = useState(0);
  const [loading,       setLoading]       = useState(true);
  const [menuOpen,      setMenuOpen]      = useState(false);
  const [musicOpen,     setMusicOpen]     = useState(false);

  // Khi mở/đóng music player: điều chỉnh audio mode cho video
  useEffect(() => {
    if (musicOpen) {
      // Nhạc đang phát → video không cần audio focus
      Audio.setAudioModeAsync({
        staysActiveInBackground: true,
        playsInSilentModeIOS: true,
        shouldDuckAndroid: false,
        interruptionModeAndroid: 2, // DUCK_OTHERS — nhường cho TrackPlayer
      });
    } else {
      // Nhạc tắt → video lấy lại audio mode bình thường
      Audio.setAudioModeAsync({
        staysActiveInBackground: true,
        playsInSilentModeIOS: true,
        shouldDuckAndroid: false,
        interruptionModeAndroid: 1, // DO_NOT_MIX
      });
    }
  }, [musicOpen]);
  const currentPlaylistRef  = useRef('home'); // lưu playlist đang xem
  const [showOnlinePopup,   setShowOnlinePopup]   = useState(false);
  const [offlineEmpty,      setOfflineEmpty]      = useState(false); // offline nhưng chưa tải video nào
  const pendingOnlineDataRef = useRef(null); // lưu data server khi popup đang hiện
  // ===== Phát tiếng video khi ra background =====
  const [isBackground, setIsBackground]  = useState(false);
  const appStateRef = useRef(AppState.currentState);

  const [toast, setToast] = useState({ msg: '', visible: false });
  const toastAnim   = useRef(new Animated.Value(0)).current;
  const menuAnim    = useRef(new Animated.Value(0)).current;
  const chevronAnim = useRef(new Animated.Value(0)).current;
  const viewabilityConfig  = useRef({ itemVisiblePercentThreshold: 60 });
  const activeIndexRef     = useRef(0); // track video đang xem

  // ===== Nghe AppState — khi ra home giữ tiếng =====
  useEffect(() => {
    // Cho phép audio chạy ngầm, không duck audio khác
    Audio.setAudioModeAsync({
      staysActiveInBackground: true,
      playsInSilentModeIOS: true,
      shouldDuckAndroid: false,
      interruptionModeAndroid: 1, // DO_NOT_MIX
    });

    const sub = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if (nextState === 'background' || nextState === 'inactive') {
        setIsBackground(true);
        // Lưu category video đang xem để dùng cho phiên sau
        const sq = smartQueueRef.current;
        if (sq) sq.saveSession(activeIndexRef.current);
      } else if (nextState === 'active') {
        setIsBackground(false);
      }
    });
    return () => sub.remove();
  }, []);

  const appendVideos = useCallback((currentIndex = 0) => {
    const sq = smartQueueRef.current;
    if (!sq) return;
    const toAdd = sq.getNextVideos(currentIndex);
    if (toAdd.length > 0) {
      setDisplayVideos(prev => {
        // Tránh add trùng
        const existingKeys = new Set(prev.map(v => v.key));
        const fresh = toAdd.filter(v => !existingKeys.has(v.key));
        return fresh.length ? [...prev, ...fresh] : prev;
      });
    }
  }, []);

  // ===== Load video theo lịch sử xem =====
  const loadHome = async (silent = false) => {
    currentPlaylistRef.current = 'home';
    setOfflineEmpty(false);
    setLoading(true); setDisplayVideos([]); queueIndexRef.current = 0;
    const online = await isOnline();
    let sorted;
    if (!online) {
      sorted = await getOfflineVideos('home');
      if (!silent) {
        if (sorted.length === 0) showToast('📵 Bạn chưa tải video nào ở trang chủ!', 4000);
        else showToast('📵 Bạn đang offline — phát video đã tải (Trang Chủ)', 3500);
      }
      setOfflineEmpty(sorted.length === 0);
    } else {
      const data = await fetchHomeVideos().catch(() => []);
      sorted = await sortVideosByHistory(data);
    }
    allVideosRef.current = sorted;
    queueIndexRef.current = 0;
    // Khởi tạo SmartQueue với toàn bộ danh sách đã sort
    const sq = new SmartQueue(sorted, 'home');
    smartQueueRef.current = sq;
    const first2 = await sq.init();
    setDisplayVideos(first2);
    setActiveIndex(0);
    activeIndexRef.current = 0;
    sq.onVideoVisible(0);
    setLoading(false);
  };

  const loadPlaylist = async (id, silent = false) => {
    currentPlaylistRef.current = id;
    setLoading(true); setDisplayVideos([]); queueIndexRef.current = 0;
    const online = await isOnline();
    let sorted;
    if (!online) {
      sorted = await getOfflineVideos(id);
      if (!silent) {
        if (sorted.length === 0) showToast('📵 Chưa tải video nào trong mục này!', 4000);
        else showToast('📵 Offline — phát video đã tải', 3500);
      }
      setOfflineEmpty(sorted.length === 0);
    } else {
      const data = await fetchPlaylistVideos(id).catch(() => []);
      sorted = await sortVideosByHistory(data);
    }
    allVideosRef.current = sorted;
    queueIndexRef.current = 0;
    // Khởi tạo SmartQueue với toàn bộ danh sách đã sort
    const sq = new SmartQueue(sorted, id);
    smartQueueRef.current = sq;
    const first2 = await sq.init();
    setDisplayVideos(first2);
    setActiveIndex(0);
    activeIndexRef.current = 0;
    sq.onVideoVisible(0);
    setLoading(false);
  };

  // ===== TOAST thông báo =====
  const showToast = (msg, duration = 3000) => {
    setToast({ msg, visible: true });
    toastAnim.setValue(0);
    Animated.sequence([
      Animated.timing(toastAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
      Animated.delay(duration),
      Animated.timing(toastAnim, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start(() => setToast(t => ({ ...t, visible: false })));
  };

  useEffect(() => { loadHome(); }, []);

  // Theo dõi online/offline liên tục
  useEffect(() => {
    let wasOnline = true;
    const check = setInterval(async () => {
      const online = await isOnline();

      // Vừa mất mạng
      if (!online && wasOnline) {
        const pl2 = currentPlaylistRef.current;
        const offlineVids = await getOfflineVideos(pl2 === 'home' ? 'home' : pl2);
        if (offlineVids.length === 0) {
          showToast('📵 Mất kết nối! Chưa tải video nào trong mục này.', 4000);
        } else {
          showToast('📵 Mất kết nối! Chuyển sang video đã tải.', 3500);

          // Cập nhật displayVideos: thay URL server bằng local file nếu có
          const refreshKey = Date.now();
          setDisplayVideos(prev => prev.map(v => {
            const offlineMatch = offlineVids.find(o => o.key === v.key);
            if (offlineMatch) {
              // Video này đã tải → dùng local path
              return { ...v, url: offlineMatch.url, _refreshKey: refreshKey };
            }
            // Chưa tải → giữ nguyên (sẽ hiện lỗi mất mạng)
            return v;
          }));

          // Cập nhật kho: chỉ còn video offline cho lần scroll tiếp
          allVideosRef.current = offlineVids;
          queueIndexRef.current = offlineVids.length;
        }
      }

      // Vừa có mạng trở lại → hiện popup hỏi người dùng
      if (online && !wasOnline) {
        // Fetch data mới ngầm
        const pl = currentPlaylistRef.current;
        let sorted = [];
        try {
          const data = pl === 'home'
            ? await fetchHomeVideos()
            : await fetchPlaylistVideos(pl);
          sorted = await sortVideosByHistory(data);
        } catch {}
        pendingOnlineDataRef.current = sorted;
        setShowOnlinePopup(true); // hiện popup
      }

      wasOnline = online;
    }, 4000); // kiểm tra mỗi 4 giây
    return () => clearInterval(check);
  }, []);


  // Xem tiếp video offline (khi hết → tự chuyển online)
  const handleKeepOffline = async () => {
    setShowOnlinePopup(false);
    const onlineData = pendingOnlineDataRef.current || [];
    const pl = currentPlaylistRef.current;
    const allOffline = await getOfflineVideos(pl === 'home' ? 'home' : pl);
    const offlineVids = allOffline;
    // Sau offline queue thì nối tiếp online queue
    allVideosRef.current = [...offlineVids, ...onlineData.filter(v =>
      !offlineVids.find(o => o.key === v.key)
    )];
    // Không reset displayVideos
  };

  // Chuyển sang video mới online
  const handleGoOnline = async () => {
    setShowOnlinePopup(false);
    const sorted = pendingOnlineDataRef.current || [];
    if (!sorted.length) return;
    allVideosRef.current = sorted;
    queueIndexRef.current = 0;
    const pl = currentPlaylistRef.current;
    const sq = new SmartQueue(sorted, pl);
    smartQueueRef.current = sq;
    const first2 = await sq.init();
    setDisplayVideos(first2);
    setActiveIndex(0);
    activeIndexRef.current = 0;
    sq.onVideoVisible(0);
  };

  const onViewableItemsChanged = useCallback(({ viewableItems }) => {
    if (!viewableItems.length) return;
    const idx = viewableItems[0].index;
    const prevIdx = activeIndexRef.current;

    const sq = smartQueueRef.current;
    if (sq && prevIdx !== idx) {
      // 1. Báo video cũ kết thúc → SmartQueue tính thời gian và set reservation
      sq.onVideoHidden(prevIdx);
      // 2. Báo video mới bắt đầu
      sq.onVideoVisible(idx);
    }

    setActiveIndex(idx);
    activeIndexRef.current = idx;

    // Lưu lịch sử xem
    if (displayVideos[idx]) recordWatch(displayVideos[idx].key);

    // Luôn đảm bảo có đủ video phía trước (SmartQueue quyết định category)
    setDisplayVideos(prev => {
      if (idx >= prev.length - 2) appendVideos(idx);
      return prev;
    });
  }, [displayVideos, appendVideos]);

  const toggleMenu = () => {
    const to = menuOpen ? 0 : 1;
    Animated.timing(menuAnim,    { toValue:to, duration:300, useNativeDriver:false }).start();
    Animated.timing(chevronAnim, { toValue:to, duration:300, useNativeDriver:true  }).start();
    setMenuOpen(!menuOpen);
  };
  const closeMenu = () => {
    if (!menuOpen) return;
    Animated.timing(menuAnim,    { toValue:0, duration:300, useNativeDriver:false }).start();
    Animated.timing(chevronAnim, { toValue:0, duration:300, useNativeDriver:true  }).start();
    setMenuOpen(false);
  };

  const menuHeight = menuAnim.interpolate({ inputRange:[0,1], outputRange:[0,420] });
  const chevronRot = chevronAnim.interpolate({ inputRange:[0,1], outputRange:['0deg','180deg'] });

  const handleMenuSelect = (id) => {
    closeMenu();
    if (id==='music')      { setTimeout(()=>setMusicOpen(true),350); return; }
    if (id==='home')       { loadHome(); return; }
    if (id==='gioi-thieu') { Linking.openURL('https://hanhtrinhhuongphat.com/gioi-thieu.html'); return; }
    if (id==='chinh-sach') { Linking.openURL('https://hanhtrinhhuongphat.com/chinh-sach.html'); return; }
    loadPlaylist(id);
  };

  const MENU_ITEMS = [
    { id:'home',              icon:'home-outline',         label:'Trang Chủ'            },
    { id:'cauchuyencuocsong', icon:'play-circle-outline',  label:'Câu Chuyện Cuộc Sống' },
    { id:'music',             icon:'musical-note-outline', label:'Nhạc Không Lời'       },
  ];

  return (
    <View style={styles.root}>
      <ExpoStatusBar style="light" translucent backgroundColor="transparent" />
      <View style={[styles.header, { paddingTop: STATUS_BAR_H }]}>
        <Image
          source={{ uri:'https://pub-133494b4fd5f4858ba0f2bb83a87ccc2.r2.dev/logo.jpg' }}
          style={styles.logo} resizeMode="contain"
        />
      </View>

      {loading ? <LoadingScreen /> : (
        <FlatList
          data={displayVideos}
          keyExtractor={(item,idx) => item.key + idx + (item._refreshKey||'')}
          renderItem={({ item, index }) => (
            <VideoItem
              item={item}
              isActive={index === activeIndex}
              musicOpen={musicOpen}
              // Khi ra background: video vẫn phát nhưng chỉ tiếng (isMuted=false)
              isBackground={isBackground}
            />
          )}
          pagingEnabled
          snapToInterval={height}
          snapToAlignment="start"
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig.current}
          getItemLayout={(_,i) => ({ length:height, offset:height*i, index:i })}
          windowSize={3}
          maxToRenderPerBatch={1}
          initialNumToRender={2}
          removeClippedSubviews
        />
      )}

      {menuOpen && (
        <TouchableWithoutFeedback onPress={closeMenu}>
          <View style={StyleSheet.absoluteFillObject} />
        </TouchableWithoutFeedback>
      )}

      <View style={styles.bottomWrapper}>
        <Animated.View style={[styles.playlistMenu, { maxHeight:menuHeight, opacity:menuAnim }]}>
          <Text style={styles.menuLabel}>Danh Sách Phát</Text>
          {MENU_ITEMS.map((pl,i) => (
            <TouchableOpacity key={pl.id}
              style={[styles.menuItem, styles.menuItemBorder]}
              onPress={() => handleMenuSelect(pl.id)}
            >
              <Ionicons name={pl.icon} size={18} color="rgba(255,255,255,0.4)" style={{marginRight:14}} />
              <Text style={styles.menuItemText}>{pl.label}</Text>
            </TouchableOpacity>
          ))}
          <View style={styles.menuFooter}>
            <Text style={styles.footerText}>✨ Nội dung sử dụng AI hỗ trợ</Text>
            <Text style={styles.footerSub}>Trang thông tin cá nhân, mục tiêu lan tỏa những điều tốt đẹp trong cuộc sống.</Text>
            <Text style={styles.footerEmail} onPress={() => Linking.openURL('mailto:phuonglinkssc@gmail.com')}>
              📧 phuonglinkssc@gmail.com
            </Text>
            <View style={styles.footerLinks}>
              <TouchableOpacity onPress={() => handleMenuSelect('gioi-thieu')}>
                <Text style={styles.footerLink}>Giới thiệu</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => handleMenuSelect('chinh-sach')}>
                <Text style={styles.footerLink}>Chính sách bảo mật</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Animated.View>

        <TouchableOpacity style={styles.bottomBar} onPress={toggleMenu} activeOpacity={0.9}>
          <Ionicons name="list" size={18} color="rgba(255,255,255,0.7)" style={{marginRight:8}} />
          <Text style={styles.bottomBarLabel}>Danh Sách Phát</Text>
          <Animated.View style={{ transform:[{rotate:chevronRot}] }}>
            <Ionicons name="chevron-up" size={14} color="rgba(255,255,255,0.5)" />
          </Animated.View>
        </TouchableOpacity>
      </View>

      <MusicPlayer visible={musicOpen} onClose={() => setMusicOpen(false)} />

      {/* ===== MÀN HÌNH OFFLINE CHƯA TẢI VIDEO ===== */}
      {offlineEmpty && !loading && (
        <View style={styles.offlineEmptyScreen}>
          <Ionicons name="cloud-offline-outline" size={64} color="rgba(255,255,255,0.3)" />
          <Text style={styles.offlineEmptyTitle}>Chưa có video offline</Text>
          <Text style={styles.offlineEmptyMsg}>
            {"Bạn chưa tải video nào trong mục này.\nKhi có mạng, hãy bấm nút Lưu trên video để xem offline."}
          </Text>
        </View>
      )}

      {/* ===== POPUP ONLINE/OFFLINE ===== */}
      {showOnlinePopup && (
        <View style={styles.popupOverlay}>
          <View style={styles.popup}>
            <Text style={styles.popupTitle}>✅ Bạn đã online!</Text>
            <Text style={styles.popupMsg}>
              Bạn muốn phát tiếp video đã tải hay xem video mới?
            </Text>
            <View style={styles.popupBtns}>
              <TouchableOpacity style={styles.popupBtnSecondary} onPress={handleKeepOffline}>
                <Text style={styles.popupBtnSecondaryTxt}>Xem tiếp offline</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.popupBtnPrimary} onPress={handleGoOnline}>
                <Text style={styles.popupBtnPrimaryTxt}>Xem video mới</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* ===== TOAST THÔNG BÁO ===== */}
      {toast.visible && (
        <Animated.View style={[styles.toast, {
          opacity: toastAnim,
          transform: [{ translateY: toastAnim.interpolate({
            inputRange: [0, 1], outputRange: [-20, 0]
          })}]
        }]}>
          <Text style={styles.toastText}>{toast.msg}</Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex:1, backgroundColor:'#000' },
  header: {
    position:'absolute', top:0, left:0, right:0, zIndex:50,
    backgroundColor:'rgba(0,0,0,0.92)',
    paddingBottom:8, paddingLeft:8,
    borderBottomWidth:1, borderBottomColor:'rgba(255,255,255,0.1)',
  },
  logo: { width:120, height:36 },
  bottomWrapper: { position:'absolute', bottom:0, left:0, right:0, zIndex:50 },
  playlistMenu: {
    overflow:'hidden', backgroundColor:'rgba(10,10,10,0.97)',
    borderTopWidth:1, borderTopColor:'rgba(255,255,255,0.12)', borderRadius:16,
  },
  menuLabel: { textAlign:'center', color:'rgba(255,255,255,0.4)', fontSize:12, letterSpacing:1.2, textTransform:'uppercase', paddingVertical:12 },
  menuItem: { flexDirection:'row', alignItems:'center', paddingVertical:14, paddingHorizontal:24 },
  menuItemBorder: { borderBottomWidth:1, borderBottomColor:'rgba(255,255,255,0.06)' },
  menuItemText: { color:'rgba(255,255,255,0.88)', fontSize:15, fontWeight:'500' },
  menuFooter: { padding:16, paddingHorizontal:20, borderTopWidth:1, borderTopColor:'rgba(255,255,255,0.07)', alignItems:'center', gap:4 },
  footerText:  { color:'rgba(255,255,255,0.38)', fontSize:11 },
  footerSub:   { color:'rgba(255,255,255,0.25)', fontSize:10, textAlign:'center' },
  footerEmail: { color:'rgba(255,255,255,0.3)', fontSize:10.5, marginTop:2 },
  footerLinks: { flexDirection:'row', gap:24, marginTop:8 },
  footerLink:  { color:'rgba(255,255,255,0.3)', fontSize:11, textDecorationLine:'underline' },
  bottomBar: {
    height:54, backgroundColor:'rgba(0,0,0,0.95)',
    borderTopWidth:1, borderTopColor:'rgba(255,255,255,0.1)',
    flexDirection:'row', alignItems:'center', paddingHorizontal:16,
  },
  bottomBarLabel: { fontSize:15, fontWeight:'600', color:'white', letterSpacing:0.4, flex:1 },

  toast: {
    position: 'absolute',
    top: 70,          // dưới header
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.82)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 24,
    zIndex: 999,
    maxWidth: '85%',
  },
  toastText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
  },

  popupOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
  },
  popup: {
    backgroundColor: '#1a1a1a',
    borderRadius: 16,
    padding: 24,
    marginHorizontal: 32,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    gap: 12,
  },
  popupTitle: {
    color: 'white', fontSize: 17, fontWeight: '700', textAlign: 'center',
  },
  popupMsg: {
    color: 'rgba(255,255,255,0.7)', fontSize: 14, textAlign: 'center', lineHeight: 20,
  },
  popupBtns: {
    flexDirection: 'row', gap: 10, marginTop: 8,
  },
  popupBtnSecondary: {
    flex: 1, paddingVertical: 11, borderRadius: 22,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
  },
  popupBtnSecondaryTxt: { color: 'rgba(255,255,255,0.75)', fontSize: 14, fontWeight: '500' },
  popupBtnPrimary: {
    flex: 1, paddingVertical: 11, borderRadius: 22,
    backgroundColor: '#4caf50', alignItems: 'center',
  },
  popupBtnPrimaryTxt: { color: 'white', fontSize: 14, fontWeight: '600' },

  offlineEmptyScreen: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: '#000',
    justifyContent: 'center', alignItems: 'center',
    gap: 16, paddingHorizontal: 40, zIndex: 10,
  },
  offlineEmptyTitle: { color: 'rgba(255,255,255,0.7)', fontSize: 18, fontWeight: '600' },
  offlineEmptyMsg:   { color: 'rgba(255,255,255,0.4)', fontSize: 14, textAlign: 'center', lineHeight: 22 },
});
