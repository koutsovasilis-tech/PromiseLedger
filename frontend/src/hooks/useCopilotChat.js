import { useCallback, useEffect, useRef, useState } from 'react';
import { sendChat } from '../lib/api';
import { localReply } from '../lib/copilot';

const WELCOME = {
  id: 'welcome',
  role: 'assistant',
  content: 'Hi, I\'m your Voyage Copilot. I can see the route you have planned: ask me to compare profiles, explain weather or check a detour.',
};
const HISTORY_LIMIT = 10;
const OFFLINE_STATUSES = [0, 404, 405]; // unreachable / endpoint not implemented yet

/**
 * Conversation state + the modular `sendMessage` handler.
 * `getContext()` is called at send time, so every request carries the route the user is looking at *now*.
 *
 *   sendMessage(text) -> POST CHAT_PATH { question, history, context } -> { answer }
 *
 * If the backend is unreachable the reply is generated locally from the same context and flagged
 * `source: 'local'`, so the panel stays useful during development.
 */
export function useCopilotChat(getContext) {
  const [messages, setMessages] = useState([WELCOME]);
  const [typing, setTyping] = useState(false);
  const [online, setOnline] = useState(true);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const busyRef = useRef(false);
  const abortRef = useRef(null);
  const seq = useRef(0);

  useEffect(() => () => abortRef.current?.abort(), []);

  const push = useCallback((msg) => setMessages((m) => [...m, { id: `m${++seq.current}`, ...msg }]), []);

  const sendMessage = useCallback(
    async (raw) => {
      const text = raw.trim();
      if (!text || busyRef.current) return;
      busyRef.current = true;

      const history = messagesRef.current
        .filter((m) => m.id !== 'welcome' && !m.error)
        .slice(-HISTORY_LIMIT)
        .map(({ role, content }) => ({ role, content }));
      const context = getContext();

      push({ role: 'user', content: text });
      setTyping(true);

      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const data = await sendChat({ question: text, history, context }, { signal: controller.signal });
        const answer = data?.answer ?? data?.reply ?? data?.message;
        if (!answer) throw new Error('The assistant returned an empty answer.');
        setOnline(true);
        push({ role: 'assistant', content: answer });
      } catch (err) {
        if (err.name === 'AbortError') return;
        if (OFFLINE_STATUSES.includes(err.status)) {
          await new Promise((r) => setTimeout(r, 500)); // let the typing indicator register
          setOnline(false);
          push({ role: 'assistant', content: localReply(text, context), source: 'local' });
        } else {
          push({ role: 'assistant', content: err.message || 'Something went wrong. Try again.', error: true });
        }
      } finally {
        busyRef.current = false;
        setTyping(false);
      }
    },
    [getContext, push],
  );

  return { messages, typing, online, sendMessage };
}
