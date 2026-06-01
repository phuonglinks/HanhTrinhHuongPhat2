import { registerRootComponent } from 'expo';
import TrackPlayer from 'react-native-track-player';
import App from './App';

// Phải gọi trước khi app render
TrackPlayer.registerPlaybackService(() => require('./src/services/trackPlayerService'));

registerRootComponent(App);
