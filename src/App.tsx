import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  BluetoothOff,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Mic,
  MicOff,
  OctagonX,
  Send,
  WifiOff,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './components/PWAInstallButton';
import { WelcomeScreen } from './components/WelcomeScreen';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useVoiceControl } from './hooks/useVoiceControl';
import { bluetoothManager } from './lib/bluetooth';
import { parseRoverCommand } from './lib/commandParser';
import { parseCarTelemetry } from './lib/telemetryParser';
import {
  BLUETOOTH_PROFILES,
  CAR_FIRMWARE_SPECS,
  DEFAULT_PROTOCOL,
  type BleStatus,
  type LiveCarDisplay,
  type ParsedStep,
  type RoverCommandType,
} from './types/rover';

const DEFAULT_BLE_PROFILE = BLUETOOTH_PROFILES[0];

const INITIAL_DISPLAY: LiveCarDisplay = {
  mode: 'stop',
  kmh: null,
  pwm: null,
  obstacleCm: null,
  obstacleAlert: false,
  buzzerActive: false,
  lcdLine1: null,
  lcdLine2: null,
  hasLiveTelemetry: false,
  telemetryPackets: 0,
};

const MODE_LABEL: Record<RoverCommandType, string> = {
  start: 'START',
  back: 'BACK',
  left: 'LEFT',
  right: 'RIGHT',
  stop: 'STOP',
};

const SEGMENTS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

function triggerHaptic(pattern: number | number[]) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore on unsupported browsers
    }
  }
}

function TelemetrySegments({
  activeCount,
  tone,
}: {
  activeCount: number;
  tone: 'amber' | 'sky' | 'rose';
}) {
  const activeClass =
    tone === 'rose'
      ? 'bg-rose-500'
      : tone === 'amber'
      ? 'bg-amber-400'
      : 'bg-sky-400';

  return (
    <div aria-hidden="true" className="flex items-center justify-center gap-0.5 mt-1.5 px-2">
      {SEGMENTS.map((idx) => (
        <span
          key={idx}
          className={`h-[3px] flex-1 rounded-full transition-colors duration-150 ${
            idx < activeCount ? activeClass : 'bg-slate-800'
          }`}
        />
      ))}
    </div>
  );
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [showWelcome, setShowWelcome] = useState(true);
  const [bleStatus, setBleStatus] = useState<BleStatus>('disconnected');
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [btAlert, setBtAlert] = useState<string | null>(null);

  const [continuousVoice, setContinuousVoice] = useState(false);
  const [commandInput, setCommandInput] = useState('');

  const [display, setDisplay] = useState<LiveCarDisplay>(INITIAL_DISPLAY);
  const [statusNote, setStatusNote] = useState<string>(
    `Connect ${CAR_FIRMWARE_SPECS.btDeviceName} over Bluetooth`
  );

  const queueTimerRef = useRef<number | null>(null);
  const backDelayTimerRef = useRef<number | null>(null);
  const queueRef = useRef<ParsedStep[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastObstacleAlertRef = useRef(false);

  const bleStatusRef = useRef(bleStatus);
  const currentModeRef = useRef<RoverCommandType>('stop');

  useEffect(() => {
    bleStatusRef.current = bleStatus;
  }, [bleStatus]);

  useEffect(() => {
    currentModeRef.current = display.mode;
  }, [display.mode]);

  const clearTimers = useCallback(() => {
    if (queueTimerRef.current !== null) {
      window.clearTimeout(queueTimerRef.current);
      queueTimerRef.current = null;
    }
    if (backDelayTimerRef.current !== null) {
      window.clearTimeout(backDelayTimerRef.current);
      backDelayTimerRef.current = null;
    }
    queueRef.current = [];
  }, []);

  const transmitPayload = useCallback(async (payload: string) => {
    const isLive = bleStatusRef.current === 'connected' && bluetoothManager.isConnected;

    if (!isLive) {
      setStatusNote(`Not connected — tap Connect BT to send "${payload}"`);
      return false;
    }

    try {
      await bluetoothManager.send(payload);
      setStatusNote(`Sent → ${payload}`);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bluetooth send failed';
      setStatusNote(msg);
      return false;
    }
  }, []);

  const sendCarCommand = useCallback(
    (cmdType: RoverCommandType) => {
      const p = DEFAULT_PROTOCOL;
      triggerHaptic(cmdType === 'stop' ? [22, 26, 22] : 14);

      // Firmware requires currentMode == "STOP" before accepting BACK:
      // automatically send STOP first if car is moving!
      if (cmdType === 'back' && currentModeRef.current !== 'stop') {
        void transmitPayload(p.stop).then((ok) => {
          if (!ok) return;
          setDisplay((prev) => ({ ...prev, mode: 'stop' }));
          setStatusNote(`Sent ${p.stop} → sending ${p.back}...`);
          if (backDelayTimerRef.current !== null) {
            window.clearTimeout(backDelayTimerRef.current);
          }
          backDelayTimerRef.current = window.setTimeout(() => {
            void transmitPayload(p.back);
            setDisplay((prev) => ({ ...prev, mode: 'back' }));
          }, 260);
        });
        return;
      }

      void transmitPayload(p[cmdType]).then((ok) => {
        if (ok) {
          setDisplay((prev) => ({ ...prev, mode: cmdType }));
        }
      });
    },
    [transmitPayload]
  );

  const runNextInQueue = useCallback(() => {
    const next = queueRef.current.shift();
    if (!next) return;

    sendCarCommand(next.type);

    if (typeof next.durationMs === 'number' && next.durationMs > 0) {
      queueTimerRef.current = window.setTimeout(() => {
        if (queueRef.current.length > 0) {
          runNextInQueue();
        } else if (next.type === 'start') {
          sendCarCommand('stop');
        }
      }, next.durationMs);
    }
  }, [sendCarCommand]);

  const handleNaturalCommand = useCallback(
    (rawText: string, source: 'typed' | 'voice') => {
      const trimmed = rawText.trim();
      if (!trimmed) return;

      const steps = parseRoverCommand(trimmed, DEFAULT_PROTOCOL);
      if (steps.length === 0) {
        setStatusNote(
          `${source === 'voice' ? 'Heard' : 'Unknown'}: "${trimmed}" (use start, back, left, right, stop)`
        );
        return;
      }

      clearTimers();
      queueRef.current = [...steps];
      runNextInQueue();
    },
    [clearTimers, runNextInQueue]
  );

  const handleDirectCommand = useCallback(
    (cmd: RoverCommandType) => {
      clearTimers();
      sendCarCommand(cmd);
    },
    [clearTimers, sendCarCommand]
  );

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!commandInput.trim()) return;
    handleNaturalCommand(commandInput, 'typed');
    setCommandInput('');
    inputRef.current?.blur();
  };

  const handleIncomingRx = useCallback((msg: string) => {
    const parsed = parseCarTelemetry(msg);
    if (parsed) {
      setDisplay((prev) => {
        const nextObs =
          typeof parsed.obstacleCm === 'number' ? parsed.obstacleCm : prev.obstacleCm;
        const nextAlert =
          typeof parsed.obstacleAlert === 'boolean'
            ? parsed.obstacleAlert
            : prev.obstacleAlert;
        const closeNow =
          nextAlert ||
          (nextObs !== null &&
            nextObs < CAR_FIRMWARE_SPECS.obstacleThresholdCm &&
            nextObs > 2);

        if (closeNow && !lastObstacleAlertRef.current) {
          triggerHaptic([35, 40, 35]);
        }
        lastObstacleAlertRef.current = closeNow;

        return {
          mode: parsed.mode ?? prev.mode,
          kmh: typeof parsed.kmh === 'number' ? parsed.kmh : prev.kmh,
          pwm: typeof parsed.pwm === 'number' ? parsed.pwm : prev.pwm,
          obstacleCm: nextObs,
          obstacleAlert: nextAlert,
          buzzerActive:
            typeof parsed.buzzerActive === 'boolean'
              ? parsed.buzzerActive
              : prev.buzzerActive,
          lcdLine1: typeof parsed.lcdLine1 === 'string' ? parsed.lcdLine1 : prev.lcdLine1,
          lcdLine2: typeof parsed.lcdLine2 === 'string' ? parsed.lcdLine2 : prev.lcdLine2,
          hasLiveTelemetry: true,
          telemetryPackets: prev.telemetryPackets + 1,
        };
      });
      return;
    }
    setStatusNote(`RX ← ${msg}`);
  }, []);

  const handleConnectBle = useCallback(async () => {
    triggerHaptic(16);
    setBtAlert(null);
    setBleStatus('connecting');
    setDisplay(INITIAL_DISPLAY);

    try {
      const result = await bluetoothManager.connect(DEFAULT_BLE_PROFILE, {
        onRxData: handleIncomingRx,
        onDisconnect: () => {
          setBleStatus('disconnected');
          setDeviceName(null);
          setDisplay(INITIAL_DISPLAY);
          setStatusNote('Bluetooth disconnected');
        },
      });
      triggerHaptic([16, 24, 16]);
      setBleStatus('connected');
      setDeviceName(result.deviceName);
      setBtAlert(null);
      setStatusNote(`Connected: ${result.deviceName}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Bluetooth connection failed';
      const isCancelled = /cancel|chosen/i.test(message);
      setBleStatus(isCancelled ? 'disconnected' : 'error');
      if (!isCancelled) {
        setBtAlert(message);
        setStatusNote(message);
      }
    }
  }, [handleIncomingRx]);

  const handleDisconnect = useCallback(() => {
    triggerHaptic(18);
    clearTimers();
    bluetoothManager.disconnect();
    setBleStatus('disconnected');
    setDeviceName(null);
    setBtAlert(null);
    setDisplay(INITIAL_DISPLAY);
    setStatusNote('Disconnected');
  }, [clearTimers]);

  const voice = useVoiceControl({
    language: 'en-US',
    continuous: continuousVoice,
    onFinalTranscript: (transcript) => handleNaturalCommand(transcript, 'voice'),
  });

  const handleWelcomeComplete = useCallback(() => {
    setShowWelcome(false);
  }, []);

  // Keyboard shortcuts when using on laptop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showWelcome || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      switch (e.key.toLowerCase()) {
        case 'w':
        case 'arrowup':
          e.preventDefault();
          handleDirectCommand('start');
          break;
        case 's':
        case 'arrowdown':
          e.preventDefault();
          handleDirectCommand('back');
          break;
        case 'a':
        case 'arrowleft':
          e.preventDefault();
          handleDirectCommand('left');
          break;
        case 'd':
        case 'arrowright':
          e.preventDefault();
          handleDirectCommand('right');
          break;
        case ' ':
          e.preventDefault();
          handleDirectCommand('stop');
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showWelcome, handleDirectCommand]);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  // Compute exact 16x2 Car LCD lines strictly from live car Bluetooth telemetry
  const isConnected = bleStatus === 'connected';
  let lcdLine1 = 'WAITING FOR BT  ';
  let lcdLine2 = 'OBS: --- cm     ';

  if (isConnected) {
    if (display.hasLiveTelemetry) {
      const kmhStr = String(display.kmh ?? 0).padStart(2, ' ');
      const dirStr = MODE_LABEL[display.mode].padEnd(5, ' ');
      lcdLine1 =
        display.lcdLine1 ??
        (display.obstacleAlert ? '>> OBSTACLE <<  ' : `${kmhStr}km/h DIR:${dirStr}`);
      lcdLine2 =
        display.lcdLine2 ??
        `OBS: ${display.obstacleCm !== null ? String(display.obstacleCm).padStart(3, ' ') : '---'} cm     `;
    } else {
      lcdLine1 = 'BT CONNECTED    ';
      lcdLine2 = 'AWAITING DATA...';
    }
  }

  const isObstacleClose =
    display.obstacleAlert ||
    (display.obstacleCm !== null &&
      display.obstacleCm < CAR_FIRMWARE_SPECS.obstacleThresholdCm &&
      display.obstacleCm > 2);

  // Real-telemetry 8-segment instrument bar calculations (0 when no live data)
  const speedSegments =
    display.kmh !== null ? Math.min(8, Math.round((display.kmh / 60) * 8)) : 0;
  const pwmSegments =
    display.pwm !== null ? Math.min(8, Math.round((display.pwm / 255) * 8)) : 0;
  const obstacleSegments =
    display.obstacleCm !== null
      ? Math.min(8, Math.max(1, Math.round(((100 - Math.min(100, display.obstacleCm)) / 100) * 8)))
      : 0;

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  return (
    <div className="min-h-[100dvh] w-full ugv-studio-bg flex items-center justify-center sm:py-3">
      {/* Anodized Handheld Mobile Single-Viewport Frame */}
      <div className="relative w-full max-w-[430px] h-[100dvh] sm:h-[min(830px,96dvh)] ugv-chassis sm:rounded-[28px] sm:border sm:border-slate-700/70 sm:shadow-2xl flex flex-col overflow-hidden">
        {showWelcome && <WelcomeScreen onComplete={handleWelcomeComplete} />}

        {/* Top Hardware Header Bar */}
        <header className="shrink-0 bg-[#0D131F]/95 border-b border-slate-800/90 px-4 safe-top">
          <div className="h-[52px] flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
              <span
                aria-hidden="true"
                className="w-6 h-6 rounded-md bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-400 font-display font-bold text-xs"
              >
                U
              </span>
              <span className="font-display font-bold text-base tracking-wide text-slate-100">
                UGV BY RGP
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton />
              {isConnected ? (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="touch-manipulation min-h-[38px] px-3 py-1.5 text-xs font-medium text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 cursor-pointer"
                >
                  <BluetoothOff className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleConnectBle()}
                  disabled={bleStatus === 'connecting'}
                  className="touch-manipulation min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 cursor-pointer"
                >
                  <Bluetooth className="w-3.5 h-3.5" />
                  <span>{bleStatus === 'connecting' ? 'Pairing...' : 'Connect BT'}</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {!isOnline && (
          <div className="shrink-0 bg-slate-900 border-b border-slate-800 px-3.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1.5 truncate">
              <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Offline Mode — Bluetooth &amp; controls ready</span>
            </span>
          </div>
        )}

        {btAlert && (
          <div
            role="alert"
            className="shrink-0 bg-rose-950/90 border-b border-rose-500/40 px-3.5 py-2 flex items-start justify-between gap-2 text-[11px] leading-snug text-rose-100"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
              <span>{btAlert}</span>
            </div>
            <button
              type="button"
              onClick={() => setBtAlert(null)}
              aria-label="Dismiss Bluetooth alert"
              className="p-0.5 text-rose-300 hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {isInIframe && !isConnected && (
          <div className="shrink-0 bg-amber-500/10 border-b border-amber-500/25 px-3.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-amber-200">
            <span className="truncate">Bluetooth needs a full browser tab</span>
            <a
              href={window.location.href}
              target="_blank"
              rel="noopener noreferrer"
              className="touch-manipulation inline-flex items-center gap-1 px-2.5 py-1 bg-amber-400 text-slate-950 font-semibold rounded-md whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Open Tab</span>
            </a>
          </div>
        )}

        {/* DRIVE SCREEN: Fits 100% on One Single Mobile Screen (Zero Scroll) */}
        <main className="flex-1 min-h-0 flex flex-col justify-between gap-2.5 p-3 safe-bottom overflow-hidden">
          {/* 1. Live 16x2 Car Display & Telemetry Instrument Cluster */}
          <section
            aria-label="Live Car Display"
            className="ugv-module rounded-2xl p-3 flex flex-col gap-2.5 shrink-0"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span
                className={`font-medium truncate pr-2 ${
                  isConnected
                    ? display.hasLiveTelemetry
                      ? 'text-emerald-400'
                      : 'text-sky-400'
                    : 'text-slate-400'
                }`}
              >
                {isConnected
                  ? display.hasLiveTelemetry
                    ? `● Live Car Data · ${display.telemetryPackets} pkt`
                    : `● Connected: ${deviceName ?? 'Car'}`
                  : '○ Bluetooth Disconnected'}
              </span>
              <span
                className={`font-mono font-semibold tracking-wider shrink-0 ${
                  display.buzzerActive || isObstacleClose
                    ? 'text-rose-400'
                    : display.mode === 'stop'
                    ? 'text-slate-400'
                    : 'text-amber-400'
                }`}
              >
                {display.buzzerActive
                  ? 'BUZZER ON'
                  : isObstacleClose
                  ? 'OBSTACLE'
                  : MODE_LABEL[display.mode]}
              </span>
            </div>

            {/* Recessed Hardware 16x2 Car LCD Bezel */}
            <div
              className={`p-1.5 rounded-xl bg-[#070B12] border transition-colors ${
                isObstacleClose ? 'border-rose-500/70' : 'border-slate-800'
              }`}
            >
              <div
                aria-label="Real-time 16x2 car LCD readout"
                className="ugv-lcd-screen w-full rounded-lg px-3 py-2.5 font-mono text-[15px] sm:text-[17px] leading-snug tracking-[0.08em] text-[#6EE7B7] select-none"
              >
                <div className="whitespace-pre overflow-hidden">{lcdLine1}</div>
                <div className="whitespace-pre overflow-hidden text-[#34D399]">{lcdLine2}</div>
              </div>
            </div>

            {/* 3 Machined Live Telemetry Readouts + Segmented Instrument Bars */}
            <div className="grid grid-cols-3 divide-x divide-slate-800 pt-0.5 text-center">
              <div className="px-1">
                <div className="text-[10px] tracking-wider text-slate-400">Speed</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-100 mt-0.5">
                  {display.kmh !== null ? (
                    <>
                      <span>{display.kmh}</span>
                      <span className="text-[10px] font-normal text-slate-400 ml-1">km/h</span>
                    </>
                  ) : (
                    '--'
                  )}
                </div>
                <TelemetrySegments activeCount={speedSegments} tone="amber" />
              </div>
              <div className="px-1">
                <div className="text-[10px] tracking-wider text-slate-400">Obstacle</div>
                <div
                  className={`font-mono tabular-nums text-sm font-semibold mt-0.5 ${
                    isObstacleClose ? 'text-rose-400' : 'text-slate-100'
                  }`}
                >
                  {display.obstacleCm !== null ? (
                    <>
                      <span>{display.obstacleCm}</span>
                      <span className="text-[10px] font-normal text-slate-400 ml-1">cm</span>
                    </>
                  ) : (
                    '--'
                  )}
                </div>
                <TelemetrySegments
                  activeCount={obstacleSegments}
                  tone={isObstacleClose ? 'rose' : 'sky'}
                />
              </div>
              <div className="px-1">
                <div className="text-[10px] tracking-wider text-slate-400">PWM</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-100 mt-0.5">
                  {display.pwm !== null ? display.pwm : '--'}
                </div>
                <TelemetrySegments activeCount={pwmSegments} tone="sky" />
              </div>
            </div>
          </section>

          {/* 2. Voice & Text Command Module */}
          <section
            aria-label="Voice and Text Commands"
            className="ugv-module rounded-2xl p-3 flex flex-col gap-2 shrink-0"
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(14);
                  voice.toggleListening();
                }}
                disabled={!voice.supported}
                className={`touch-manipulation flex-1 min-h-[44px] px-3.5 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 cursor-pointer disabled:opacity-50 ${
                  voice.isListening
                    ? 'bg-rose-600 text-white hover:bg-rose-500'
                    : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                }`}
              >
                {voice.isListening ? (
                  <>
                    <MicOff className="w-4 h-4 shrink-0" />
                    <span>Listening — Stop</span>
                    <span
                      aria-hidden="true"
                      className="inline-flex items-end gap-[2px] h-3.5 ml-0.5"
                    >
                      <span className="w-[2.5px] h-full bg-white/90 rounded-full origin-bottom animate-voice-bar-1" />
                      <span className="w-[2.5px] h-full bg-white/90 rounded-full origin-bottom animate-voice-bar-2" />
                      <span className="w-[2.5px] h-full bg-white/90 rounded-full origin-bottom animate-voice-bar-3" />
                    </span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4 shrink-0" />
                    <span>Voice Command (EN)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(12);
                  setContinuousVoice((v) => !v);
                }}
                aria-pressed={continuousVoice}
                className={`touch-manipulation h-[44px] px-3.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer ${
                  continuousVoice
                    ? 'bg-amber-400/20 border-amber-400/60 text-amber-300'
                    : 'bg-[#0B0F17] border-slate-700/80 text-slate-300 hover:border-slate-500'
                }`}
              >
                Auto
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder="Type: start, back, left, right, stop"
                autoComplete="off"
                enterKeyHint="send"
                className="flex-1 min-w-0 h-[42px] px-3.5 text-sm bg-[#080C14] border border-slate-800 rounded-xl text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400/70 focus:ring-1 focus:ring-amber-400/40"
              />
              <button
                type="submit"
                className="touch-manipulation h-[42px] px-3.5 bg-slate-100 hover:bg-white text-slate-950 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>

            <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2 px-0.5 min-h-[16px]">
              <span className="truncate">
                {voice.error ? (
                  <span className="text-rose-400">{voice.error}</span>
                ) : voice.interimText ? (
                  <span className="text-sky-300 font-medium">
                    Hearing: &ldquo;{voice.interimText}&rdquo;
                  </span>
                ) : (
                  <span>{statusNote}</span>
                )}
              </span>
              {typeof window !== 'undefined' &&
                window.self !== window.top &&
                /iframe|permissions policy/i.test(statusNote) && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-amber-400 font-semibold underline whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>New Tab</span>
                  </a>
                )}
            </div>
          </section>

          {/* 3. Sculpted Tactile 5-Way UGV Control Pad */}
          <section
            aria-label="Manual Car Remote"
            className="flex-1 min-h-0 ugv-module rounded-2xl p-3 flex flex-col items-center justify-center relative overflow-hidden"
          >
            {/* Precision calibration rings behind the 5-way pad */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute w-[228px] h-[228px] rounded-full border border-slate-800/80"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute w-[152px] h-[152px] rounded-full border border-slate-800/50"
            />

            <div className="relative z-10 grid grid-cols-3 grid-rows-3 gap-2.5 w-full max-w-[292px] h-full max-h-[246px] mx-auto select-none">
              <div />
              <button
                type="button"
                aria-label="START"
                onClick={() => handleDirectCommand('start')}
                className={`touch-manipulation ugv-key min-h-[58px] rounded-t-[22px] rounded-b-xl border flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 cursor-pointer ${
                  display.mode === 'start'
                    ? 'bg-amber-400 border-amber-300 text-slate-950'
                    : 'bg-[#192234] border-slate-700/80 text-slate-100 hover:bg-[#202B42]'
                }`}
              >
                <ChevronUp className="w-6 h-6 stroke-[2.5]" />
                <span className="text-[10px] font-mono font-semibold tracking-wider">START</span>
              </button>
              <div />

              <button
                type="button"
                aria-label="LEFT"
                onClick={() => handleDirectCommand('left')}
                className={`touch-manipulation ugv-key min-h-[58px] rounded-l-[22px] rounded-r-xl border flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 cursor-pointer ${
                  display.mode === 'left'
                    ? 'bg-sky-400 border-sky-300 text-slate-950'
                    : 'bg-[#192234] border-slate-700/80 text-slate-100 hover:bg-[#202B42]'
                }`}
              >
                <ChevronLeft className="w-6 h-6 stroke-[2.5]" />
                <span className="text-[10px] font-mono font-semibold tracking-wider">LEFT</span>
              </button>

              <button
                type="button"
                aria-label="STOP"
                onClick={() => handleDirectCommand('stop')}
                className={`touch-manipulation ugv-key min-h-[58px] rounded-full border font-display font-bold text-xs tracking-wider flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 cursor-pointer ${
                  display.mode === 'stop'
                    ? 'bg-rose-600 border-rose-400 text-white'
                    : 'bg-rose-950/80 border-rose-500/50 text-rose-200 hover:bg-rose-900/80'
                }`}
              >
                <OctagonX className="w-4 h-4" />
                <span>STOP</span>
              </button>

              <button
                type="button"
                aria-label="RIGHT"
                onClick={() => handleDirectCommand('right')}
                className={`touch-manipulation ugv-key min-h-[58px] rounded-r-[22px] rounded-l-xl border flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 cursor-pointer ${
                  display.mode === 'right'
                    ? 'bg-sky-400 border-sky-300 text-slate-950'
                    : 'bg-[#192234] border-slate-700/80 text-slate-100 hover:bg-[#202B42]'
                }`}
              >
                <ChevronRight className="w-6 h-6 stroke-[2.5]" />
                <span className="text-[10px] font-mono font-semibold tracking-wider">RIGHT</span>
              </button>

              <div />
              <button
                type="button"
                aria-label="BACK"
                onClick={() => handleDirectCommand('back')}
                className={`touch-manipulation ugv-key min-h-[58px] rounded-b-[22px] rounded-t-xl border flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 cursor-pointer ${
                  display.mode === 'back'
                    ? 'bg-amber-400 border-amber-300 text-slate-950'
                    : 'bg-[#192234] border-slate-700/80 text-slate-100 hover:bg-[#202B42]'
                }`}
              >
                <ChevronDown className="w-6 h-6 stroke-[2.5]" />
                <span className="text-[10px] font-mono font-semibold tracking-wider">BACK</span>
              </button>
              <div />
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
