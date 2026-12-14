'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import ClientErrorBoundary from './ClientErrorBoundary';
import { ToastProvider } from './ToastProvider';
import BrowserFeedbackBridge from './BrowserFeedbackBridge';
import SessionSync from './SessionSync';
import { hasGameAudioServices } from '../app/games/_lib/gameAudioThemes';

const GameBgmProvider = dynamic(() => import('../app/games/_components/GameBgmProvider'));
const GameTutorialLauncher = dynamic(() => import('../app/games/_components/GameTutorialLauncher'));

export default function AppProviders({ children }) {
  const pathname = usePathname();
  const withAudio = hasGameAudioServices(pathname);
  return (
    <ToastProvider>
      <BrowserFeedbackBridge />
      <SessionSync />
      <ClientErrorBoundary>
        {withAudio ? (
          <GameBgmProvider>
            {children}
            <GameTutorialLauncher />
          </GameBgmProvider>
        ) : children}
      </ClientErrorBoundary>
    </ToastProvider>
  );
}
