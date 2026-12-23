import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useVoiceInput } from '../hooks/useVoiceInput';
import { ApiError, askMatch } from '../lib/api';
import type { AskAnswer } from '../types/match';
import { EmptyState, StatusBanner } from './Skeletons';

const QUICK_PROMPTS = [
  'Who is the top scorer?',
  'How many extras so far?',
  'Who has the best economy?',
  'What happened in the last over?',
] as const;

interface AskMatchTabProps {
  matchId: string;
  token: string | null;
}

export function AskMatchTab({ matchId, token }: AskMatchTabProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [history, setHistory] = useState<AskAnswer[]>([]);
  const [readAloud, setReadAloud] = useState(false);

  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    return () => {
      if (canSpeak) {
        window.speechSynthesis.cancel();
      }
    };
  }, [canSpeak]);

  const speakAnswer = useCallback(
    (answerText: string) => {
      if (!canSpeak || !readAloud) {
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(answerText);
      utterance.lang = 'en-US';
      window.speechSynthesis.speak(utterance);
    },
    [canSpeak, readAloud],
  );

  const submitQuestion = useCallback(
    async (rawQuestion: string) => {
      const trimmed = rawQuestion.trim();
      if (!trimmed) {
        return;
      }

      setErrorMessage(null);
      setLoading(true);
      try {
        const response = await askMatch(matchId, trimmed, token);
        const entry: AskAnswer = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          question: trimmed,
          answer: response.answer,
          citations: response.citations,
          askedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        setHistory((prev) => [entry, ...prev]);
        setQuestion('');
        speakAnswer(response.answer);
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.status === 404) {
            setErrorMessage(
              'Ask the Match API (/api/matches/:id/ask) is not available on this server yet.',
            );
          } else {
            setErrorMessage(error.message);
          }
        } else {
          setErrorMessage('Unable to reach Ask the Match service right now.');
        }
      } finally {
        setLoading(false);
      }
    },
    [matchId, token, speakAnswer],
  );

  const handleVoiceTranscript = useCallback(
    (transcript: string) => {
      setQuestion(transcript);
      void submitQuestion(transcript);
    },
    [submitQuestion],
  );

  const voice = useVoiceInput(handleVoiceTranscript);

  const handleToggleSpeaker = () => {
    setReadAloud((prev) => {
      const next = !prev;
      if (!next && canSpeak) {
        window.speechSynthesis.cancel();
      }
      return next;
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitQuestion(question);
  };

  return (
    <section className="surface-card flex flex-col gap-4 rounded-2xl p-4" aria-labelledby="ask-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="ask-heading" className="text-base font-bold tracking-tight">
            Ask the Match
          </h2>
          <p className="text-muted mt-0.5 text-xs">
            Ask grounded questions about live scores, batters, bowlers, and extras.
          </p>
        </div>

        {canSpeak && (
          <button
            type="button"
            aria-pressed={readAloud}
            aria-label={readAloud ? 'Turn off read answers aloud' : 'Read answers aloud'}
            onClick={handleToggleSpeaker}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              readAloud ? 'btn-primary' : 'btn-secondary'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              {readAloud ? (
                <>
                  <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                  <path d="M19 5a9 9 0 0 1 0 14" />
                </>
              ) : (
                <path d="M22 9l-6 6M16 9l6 6" />
              )}
            </svg>
            {readAloud ? 'Voice On' : 'Read aloud'}
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2" aria-label="Quick question prompts">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={loading}
            onClick={() => {
              setQuestion(prompt);
              void submitQuestion(prompt);
            }}
            className="btn-secondary cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60"
          >
            {prompt}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex items-stretch gap-2">
        <label htmlFor="ask-input" className="visually-hidden">
          Ask a question about this match
        </label>
        <input
          id="ask-input"
          name="question"
          type="text"
          maxLength={240}
          value={voice.isListening && voice.interimTranscript ? voice.interimTranscript : question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={voice.isListening ? 'Listening...' : 'Ask about runs, wickets, extras...'}
          className="field-input min-w-0 flex-1 rounded-xl px-3.5 py-2.5 text-sm"
        />

        {voice.isSupported && (
          <button
            type="button"
            disabled={loading}
            onClick={() => (voice.isListening ? voice.stopListening() : voice.startListening())}
            aria-pressed={voice.isListening}
            aria-label={voice.isListening ? 'Stop listening' : 'Ask by voice'}
            className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-xl px-3 transition disabled:cursor-not-allowed disabled:opacity-60 ${
              voice.isListening
                ? 'bg-rose-600 text-white ring-2 ring-rose-400 animate-pulse'
                : 'btn-secondary'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10a7 7 0 0 0 14 0" />
              <path d="M12 17v5M8 22h8" />
            </svg>
          </button>
        )}

        <button
          type="submit"
          disabled={loading || question.trim().length === 0}
          className="btn-primary shrink-0 cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? 'Thinking...' : 'Ask'}
        </button>
      </form>

      {voice.isListening && (
        <p className="badge-err rounded-xl px-3 py-2 text-xs font-medium" role="status" aria-live="polite">
          Listening... speak your match question now{voice.interimTranscript ? `: "${voice.interimTranscript}"` : '.'}
        </p>
      )}

      {voice.error && (
        <StatusBanner
          tone="warn"
          title="Voice input issue"
          message={voice.error}
          onDismiss={voice.clearError}
        />
      )}

      {errorMessage && (
        <StatusBanner
          tone="warn"
          title="Could not answer question"
          message={errorMessage}
          onDismiss={() => setErrorMessage(null)}
        />
      )}

      {loading && (
        <div className="surface-muted animate-pulse rounded-2xl p-4" aria-busy="true">
          <div className="h-3 w-1/3 rounded bg-black/10" />
          <div className="mt-2 h-3.5 w-full rounded bg-black/10" />
          <div className="mt-1.5 h-3.5 w-2/3 rounded bg-black/10" />
        </div>
      )}

      {history.length === 0 && !loading ? (
        <EmptyState
          title="Ask anything about the live game"
          description="Tap a quick prompt, use the microphone, or type your own question to get a grounded answer."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {history.map((item) => (
            <article key={item.id} className="surface-muted rounded-2xl p-3.5 text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-semibold">{item.question}</p>
                <span className="text-muted shrink-0 text-[11px] tabular-nums">{item.askedAt}</span>
              </div>
              <p className="mt-2 leading-relaxed">{item.answer}</p>
              {item.citations && item.citations.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {item.citations.map((citation, idx) => (
                    <span
                      key={idx}
                      className="surface-card text-muted rounded-full px-2 py-0.5 text-[11px]"
                    >
                      {citation}
                    </span>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
