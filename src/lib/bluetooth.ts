import type { BluetoothProfile } from '../types/rover';

interface BleCharacteristicLike {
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
  getCharacteristic: (uuid: string) => Promise<BleCharacteristicLike>;
}

interface BleGattServerLike {
  connected: boolean;
  connect: () => Promise<BleGattServerLike>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<BleServiceLike>;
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

    const serviceUuid = profile.serviceUuid.trim().toLowerCase();
    const txUuid = profile.txCharUuid.trim().toLowerCase();
    const rxUuid = profile.rxCharUuid.trim().toLowerCase();
    this.appendNewline = profile.appendNewline;

    const cleanPrefix = namePrefix?.trim();
    const requestOptions = cleanPrefix
      ? {
          filters: [{ namePrefix: cleanPrefix }],
          optionalServices: [serviceUuid],
        }
      : {
          acceptAllDevices: true,
          optionalServices: [serviceUuid],
        };

    let device: BleDeviceLike;
    try {
      device = await bt.requestDevice(requestOptions);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/permissions policy|disallowed/i.test(msg)) {
        throw new Error(
          'Browser preview iframe blocks Bluetooth access. Open this app in a new tab to pair your ESP32.'
        );
      }
      throw err;
    }
    if (!device.gatt) {
      throw new Error('Selected Bluetooth device does not expose a GATT server.');
    }

    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(serviceUuid);
    const txChar = await service.getCharacteristic(txUuid);

    let rxChar: BleCharacteristicLike | null = null;
    let hasRx = false;

    if (rxUuid) {
      try {
        rxChar = rxUuid === txUuid ? txChar : await service.getCharacteristic(rxUuid);
        if (rxChar.properties?.notify !== false) {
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
        }
      } catch {
        // RX notifications are optional; TX drive control still works cleanly.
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
    this.rxChar = rxChar;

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

    // Serialize BLE writes to avoid GATT busy errors on rapid commands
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
