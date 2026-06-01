import React, { createContext, useContext, useState, useRef } from 'react';

const AppContext = createContext();

export function AppProvider({ children }) {
  const [musicPlayerOpen, setMusicPlayerOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(false); // global mute state
  const videoPauseRef = useRef(null); // callback để pause video từ MusicScreen

  return (
    <AppContext.Provider value={{
      musicPlayerOpen, setMusicPlayerOpen,
      isMuted, setIsMuted,
      videoPauseRef,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export const useAppContext = () => useContext(AppContext);
