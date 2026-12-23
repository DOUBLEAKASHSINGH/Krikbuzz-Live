import { useState, type FormEvent } from 'react';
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

  const submitQuestion = async (rawQuestion: string) => {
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
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitQuestion(question);
  };

  return (
    <section className="surface-card flex flex-col gap-4 rounded-2xl p-4" aria-labelledby="ask-heading">
      <div>
        <h2 id="ask-heading" className="text-base font-bold tracking-tight">
          Ask the Match
        </h2>
        <p className="text-muted mt-0.5 text-xs">
          Ask grounded questions about live scores, batters, bowlers, and extras.
        </p>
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

      <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="ask-input" className="visually-hidden">
          Ask a question about this match
        </label>
        <input
          id="ask-input"
          name="question"
          type="text"
          maxLength={240}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about runs, wickets, extras..."
          className="field-input flex-1 rounded-xl px-3.5 py-2.5 text-sm"
        />
        <button
          type="submit"
          disabled={loading || question.trim().length === 0}
          className="btn-primary shrink-0 cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? 'Thinking...' : 'Ask'}
        </button>
      </form>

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
          description="Tap a quick prompt above or type your own question to get a grounded answer."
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
