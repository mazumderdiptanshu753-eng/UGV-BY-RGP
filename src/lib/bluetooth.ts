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
      'Connected device does not expose a compatible BLE UART service (Nordic UART / FFE0).'
    );
  }

  public async connect(
    profile: BluetoothProfile,
    callbacks: BleConnectionCallbacks,
    namePrefix?: string
  ): Promise<{ deviceName: string; hasRx: boolean }> {
    const bt = getWebBluetooth();
    if (!bt) {
      throw new Error(
        'Web Bluetooth is not supported in this browser. Open this app in Chrome or Edge on Desktop or Android.'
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

    let device: BleDeviceLike;
    try {
      device = await bt.requestDevice(requestOptions);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/permissions policy|disallowed/i.test(msg)) {
        throw new Error(
          'Preview box blocks Bluetooth. Tap Open Tab above to connect your ESP32.'
        );
      }
      throw err;
    }
    if (!device.gatt) {
      throw new Error('Selected Bluetooth device does not support BLE GATT.');
    }

    const server = await device.gatt.connect();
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
