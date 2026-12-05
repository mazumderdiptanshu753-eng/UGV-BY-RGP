export type RoverCommandType = 'start' | 'back' | 'stop' | 'left' | 'right';

export interface ParsedStep {
  id: string;
  type: RoverCommandType;
  label: string;
  payload: string;
  durationMs?: number;
  rawPhrase: string;
}

export interface BluetoothProfile {
  id: string;
  name: string;
  serviceUuid: string;
  txCharUuid: string;
  rxCharUuid: string;
  appendNewline: boolean;
  description: string;
}

export interface CommandProtocolMap {
  start: string;
  back: string;
  stop: string;
  left: string;
  right: string;
}

export type BleStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type VoiceLanguage = 'en-US';

export interface LiveCarDisplay {
  mode: RoverCommandType;
  kmh: number | null;
  pwm: number | null;
  obstacleCm: number | null;
  obstacleAlert: boolean;
  buzzerActive: boolean;
  lcdLine1: string | null;
  lcdLine2: string | null;
  hasLiveTelemetry: boolean;
  telemetryPackets: number;
}

export const CAR_FIRMWARE_SPECS = {
  btDeviceName: 'SMART BT CAR V:-1.0',
  otaHostname: 'smart-bt-car-ota',
  projectCredit: 'A PROJECT BY C.V RAMAN GROUP',
  obstacleThresholdCm: 15,
};

export const DEFAULT_PROTOCOL: CommandProtocolMap = {
  start: 'START',
  back: 'BACK',
  stop: 'STOP',
  left: 'LEFT',
  right: 'RIGHT',
};

export const BLUETOOTH_PROFILES: BluetoothProfile[] = [
  {
    id: 'nus',
    name: 'ESP32 Nordic UART BLE (Android + PC)',
    serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
    txCharUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
    rxCharUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
    appendNewline: true,
    description: 'Matches the BLE sketch in the Code tab (works on Android Chrome).',
  },
  {
    id: 'hm10',
    name: 'HM-10 / JDY-23 / FFE0 BLE',
    serviceUuid: '0000ffe0-0000-1000-8000-00805f9b34fb',
    txCharUuid: '0000ffe1-0000-1000-8000-00805f9b34fb',
    rxCharUuid: '0000ffe1-0000-1000-8000-00805f9b34fb',
    appendNewline: true,
    description: 'Transparent FFE0/FFE1 BLE serial service.',
  },
  {
    id: 'custom',
    name: 'Custom ESP32 BLE UUIDs',
    serviceUuid: '4fafc201-1fb5-459e-8fcc-c5c9c331914b',
    txCharUuid: 'beb5483e-36e1-4688-b7f5-ea07361b26a8',
    rxCharUuid: 'beb5483e-36e1-4688-b7f5-ea07361b26a8',
    appendNewline: true,
    description: 'Editable custom BLE UUIDs.',
  },
];
