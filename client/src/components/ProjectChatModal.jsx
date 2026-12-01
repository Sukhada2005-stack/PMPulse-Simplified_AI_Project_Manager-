import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Draggable from 'react-draggable';
import {
  MessageSquare,
  Calendar,
  Clock,
  Video,
  MapPin,
  Send,
  Plus,
  Users,
  X,
  Sparkles,
  ChevronDown,
  ArrowDown,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  FolderGit2,
  CalendarPlus,
  Maximize2,
  Minimize2,
  Info,
  Eye
} from 'lucide-react';

function getInitials(name) {
  if (!name) return 'U';
  const parts = String(name).trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function ChatAvatar({ src, name, sizeClass = 'w-8 h-8', textClass = 'text-[11px]', extraClass = '' }) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  if (src && !imgError) {
    return (
      <img
        src={src}
        alt={name || 'User'}
        onError={() => setImgError(true)}
        className={`${sizeClass} rounded-full border border-gray-200 dark:border-slate-700 object-cover shadow-sm flex-shrink-0 ${extraClass}`}
      />
    );
  }

  return (
    <div
      title={name || 'User'}
      className={`${sizeClass} rounded-full border border-amber-400/50 dark:border-amber-500/40 bg-gradient-to-tr from-amber-100/80 via-slate-100 to-slate-200 dark:from-[#0f172a] dark:via-[#1e293b] dark:to-[#334155] flex items-center justify-center shadow-sm flex-shrink-0 select-none ${extraClass}`}
    >
      <span className={`${textClass} font-extrabold tracking-wide text-amber-600 dark:text-[var(--acube-gold,#eeb20d)]`}>
        {getInitials(name)}
      </span>
    </div>
  );
}

export default function ProjectChatModal({ projectId, projects = [], onClose }) {
  const { user } = useAuth();
  const [activeProjectId, setActiveProjectId] = useState(projectId || (projects[0]?.id ?? null));
  const [projectList, setProjectList] = useState(projects);
  const [projectData, setProjectData] = useState(null);
  const [members, setMembers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [text, setText] = useState('');

  // Meeting scheduler sub-panel
  const [showMeetingModal, setShowMeetingModal] = useState(false);
  const [meetingTopic, setMeetingTopic] = useState('');
  const [meetingDate, setMeetingDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [meetingTime, setMeetingTime] = useState('10:00');
  const [meetingDuration, setMeetingDuration] = useState('30 mins');
  const [meetingLink, setMeetingLink] = useState('https://meet.google.com/pulse-sync');
  const [meetingLocation, setMeetingLocation] = useState('Virtual / Engineering Room 1');

  const chatScrollRef = useRef(null);
  const dragNodeRef = useRef(null);
  const isAtBottomRef = useRef(true);
  const initialLoadDoneRef = useRef(false);
  const lastMessageIdRef = useRef(0);
  const [isUserScrolledUp, setIsUserScrolledUp] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [dragPosition, setDragPosition] = useState({ x: 0, y: 0 });
  const [infoMessageId, setInfoMessageId] = useState(null);
  const infoMessageIdRef = useRef(null);

  useEffect(() => {
    infoMessageIdRef.current = infoMessageId;
  }, [infoMessageId]);

  const infoMessage = messages.find(m => m.id === infoMessageId && Number(m.user_id) === Number(user?.id)) || null;

  // Handle Escape key to close info drawer first, then modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (infoMessageId !== null) {
          setInfoMessageId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, infoMessageId]);

  // Sync activeProjectId if parent projectId changes
  useEffect(() => {
    if (projectId) {
      setActiveProjectId(projectId);
    }
  }, [projectId]);

  // Resolve active project only if no projectId prop was provided
  useEffect(() => {
    async function loadProjects() {
      if (!activeProjectId && projectList.length === 0) {
        try {
          const res = await api.projects.getAll();
          const pjs = res.projects || [];
          setProjectList(pjs);
          if (pjs.length > 0) {
            setActiveProjectId(pjs[0].id);
          }
        } catch (err) {
          console.error('Failed to load projects in chat:', err);
        }
      }
    }
    loadProjects();
  }, [projectList, activeProjectId]);

  // Reset scroll, incremental cursor & drawer state when active project changes
  useEffect(() => {
    initialLoadDoneRef.current = false;
    lastMessageIdRef.current = 0;
    isAtBottomRef.current = true;
    setIsUserScrolledUp(false);
    setInfoMessageId(null);
  }, [activeProjectId]);

  // Load chat messages (full on initial open, incremental delta ?afterId= on polls)
  const loadMessages = async (showSpinner = false, forceFull = false) => {
    if (!activeProjectId) return;
    if (showSpinner) setLoading(true);
    try {
      const afterId = !forceFull && lastMessageIdRef.current > 0 ? lastMessageIdRef.current : 0;
      const activeInfoId = infoMessageIdRef.current;
      const res = await api.projects.getMessages(
        activeProjectId,
        afterId > 0 ? { afterId, infoMessageId: activeInfoId } : {}
      );
      const msgs = res.messages || [];

      if (res?.is_incremental) {
        if (msgs.length > 0 || (activeInfoId && Array.isArray(res.info_viewed_by))) {
          setMessages(prev => {
            let next = prev;
            if (msgs.length > 0) {
              const existingIds = new Set(prev.map(m => m.id));
              const appended = msgs.filter(m => !existingIds.has(m.id));
              if (appended.length > 0) {
                next = [...prev, ...appended];
              }
            }
            if (activeInfoId && Array.isArray(res.info_viewed_by)) {
              next = next.map(m => (m.id === activeInfoId ? { ...m, viewed_by: res.info_viewed_by } : m));
            }
            return next;
          });
        }
      } else {
        setProjectData(res.project);
        setMembers(res.members || []);
        setMessages(msgs);
      }

      // WhatsApp mechanism: Mark newly received messages as reviewed by the active user
      if (msgs.length > 0) {
        const maxId = Math.max(...msgs.map(m => m.id || 0));
        if (maxId > lastMessageIdRef.current) {
          lastMessageIdRef.current = maxId;
        }
        if (user?.id) {
          if (maxId > 0) {
            localStorage.setItem(`pmpulse_chat_last_read_${user.id}_${activeProjectId}`, String(maxId));
            window.dispatchEvent(new CustomEvent('pmpulse_chat_read', {
              detail: { projectId: activeProjectId, lastMessageId: maxId }
            }));
          }

          const unseenIds = msgs
            .filter(m => Number(m.user_id) !== Number(user.id) && !m.has_viewed)
            .map(m => m.id)
            .filter(Boolean);

          if (unseenIds.length > 0) {
            const unseenSet = new Set(unseenIds);
            setMessages(prev => prev.map(m => (unseenSet.has(m.id) ? { ...m, has_viewed: true } : m)));
            api.projects.markMessagesSeen(activeProjectId, unseenIds).catch(() => {});
          }
        }
      }
    } catch (err) {
      console.error('Failed to load project messages:', err);
    } finally {
      if (showSpinner) setLoading(false);
    }
  };

  // Ensure last read is synced when closing or unmounting
  useEffect(() => {
    return () => {
      if (messages.length > 0 && user?.id && activeProjectId) {
        const maxId = Math.max(...messages.map(m => m.id || 0));
        if (maxId > 0) {
          localStorage.setItem(`pmpulse_chat_last_read_${user.id}_${activeProjectId}`, String(maxId));
          window.dispatchEvent(new CustomEvent('pmpulse_chat_read', {
            detail: { projectId: activeProjectId, lastMessageId: maxId }
          }));
        }
      }
    };
  }, [messages, user?.id, activeProjectId]);

  useEffect(() => {
    loadMessages(true, true);
    // Incremental delta polling every 3.5 seconds while tab is visible
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadMessages(false);
      }
    }, 3500);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadMessages(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [activeProjectId]);

  // Track scroll position: pause auto-scroll if user scrolled up >50px from bottom
  const handleScroll = () => {
    if (!chatScrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatScrollRef.current;
    const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
    const scrolledUp = distanceFromBottom > 50;

    isAtBottomRef.current = !scrolledUp;
    setIsUserScrolledUp(scrolledUp);
  };

  // Helper to scroll strictly to the bottom
  const scrollToBottom = (smooth = true) => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTo({
        top: chatScrollRef.current.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto'
      });
      isAtBottomRef.current = true;
      setIsUserScrolledUp(false);
    }
  };

  // Smart auto-scroll: ONLY trigger if user is at the very bottom or initial load
  useEffect(() => {
    if (!chatScrollRef.current) return;

    if (!initialLoadDoneRef.current || isAtBottomRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
      if (messages.length > 0) {
        initialLoadDoneRef.current = true;
      }
    }
  }, [messages, showMeetingModal]);

  // Send regular text message
  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if (!text.trim() || sending || !activeProjectId) return;

    const messageContent = text.trim();
    setText('');
    setSending(true);

    try {
      const res = await api.projects.sendMessage(activeProjectId, {
        message: messageContent,
        message_type: 'text'
      });
      if (res?.message) {
        if (res.message.id > lastMessageIdRef.current) {
          lastMessageIdRef.current = res.message.id;
        }
        setMessages(prev => (prev.some(m => m.id === res.message.id) ? prev : [...prev, res.message]));
        if (user?.id) {
          localStorage.setItem(`pmpulse_chat_last_read_${user.id}_${activeProjectId}`, String(res.message.id));
          window.dispatchEvent(new CustomEvent('pmpulse_chat_read', {
            detail: { projectId: activeProjectId, lastMessageId: res.message.id }
          }));
        }
        window.dispatchEvent(new CustomEvent('pmpulse_chat_new_message', {
          detail: { projectId: activeProjectId, message: res.message }
        }));
      } else {
        await loadMessages(false);
      }
      setTimeout(() => scrollToBottom(true), 50);
    } catch (err) {
      console.error('Failed to send message:', err);
      alert(err.message || 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  // Schedule meeting
  const handleScheduleMeeting = async (e) => {
    e.preventDefault();
    if (!meetingTopic.trim() || sending || !activeProjectId) return;

    setSending(true);
    try {
      const metadata = {
        topic: meetingTopic.trim(),
        date: meetingDate,
        time: meetingTime,
        duration: meetingDuration,
        link: meetingLink.trim() || null,
        location: meetingLocation.trim() || null
      };

      const res = await api.projects.sendMessage(activeProjectId, {
        message: `Scheduled Meeting: ${meetingTopic.trim()}`,
        message_type: 'meeting',
        metadata
      });

      if (res?.message) {
        if (res.message.id > lastMessageIdRef.current) {
          lastMessageIdRef.current = res.message.id;
        }
        setMessages(prev => (prev.some(m => m.id === res.message.id) ? prev : [...prev, res.message]));
        if (user?.id) {
          localStorage.setItem(`pmpulse_chat_last_read_${user.id}_${activeProjectId}`, String(res.message.id));
          window.dispatchEvent(new CustomEvent('pmpulse_chat_read', {
            detail: { projectId: activeProjectId, lastMessageId: res.message.id }
          }));
        }
        window.dispatchEvent(new CustomEvent('pmpulse_chat_new_message', {
          detail: { projectId: activeProjectId, message: res.message }
        }));
      } else {
        await loadMessages(false);
      }

      setShowMeetingModal(false);
      setMeetingTopic('');
      setMeetingDate(new Date().toISOString().split('T')[0]);
      setMeetingTime('10:00');
      setMeetingDuration('30 mins');
      setMeetingLink('https://meet.google.com/pulse-sync');
      setMeetingLocation('Virtual / Engineering Room 1');
      setTimeout(() => scrollToBottom(true), 50);
    } catch (err) {
      console.error('Failed to schedule meeting:', err);
      alert(err.message || 'Failed to schedule meeting');
    } finally {
      setSending(false);
    }
  };

  // Parse SQLite UTC or ISO timestamp safely into local Date
  const parseUtcTimestamp = (ts) => {
    if (!ts) return null;
    if (ts instanceof Date) return ts;
    const str = String(ts).trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(str)) {
      return new Date(`${str.replace(' ', 'T')}Z`);
    }
    return new Date(str);
  };

  // Format timestamp
  const formatTime = (ts) => {
    if (!ts) return '';
    try {
      const date = parseUtcTimestamp(ts);
      if (!date || Number.isNaN(date.getTime())) return ts;
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return ts;
    }
  };

  const formatDateLabel = (ts) => {
    if (!ts) return '';
    try {
      const date = parseUtcTimestamp(ts);
      if (!date || Number.isNaN(date.getTime())) return ts;
      return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    } catch {
      return ts;
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`fixed inset-0 flex items-center justify-center ${isExpanded ? 'p-0' : 'p-4'} overflow-y-auto animate-fade-in`}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: '100vw',
        height: '100vh',
        zIndex: 999999,
        backgroundColor: 'rgba(15, 23, 42, 0.75)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <Draggable
        nodeRef={dragNodeRef}
        handle=".chat-drag-handle"
        cancel="button, select, input, a"
        disabled={isExpanded}
        position={isExpanded ? { x: 0, y: 0 } : dragPosition}
        onStop={(_, data) => setDragPosition({ x: data.x, y: data.y })}
      >
        <div
          ref={dragNodeRef}
          onClick={(e) => e.stopPropagation()}
          className={`bg-white dark:bg-slate-900 shadow-2xl dark:shadow-[0_20px_50px_rgba(0,0,0,0.5)] flex flex-col overflow-hidden relative pointer-events-auto text-gray-900 dark:text-slate-100 ${
            isExpanded
              ? 'w-screen h-screen rounded-none border-0'
              : 'rounded-2xl border border-gray-300 dark:border-slate-700 w-[95vw] sm:w-[450px] md:w-[600px] my-auto'
          }`}
          style={isExpanded ? { width: '100vw', height: '100vh' } : { height: 'min(75vh, 600px)', minHeight: '400px' }}
        >
          {/* ── TOP HEADER (Always Sticky & High Visibility) ────────── */}
          <div className={`chat-drag-handle ${isExpanded ? 'cursor-default' : 'cursor-move'} p-3.5 sm:p-4 border-b border-gray-200 dark:border-slate-700 flex items-center justify-between gap-3 bg-white dark:bg-slate-900 flex-shrink-0`}>
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-800/50 flex-shrink-0">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 block">
                  Project Discussions &amp; Sync
                </span>
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-gray-900 dark:text-slate-100 truncate">
                  {projectData?.title || 'Project Team Workspace'}
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              {/* Enlarge / Minimize Modal Toggle */}
              <button
                type="button"
                onClick={() => setIsExpanded(prev => !prev)}
                className="btn-secondary p-1.5 text-gray-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 border-gray-200 dark:border-slate-700"
                title={isExpanded ? 'Restore original size' : 'Enlarge to full screen'}
                aria-label={isExpanded ? 'Minimize modal' : 'Enlarge modal'}
              >
                {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>

              {/* Close Modal Button */}
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary p-1.5 text-gray-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 border-gray-200 dark:border-slate-700"
                title="Close Chat (Esc)"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* ── SUB-HEADER: Team Members Bar ──────────────────────── */}
          <div className="px-5 py-2.5 bg-gray-50/80 dark:bg-slate-800/80 border-b border-gray-100 dark:border-slate-700 flex items-center justify-between text-xs text-gray-600 dark:text-slate-300 flex-wrap gap-2">
            <div className="flex items-center gap-2 py-0.5">
              <span className="font-bold text-gray-700 dark:text-slate-200 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Team Members ({members.length})
              </span>
            </div>

            <div className="text-[11px] text-gray-500 dark:text-slate-400 font-medium">
              Signed in as: <b className="text-gray-800 dark:text-slate-200">{user?.full_name}</b> ({user?.role_title})
            </div>
          </div>

          {/* ── MAIN CHAT STREAM ──────────────────────────────────── */}
          <div
            ref={chatScrollRef}
            onScroll={handleScroll}
            className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-slate-50/40 dark:bg-slate-900/50 relative"
          >
            {loading ? (
              <div className="py-20 text-center space-y-2">
                <Sparkles className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400 mx-auto" />
                <p className="text-xs font-semibold text-gray-600 dark:text-slate-400">Loading project discussions &amp; meetings...</p>
              </div>
            ) : messages.length === 0 ? (
              <div className="py-20 text-center space-y-2">
                <div className="w-12 h-12 rounded-full bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto mb-2">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <h3 className="font-bold text-sm text-gray-800 dark:text-slate-200">Start the Project Conversation</h3>
                <p className="text-xs text-gray-500 dark:text-slate-400 max-w-sm mx-auto">
                  Discuss task dependencies, triage blockers, or schedule sync meetings with your team members and Project Manager.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {messages.map((msg, index) => {
                  const isMe = Number(msg.user_id) === Number(user?.id);
                  const isPM = msg.sender_type === 'pm';
                  const isMeeting = msg.message_type === 'meeting';
                  const meta = msg.metadata;

                  return (
                    <div
                      key={msg.id || index}
                      className={`flex gap-3 items-start ${isMe ? 'flex-row-reverse' : 'flex-row'}`}
                    >
                      {/* Avatar */}
                      <ChatAvatar
                        src={isMe && user?.avatar_url !== undefined ? user.avatar_url : msg.sender_avatar}
                        name={msg.sender_name}
                        sizeClass="w-8 h-8"
                        textClass="text-[11px]"
                        extraClass="mt-0.5"
                      />

                      {/* Content Box */}
                      <div className={`max-w-lg space-y-1 ${isMe ? 'items-end' : 'items-start'}`}>
                        {/* Name & Role Header */}
                        <div className={`flex items-center gap-1.5 text-[11px] ${isMe ? 'justify-end' : 'justify-start'}`}>
                          <span className="font-bold text-gray-900 dark:text-slate-200">{msg.sender_name}</span>
                          {isPM ? (
                            <span className="lozenge lozenge-blue text-[9px] font-bold">PM</span>
                          ) : (
                            <span className="text-[10px] text-gray-500 dark:text-slate-400">({msg.sender_role})</span>
                          )}
                          <span className="text-[10px] text-gray-400 font-mono ml-1">{formatTime(msg.created_at)}</span>
                          {isMe && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowMeetingModal(false);
                                const nextId = infoMessageId === msg.id ? null : msg.id;
                                infoMessageIdRef.current = nextId;
                                setInfoMessageId(nextId);
                                if (nextId) loadMessages(false);
                              }}
                              className={`p-1 rounded-full transition-colors ${
                                infoMessageId === msg.id
                                  ? 'bg-blue-100 text-blue-600 dark:bg-blue-900/60 dark:text-blue-300'
                                  : 'text-gray-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:text-blue-400 dark:hover:bg-slate-800'
                              }`}
                              title="Message info (viewed by)"
                              aria-label="View members who saw this message"
                            >
                              <Info className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Message Bubble or Meeting Card */}
                        {isMeeting ? (
                          <div
                            className="p-4 rounded-xl border border-blue-200 dark:border-blue-900 shadow-sm space-y-3 bg-[#F0F7FF] dark:bg-blue-950/30"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-blue-100 dark:border-blue-900/50 pb-2">
                              <div className="flex items-center gap-2">
                                <div className="p-1.5 rounded-lg bg-blue-600 dark:bg-blue-500 text-white">
                                  <Calendar className="w-4 h-4" />
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400 block">
                                    Scheduled Project Sync
                                  </span>
                                  <h4 className="text-sm font-bold text-gray-900 dark:text-slate-100">
                                    {meta?.topic || msg.message}
                                  </h4>
                                </div>
                              </div>
                              <span className="lozenge lozenge-blue font-bold text-[10px]">
                                {meta?.duration || '30 mins'}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-gray-700 dark:text-slate-300">
                              <div className="flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 flex-shrink-0" />
                                <span><b>Date:</b> {meta?.date || 'Upcoming'}</span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 flex-shrink-0" />
                                <span><b>Time:</b> {meta?.time || '10:00 AM'}</span>
                              </div>
                              {meta?.location && (
                                <div className="flex items-center gap-1.5 sm:col-span-2">
                                  <MapPin className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 flex-shrink-0" />
                                  <span><b>Location:</b> {meta.location}</span>
                                </div>
                              )}
                            </div>

                            {meta?.link && (
                              <div className="pt-2 border-t border-blue-100 dark:border-blue-900/50 flex items-center justify-between">
                                <a
                                  href={meta.link}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 transition-colors shadow-sm"
                                >
                                  <Video className="w-3.5 h-3.5" />
                                  <span>Join Virtual Meeting</span>
                                  <ExternalLink className="w-3 h-3 ml-0.5" />
                                </a>
                                <span className="text-[11px] text-gray-500 dark:text-slate-400 italic">Scheduled via PulsePM</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div
                            className={`p-3.5 rounded-2xl text-xs leading-relaxed shadow-sm ${
                              isMe
                                ? 'bg-blue-600 dark:bg-blue-500 text-white rounded-tr-none'
                                : 'bg-white dark:bg-slate-800 text-gray-800 dark:text-slate-200 border border-gray-200 dark:border-slate-700 rounded-tl-none'
                            }`}
                          >
                            <p className="whitespace-pre-wrap">{msg.message}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ── SCHEDULE MEETING MODAL DRAWER ─────────────────────── */}
          {showMeetingModal && (
            <div className="p-4 bg-blue-50 dark:bg-slate-800/90 border-t border-blue-200 dark:border-slate-700 animate-fade-up">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <CalendarPlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h4 className="text-xs font-bold text-blue-950 dark:text-blue-300 uppercase tracking-wide">
                    Schedule Team Meeting for {projectData?.title}
                  </h4>
                </div>
                <button
                  onClick={() => setShowMeetingModal(false)}
                  className="text-xs font-semibold text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Cancel
                </button>
              </div>

              <form onSubmit={handleScheduleMeeting} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1">
                    Meeting Topic / Purpose *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Sprint Blocker Triage & Gateway Sandbox Sync"
                    value={meetingTopic}
                    onChange={e => setMeetingTopic(e.target.value)}
                    className="jira-input text-xs w-full dark:bg-slate-900 dark:border-slate-600 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    min={new Date().toISOString().split('T')[0]}
                    value={meetingDate}
                    onChange={e => setMeetingDate(e.target.value)}
                    className="jira-input text-xs w-full dark:bg-slate-900 dark:border-slate-600 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1">Time *</label>
                  <input
                    type="time"
                    required
                    value={meetingTime}
                    onChange={e => setMeetingTime(e.target.value)}
                    className="jira-input text-xs w-full dark:bg-slate-900 dark:border-slate-600 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1">Duration</label>
                  <select
                    value={meetingDuration}
                    onChange={e => setMeetingDuration(e.target.value)}
                    className="jira-select text-xs w-full dark:bg-slate-900 dark:border-slate-600 dark:text-slate-100"
                  >
                    <option value="15 mins">15 mins (Quick Sync)</option>
                    <option value="30 mins">30 mins (Standard Sync)</option>
                    <option value="45 mins">45 mins (Technical Review)</option>
                    <option value="1 Hour">1 Hour (Sprint Planning)</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1">Video Meeting Link (Google Meet / Zoom)</label>
                  <input
                    type="text"
                    placeholder="https://meet.google.com/abc-defg-hij"
                    value={meetingLink}
                    onChange={e => setMeetingLink(e.target.value)}
                    className="jira-input text-xs w-full dark:bg-slate-900 dark:border-slate-600 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1">Location / Room</label>
                  <input
                    type="text"
                    placeholder="Virtual / Conf Room B"
                    value={meetingLocation}
                    onChange={e => setMeetingLocation(e.target.value)}
                    className="jira-input text-xs w-full dark:bg-slate-900 dark:border-slate-600 dark:text-slate-100"
                  />
                </div>

                <div className="sm:col-span-3 flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowMeetingModal(false)}
                    className="btn-secondary text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={sending}
                    className="btn-primary text-xs"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                    <span>{sending ? 'Scheduling...' : 'Post Meeting to Project Chat'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ── MESSAGE INFO / VIEWERS BOTTOM DRAWER (~50% height) ─── */}
          {infoMessage && (
            <div className="absolute inset-x-0 bottom-0 h-[50%] z-30 bg-white dark:bg-slate-900 border-t-2 border-blue-500/80 dark:border-blue-500 shadow-[0_-12px_35px_rgba(0,0,0,0.28)] flex flex-col animate-fade-up">
              <div className="px-4 py-3 border-b border-gray-200 dark:border-slate-700 bg-gray-50/90 dark:bg-slate-800/90 flex items-center justify-between gap-2 flex-shrink-0">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400">
                    <Info className="w-4 h-4" />
                  </div>
                  <h4 className="text-xs font-bold text-gray-900 dark:text-slate-100 uppercase tracking-wide flex items-center gap-1.5">
                    <span>Message Info</span>
                    <span className="lozenge lozenge-blue text-[10px]">
                      Seen by {(infoMessage.viewed_by || []).length}
                    </span>
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setInfoMessageId(null)}
                  className="p-1 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-200/70 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-700 transition-colors"
                  title="Close message info"
                  aria-label="Close message info drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-4 py-2 border-b border-gray-100 dark:border-slate-800 bg-blue-50/50 dark:bg-slate-800/40 flex items-center justify-between gap-3 flex-shrink-0">
                <p className="text-xs text-gray-700 dark:text-slate-300 truncate font-medium">
                  {infoMessage.message_type === 'meeting'
                    ? `Meeting: ${infoMessage.metadata?.topic || infoMessage.message}`
                    : infoMessage.message}
                </p>
                <span className="text-[10px] text-gray-400 font-mono flex-shrink-0">
                  {formatDateLabel(infoMessage.created_at)} · {formatTime(infoMessage.created_at)}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 flex items-center gap-1.5 mb-2">
                  <Eye className="w-3.5 h-3.5 text-blue-500" />
                  <span>Viewed By ({(infoMessage.viewed_by || []).length})</span>
                </div>

                {(infoMessage.viewed_by || []).length === 0 ? (
                  <div className="py-8 text-center text-xs text-gray-500 dark:text-slate-400">
                    No other team members have viewed this message yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {infoMessage.viewed_by.map((viewer) => (
                      <div
                        key={viewer.user_id}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/70 border border-gray-100 dark:border-slate-700/70"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ChatAvatar
                            src={viewer.avatar_url}
                            name={viewer.full_name}
                            sizeClass="w-7 h-7"
                            textClass="text-[10px]"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-gray-900 dark:text-slate-100 truncate">
                                {viewer.full_name}
                              </span>
                              {viewer.user_type === 'pm' ? (
                                <span className="lozenge lozenge-blue text-[9px] font-bold">PM</span>
                              ) : (
                                <span className="text-[10px] text-gray-500 dark:text-slate-400 truncate">
                                  ({viewer.role_title})
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <span className="text-[10px] text-gray-500 dark:text-slate-400 font-mono flex-shrink-0">
                          {formatDateLabel(viewer.viewed_at)} · {formatTime(viewer.viewed_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Floating Scroll to Latest Button */}
          {isUserScrolledUp && (
            <div className="absolute bottom-20 right-6 z-20">
              <button
                onClick={() => scrollToBottom(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 text-white text-xs font-bold shadow-lg transition-all transform hover:scale-105 border border-white/20"
                title="Jump to latest messages"
              >
                <ArrowDown className="w-3.5 h-3.5 animate-bounce" />
                <span>Scroll to latest</span>
              </button>
            </div>
          )}

          {/* ── MESSAGE COMPOSER / INPUT BAR ───────────────────────── */}
          <form onSubmit={handleSendMessage} className="p-3 sm:p-4 bg-white dark:bg-slate-900 border-t border-gray-200 dark:border-slate-700 flex items-center gap-2 relative">
            {/* Schedule Meeting Shortcut */}
            <button
              type="button"
              onClick={() => {
                setInfoMessageId(null);
                setShowMeetingModal(prev => !prev);
              }}
              className="btn-secondary text-xs text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50 py-2 px-2.5 flex-shrink-0"
              title="Schedule a team sync or milestone meeting"
            >
              <CalendarPlus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">Schedule Meeting</span>
            </button>

            <input
              type="text"
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder={`Message #${projectData?.title || 'project'} (Press Enter to send)...`}
              className="jira-input text-xs flex-1 py-2.5 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100"
              disabled={sending}
            />

            <button
              type="submit"
              disabled={!text.trim() || sending}
              className="btn-primary px-4 py-2.5 flex-shrink-0 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      </Draggable>
    </div>,
    document.body
  );
}
