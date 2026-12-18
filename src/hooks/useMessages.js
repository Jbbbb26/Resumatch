import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient.js';
import { terminalMessageStatus } from '../data/pipelineStages.js';
import { mergeMessages } from '../data/messageSync.js';

// Fired after messages are read or sent so badges and lists refresh everywhere.
export const MESSAGES_CHANGED_EVENT = 'resumatch:messages-changed';
const announce = () => window.dispatchEvent(new Event(MESSAGES_CHANGED_EVENT));
export const MAX_MESSAGE_LENGTH = 2000;

let channelSeq = 0;
let pendingSeq = 0;
// Live "message preview" channels, one per open conversation.
const previewChannels = new Map();
const previewTopic = (applicationId) => `message-preview:${applicationId}`;
const PREVIEW_TTL_MS = 15_000;
const channelName = (prefix) => `${prefix}-${Date.now()}-${(channelSeq += 1)}`;

/** Live count of unread messages for the header badge. */
export function useUnreadMessageCount(userId) {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase.rpc('unread_message_count');
    if (!error) setCount(Number(data) || 0);
  }, [userId]);

  useEffect(() => {
    if (!userId) { setCount(0); return undefined; }
    refresh();
    const channel = supabase
      .channel(channelName(`unread-${userId}`))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, refresh)
      .subscribe((status) => { if (status === 'SUBSCRIBED') refresh(); });
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 10000);
    window.addEventListener(MESSAGES_CHANGED_EVENT, refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
      window.removeEventListener(MESSAGES_CHANGED_EVENT, refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refresh, userId]);

  return count;
}

/** The signed-in user's conversations (newest first), kept up to date. */
export function useConversations(userId) {
  const [conversations, setConversations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!userId) return;
    const { data, error: loadError } = await supabase.rpc('list_conversations');
    if (loadError) setError(loadError.message);
    else { setError(''); setConversations(data || []); }
    setIsLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!userId) return undefined;
    refresh();
    const channel = supabase
      .channel(channelName(`conversations-${userId}`))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'applications' }, refresh)
      .subscribe((status) => { if (status === 'SUBSCRIBED') refresh(); });
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 10000);
    window.addEventListener(MESSAGES_CHANGED_EVENT, refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
      window.removeEventListener(MESSAGES_CHANGED_EVENT, refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refresh, userId]);

  return { conversations, isLoading, error, refresh };
}

/** Header info for one conversation, even before its first message. */
export async function fetchConversation(applicationId) {
  const { data, error } = await supabase.rpc('list_conversations', { p_application_id: applicationId });
  if (error) throw error;
  return (data || [])[0] || null;
}

/** Messages in one conversation, live, with send and auto mark-as-read. */
export function useThread(applicationId, userId, initialStatus) {
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [applicationStatus, setApplicationStatus] = useState(initialStatus || '');
  const activeId = useRef(applicationId);

  const markRead = useCallback(async () => {
    if (!applicationId) return;
    const { data } = await supabase.rpc('mark_conversation_read', { p_application_id: applicationId });
    if (Number(data) > 0) announce();
  }, [applicationId]);

  useEffect(() => {
    activeId.current = applicationId;
    setMessages([]);
    setError('');
    setApplicationStatus(initialStatus || '');
    if (!applicationId || !userId) { setIsLoading(false); return undefined; }
    setIsLoading(true);
    let cancelled = false;

    const refreshStatus = async () => {
      const { data, error: statusError } = await supabase.from('applications')
        .select('status, stage').eq('id', applicationId).maybeSingle();
      if (cancelled) return;
      if (statusError) setError(statusError.message);
      else if (data) setApplicationStatus(data);
    };
    refreshStatus();
    const refreshReceipts = async () => {
      if (document.hidden) return;
      const { data } = await supabase.from('messages').select('id, read_at')
        .eq('application_id', applicationId).eq('sender_id', userId).not('read_at', 'is', null);
      if (cancelled || !data?.length) return;
      const byId = new Map(data.map((item) => [item.id, item.read_at]));
      setMessages((current) => current.map((item) => byId.has(item.id) && item.read_at !== byId.get(item.id)
        ? { ...item, read_at: byId.get(item.id) } : item));
    };
    const syncMessages = async (limit = 50, initial = false) => {
      const { data, error: loadError } = await supabase.from('messages')
        .select('id, application_id, sender_id, recipient_id, body, created_at, read_at')
        .eq('application_id', applicationId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (cancelled) return;
      if (loadError) {
        if (initial) setError(loadError.message);
      } else {
        setMessages((current) => mergeMessages(current.filter((message) => !((message.pending || message.preview)
          && (data || []).some((row) => row.sender_id === message.sender_id && row.body === message.body))), data || []));
        if (!document.hidden && data?.some((message) => message.recipient_id === userId && !message.read_at)) markRead();
      }
      if (initial) setIsLoading(false);
    };
    const resumeSync = () => {
      if (document.hidden) return;
      syncMessages();
      refreshReceipts();
      markRead();
    };
    const pollTimer = setInterval(() => { if (!document.hidden) syncMessages(); }, 5000);
    const receiptTimer = setInterval(refreshReceipts, 30000);
    window.addEventListener('focus', resumeSync);
    document.addEventListener('visibilitychange', resumeSync);

    const channel = supabase
      .channel(channelName(`thread-${applicationId}`))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `application_id=eq.${applicationId}` }, (payload) => {
        if (activeId.current !== applicationId) return;
        // The live copy of our own message can arrive before the insert reply: replace the "Sending…" copy.
        setMessages((current) => mergeMessages(current.filter((message) => !((message.pending || message.preview)
          && message.sender_id === payload.new.sender_id && message.body === payload.new.body)), [payload.new]));
        if (payload.new.recipient_id === userId && !document.hidden) markRead();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `application_id=eq.${applicationId}` }, (payload) => {
        if (activeId.current !== applicationId) return;
        setMessages((current) => mergeMessages(current, [payload.new]));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'applications', filter: `id=eq.${applicationId}` }, refreshStatus)
      .subscribe((status) => { if (status === 'SUBSCRIBED') syncMessages(); });
    syncMessages(500, true);

    // Fast path: the sender also pushes the message over the live connection,
    // so it shows here without waiting for the database change feed. It is
    // display-only until the saved row arrives (or it is withdrawn / expires).
    const dropPreview = (clientId) => setMessages((current) => current.filter((item) => item.clientId !== clientId || !item.preview));
    const preview = supabase
      .channel(previewTopic(applicationId), { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'message' }, ({ payload }) => {
        if (activeId.current !== applicationId || !payload?.clientId || payload.sender_id === userId) return;
        if (payload.kind === 'retract') { dropPreview(payload.clientId); return; }
        if (payload.kind === 'saved' && payload.message?.id) {
          setMessages((current) => mergeMessages(current.filter((item) => item.clientId !== payload.clientId || !item.preview), [payload.message]));
          if (!document.hidden) markRead();
          return;
        }
        const body = String(payload.body || '').slice(0, MAX_MESSAGE_LENGTH);
        if (!body) return;
        setMessages((current) => (current.some((item) => item.clientId === payload.clientId) ? current : mergeMessages(current, [{
          id: `preview-${payload.clientId}`, clientId: payload.clientId, preview: true,
          application_id: applicationId, sender_id: payload.sender_id, recipient_id: userId,
          body, created_at: payload.created_at || new Date().toISOString(), read_at: null,
        }])));
        setTimeout(() => { if (!cancelled) dropPreview(payload.clientId); }, PREVIEW_TTL_MS);
      })
      .subscribe();
    previewChannels.set(applicationId, preview);

    return () => {
      cancelled = true;
      previewChannels.delete(applicationId);
      supabase.removeChannel(preview);
      clearInterval(pollTimer);
      clearInterval(receiptTimer);
      window.removeEventListener('focus', resumeSync);
      document.removeEventListener('visibilitychange', resumeSync);
      supabase.removeChannel(channel);
    };
  }, [applicationId, userId, markRead, initialStatus]);

  const statusRef = useRef(applicationStatus);
  statusRef.current = applicationStatus;

  // One round trip: the database trigger (guard_terminal_application_messages)
  // already refuses messages on closed applications, so there is no separate
  // status check first. The message shows at once as "Sending…" and is
  // swapped for the saved row when the insert returns.
  const send = useCallback(async (text) => {
    const body = String(text || '').trim();
    if (!body || !applicationId) return false;
    if (body.length > MAX_MESSAGE_LENGTH) { setError(`Messages can be up to ${MAX_MESSAGE_LENGTH} characters.`); return false; }
    const known = statusRef.current;
    const closed = terminalMessageStatus(typeof known === 'string' ? { status: known } : known);
    if (closed) { setError(`Messaging is read-only because this application is ${closed}.`); return false; }
    setError('');
    setIsSending(true);
    const clientId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${(pendingSeq += 1)}`;
    const tempId = `pending-${clientId}`;
    const createdAt = new Date().toISOString();
    setMessages((current) => mergeMessages(current, [{
      id: tempId, application_id: applicationId, sender_id: userId, recipient_id: null,
      body, created_at: createdAt, read_at: null, pending: true,
    }]));
    const preview = previewChannels.get(applicationId);
    const push = (payload) => preview?.send({ type: 'broadcast', event: 'message', payload: { clientId, sender_id: userId, ...payload } })
      .catch(() => {});
    push({ kind: 'preview', body, created_at: createdAt });
    const { data, error: sendError } = await supabase.from('messages')
      .insert({ application_id: applicationId, sender_id: userId, recipient_id: userId, body }) // recipient is set by the database
      .select('id, application_id, sender_id, recipient_id, body, created_at, read_at')
      .single();
    setIsSending(false);
    if (sendError) {
      push({ kind: 'retract' });
      setMessages((current) => current.filter((message) => message.id !== tempId));
      if (/read-only/i.test(sendError.message || '')) {
        const { data: application } = await supabase.from('applications')
          .select('status, stage').eq('id', applicationId).maybeSingle();
        if (application) setApplicationStatus(application);
        const status = terminalMessageStatus(application);
        setError(status ? `Messaging is read-only because this application is ${status}.` : sendError.message);
      } else {
        setError(sendError.message || 'Message not sent.');
      }
      return false;
    }
    push({ kind: 'saved', message: data });
    setMessages((current) => mergeMessages(current.filter((message) => message.id !== tempId), [data]));
    announce();
    return true;
  }, [applicationId, userId]);

  return { messages, isLoading, error, isSending, send, applicationStatus,
    readOnlyStatus: terminalMessageStatus(typeof applicationStatus === 'string' ? { status: applicationStatus } : applicationStatus) };
}
