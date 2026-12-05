import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceLanguage } from '../types/rover';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

interface UseVoiceControlOptions {
  language: VoiceLanguage;
  continuous: boolean;
  onFinalTranscript: (transcript: string) => void;
}

export function useVoiceControl({
  language,
  continuous,
  onFinalTranscript,
}: UseVoiceControlOptions) {
  const [supported] = useState<boolean>(() => getSpeechRecognitionCtor() !== null);
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [lastFinalText, setLastFinalText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const keepAliveRef = useRef(false);
  const onFinalRef = useRef(onFinalTranscript);
  const continuousRef = useRef(continuous);
  const langRef = useRef(language);

  useEffect(() => {
    onFinalRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  useEffect(() => {
    continuousRef.current = continuous;
  }, [continuous]);

  useEffect(() => {
    langRef.current = language;
  }, [language]);

  const stopListening = useCallback(() => {
    keepAliveRef.current = false;
    setIsListening(false);
    setInterimText('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore already-stopped errors
      }
      recognitionRef.current = null;
    }
  }, []);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Voice recognition is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    setError(null);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
    }

    const recognition = new Ctor();
    recognition.lang = langRef.current;
    recognition.continuous = continuousRef.current;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    keepAliveRef.current = continuousRef.current;

    recognition.onstart = () => {
      setIsListening(true);
      setError(null);
    };

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0]?.transcript?.trim() ?? '';
        if (!transcript) continue;
        if (result.isFinal) {
          setLastFinalText(transcript);
          setInterimText('');
          onFinalRef.current(transcript);
        } else {
          interim += (interim ? ' ' : '') + transcript;
        }
      }
      if (interim) {
        setInterimText(interim);
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'aborted') return;
      if (event.error === 'no-speech') {
        if (!keepAliveRef.current) {
          setError('No speech detected. Speak clearly and try again.');
        }
        return;
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        keepAliveRef.current = false;
        setIsListening(false);
        setError('Microphone permission denied. Allow microphone access in browser settings.');
        return;
      }
      setError(`Voice error: ${event.error}`);
    };

    recognition.onend = () => {
      if (keepAliveRef.current && continuousRef.current) {
        // Restart seamlessly for continuous hands-free driving
        try {
          recognition.lang = langRef.current;
          recognition.start();
          return;
        } catch {
          // Fall through to stop
        }
      }
      setIsListening(false);
      setInterimText('');
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setError('Could not start microphone capture. Please try again.');
      setIsListening(false);
    }
  }, []);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  // If language changes while listening, restart with new locale
  useEffect(() => {
    if (isListening) {
      stopListening();
      const timer = window.setTimeout(() => {
        startListening();
      }, 160);
      return () => window.clearTimeout(timer);
    }
  }, [language]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    return () => {
      keepAliveRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  return {
    supported,
    isListening,
    interimText,
    lastFinalText,
    error,
    startListening,
    stopListening,
    toggleListening,
  };
}
