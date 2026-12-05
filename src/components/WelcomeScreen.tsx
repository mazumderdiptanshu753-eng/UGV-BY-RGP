import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { CAR_FIRMWARE_SPECS } from '../types/rover';

interface WelcomeScreenProps {
  onComplete: () => void;
}

const TOTAL_DURATION_MS = 4000;
const FADE_DURATION_MS = 380;

export function WelcomeScreen({ onComplete }: WelcomeScreenProps) {
  const [secondsLeft, setSecondsLeft] = useState(4);
  const [phase, setPhase] = useState<0 | 1 | 2>(0);
  const [isExiting, setIsExiting] = useState(false);

  const completedRef = useRef(false);
  const skipTimerRef = useRef<number | null>(null);

  const finishOnce = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete();
  }, [onComplete]);

  useEffect(() => {
    const tPhase1 = window.setTimeout(() => setPhase(1), 1350);
    const tPhase2 = window.setTimeout(() => setPhase(2), 2850);

    const tSec3 = window.setTimeout(() => setSecondsLeft(3), 1000);
    const tSec2 = window.setTimeout(() => setSecondsLeft(2), 2000);
    const tSec1 = window.setTimeout(() => setSecondsLeft(1), 3000);

    const tExit = window.setTimeout(
      () => setIsExiting(true),
      TOTAL_DURATION_MS - FADE_DURATION_MS
    );
    const tDone = window.setTimeout(() => finishOnce(), TOTAL_DURATION_MS);

    return () => {
      window.clearTimeout(tPhase1);
      window.clearTimeout(tPhase2);
      window.clearTimeout(tSec3);
      window.clearTimeout(tSec2);
      window.clearTimeout(tSec1);
      window.clearTimeout(tExit);
      window.clearTimeout(tDone);
      if (skipTimerRef.current !== null) {
        window.clearTimeout(skipTimerRef.current);
      }
    };
  }, [finishOnce]);

  const handleSkip = () => {
    if (isExiting || completedRef.current) return;
    setIsExiting(true);
    skipTimerRef.current = window.setTimeout(() => finishOnce(), 220);
  };

  const lcdLines: [string, string] =
    phase === 0
      ? ['A PROJECT BY    ', 'C.V RAMAN GROUP ']
      : phase === 1
      ? ['UGV BY RGP      ', 'LOADING....     ']
      : ['SYSTEM READY    ', 'OPENING DRIVE   '];

  return (
    <div
      role="region"
      aria-label="Welcome screen"
      className={`absolute inset-0 z-40 bg-[#0F172A] text-white flex flex-col justify-between p-6 overflow-hidden transition-all duration-300 ease-out ${
        isExiting ? 'opacity-0 scale-[1.02] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle architectural blueprint grid background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-35 welcome-grid-overlay"
      />

      {/* Top row: project credit & skip affordance */}
      <div className="relative z-10 flex items-center justify-between animate-welcome-up">
        <span className="text-xs font-medium tracking-wider text-sky-400">
          {CAR_FIRMWARE_SPECS.projectCredit}
        </span>
        <button
          type="button"
          onClick={handleSkip}
          className="min-h-[44px] px-3 -mr-2 text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1 transition-colors cursor-pointer"
        >
          <span>Skip</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Center hero focal anchor: Precision Smart Car Artwork + Identity + Live Boot LCD */}
      <div className="relative z-10 flex flex-col items-center text-center gap-6 my-auto">
        <div className="w-full max-w-[270px] animate-car-in">
          <svg
            viewBox="0 0 280 124"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-auto"
            aria-hidden="true"
          >
            {/* Ground track line */}
            <line
              x1="18"
              y1="104"
              x2="254"
              y2="104"
              stroke="#334155"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <line
              x1="36"
              y1="104"
              x2="194"
              y2="104"
              stroke="#0284C7"
              strokeWidth="2"
              strokeLinecap="round"
            />

            {/* Main Smart Car Chassis Body */}
            <path
              d="M42 78 L54 50 C57 44 63 40 70 40 L146 40 C154 40 161 44 166 51 L182 65 L206 70 C213 72 218 77 218 84 L218 88 L42 88 Z"
              fill="#1E293B"
              stroke="#38BDF8"
              strokeWidth="2"
              strokeLinejoin="round"
            />

            {/* Cabin / ESP32 Controller Window */}
            <path
              d="M68 48 L142 48 C147 48 152 51 156 55 L166 64 L61 64 Z"
              fill="#0B2A1A"
              stroke="#34D399"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />

            {/* Mini LCD accent lines inside cabin */}
            <line
              x1="76"
              y1="54"
              x2="122"
              y2="54"
              stroke="#6EE7B7"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <line
              x1="76"
              y1="59"
              x2="106"
              y2="59"
              stroke="#34D399"
              strokeWidth="1.5"
              strokeLinecap="round"
              opacity="0.8"
            />

            {/* Ultrasonic Sensor Module Mounted on Front */}
            <rect
              x="212"
              y="68"
              width="12"
              height="16"
              rx="2.5"
              fill="#0284C7"
              stroke="#7DD3FC"
              strokeWidth="1.5"
            />

            {/* Animated Ultrasonic Waves */}
            <g className="animate-sensor-wave">
              <path
                d="M232 69 C237 73 237 79 232 83"
                stroke="#38BDF8"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M241 64 C249 71 249 81 241 88"
                stroke="#38BDF8"
                strokeWidth="1.8"
                strokeLinecap="round"
                opacity="0.7"
              />
              <path
                d="M250 59 C261 69 261 83 250 93"
                stroke="#38BDF8"
                strokeWidth="1.5"
                strokeLinecap="round"
                opacity="0.4"
              />
            </g>

            {/* Bluetooth Signal Arcs Above Roof */}
            <path
              d="M99 28 C105 23 115 23 121 28"
              stroke="#7DD3FC"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <path
              d="M92 21 C102 13 118 13 128 21"
              stroke="#38BDF8"
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.55"
            />

            {/* Rear Wheel */}
            <circle cx="80" cy="88" r="16" fill="#0F172A" stroke="#94A3B8" strokeWidth="3" />
            <circle cx="80" cy="88" r="7" fill="#1E293B" stroke="#38BDF8" strokeWidth="1.8" />
            <circle cx="80" cy="88" r="2.2" fill="#7DD3FC" />

            {/* Front Wheel */}
            <circle cx="178" cy="88" r="16" fill="#0F172A" stroke="#94A3B8" strokeWidth="3" />
            <circle cx="178" cy="88" r="7" fill="#1E293B" stroke="#38BDF8" strokeWidth="1.8" />
            <circle cx="178" cy="88" r="2.2" fill="#7DD3FC" />
          </svg>
        </div>

        {/* Title & Subtitle */}
        <div className="space-y-2 animate-welcome-delay-1">
          <p className="text-xs font-medium tracking-widest text-slate-400">
            Welcome to
          </p>
          <h1 className="font-display font-bold text-3xl tracking-tight text-white">
            UGV BY RGP
          </h1>
          <p className="text-xs text-slate-300 flex items-center justify-center gap-2">
            <span>Version 1.0</span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>Voice Control</span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>Live Display</span>
          </p>
        </div>

        {/* Authentic 16x2 Boot LCD Mirror */}
        <div className="w-full max-w-[272px] bg-[#0B2A1A] border border-emerald-500/40 rounded-xl px-4 py-3 text-left font-mono text-sm leading-relaxed tracking-[0.09em] text-[#6EE7B7] select-none animate-welcome-delay-2">
          <div className="whitespace-pre overflow-hidden">{lcdLines[0]}</div>
          <div className="whitespace-pre overflow-hidden text-[#34D399]">{lcdLines[1]}</div>
        </div>
      </div>

      {/* Bottom 4-second progress bar & countdown */}
      <div className="relative z-10 space-y-2.5 animate-welcome-delay-3">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Starting controller</span>
          <span className="font-mono tabular-nums text-sky-400 font-medium">
            {secondsLeft}s
          </span>
        </div>
        <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
          <div className="h-full w-full bg-sky-500 rounded-full animate-welcome-progress" />
        </div>
      </div>
    </div>
  );
}
