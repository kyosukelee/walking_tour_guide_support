// 位置情報の PWA 実装(Geolocation API)。Expo 版では expo-location で置き換える。
import type {
  LocateOptions,
  LocationProvider,
  LocationWatcher,
  Position,
  WatchErrorCode,
} from '../../core/ports';

export class LocationError extends Error {
  readonly code: 'unavailable' | 'denied' | 'timeout' | 'failed';
  constructor(code: LocationError['code']) {
    super(code);
    this.name = 'LocationError';
    this.code = code;
  }
}

export class BrowserLocation implements LocationProvider, LocationWatcher {
  isAvailable(): boolean {
    return typeof navigator !== 'undefined' && 'geolocation' in navigator;
  }

  /** watchPosition で測り続け、誤差が十分小さくなるか時間切れでいちばん良い値を返す */
  locate({ goodEnoughM, timeoutMs, onProgress }: LocateOptions): Promise<Position> {
    if (!this.isAvailable()) return Promise.reject(new LocationError('unavailable'));
    return new Promise((resolve, reject) => {
      let best: Position | null = null;
      let done = false;
      const finish = (fn: () => void) => {
        if (done) return;
        done = true;
        navigator.geolocation.clearWatch(watchId);
        clearTimeout(timer);
        fn();
      };
      const watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const p: Position = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyM: pos.coords.accuracy,
          };
          if (!best || p.accuracyM < best.accuracyM) best = p;
          onProgress?.(best);
          if (best.accuracyM <= goodEnoughM) finish(() => resolve(best as Position));
        },
        (err) => {
          // 1度でも取れていれば、その値で終える
          if (best) return finish(() => resolve(best as Position));
          const code = err.code === err.PERMISSION_DENIED ? 'denied'
            : err.code === err.TIMEOUT ? 'timeout' : 'failed';
          finish(() => reject(new LocationError(code)));
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs },
      );
      const timer = setTimeout(() => {
        finish(() => (best ? resolve(best) : reject(new LocationError('timeout'))));
      }, timeoutMs);
    });
  }

  /** ツアー中の監視(画面を点けている間だけ届く) */
  watch(onPosition: (p: Position) => void, onError: (code: WatchErrorCode) => void): () => void {
    if (!this.isAvailable()) {
      onError('unavailable');
      return () => {};
    }
    const id = navigator.geolocation.watchPosition(
      (pos) =>
        onPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy }),
      (err) =>
        onError(err.code === err.PERMISSION_DENIED ? 'denied' : err.code === err.TIMEOUT ? 'timeout' : 'failed'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }
}
