import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient.js';
import { terminalMessageStatus } from '../data/pipelineStages.js';

// Fired after messages are read or sent so badges and lists refresh everywhere.
export const MESSAGES_CHANGED_EVENT = 'resumatch:messages-changed';
const announce = () => window.dispatchEvent(new Event(MESSAGES_CHANGED_EVENT));
export const MAX_MESSAGE_LENGTH = 2000;

let channelSeq = 0;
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
      .subscribe();
    window.addEventListener(MESSAGES_CHANGED_EVENT, refresh);
    window.addEventListener('focus', refresh);
    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener(MESSAGES_CHANGED_EVENT, refresh);
      window.removeEventListener('focus', refresh);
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
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'applications' }, refresh)
      .subscribe();
    window.addEventListener(MESSAGES_CHANGED_EVENT, refresh);
    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener(MESSAGES_CHANGED_EVENT, refresh);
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
export function useThread(applicationId, userId, initialStatus, candidateId = null) {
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
      let query = supabase.from('messages').select('id, read_at')
        .eq('application_id', applicationId).not('read_at', 'is', null);
      query = candidateId ? query.neq('sender_id', candidateId) : query.eq('sender_id', userId);
      const { data } = await query;
      if (cancelled || !data?.length) return;
      const byId = new Map(data.map((item) => [item.id, item.read_at]));
      setMessages((current) => current.map((item) => byId.has(item.id) && item.read_at !== byId.get(item.id)
        ? { ...item, read_at: byId.get(item.id) } : item));
    };
    const receiptTimer = setInterval(refreshReceipts, 30000);
    window.addEventListener('focus', refreshReceipts);

    supabase.from('messages')
      .select('id, application_id, sender_id, recipient_id, body, created_at, read_at')
      .eq('application_id', applicationId)
      .order('created_at', { ascending: true })
      .limit(500)
      .then(({ data, error: loadError }) => {
        if (cancelled) return;
        if (loadError) setError(loadError.message);
        else setMessages(data || []);
        setIsLoading(false);
        markRead();
      });

    const channel = supabase
      .channel(channelName(`thread-${applicationId}`))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `application_id=eq.${applicationId}` }, (payload) => {
        if (activeId.current !== applicationId) return;
        setMessages((current) => (current.some((item) => item.id === payload.new.id) ? current : [...current, payload.new]));
        if (payload.new.recipient_id === userId) markRead();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `application_id=eq.${applicationId}` }, (payload) => {
        if (activeId.current !== applicationId) return;
        setMessages((current) => current.map((item) => item.id === payload.new.id ? { ...item, ...payload.new } : item));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'applications', filter: `id=eq.${applicationId}` }, refreshStatus)
      .subscribe();

    return () => {
      cancelled = true;
      clearInterval(receiptTimer);
      window.removeEventListener('focus', refreshReceipts);
      supabase.removeChannel(channel);
    };
  }, [applicationId, userId, markRead, initialStatus, candidateId]);

  const send = useCallback(async (text) => {
    const body = String(text || '').trim();
    if (!body || !applicationId) return false;
    if (body.length > MAX_MESSAGE_LENGTH) { setError(`Messages can be up to ${MAX_MESSAGE_LENGTH} characters.`); return false; }
    setIsSending(true);
    const { data: application, error: statusError } = await supabase.from('applications')
      .select('status, stage').eq('id', applicationId).maybeSingle();
    if (statusError || !application) { setError('Could not verify the application status. Try again.'); setIsSending(false); return false; }
    setApplicationStatus(application);
    if (terminalMessageStatus(application)) {
      setError(`Messaging is read-only because this application is ${terminalMessageStatus(application)}.`);
      setIsSending(false);
      return false;
    }
    setError('');
    const { data, error: sendError } = await supabase.from('messages')
      .insert({ application_id: applicationId, sender_id: userId, recipient_id: userId, body }) // recipient is set by the database
      .select('id, application_id, sender_id, recipient_id, body, created_at, read_at')
      .single();
    setIsSending(false);
    if (sendError) { setError(sendError.message || 'Message not sent.'); return false; }
    setMessages((current) => (current.some((item) => item.id === data.id) ? current : [...current, data]));
    announce();
    return true;
  }, [applicationId, userId]);

  return { messages, isLoading, error, isSending, send, applicationStatus,
    readOnlyStatus: terminalMessageStatus(typeof applicationStatus === 'string' ? { status: applicationStatus } : applicationStatus) };
}
