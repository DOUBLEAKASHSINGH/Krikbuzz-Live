import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ApiError, sendChatMessage } from '../lib/api';
import type { AuthUser, ChatMessage } from '../types/match';
import { ChatSkeleton, EmptyState, StatusBanner } from './Skeletons';

const MAX_CHAT_LENGTH = 300;

interface ChatTabProps {
  matchId: string;
  messages: readonly ChatMessage[];
  isLoading: boolean;
  loadError: string | null;
  token: string | null;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onMessageSent: (message: ChatMessage) => void;
}

export function ChatTab({
  matchId,
  messages,
  isLoading,
  loadError,
  token,
  user,
  onOpenAuth,
  onMessageSent,
}: ChatTabProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [alert, setAlert] = useState<{
    tone: 'warn' | 'error';
    title: string;
    message: string;
  } | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    const container = listRef.current;
    if (container && stickToBottomRef.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages.length]);

  const handleScroll = () => {
    const container = listRef.current;
    if (!container) {
      return;
    }
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 80;
  };

  const submitMessage = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }

    if (!token || !user) {
      onOpenAuth();
      return;
    }

    setAlert(null);
    setSending(true);
    try {
      const saved = await sendChatMessage(matchId, trimmed, token);
      onMessageSent(saved);
      setText('');
      stickToBottomRef.current = true;
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 429) {
          setAlert({
            tone: 'warn',
            title: 'Slow down a moment',
            message: error.message || 'Rate limit exceeded. Max 5 messages per 10 seconds.',
          });
        } else if (error.status === 422) {
          setAlert({
            tone: 'error',
            title: 'Message blocked by moderation',
            message: error.reason ?? 'Please keep the chat respectful and cricket-focused.',
          });
        } else {
          setAlert({
            tone: 'error',
            title: 'Could not send message',
            message: error.message,
          });
        }
      } else {
        setAlert({
          tone: 'error',
          title: 'Network error',
          message: 'Could not reach chat service. Please try again.',
        });
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitMessage();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submitMessage();
    }
  };

  return (
    <section className="surface-card flex flex-col gap-3 rounded-2xl p-4" aria-labelledby="chat-heading">
      <div className="flex items-center justify-between gap-2">
        <h2 id="chat-heading" className="text-base font-bold tracking-tight">
          Fan Chat
        </h2>
        <span className="text-muted text-xs tabular-nums">Max 5 / 10s</span>
      </div>

      {loadError && <StatusBanner tone="error" title="Chat unavailable" message={loadError} />}

      <div
        ref={listRef}
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-label="Fan chat messages"
        className="flex max-h-[55dvh] min-h-56 flex-col gap-2 overflow-y-auto pr-1"
      >
        {isLoading ? (
          <ChatSkeleton />
        ) : messages.length === 0 ? (
          <EmptyState
            title="Chat is quiet"
            description="Start the conversation with your prediction or cheer for the next boundary."
          />
        ) : (
          messages.map((msg) => {
            const isMine = user?.id === msg.userId;
            return (
              <div
                key={msg.id}
                className={`rounded-2xl px-3.5 py-2.5 text-sm ${
                  isMine ? 'badge-ok ml-6' : 'surface-muted mr-6'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold">{isMine ? 'You' : msg.userName}</span>
                  <time
                    dateTime={msg.createdAt}
                    className="text-[11px] opacity-70 tabular-nums"
                  >
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <p className="mt-1 break-words leading-relaxed">{msg.text}</p>
              </div>
            );
          })
        )}
      </div>

      {alert && (
        <StatusBanner
          tone={alert.tone}
          title={alert.title}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      )}

      {user ? (
        <form onSubmit={handleSubmit} className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3">
          <label htmlFor="chat-input" className="visually-hidden">
            Write a chat message
          </label>
          <textarea
            id="chat-input"
            name="chat"
            rows={2}
            maxLength={MAX_CHAT_LENGTH}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Share your take on the match..."
            className="field-input resize-y rounded-xl px-3 py-2 text-sm"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted text-xs tabular-nums">
              {text.length}/{MAX_CHAT_LENGTH}
            </span>
            <button
              type="submit"
              disabled={sending || text.trim().length === 0}
              className="btn-primary cursor-pointer rounded-xl px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
            >
              {sending ? 'Sending...' : 'Send'}
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={onOpenAuth}
          className="btn-secondary w-full cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold"
        >
          Sign in to join fan chat
        </button>
      )}
    </section>
  );
}
