import { useCallback, useEffect, useRef, useState } from 'react';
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
    };
  }, [finishOnce]);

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
      className={`absolute inset-0 z-40 bg-[#080B12] text-slate-100 flex flex-col justify-between px-6 py-5 sm:p-6 safe-top safe-bottom overflow-hidden transition-all duration-300 ease-out ${
        isExiting ? 'opacity-0 scale-[1.02] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Precision grid & studio spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-65 welcome-grid-overlay"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 welcome-spotlight"
      />

      {/* Top row: project credit */}
      <div className="relative z-10 flex flex-col items-center gap-2 pt-1 animate-welcome-up">
        <span className="text-[11px] font-mono font-medium tracking-[0.2em] text-amber-400">
          {CAR_FIRMWARE_SPECS.projectCredit}
        </span>
        <div className="h-px w-16 bg-gradient-to-r from-transparent via-amber-400/50 to-transparent" />
      </div>

      {/* Center focal anchor: Tactile UGV Technical Artwork + Wordmark + Recessed LCD */}
      <div className="relative z-10 flex flex-col items-center text-center gap-4 sm:gap-6 my-auto">
        <div className="w-full max-w-[248px] sm:max-w-[276px] animate-car-in">
          <svg
            viewBox="0 0 280 124"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-auto"
            aria-hidden="true"
          >
            {/* Precision ground baseline */}
            <line
              x1="18"
              y1="104"
              x2="256"
              y2="104"
              stroke="#1E293B"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <line
              x1="36"
              y1="104"
              x2="196"
              y2="104"
              stroke="#F59E0B"
              strokeWidth="2"
              strokeLinecap="round"
            />

            {/* Armored UGV Chassis Silhouette */}
            <path
              d="M40 78 L53 49 C56 43 62 39 70 39 L146 39 C154 39 161 43 166 50 L182 64 L206 69 C213 71 218 76 218 83 L218 88 L40 88 Z"
              fill="#121826"
              stroke="#F59E0B"
              strokeWidth="2"
              strokeLinejoin="round"
            />

            {/* Recessed Cabin / Controller Bay */}
            <path
              d="M67 47 L142 47 C147 47 152 50 156 54 L166 63 L60 63 Z"
              fill="#061D12"
              stroke="#34D399"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />

            {/* Mini LCD lines inside bay */}
            <line
              x1="75"
              y1="53"
              x2="122"
              y2="53"
              stroke="#6EE7B7"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <line
              x1="75"
              y1="58"
              x2="106"
              y2="58"
              stroke="#34D399"
              strokeWidth="1.5"
              strokeLinecap="round"
              opacity="0.8"
            />

            {/* Front Ultrasonic Sensor Module */}
            <rect
              x="212"
              y="67"
              width="12"
              height="16"
              rx="2.5"
              fill="#0F172A"
              stroke="#38BDF8"
              strokeWidth="1.6"
            />

            {/* Animated Ultrasonic Waves */}
            <g className="animate-sensor-wave">
              <path
                d="M232 68 C237 72 237 78 232 82"
                stroke="#38BDF8"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M241 63 C249 70 249 80 241 87"
                stroke="#38BDF8"
                strokeWidth="1.8"
                strokeLinecap="round"
                opacity="0.7"
              />
              <path
                d="M250 58 C261 68 261 82 250 92"
                stroke="#38BDF8"
                strokeWidth="1.5"
                strokeLinecap="round"
                opacity="0.38"
              />
            </g>

            {/* Telemetry Signal Arcs */}
            <path
              d="M99 27 C105 22 115 22 121 27"
              stroke="#FCD34D"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <path
              d="M92 20 C102 12 118 12 128 20"
              stroke="#F59E0B"
              strokeWidth="1.5"
              strokeLinecap="round"
              opacity="0.55"
            />

            {/* Rear Wheel */}
            <circle cx="80" cy="88" r="16" fill="#080B12" stroke="#64748B" strokeWidth="3" />
            <circle cx="80" cy="88" r="7" fill="#121826" stroke="#F59E0B" strokeWidth="1.8" />
            <circle cx="80" cy="88" r="2.2" fill="#FDE68A" />

            {/* Front Wheel */}
            <circle cx="178" cy="88" r="16" fill="#080B12" stroke="#64748B" strokeWidth="3" />
            <circle cx="178" cy="88" r="7" fill="#121826" stroke="#F59E0B" strokeWidth="1.8" />
            <circle cx="178" cy="88" r="2.2" fill="#FDE68A" />
          </svg>
        </div>

        {/* Title & Clean Unboxed Subtitle */}
        <div className="space-y-2 animate-welcome-delay-1">
          <p className="text-[11px] font-mono tracking-[0.26em] text-slate-400">
            WELCOME TO
          </p>
          <h1 className="font-display font-bold text-[34px] leading-none tracking-tight text-white">
            UGV BY RGP
          </h1>
          <p className="text-xs text-slate-400 flex items-center justify-center gap-2 pt-0.5">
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

        {/* Authentic Recessed 16x2 Boot LCD */}
        <div className="w-full max-w-[276px] p-1.5 rounded-xl bg-[#0D131F] border border-slate-700/70 animate-welcome-delay-2">
          <div className="ugv-lcd-screen rounded-lg px-4 py-3 text-left font-mono text-sm leading-relaxed tracking-[0.09em] text-[#6EE7B7] select-none">
            <div className="whitespace-pre overflow-hidden">{lcdLines[0]}</div>
            <div className="whitespace-pre overflow-hidden text-[#34D399]">{lcdLines[1]}</div>
          </div>
        </div>
      </div>

      {/* Bottom 4-second progress bar & tabular countdown */}
      <div className="relative z-10 space-y-2.5 animate-welcome-delay-3">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Starting controller</span>
          <span className="font-mono tabular-nums text-amber-400 font-semibold">
            {secondsLeft}s
          </span>
        </div>
        <div className="h-1.5 w-full bg-slate-800/90 rounded-full overflow-hidden">
          <div className="h-full w-full bg-gradient-to-r from-amber-500 to-sky-400 rounded-full animate-welcome-progress" />
        </div>
      </div>
    </div>
  );
}
