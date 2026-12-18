import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getCurrentUser, logoutUser } from '../../data/services/authService';
import { TopHeader } from '../components/TopHeader';
import { MAX_MESSAGE_LENGTH, fetchConversation, useConversations, useThread } from '../../hooks/useMessages';
import { isOwnMessage } from '../../data/messageSync';
import { usePipeline } from '../../hooks/usePipeline';
import { buildPositionSummaries } from '../../data/messagePositions';
import { PositionApplicantsPanel } from '../components/messages/PositionApplicantsPanel';
import { useTheme } from '../../hooks/useTheme';
import { messageDivider, seenAgo } from '../../data/messageTime';
import { supabase } from '../../../supabaseClient.js';


const timeLabel = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const days = (now - date) / 86400000;
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: 'short' });
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};
const dayLabel = (iso) => {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
};
const initialsOf = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || '?';
const statusLabel = (status) => (status === 'Rejected' ? 'Not selected' : status || 'Applied');

function ConversationList({ conversations, positions, selectedId, selectedJobId, onSelect, onSelectJob, isLoading, positionsLoading, error, positionsError, isDarkMode, role, userId }) {
  const [query, setQuery] = useState('');
  const [matchingMessages, setMatchingMessages] = useState(new Map());
  const [searchError, setSearchError] = useState('');
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const search = query.trim().toLowerCase();
  useEffect(() => {
    if (!userId || !search) { setMatchingMessages(new Map()); setSearchError(''); return undefined; }
    setMatchingMessages(new Map());
    let cancelled = false;
    const timer = setTimeout(async () => {
      const literal = search.replace(/[\\%_]/g, '\\$&');
      const { data, error: lookupError } = await supabase.from('messages')
        .select('application_id,body')
        .ilike('body', `%${literal}%`)
        .order('created_at', { ascending: false })
        .limit(100);
      if (cancelled) return;
      setSearchError(lookupError ? 'Message search is unavailable right now.' : '');
      const matches = new Map();
      for (const item of data || []) if (!matches.has(item.application_id)) matches.set(item.application_id, item.body);
      setMatchingMessages(matches);
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search, userId]);
  const threads = role === 'recruiter' ? conversations.filter((item) => item.last_message_at) : conversations;
  const visible = threads.filter((item) => `${item.other_name} ${item.job_title}`.toLowerCase().includes(search)
    || matchingMessages.has(item.application_id));
  const visiblePositions = positions.filter((item) => item.title.toLowerCase().includes(search));
  return (
    <div className="flex min-h-0 flex-col">
      <div className={`border-b p-4 ${isDarkMode ? 'border-white/5' : 'border-slate-200'}`}>
        <h1 className={`mb-3 font-serif text-2xl font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Messages</h1>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={role === 'recruiter' ? 'Search positions, people, or messages' : 'Search conversations or messages'} aria-label={role === 'recruiter' ? 'Search positions, people, or messages' : 'Search conversations or messages'}
          className={`w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-[#ea6036] ${isDarkMode ? 'border-white/10 bg-[#0a121c] text-white' : 'border-slate-300 bg-white text-slate-900'}`} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {searchError && <p role="alert" className="px-4 py-2 text-xs text-red-500">{searchError}</p>}
        {role === 'recruiter' && (
          <section aria-label="Positions" className={`border-b py-3 ${isDarkMode ? 'border-white/10' : 'border-slate-200'}`}>
            <h2 className={`px-4 pb-2 text-[11px] font-bold uppercase tracking-wider ${muted}`}>Positions</h2>
            {positionsError && <p className="px-4 py-2 text-xs text-red-500">Couldn't refresh positions: {positionsError}</p>}
            {positionsLoading ? <p className={`px-4 py-2 text-xs ${muted}`}>Loading positions…</p>
              : visiblePositions.length === 0 ? <p className={`px-4 py-2 text-xs ${muted}`}>{positions.length ? 'No positions match your search.' : 'No job positions yet.'}</p>
              : <ul>{visiblePositions.map((job) => (
                <li key={job.id}>
                  <button type="button" onClick={() => onSelectJob(job.id)} aria-current={job.id === selectedJobId && !selectedId ? 'page' : undefined}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left ${job.id === selectedJobId && !selectedId ? (isDarkMode ? 'bg-[#ea6036]/10' : 'bg-orange-50') : (isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50')}`}>
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isDarkMode ? 'bg-[#27344a] text-slate-200' : 'bg-slate-100 text-slate-600'}`} aria-hidden="true">
                      <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2m-13 2h18v10a2 2 0 01-2 2H5a2 2 0 01-2-2V9zm0 4a22 22 0 0018 0" /></svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm font-semibold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{job.title}</span>
                      <span className={`block text-xs ${muted}`}>{job.applicantCount} applicant{job.applicantCount === 1 ? '' : 's'}{job.is_archived ? ' · Archived' : ''}</span>
                    </span>
                    {job.unreadCount > 0 && <span aria-label={`${job.unreadCount} unread messages`} className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ea6036] px-1.5 text-[10px] font-bold text-white">{job.unreadCount}</span>}
                  </button>
                </li>
              ))}</ul>}
          </section>
        )}
        {role === 'recruiter' && <h2 className={`px-4 pb-2 pt-4 text-[11px] font-bold uppercase tracking-wider ${muted}`}>Conversations</h2>}
        {error ? <p className="p-4 text-sm text-red-500">Couldn't load conversations: {error}</p>
          : isLoading ? <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <div key={i} className={`h-16 animate-pulse rounded-xl ${isDarkMode ? 'bg-white/5' : 'bg-slate-100'}`} />)}</div>
          : visible.length === 0 ? (
            <p className={`p-6 text-center text-sm ${muted}`}>
              {threads.length ? 'No conversations match your search.'
                : role === 'recruiter'
                  ? 'No messages yet. Open a position and choose an applicant to message.'
                  : 'No messages yet. Open one of your applications and choose "Message recruiter".'}
            </p>
          ) : (
            <ul>
              {visible.map((item) => {
                const active = item.application_id === selectedId;
                const unread = item.unread_count > 0;
                return (
                  <li key={item.application_id}>
                    <button type="button" onClick={() => onSelect(item.application_id)} aria-current={active ? 'true' : undefined}
                      className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors ${active ? (isDarkMode ? 'bg-[#ea6036]/10' : 'bg-orange-50') : (isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50')}`}>
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ea6036] text-xs font-bold text-white">{initialsOf(item.other_name)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={`truncate text-sm ${unread ? 'font-bold' : 'font-semibold'} ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{item.other_name}</span>
                          <span className={`shrink-0 text-[11px] ${unread ? 'font-bold text-[#ea6036]' : muted}`}>{timeLabel(item.last_message_at)}</span>
                        </span>
                        <span className={`block truncate text-xs ${muted}`}>{item.job_title}</span>
                        <span className="mt-0.5 flex items-center gap-2">
                          <span className={`min-w-0 flex-1 truncate text-xs ${unread ? (isDarkMode ? 'font-semibold text-slate-100' : 'font-semibold text-slate-800') : muted}`}>
                            {matchingMessages.get(item.application_id) || item.last_message || 'No messages yet'}
                          </span>
                          {unread && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ea6036] px-1.5 text-[10px] font-bold text-white">{item.unread_count}</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
      </div>
    </div>
  );
}

function Thread({ conversation, userId, isDarkMode, onBack, onPosition, positionId }) {
  const { messages, isLoading, error, isSending, send, applicationStatus, readOnlyStatus } = useThread(
    conversation?.application_id, userId, conversation?.application_status);
  const [draft, setDraft] = useState('');
  const bottomRef = useRef(null);
  const scrollRef = useRef(null);
  const stickToBottomRef = useRef(true);
  const inputRef = useRef(null);
  const [now, setNow] = useState(Date.now());
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-500';

  useEffect(() => {
    if (stickToBottomRef.current && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length, conversation?.application_id]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => { stickToBottomRef.current = true; setDraft(''); inputRef.current?.focus(); }, [conversation?.application_id]);

  const submit = async (event) => {
    event?.preventDefault();
    if (!draft.trim() || isSending || readOnlyStatus) return;
    const text = draft;
    setDraft('');
    const ok = await send(text);
    if (!ok) setDraft((current) => current || text);
    inputRef.current?.focus();
  };

  const applicationLink = conversation.my_role === 'candidate'
    ? `/candidate-dashboard?application=${conversation.application_id}`
    : '/recruiter-dashboard?view=pipeline';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className={`flex min-w-0 items-center gap-2 border-b px-3 py-3 sm:gap-3 sm:px-4 ${isDarkMode ? 'border-white/5' : 'border-slate-200'}`}>
        <button type="button" onClick={onBack} aria-label="Back to conversations" className={`rounded-lg p-1.5 md:hidden ${isDarkMode ? 'text-slate-300 hover:bg-white/10' : 'text-slate-600 hover:bg-slate-100'}`}>
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" /></svg>
        </button>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ea6036] text-xs font-bold text-white sm:h-10 sm:w-10">{initialsOf(conversation.other_name)}</span>
        <div className="min-w-0 flex-1">
          <p className={`truncate text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{conversation.other_name}</p>
          <p className={`truncate text-xs ${muted}`}>
            {conversation.job_title} · <span className="font-semibold">{statusLabel(applicationStatus?.status || applicationStatus)}</span>
          </p>
        </div>
        {conversation.my_role === 'recruiter' && positionId
          ? <button type="button" onClick={() => onPosition(positionId)} className="max-w-[90px] shrink-0 text-right text-xs font-bold text-[#ea6036] hover:underline sm:max-w-none">View position</button>
          : <Link to={applicationLink} className="max-w-[90px] shrink-0 text-right text-xs font-bold text-[#ea6036] hover:underline sm:max-w-none">
            {conversation.my_role === 'candidate' ? 'View application' : 'Open pipeline'}
          </Link>}
      </header>

      <div ref={scrollRef} onScroll={() => {
        const element = scrollRef.current;
        if (element) stickToBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
      }} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-4" aria-live="polite">
        {isLoading ? <p className={`text-center text-sm ${muted}`}>Loading messages…</p>
          : messages.length === 0 ? (
            <p className={`mx-auto mt-10 max-w-sm text-center text-sm ${muted}`}>
              Start the conversation about <strong>{conversation.job_title}</strong>. {conversation.my_role === 'candidate' ? 'The recruiter' : 'The candidate'} will see your message in their Messages.
            </p>
          ) : messages.map((message, index) => {
            const mine = isOwnMessage(message, userId);
            const divider = messageDivider(messages[index - 1]?.created_at, message.created_at);
            const latestReadMine = mine && message.read_at && !messages.slice(index + 1).some((later) =>
              isOwnMessage(later, userId) && later.read_at);
            return (
              <div key={message.id}>
                {divider && <div className={`my-4 flex items-center gap-3 text-center text-[11px] font-semibold ${muted}`}><span className={`h-px flex-1 ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} /><time dateTime={message.created_at}>{divider === 'day' ? `${dayLabel(message.created_at)} · ` : ''}{new Date(message.created_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time><span className={`h-px flex-1 ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} /></div>}
                <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-sm ${mine
                    ? 'rounded-br-md bg-[#ea6036] text-white'
                    : (isDarkMode ? 'rounded-bl-md bg-[#1a2636] text-slate-100' : 'rounded-bl-md bg-slate-100 text-slate-800')}`}>
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                    <p className={`mt-1 text-right text-[10px] ${mine ? 'text-white/75' : muted}`}>
                      {new Date(message.created_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
                {mine && (message.pending
                  ? <p className={`mt-1 text-right text-[11px] ${muted}`}>Sending…</p>
                  : <p className={`mt-1 flex items-center justify-end gap-1 text-[11px] ${message.read_at ? 'text-[#ea6036]' : muted}`} aria-label={message.read_at ? seenAgo(message.read_at, now) : 'Sent'}>
                    <span aria-hidden="true">{message.read_at ? '✓✓' : '✓'}</span>{latestReadMine && <span>{seenAgo(message.read_at, now)}</span>}
                  </p>)}
              </div>
            );
          })}
        <div ref={bottomRef} />
      </div>

      {readOnlyStatus ? <div role="status" className={`mt-auto shrink-0 border-t p-4 text-sm ${isDarkMode ? 'border-white/5 bg-[#101924] text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
        Messaging is read-only because this application is {readOnlyStatus}. Previous messages remain available above.
      </div> : <form onSubmit={submit} className={`mt-auto shrink-0 border-t p-3 ${isDarkMode ? 'border-white/5' : 'border-slate-200'}`}>
        {error && <p role="alert" className="mb-2 text-xs text-red-500">{error}</p>}
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) submit(event); }}
            rows={Math.min(5, Math.max(1, draft.split('\n').length))}
            maxLength={MAX_MESSAGE_LENGTH}
            placeholder="Write a message…"
            aria-label="Message"
            className={`max-h-40 min-h-[42px] flex-1 resize-none rounded-xl border px-3 py-2.5 text-sm outline-none focus:border-[#ea6036] ${isDarkMode ? 'border-white/10 bg-[#0a121c] text-white' : 'border-slate-300 bg-white text-slate-900'}`}
          />
          <button type="submit" disabled={!draft.trim() || isSending}
            className="h-[42px] shrink-0 rounded-xl bg-[#ea6036] px-4 text-sm font-bold text-white hover:bg-[#d8552e] disabled:cursor-not-allowed disabled:opacity-50">
            {isSending ? 'Sending…' : 'Send'}
          </button>
        </div>
        <p className={`mt-1 text-[11px] ${muted}`}>
          Enter to send · Shift+Enter for a new line{draft.length > MAX_MESSAGE_LENGTH - 200 ? ` · ${MAX_MESSAGE_LENGTH - draft.length} characters left` : ''}
        </p>
      </form>}
    </div>
  );
}

export default function MessagesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('application');
  const [user, setUser] = useState(null);
  const selectedJobId = user?.role === 'recruiter' ? searchParams.get('job') : null;
  const [isDarkMode, setIsDarkMode] = useTheme();
  const [extraConversation, setExtraConversation] = useState(null);
  const [selectError, setSelectError] = useState('');
  const { conversations, isLoading, error } = useConversations(user?.id);
  const pipeline = usePipeline(user?.role === 'recruiter' ? user.id : null,
    { showArchived: true });

  const positions = useMemo(() => buildPositionSummaries(pipeline.jobs, pipeline.allApplications, conversations),
    [pipeline.jobs, pipeline.allApplications, conversations]);
  const selectedJob = pipeline.jobs.find((job) => job.id === selectedJobId);
  const threadJobId = selectedJobId || pipeline.allApplications.find((item) => item.id === selectedId)?.job_id;

  useEffect(() => {
    document.title = 'Messages | ResuMatch';
    getCurrentUser().then(async (response) => {
      if (!response.success || !response.data) { navigate('/login', { replace: true }); return; }
      const meta = response.data.user_metadata || {};
      const name = (meta.full_name || meta.name || response.data.email?.split('@')[0] || 'User').trim();
      const parts = name.split(/\s+/);
      setUser({
        id: response.data.id,
        name,
        email: response.data.email,
        role: meta.role,
        initials: (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name.slice(0, 2)).toUpperCase(),
      });
    });
  }, [navigate]);

  const selected = useMemo(() => conversations.find((item) => item.application_id === selectedId)
    || (extraConversation?.application_id === selectedId ? extraConversation : null), [conversations, extraConversation, selectedId]);

  // A conversation opened from an application may have no messages yet.
  useEffect(() => {
    if (!user?.id || !selectedId || isLoading) return;
    if (conversations.some((item) => item.application_id === selectedId)) return;
    if (extraConversation?.application_id === selectedId) return;
    setSelectError('');
    fetchConversation(selectedId)
      .then((conversation) => {
        if (conversation) setExtraConversation(conversation);
        else setSelectError('This conversation is not available.');
      })
      .catch((err) => setSelectError(err.message || 'This conversation is not available.'));
  }, [conversations, extraConversation, isLoading, selectedId, user?.id]);

  const dashboard = user?.role === 'recruiter' ? '/recruiter-dashboard' : '/candidate-dashboard';
  const select = (applicationId) => setSearchParams(applicationId ? { application: applicationId } : {});
  const selectJob = (jobId) => setSearchParams(jobId ? { job: jobId } : {});
  const messageApplicant = (applicationId, jobId) => setSearchParams({ job: jobId, application: applicationId });
  const backFromThread = () => setSearchParams(selectedJobId ? { job: selectedJobId } : {});

  if (!user) {
    return <div role="status" className={`flex min-h-screen items-center justify-center text-sm ${isDarkMode ? 'bg-[#090e15] text-slate-300' : 'bg-slate-50 text-slate-500'}`}>Loading messages…</div>;
  }

  return (
    <div className={`flex h-dvh flex-col ${isDarkMode ? 'bg-[#090e15] text-slate-200' : 'bg-slate-50 text-slate-700'}`}>
      <TopHeader
        user={user}
        isDarkMode={isDarkMode}
        toggleTheme={() => setIsDarkMode((value) => !value)}
        openProfile={() => navigate(dashboard)}
        logout={async () => { const result = await logoutUser(); if (result.success) navigate('/login'); }}
        onHome={() => navigate(dashboard)}
        onNotificationSelect={(notification) => notification?.type === 'new_message' && notification.application_id
          ? select(notification.application_id) : navigate(user.role === 'recruiter' || !notification?.application_id
          ? dashboard : `/candidate-dashboard?application=${notification.application_id}`)}
      />
      <main className="mx-auto flex min-h-0 w-full max-w-[1200px] flex-1 p-0 sm:p-4">
        <div className={`grid h-full min-h-0 w-full overflow-hidden border sm:rounded-2xl md:grid-cols-[320px_minmax(0,1fr)] ${isDarkMode ? 'border-white/5 bg-[#121b27]' : 'border-slate-200 bg-white shadow-sm'}`}>
          <aside className={`min-h-0 md:flex md:flex-col md:border-r ${selectedId || selectedJobId ? 'hidden' : 'flex flex-col'} ${isDarkMode ? 'border-white/5' : 'border-slate-200'}`}>
            <ConversationList conversations={conversations} positions={positions} selectedId={selectedId} selectedJobId={selectedJobId}
              onSelect={select} onSelectJob={selectJob} isLoading={isLoading} positionsLoading={pipeline.loading}
              error={error} positionsError={pipeline.error} isDarkMode={isDarkMode} role={user.role} userId={user.id} />
          </aside>
          <section className={`h-full min-h-0 flex-col ${selectedId || selectedJobId ? 'flex' : 'hidden md:flex'}`}>
            {selected ? (
              <Thread conversation={selected} userId={user.id} isDarkMode={isDarkMode} onBack={backFromThread}
                positionId={threadJobId} onPosition={selectJob} />
            ) : selectedId && selectError ? (
              <div className="m-auto max-w-sm p-6 text-center text-sm">
                <p className="text-red-500">{selectError}</p>
                <button type="button" onClick={backFromThread} className="mt-3 font-semibold text-[#ea6036] hover:underline">Back to {selectedJobId ? 'position' : 'conversations'}</button>
              </div>
            ) : selectedId ? (
              <p className={`m-auto text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Loading conversation…</p>
            ) : selectedJob ? (
              <PositionApplicantsPanel key={selectedJob.id} job={selectedJob} applications={pipeline.allApplications}
                loading={pipeline.loading} error={pipeline.error} refetch={pipeline.refetch}
                moveCandidate={pipeline.moveCandidate} updateInterview={pipeline.updateInterview} saveNotes={pipeline.saveNotes}
                onMessage={messageApplicant} onBack={() => selectJob(null)} isDarkMode={isDarkMode} />
            ) : selectedJobId ? (
              <div className={`m-auto p-6 text-center text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {pipeline.loading ? 'Loading position…' : 'This position is not available.'}
                {!pipeline.loading && <button type="button" onClick={() => selectJob(null)} className="ml-2 font-bold text-[#ea6036]">Back</button>}
              </div>
            ) : (
              <div className={`m-auto max-w-xs p-6 text-center text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                <svg className="mx-auto mb-3 h-10 w-10 opacity-60" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M8 10h8M8 14h5m-9 6l3.2-2.4A2 2 0 018.4 17H19a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v14z" /></svg>
                {user.role === 'recruiter' ? 'Choose a position to review applicants or a conversation to reply.' : 'Choose a conversation to read and reply.'}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
