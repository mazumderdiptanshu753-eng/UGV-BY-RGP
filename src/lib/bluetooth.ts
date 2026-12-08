import { BLUETOOTH_PROFILES, type BluetoothProfile } from '../types/rover';

interface BleCharacteristicLike {
  uuid?: string;
  value?: DataView;
  properties?: {
    write?: boolean;
    writeWithoutResponse?: boolean;
    notify?: boolean;
  };
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue: (value: BufferSource) => Promise<void>;
  startNotifications: () => Promise<BleCharacteristicLike>;
  addEventListener: (type: string, listener: (ev: Event) => void) => void;
  removeEventListener: (type: string, listener: (ev: Event) => void) => void;
}

interface BleServiceLike {
  uuid?: string;
  getCharacteristic: (uuid: string) => Promise<BleCharacteristicLike>;
  getCharacteristics?: () => Promise<BleCharacteristicLike[]>;
}

interface BleGattServerLike {
  connected: boolean;
  connect: () => Promise<BleGattServerLike>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<BleServiceLike>;
  getPrimaryServices?: () => Promise<BleServiceLike[]>;
}

interface BleDeviceLike {
  id: string;
  name?: string;
  gatt?: BleGattServerLike;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

interface NavigatorBluetoothLike {
  requestDevice: (options: {
    acceptAllDevices?: boolean;
    filters?: Array<{ namePrefix?: string; services?: string[] }>;
    optionalServices?: string[];
  }) => Promise<BleDeviceLike>;
}

function getWebBluetooth(): NavigatorBluetoothLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { bluetooth?: NavigatorBluetoothLike };
  return nav.bluetooth ?? null;
}

export function isWebBluetoothSupported(): boolean {
  return getWebBluetooth() !== null;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export interface BleConnectionCallbacks {
  onRxData: (message: string) => void;
  onDisconnect: () => void;
}

export class Esp32BluetoothManager {
  private device: BleDeviceLike | null = null;
  private txChar: BleCharacteristicLike | null = null;
  private rxChar: BleCharacteristicLike | null = null;
  private appendNewline = true;
  private encoder = new TextEncoder();
  private decoder = new TextDecoder('utf-8');
  private rxBuffer = '';
  private writeChain: Promise<void> = Promise.resolve();
  private disconnectHandler: (() => void) | null = null;
  private rxHandler: ((ev: Event) => void) | null = null;

  public get connectedDeviceName(): string | null {
    return this.device?.name || this.device?.id || null;
  }

  public get isConnected(): boolean {
    return Boolean(this.device?.gatt?.connected && this.txChar);
  }

  private async resolveCharacteristics(
    server: BleGattServerLike,
    preferredProfile: BluetoothProfile
  ): Promise<{ txChar: BleCharacteristicLike; rxChar: BleCharacteristicLike | null }> {
    const candidates: BluetoothProfile[] = [
      preferredProfile,
      ...BLUETOOTH_PROFILES.filter((p) => p.serviceUuid !== preferredProfile.serviceUuid),
    ];

    // 1. Try known standard ESP32 / BLE UART profiles (Nordic UART, HM-10 FFE0, Custom)
    for (const candidate of candidates) {
      try {
        const service = await server.getPrimaryService(candidate.serviceUuid.trim().toLowerCase());
        const txUuid = candidate.txCharUuid.trim().toLowerCase();
        const rxUuid = candidate.rxCharUuid.trim().toLowerCase();
        const txChar = await service.getCharacteristic(txUuid);
        let rxChar: BleCharacteristicLike | null = null;
        if (rxUuid) {
          try {
            rxChar = rxUuid === txUuid ? txChar : await service.getCharacteristic(rxUuid);
          } catch {
            rxChar = null;
          }
        }
        return { txChar, rxChar };
      } catch {
        // Try next profile
      }
    }

    // 2. Fallback: scan any primary service for a writable TX + notify RX characteristic
    if (server.getPrimaryServices) {
      const services = await server.getPrimaryServices();
      for (const service of services) {
        if (!service.getCharacteristics) continue;
        const chars = await service.getCharacteristics();
        const txChar = chars.find(
          (c) => c.properties?.write || c.properties?.writeWithoutResponse
        );
        if (txChar) {
          const rxChar = chars.find((c) => c.properties?.notify) ?? null;
          return { txChar, rxChar };
        }
      }
    }

    throw new Error(
      'Device paired, but no compatible ESP32 BLE UART service was found. Make sure your ESP32 is running BLE firmware.'
    );
  }

  public async connect(
    profile: BluetoothProfile,
    callbacks: BleConnectionCallbacks,
    namePrefix?: string
  ): Promise<{ deviceName: string; hasRx: boolean }> {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      throw new Error(
        'Bluetooth requires HTTPS. Open this app from your GitHub Pages HTTPS link.'
      );
    }

    const bt = getWebBluetooth();
    if (!bt) {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const isWebView = /; wv\)/i.test(ua);
      const isIOS = /iphone|ipad|ipod/i.test(ua);

      if (isWebView) {
        throw new Error(
          'Android WebView APK does not support Web Bluetooth. Open your GitHub Pages link in Chrome and tap Install to run offline as a standalone app with Bluetooth.'
        );
      }
      if (isIOS) {
        throw new Error(
          'iPhone Safari does not support Web Bluetooth. Use Chrome on Android or Desktop Chrome/Edge.'
        );
      }
      throw new Error(
        'Bluetooth is not supported in this browser/app container. Open in Chrome or Edge and tap Install.'
      );
    }

    this.disconnect();
    this.appendNewline = profile.appendNewline;

    // Request access to all common ESP32 BLE UART services so any BLE car sketch works automatically
    const allServiceUuids = Array.from(
      new Set([
        profile.serviceUuid.trim().toLowerCase(),
        ...BLUETOOTH_PROFILES.map((p) => p.serviceUuid.trim().toLowerCase()),
      ])
    );

    const cleanPrefix = namePrefix?.trim();
    const requestOptions = cleanPrefix
      ? {
          filters: [{ namePrefix: cleanPrefix }],
          optionalServices: allServiceUuids,
        }
      : {
          acceptAllDevices: true,
          optionalServices: allServiceUuids,
        };

    // IMPORTANT: Keep requestDevice as the VERY FIRST await to preserve the user click gesture!
    let device: BleDeviceLike;
    try {
      device = await bt.requestDevice(requestOptions);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/permissions policy|disallowed/i.test(msg)) {
        throw new Error(
          'Preview box blocks Bluetooth. Tap "Open Tab" above or install via Chrome.'
        );
      }
      if (/globally disabled|adapter not available|bluetooth.*off/i.test(msg)) {
        throw new Error(
          'Phone Bluetooth is OFF or blocked. Turn ON Bluetooth and Location (GPS), then tap Connect BT again.'
        );
      }
      throw err;
    }

    if (!device.gatt) {
      throw new Error('Selected Bluetooth device does not support BLE GATT.');
    }

    const server = await withTimeout(
      device.gatt.connect(),
      12000,
      'Connection timed out. Make sure the ESP32 car is powered ON and not connected to another phone.'
    );
    const { txChar, rxChar } = await this.resolveCharacteristics(server, profile);

    let hasRx = false;
    if (rxChar && rxChar.properties?.notify !== false) {
      try {
        await rxChar.startNotifications();
        this.rxHandler = (ev: Event) => {
          const target = ev.target as unknown as BleCharacteristicLike | null;
          if (!target?.value) return;
          const chunk = this.decoder.decode(target.value);
          this.rxBuffer += chunk;
          const lines = this.rxBuffer.split(/\r?\n/);
          this.rxBuffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed) callbacks.onRxData(trimmed);
          }
          if (!chunk.includes('\n') && this.rxBuffer.length > 0 && this.rxBuffer.length < 32) {
            const immediate = this.rxBuffer.trim();
            if (immediate.startsWith('OK:')) {
              callbacks.onRxData(immediate);
              this.rxBuffer = '';
            }
          }
        };
        rxChar.addEventListener('characteristicvaluechanged', this.rxHandler);
        hasRx = true;
      } catch {
        hasRx = false;
      }
    }

    this.disconnectHandler = () => {
      this.cleanupReferences();
      callbacks.onDisconnect();
    };
    device.addEventListener('gattserverdisconnected', this.disconnectHandler);

    this.device = device;
    this.txChar = txChar;
    this.rxChar = hasRx ? rxChar : null;

    return {
      deviceName: device.name || 'ESP32 BLE Device',
      hasRx,
    };
  }

  public async send(payload: string): Promise<void> {
    if (!this.isConnected || !this.txChar) {
      throw new Error('ESP32 Bluetooth is not connected.');
    }

    const wireText = this.appendNewline ? `${payload}\n` : payload;
    const bytes = this.encoder.encode(wireText);
    const tx = this.txChar;

    // Serialize BLE writes to avoid GATT busy errors on rapid taps
    this.writeChain = this.writeChain
      .catch(() => undefined)
      .then(async () => {
        if (!this.isConnected) return;
        if (tx.properties?.writeWithoutResponse && tx.writeValueWithoutResponse) {
          await tx.writeValueWithoutResponse(bytes);
        } else {
          await tx.writeValue(bytes);
        }
      });

    return this.writeChain;
  }

  public disconnect(): void {
    const dev = this.device;
    this.cleanupReferences();
    if (dev?.gatt?.connected) {
      try {
        dev.gatt.disconnect();
      } catch {
        // Ignore disconnect errors if device already powered off
      }
    }
  }

  private cleanupReferences(): void {
    if (this.rxChar && this.rxHandler) {
      try {
        this.rxChar.removeEventListener('characteristicvaluechanged', this.rxHandler);
      } catch {
        // ignore
      }
    }
    if (this.device && this.disconnectHandler) {
      try {
        this.device.removeEventListener('gattserverdisconnected', this.disconnectHandler);
      } catch {
        // ignore
      }
    }
    this.device = null;
    this.txChar = null;
    this.rxChar = null;
    this.rxHandler = null;
    this.disconnectHandler = null;
    this.rxBuffer = '';
  }
}

export const bluetoothManager = new Esp32BluetoothManager();
