import type { RoverCommandType } from '../types/rover';

export interface TelemetryUpdate {
  kmh?: number;
  pwm?: number;
  mode?: RoverCommandType;
  obstacleCm?: number;
  obstacleAlert?: boolean;
  buzzerActive?: boolean;
  lcdLine1?: string;
  lcdLine2?: string;
}

function parseModeToken(raw: string): RoverCommandType | undefined {
  const token = raw.trim().toUpperCase();
  if (token === 'START' || token === 'FORWARD') return 'start';
  if (token === 'BACK' || token === 'REVERSE') return 'back';
  if (token === 'LEFT') return 'left';
  if (token === 'RIGHT') return 'right';
  if (token === 'STOP') return 'stop';
  return undefined;
}

function padLcd16(text: string): string {
  return text.slice(0, 16).padEnd(16, ' ');
}

/**
 * Parses real-time telemetry sent from ESP32 over Classic BT or BLE.
 * Supports:
 * 1) Structured pipe packet:
 *    TEL|KMH:32|DIR:START|OBS:48|PWM:135|BUZ:0|ALERT:0|L1:32km/h DIR:START|L2:OBS:  48 cm
 * 2) Direct LCD lines:
 *    LCD1:32km/h DIR:START
 *    LCD2:OBS:  48 cm
 * 3) Space-separated key:value lines:
 *    OBS:48 MODE:START KMH:32 PWM:135 BUZ:1 ALERT:1
 */
export function parseCarTelemetry(rawLine: string): TelemetryUpdate | null {
  const line = rawLine.trim();
  if (!line) return null;

  const update: TelemetryUpdate = {};
  let matched = false;

  // Format 1: Direct LCD line prefixes
  if (/^LCD1[:=]/i.test(line)) {
    update.lcdLine1 = padLcd16(line.slice(5));
    return update;
  }
  if (/^LCD2[:=]/i.test(line)) {
    update.lcdLine2 = padLcd16(line.slice(5));
    return update;
  }

  // Format 2: Structured pipe packet (TEL|...)
  if (line.startsWith('TEL|') || line.includes('|')) {
    const parts = line.split('|');
    for (const part of parts) {
      const idx = part.indexOf(':');
      if (idx === -1) continue;
      const key = part.slice(0, idx).trim().toUpperCase();
      const val = part.slice(idx + 1);

      if (key === 'KMH') {
        const n = parseFloat(val);
        if (!Number.isNaN(n)) {
          update.kmh = Math.max(0, Math.round(n));
          matched = true;
        }
      } else if (key === 'PWM') {
        const n = parseFloat(val);
        if (!Number.isNaN(n)) {
          update.pwm = Math.max(0, Math.min(255, Math.round(n)));
          matched = true;
        }
      } else if (key === 'OBS' || key === 'DIST') {
        const n = parseFloat(val);
        if (!Number.isNaN(n)) {
          update.obstacleCm = Math.max(0, Math.round(n));
          matched = true;
        }
      } else if (key === 'DIR' || key === 'MODE') {
        const m = parseModeToken(val);
        if (m) {
          update.mode = m;
          matched = true;
        }
      } else if (key === 'BUZ' || key === 'BUZZER') {
        update.buzzerActive = val.trim() === '1' || val.trim().toLowerCase() === 'true';
        matched = true;
      } else if (key === 'ALERT' || key === 'OBSALERT') {
        update.obstacleAlert = val.trim() === '1' || val.trim().toLowerCase() === 'true';
        matched = true;
      } else if (key === 'L1' || key === 'LCD1') {
        update.lcdLine1 = padLcd16(val);
        matched = true;
      } else if (key === 'L2' || key === 'LCD2') {
        update.lcdLine2 = padLcd16(val);
        matched = true;
      }
    }
    return matched ? update : null;
  }

  // Format 3: Space-separated key:value tokens
  const obsMatch = line.match(/\b(?:OBS|DIST)[:=]\s*(\d+(?:\.\d+)?)/i);
  if (obsMatch) {
    update.obstacleCm = Math.round(parseFloat(obsMatch[1]));
    matched = true;
  }

  const kmhMatch = line.match(/\bKMH[:=]\s*(\d+(?:\.\d+)?)/i);
  if (kmhMatch) {
    update.kmh = Math.round(parseFloat(kmhMatch[1]));
    matched = true;
  }

  const pwmMatch = line.match(/\bPWM[:=]\s*(\d+(?:\.\d+)?)/i);
  if (pwmMatch) {
    update.pwm = Math.round(parseFloat(pwmMatch[1]));
    matched = true;
  }

  const modeMatch = line.match(/\b(?:DIR|MODE)[:=]\s*([A-Z]+)/i);
  if (modeMatch) {
    const m = parseModeToken(modeMatch[1]);
    if (m) {
      update.mode = m;
      matched = true;
    }
  }

  const buzMatch = line.match(/\b(?:BUZ|BUZZER)[:=]\s*(0|1|true|false)/i);
  if (buzMatch) {
    update.buzzerActive = buzMatch[1] === '1' || buzMatch[1].toLowerCase() === 'true';
    matched = true;
  }

  const alertMatch = line.match(/\b(?:ALERT|OBSALERT)[:=]\s*(0|1|true|false)/i);
  if (alertMatch) {
    update.obstacleAlert = alertMatch[1] === '1' || alertMatch[1].toLowerCase() === 'true';
    matched = true;
  }

  return matched ? update : null;
}
