import type { CommandProtocolMap, ParsedStep } from '../types/rover';

function makeStepId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function extractDurationMs(clause: string): number | undefined {
  const msMatch = clause.match(/(\d+(?:\.\d+)?)\s*(?:ms|millisecond|milliseconds)\b/i);
  if (msMatch) {
    const val = parseFloat(msMatch[1]);
    if (!Number.isNaN(val) && val > 0) return Math.min(30000, Math.round(val));
  }

  const secMatch = clause.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/i);
  if (secMatch) {
    const val = parseFloat(secMatch[1]);
    if (!Number.isNaN(val) && val > 0) return Math.min(30000, Math.round(val * 1000));
  }

  const wordSeconds: Array<[RegExp, number]> = [
    [/\bone\s+(?:sec|second|seconds)\b/i, 1000],
    [/\btwo\s+(?:sec|second|seconds)\b/i, 2000],
    [/\bthree\s+(?:sec|second|seconds)\b/i, 3000],
    [/\bfour\s+(?:sec|second|seconds)\b/i, 4000],
    [/\bfive\s+(?:sec|second|seconds)\b/i, 5000],
  ];
  for (const [pattern, ms] of wordSeconds) {
    if (pattern.test(clause)) return ms;
  }

  return undefined;
}

function parseSingleClause(
  rawClause: string,
  protocol: CommandProtocolMap
): ParsedStep | null {
  const trimmed = rawClause.trim();
  if (!trimmed) return null;

  const text = trimmed.toLowerCase();
  const durationMs = extractDurationMs(text);

  // 1. STOP
  if (/\b(stop|halt|brake|wait|pause)\b/i.test(text)) {
    return {
      id: makeStepId(),
      type: 'stop',
      label: 'STOP',
      payload: protocol.stop,
      rawPhrase: trimmed,
    };
  }

  // 2. LEFT (firmware auto-pivots 360ms and stops)
  if (/\bleft\b/i.test(text)) {
    return {
      id: makeStepId(),
      type: 'left',
      label: 'LEFT',
      payload: protocol.left,
      durationMs,
      rawPhrase: trimmed,
    };
  }

  // 3. RIGHT (firmware auto-pivots 360ms and stops)
  if (/\bright\b/i.test(text)) {
    return {
      id: makeStepId(),
      type: 'right',
      label: 'RIGHT',
      payload: protocol.right,
      durationMs,
      rawPhrase: trimmed,
    };
  }

  // 4. BACK (firmware reverses for 3.5s from STOP)
  if (/\b(back|backward|backwards|reverse|rev)\b/i.test(text)) {
    return {
      id: makeStepId(),
      type: 'back',
      label: 'BACK',
      payload: protocol.back,
      durationMs,
      rawPhrase: trimmed,
    };
  }

  // 5. START (Forward cruising)
  if (/\b(start|forward|go|move|ahead|straight|run|drive)\b/i.test(text)) {
    return {
      id: makeStepId(),
      type: 'start',
      label: 'START',
      payload: protocol.start,
      durationMs,
      rawPhrase: trimmed,
    };
  }

  return null;
}

export function parseRoverCommand(
  input: string,
  protocol: CommandProtocolMap
): ParsedStep[] {
  const trimmed = input.trim();
  if (!trimmed) return [];

  const clauses = trimmed
    .split(/(?:,|;|\bthen\b|\band\b)/i)
    .map((part) => part.trim())
    .filter(Boolean);

  const steps: ParsedStep[] = [];
  for (const clause of clauses) {
    const parsed = parseSingleClause(clause, protocol);
    if (parsed) {
      steps.push(parsed);
    }
  }

  // For multi-step English sequences, apply timings matching the car's firmware
  if (steps.length > 1) {
    for (let i = 0; i < steps.length - 1; i++) {
      const s = steps[i];
      if (!s.durationMs) {
        if (s.type === 'left' || s.type === 'right') {
          s.durationMs = 550;
        } else if (s.type === 'back') {
          s.durationMs = 3600;
        } else if (s.type === 'start') {
          s.durationMs = 1800;
        }
      }
    }
  }

  return steps;
}
