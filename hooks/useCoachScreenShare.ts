import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import AgoraRTC, { type IAgoraRTCClient, type ILocalVideoTrack } from 'agora-rtc-sdk-ng';

/** Ekran yayınının Agora kullanıcı kimliği; öğrenci tarafı bu kimlikten ekranı ayırt eder. */
export const SCREEN_SHARE_UID = 'coach-screen';

interface Options {
  /** Ana (kamera + mikrofon) bağlantısı; yalnızca bağlı olup olmadığına bakılır */
  clientRef: MutableRefObject<IAgoraRTCClient | null>;
  /** Ana bağlantının girdiği kanal ve uygulama kimliği */
  getJoinInfo: () => { appId: string; channel: string | null };
  /** Oda değişince / dersten çıkınca paylaşım kapatılır */
  roomKey: string;
  /** Paylaşım durumu değişti (öğrencilere bildirmek için) */
  onActiveChange: (active: boolean) => void;
  onError: (message: string) => void;
}

/**
 * Antrenörün ekran paylaşımı. Agora'da bir bağlantı tek video yayınlayabildiğinden ekran,
 * AYNI kanala ikinci bir bağlantıyla (`coach-screen`) yayınlanır: kamera ve mikrofon
 * hiç dokunulmadan açık kalır, öğrenciler hem ekranı hem antrenörün kamerasını görür.
 */
export function useCoachScreenShare({ clientRef, getJoinInfo, roomKey, onActiveChange, onError }: Options) {
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const screenClientRef = useRef<IAgoraRTCClient | null>(null);
  const screenTrackRef = useRef<ILocalVideoTrack | null>(null);
  const busyRef = useRef(false);
  const onActiveChangeRef = useRef(onActiveChange);
  onActiveChangeRef.current = onActiveChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const getJoinInfoRef = useRef(getJoinInfo);
  getJoinInfoRef.current = getJoinInfo;

  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

  const teardown = useCallback(async () => {
    const track = screenTrackRef.current;
    const client = screenClientRef.current;
    screenTrackRef.current = null;
    screenClientRef.current = null;
    try {
      if (track && client) await client.unpublish(track);
    } catch {
      /* bağlantı kapanmış olabilir */
    }
    try {
      track?.close();
    } catch {
      /* ignore */
    }
    try {
      await client?.leave();
    } catch {
      /* ignore */
    }
  }, []);

  const stop = useCallback(async () => {
    if (!screenTrackRef.current && !screenClientRef.current) return;
    setSharing(false);
    onActiveChangeRef.current(false);
    await teardown();
  }, [teardown]);

  const start = useCallback(async () => {
    const main = clientRef.current;
    const { appId, channel } = getJoinInfoRef.current();
    if (!main || main.connectionState !== 'CONNECTED' || !channel) {
      onErrorRef.current('Görüntü bağlantısı henüz hazır değil.');
      return;
    }
    let track: ILocalVideoTrack;
    try {
      // 'detail': satranç tahtası ve yazılar net kalsın.
      track = await AgoraRTC.createScreenVideoTrack(
        { encoderConfig: '1080p_1', optimizationMode: 'detail' },
        'disable',
      );
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      // Kullanıcı seçim penceresini iptal ettiyse sessizce vazgeç.
      if (!/PERMISSION_DENIED|NotAllowedError|Permission denied/i.test(text)) {
        onErrorRef.current('Ekran paylaşımı başlatılamadı.');
      }
      return;
    }
    const screenClient = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    try {
      await screenClient.join(appId, channel, null, SCREEN_SHARE_UID);
      await screenClient.publish(track);
    } catch {
      try { track.close(); } catch { /* ignore */ }
      try { await screenClient.leave(); } catch { /* ignore */ }
      onErrorRef.current('Ekran paylaşımı yayınlanamadı.');
      return;
    }
    screenClientRef.current = screenClient;
    screenTrackRef.current = track;
    // Tarayıcının kendi "Paylaşımı durdur" düğmesi
    track.on('track-ended', () => { void stop(); });
    setSharing(true);
    onActiveChangeRef.current(true);
  }, [clientRef, stop]);

  const toggle = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (screenTrackRef.current) await stop();
      else await start();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [start, stop]);

  // Oda değişirse ya da ekran kapanırsa yakalamayı mutlaka bırak (tarayıcı kaydı sürmesin).
  useEffect(() => () => {
    if (!screenTrackRef.current && !screenClientRef.current) return;
    setSharing(false);
    void teardown();
  }, [roomKey, teardown]);

  return { sharing, busy, supported, toggle, stop };
}
