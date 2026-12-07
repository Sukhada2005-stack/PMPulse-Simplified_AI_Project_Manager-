import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getStoredUser, setStoredUser } from '../utils/tabSession';
import {
  ArrowLeft,
  Pencil,
  FileText,
  Download,
  Upload,
  Check,
  X,
  Plus,
  Loader2,
  User,
  Briefcase,
  Clock,
  Sparkles,
  ShieldCheck,
  Camera,
  UploadCloud,
  FileCheck,
  AlertCircle,
  Trash2,
  MoreVertical,
  Eye,
  ExternalLink
} from 'lucide-react';

function getInitials(name) {
  if (!name) return 'PM';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getResumeFileMeta(filename) {
  const ext = (filename || '').split('.').pop().toLowerCase();
  if (ext === 'pdf') {
    return {
      typeLabel: 'PDF Document',
      badgeClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
      iconColor: 'text-rose-500'
    };
  }
  if (ext === 'docx' || ext === 'doc') {
    return {
      typeLabel: 'Word Document',
      badgeClass: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
      iconColor: 'text-blue-500'
    };
  }
  return {
    typeLabel: 'Career Document',
    badgeClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
    iconColor: 'text-amber-500'
  };
}

function formatFileSize(bytes) {
  if (!bytes || isNaN(bytes)) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function createResumePreviewObjectUrl(dataUrl, fallbackMime, fileName) {
  if (!dataUrl || typeof dataUrl !== 'string') return { url: null, mime: null };
  const ext = (fileName || '').split('.').pop()?.toLowerCase();
  const matches = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  let resolvedMime = matches ? matches[1] : (fallbackMime || 'application/octet-stream');
  if (ext === 'pdf') {
    resolvedMime = 'application/pdf';
  }
  const base64Payload = (matches ? matches[2] : dataUrl).replace(/\s/g, '');
  const binaryStr = window.atob(base64Payload);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: resolvedMime });
  return { url: URL.createObjectURL(blob), mime: resolvedMime };
}

export default function PersonalProfile({
  user,
  onBack,
  targetUserId = null,
  readOnly = false,
  isModal = false,
  onClose = null,
  onProfileLoaded = null,
}) {
  const { user: authUser, updateUser, refreshUsers } = useAuth();
  const isReadOnly = Boolean(readOnly);
  const isViewingOtherUser = targetUserId !== null && targetUserId !== undefined;
  const [viewedUser, setViewedUser] = useState(isViewingOtherUser ? user || null : null);
  const [profileError, setProfileError] = useState(null);
  const currentUser = isViewingOtherUser ? (viewedUser || user) : (authUser || user);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const isPM = currentUser?.user_type === 'pm';

  // Profile data state
  const [profileData, setProfileData] = useState({
    name: currentUser?.full_name || '',
    role: isPM ? '' : (currentUser?.role_title || ''),
    experience: '',
    about: '',
    resumeName: null,
    resumeData: null,
    resumeType: null,
    resumeSize: null,
    skills: [],
    avatarUrl: currentUser?.avatar_url || null
  });

  // Individual edit mode states for left section fields
  const [isEditingName, setIsEditingName] = useState(false);
  const [isEditingRole, setIsEditingRole] = useState(false);
  const [isEditingExp, setIsEditingExp] = useState(false);

  // Individual edit mode states for right section fields
  const [isEditingAbout, setIsEditingAbout] = useState(false);
  const [isEditingResume, setIsEditingResume] = useState(false);
  const [isEditingSkills, setIsEditingSkills] = useState(false);

  // Resume upload staging state
  const [stagedResumeFile, setStagedResumeFile] = useState(null);
  const [stagedResumeName, setStagedResumeName] = useState('');
  const [resumeUploadError, setResumeUploadError] = useState(null);
  const [isDraggingResume, setIsDraggingResume] = useState(false);

  // Resume kebab menu and action modal states
  const [showResumeMenu, setShowResumeMenu] = useState(false);
  const [resumeActionWarning, setResumeActionWarning] = useState(null);
  const resumeMenuRef = useRef(null);
  const directResumeInputRef = useRef(null);

  const triggerResumeWarning = (msg) => {
    setResumeActionWarning(msg);
    alert(msg);
    setTimeout(() => setResumeActionWarning(null), 5000);
  };

  // Input refs for automatic focus when edit pen is clicked
  const nameInputRef = useRef(null);
  const roleInputRef = useRef(null);
  const expInputRef = useRef(null);
  const aboutTextareaRef = useRef(null);
  const resumeFileInputRef = useRef(null);
  const avatarFileInputRef = useRef(null);

  // Avatar change/remove modal state
  const [showAvatarModal, setShowAvatarModal] = useState(false);

  // Resume document preview modal state
  const [resumePreviewOpen, setResumePreviewOpen] = useState(false);
  const [resumePreviewUrl, setResumePreviewUrl] = useState(null);
  const [resumePreviewMime, setResumePreviewMime] = useState(null);
  const [resumePreviewError, setResumePreviewError] = useState(null);

  // Read more / Read less toggle
  const [isAboutExpanded, setIsAboutExpanded] = useState(false);
  const [newSkillInput, setNewSkillInput] = useState('');

  // Close resume kebab dropdown when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (resumeMenuRef.current && !resumeMenuRef.current.contains(e.target)) {
        setShowResumeMenu(false);
      }
    };
    if (showResumeMenu) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [showResumeMenu]);

  // Build / revoke object URL for inline browser resume preview
  useEffect(() => {
    if (!resumePreviewOpen || !profileData.resumeData) {
      setResumePreviewUrl(null);
      setResumePreviewMime(null);
      setResumePreviewError(null);
      return undefined;
    }

    let createdUrl = null;
    try {
      const { url, mime } = createResumePreviewObjectUrl(
        profileData.resumeData,
        profileData.resumeType,
        profileData.resumeName
      );
      createdUrl = url;
      setResumePreviewUrl(url);
      setResumePreviewMime(mime);
      setResumePreviewError(null);
    } catch (err) {
      console.error('Failed to prepare resume preview:', err);
      setResumePreviewUrl(null);
      setResumePreviewMime(null);
      setResumePreviewError('Unable to generate an inline preview for this file. You can still download it below.');
    }

    return () => {
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [resumePreviewOpen, profileData.resumeData, profileData.resumeType, profileData.resumeName]);

  // Close preview modal with Escape key
  useEffect(() => {
    if (!resumePreviewOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setResumePreviewOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [resumePreviewOpen]);

  // 1. Fetch user profile from database on mount (isolated per authenticated user or targetUserId)
  useEffect(() => {
    let isMounted = true;
    async function loadUserProfile() {
      try {
        setLoading(true);
        setProfileError(null);
        if (isViewingOtherUser) {
          const res = await api.profile.getByUserId(targetUserId);
          if (isMounted) {
            const target = res?.user || user || null;
            const p = res?.profile || {};
            setViewedUser(target);
            setProfileData({
              name: p.full_name || target?.full_name || '',
              role: p.role_title || target?.role_title || '',
              experience: p.experience || '',
              about: p.about || '',
              resumeName: p.resume_data ? (p.resume_name || null) : null,
              resumeData: p.resume_data || null,
              resumeType: p.resume_type || null,
              resumeSize: p.resume_size || null,
              skills: Array.isArray(p.skills) ? p.skills : [],
              avatarUrl: p.avatar_url ?? target?.avatar_url ?? null
            });
            if (target && typeof onProfileLoaded === 'function') {
              onProfileLoaded(target);
            }
          }
        } else {
          const res = await api.profile.getMe();
          if (res?.profile && isMounted) {
            const p = res.profile;
            setProfileData({
              name: p.full_name || authUser?.full_name || user?.full_name || '',
              role: p.role_title || authUser?.role_title || user?.role_title || '',
              experience: p.experience || '',
              about: p.about || '',
              resumeName: p.resume_data ? (p.resume_name || null) : null,
              resumeData: p.resume_data || null,
              resumeType: p.resume_type || null,
              resumeSize: p.resume_size || null,
              skills: Array.isArray(p.skills) ? p.skills : [],
              avatarUrl: p.avatar_url ?? authUser?.avatar_url ?? user?.avatar_url ?? null
            });
          }
        }
      } catch (err) {
        console.error('Failed to load profile from database:', err);
        if (isMounted && isViewingOtherUser) {
          setProfileError(err?.message || 'Failed to load profile details.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadUserProfile();
    return () => { isMounted = false; };
  }, [targetUserId, isViewingOtherUser, authUser?.id, user?.id]);

  // Save changes to database helper
  const saveToDatabase = async (updatedFields) => {
    if (isReadOnly || isViewingOtherUser) return;
    try {
      setSaving(true);
      const merged = { ...profileData, ...updatedFields };
      setProfileData(merged);

      const payload = {
        full_name: merged.name,
        role_title: merged.role,
        experience: merged.experience,
        about: merged.about,
        resume_name: merged.resumeName,
        resume_data: merged.resumeData,
        resume_type: merged.resumeType,
        resume_size: merged.resumeSize,
        skills: merged.skills,
        avatar_url: merged.avatarUrl
      };

      await api.profile.updateMe(payload);

      if (updatedFields.name !== undefined || updatedFields.role !== undefined) {
        const authPatch = {};
        if (updatedFields.name !== undefined && String(merged.name || '').trim()) {
          authPatch.full_name = String(merged.name).trim();
        }
        if (updatedFields.role !== undefined && String(merged.role || '').trim()) {
          authPatch.role_title = String(merged.role).trim();
        }
        if (Object.keys(authPatch).length > 0) {
          updateUser(authPatch);
          const parsed = getStoredUser();
          if (parsed) {
            setStoredUser({ ...parsed, ...authPatch });
          }
          if (typeof refreshUsers === 'function') {
            refreshUsers();
          }
        }
      }

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);
    } catch (err) {
      console.error('Failed to persist profile updates to database:', err);
    } finally {
      setSaving(false);
    }
  };

  // Focus effect when any edit pen is clicked
  useEffect(() => {
    if (isEditingName && nameInputRef.current) {
      nameInputRef.current.focus();
      nameInputRef.current.select();
    }
  }, [isEditingName]);

  useEffect(() => {
    if (isEditingRole && roleInputRef.current) {
      roleInputRef.current.focus();
      roleInputRef.current.select();
    }
  }, [isEditingRole]);

  useEffect(() => {
    if (isEditingExp && expInputRef.current) {
      expInputRef.current.focus();
      expInputRef.current.select();
    }
  }, [isEditingExp]);

  useEffect(() => {
    if (isEditingAbout && aboutTextareaRef.current) {
      aboutTextareaRef.current.focus();
    }
  }, [isEditingAbout]);

  // Resume Action / Kebab Menu Handlers
  const handleMenuImport = () => {
    setShowResumeMenu(false);
    setResumeActionWarning(null);
    directResumeInputRef.current?.click();
  };

  const handleDirectResumeFileImport = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setResumeActionWarning(null);

    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ext || !['pdf', 'docx', 'doc'].includes(ext)) {
      triggerResumeWarning('Files imported must be in the format .doc or .docx or .pdf');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      triggerResumeWarning('File size exceeds 15MB limit. Please upload a smaller file.');
      return;
    }

    try {
      setSaving(true);
      const reader = new FileReader();
      reader.onloadend = async () => {
        try {
          const base64Data = reader.result;
          const formattedSize = formatFileSize(file.size);
          const mimeType = file.type || (
            ext === 'pdf' ? 'application/pdf' :
            ext === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' :
            'application/msword'
          );

          await saveToDatabase({
            resumeName: file.name,
            resumeData: base64Data,
            resumeType: mimeType,
            resumeSize: formattedSize
          });

          setProfileData(prev => ({
            ...prev,
            resumeName: file.name,
            resumeData: base64Data,
            resumeType: mimeType,
            resumeSize: formattedSize
          }));
        } catch (err) {
          console.error('Failed to save imported resume:', err);
          triggerResumeWarning('Failed to import document. Please try again.');
        } finally {
          setSaving(false);
        }
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.error('Failed to read resume file:', err);
      triggerResumeWarning('Failed to import document. Please try again.');
      setSaving(false);
    }
  };

  const handleMenuDownload = async () => {
    setShowResumeMenu(false);
    setResumeActionWarning(null);

    // If no file is imported and the field is empty
    if (!profileData.resumeData && !profileData.resumeName) {
      triggerResumeWarning('Unable to download : no file currently imported!');
      return;
    }

    try {
      if (profileData.resumeData) {
        const link = document.createElement('a');
        link.href = profileData.resumeData;
        link.download = profileData.resumeName || 'Resume.pdf';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }

      // Fallback: Fetch from server
      const blob = await api.profile.downloadResume();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = profileData.resumeName || 'Resume.pdf';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Download error:', err);
      triggerResumeWarning('Unable to download : no file currently imported!');
    }
  };

  const handleMenuDelete = async () => {
    setShowResumeMenu(false);
    setResumeActionWarning(null);

    // If no file is imported
    if (!profileData.resumeData && !profileData.resumeName) {
      triggerResumeWarning('Unable to Delete : No file present currently ! ');
      return;
    }

    try {
      setSaving(true);
      await saveToDatabase({
        resumeName: null,
        resumeData: null,
        resumeType: null,
        resumeSize: null
      });
      setProfileData(prev => ({
        ...prev,
        resumeName: null,
        resumeData: null,
        resumeType: null,
        resumeSize: null
      }));
    } catch (err) {
      console.error('Failed to delete resume:', err);
      triggerResumeWarning('Failed to delete resume file. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenResumePreview = () => {
    if (!profileData.resumeData) return;
    setShowResumeMenu(false);
    setResumePreviewOpen(true);
  };

  const renderResumeKebabMenu = () => (
    <div className="relative" ref={resumeMenuRef} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setShowResumeMenu(prev => !prev);
        }}
        className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        title="Resume actions"
        aria-label="Resume actions menu"
      >
        <MoreVertical size={16} />
      </button>

      {showResumeMenu && (
        <div
          className="absolute right-0 top-full mt-1.5 w-36 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl py-1 z-50 text-xs font-medium animate-fade-up"
          style={{ boxShadow: '0 10px 25px -5px rgba(0,0,0,0.35)' }}
        >
          <button
            type="button"
            onClick={handleMenuImport}
            className="w-full px-3 py-2 text-left flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Upload size={13} className="text-[var(--acube-gold)]" />
            <span>Import</span>
          </button>

          <button
            type="button"
            onClick={handleMenuDownload}
            className="w-full px-3 py-2 text-left flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Download size={13} className="text-blue-500" />
            <span>Download</span>
          </button>

          <button
            type="button"
            onClick={handleMenuDelete}
            className="w-full px-3 py-2 text-left flex items-center gap-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer border-t border-slate-100 dark:border-slate-800/80 mt-1 pt-1.5"
          >
            <Trash2 size={13} />
            <span>Delete</span>
          </button>
        </div>
      )}
    </div>
  );

  // Skill management
  const handleAddSkill = async (e) => {
    e.preventDefault();
    const trimmed = newSkillInput.trim();
    if (trimmed && !profileData.skills.includes(trimmed)) {
      const updatedSkills = [...profileData.skills, trimmed];
      setNewSkillInput('');
      await saveToDatabase({ skills: updatedSkills });
    }
  };

  const handleRemoveSkill = async (skillToRemove) => {
    const updatedSkills = profileData.skills.filter(s => s !== skillToRemove);
    await saveToDatabase({ skills: updatedSkills });
  };

  // Avatar upload and remove handlers
  const handleTriggerUploadImage = () => {
    setShowAvatarModal(false);
    setTimeout(() => {
      avatarFileInputRef.current?.click();
    }, 100);
  };

  const handleAvatarFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.type.startsWith('image/')) {
        alert('Please select a valid image file (e.g. JPG, PNG, WEBP).');
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        alert('Image size exceeds 10MB limit. Please select a smaller photo.');
        return;
      }
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64Data = reader.result;
        setProfileData(prev => ({ ...prev, avatarUrl: base64Data }));
        await saveToDatabase({ avatarUrl: base64Data });

        // Synchronize with AuthContext state
        updateUser({ avatar_url: base64Data });

        // Synchronize with cached user in sessionStorage so navigation & this tab update instantly
        const parsed = getStoredUser();
        if (parsed) {
          parsed.avatar_url = base64Data;
          setStoredUser(parsed);
        }

        if (typeof refreshUsers === 'function') {
          refreshUsers();
        }

        window.dispatchEvent(new CustomEvent('pmpulse_avatar_updated', {
          detail: { userId: currentUser?.id, avatar_url: base64Data }
        }));
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const handleRemoveAvatar = async () => {
    setShowAvatarModal(false);
    setProfileData(prev => ({ ...prev, avatarUrl: null }));
    await saveToDatabase({ avatarUrl: null });

    // Synchronize with AuthContext state
    updateUser({ avatar_url: null });

    const parsed = getStoredUser();
    if (parsed) {
      parsed.avatar_url = null;
      setStoredUser(parsed);
    }

    if (typeof refreshUsers === 'function') {
      refreshUsers();
    }

    window.dispatchEvent(new CustomEvent('pmpulse_avatar_updated', {
      detail: { userId: currentUser?.id, avatar_url: null }
    }));
  };

  return (
    <div className={`w-full font-sans antialiased animate-fade-up space-y-6 ${isModal ? 'pb-2' : 'pb-16'}`} style={{ color: 'var(--color-text-1)' }}>
      
      {/* ── TOP ACTION BAR ────────────────────────────────────────── */}
      <div 
        className="jira-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 rounded-xl shadow-md transition-colors"
        style={{ background: 'var(--color-surface-solid)', border: '1px solid var(--color-border)' }}
      >
        <div className="flex items-center gap-3">
          {!isModal && (
            <>
              <button
                onClick={onBack}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700/80 border border-slate-300 dark:border-slate-700/70 shadow-xs"
                title="Return to prior workspace"
              >
                <ArrowLeft size={14} />
                <span>Back to Workspace</span>
              </button>

              <div className="h-4 w-[1px] bg-slate-300 dark:bg-slate-700 hidden sm:block" />
            </>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              Personal Profile
            </span>
            <span 
              className="text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider text-slate-950 font-mono shadow-xs"
              style={{ background: 'var(--acube-gold)' }}
            >
              {profileData.role || currentUser?.role_title || 'Member'}
            </span>
            {isReadOnly && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                Read-Only
              </span>
            )}
          </div>
        </div>

        {/* Status Indicators */}
        <div className="flex items-center gap-3">
          {!isReadOnly && saving && (
            <span className="flex items-center gap-1.5 text-xs text-[var(--acube-gold)] font-medium animate-pulse">
              <Loader2 size={13} className="animate-spin" /> Saving to database...
            </span>
          )}
          {!isReadOnly && saveSuccess && (
            <span className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-semibold animate-fade-up">
              <Check size={14} /> Saved
            </span>
          )}
          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-900/60 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-800">
            ID: {currentUser?.id ? `USR-${String(currentUser.id).padStart(4, '0')}` : 'AUTH'}
          </span>
          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700/80 border border-slate-300 dark:border-slate-700/70 transition-colors cursor-pointer"
              title="Close profile"
              aria-label="Close profile"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {/* ── MAIN PROFILE CONTENT GRID ─────────────────────────────── */}
      {isViewingOtherUser && loading ? (
        <div
          className="jira-card p-12 rounded-xl shadow-lg flex flex-col items-center justify-center gap-3 text-center"
          style={{ background: 'var(--color-surface-solid)', border: '1px solid var(--color-border)' }}
        >
          <Loader2 size={28} className="animate-spin text-[var(--acube-gold)]" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Loading latest profile details...
          </p>
        </div>
      ) : isViewingOtherUser && profileError ? (
        <div
          className="jira-card p-8 rounded-xl shadow-lg flex items-center gap-3 text-sm text-rose-600 dark:text-rose-400"
          style={{ background: 'var(--color-surface-solid)', border: '1px solid var(--color-border)' }}
        >
          <AlertCircle size={18} className="shrink-0" />
          <span>{profileError}</span>
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* ── LEFT COLUMN: IDENTITY & CORE CREDENTIALS ─────────────── */}
        <div 
          className="lg:col-span-5 jira-card p-6 sm:p-8 rounded-xl shadow-lg border-l-4 space-y-7 transition-colors"
          style={{ 
            background: 'var(--color-surface-solid)', 
            border: '1px solid var(--color-border)', 
            borderLeftColor: 'var(--acube-gold)',
            borderLeftWidth: '4px'
          }}
        >
          {/* Avatar Section */}
          <div className="flex flex-col items-center sm:flex-row sm:items-center gap-5 pb-6 border-b border-slate-200 dark:border-slate-800/80">
            <div className="relative group">
              {/* Avatar Click & Camera Button trigger modal */}
              <div 
                className={`w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden shadow-xl bg-slate-100 dark:bg-slate-950 flex items-center justify-center border-2 border-slate-300 dark:border-slate-700/80 transition-all ${
                  isReadOnly ? '' : 'cursor-pointer group-hover:border-[var(--acube-gold)]'
                }`}
                onClick={() => { if (!isReadOnly) setShowAvatarModal(true); }}
                title={isReadOnly ? (profileData.name || 'Member') : 'Click to update or remove profile photo'}
              >
                {profileData.avatarUrl ? (
                  <img 
                    src={profileData.avatarUrl} 
                    alt={profileData.name} 
                    className="w-full h-full object-cover" 
                  />
                ) : (
                  /* Sleek executive monogram avatar matching PulsePM */
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-tr from-amber-100/80 via-slate-100 to-slate-200 dark:from-[#0f172a] dark:via-[#1e293b] dark:to-[#334155]">
                    <span 
                      className="text-2xl sm:text-3xl font-black tracking-wider text-[var(--acube-gold)] select-none drop-shadow-xs"
                      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                    >
                      {getInitials(profileData.name)}
                    </span>
                  </div>
                )}
              </div>

              {!isReadOnly && (
                <>
                  {/* Hidden file input for uploading new image */}
                  <input
                    ref={avatarFileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleAvatarFileSelect}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAvatarModal(true)}
                    className="absolute bottom-0 right-0 bg-[var(--acube-gold)] hover:bg-yellow-400 text-slate-950 p-2 rounded-full shadow-lg transition-transform hover:scale-110 cursor-pointer"
                    title="Update or remove profile photo"
                  >
                    <Camera size={13} strokeWidth={2.5} />
                  </button>
                </>
              )}
            </div>

            <div className="text-center sm:text-left flex-1 min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight truncate">
                {profileData.name || 'Member'}
              </h2>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mt-1 flex items-center justify-center sm:justify-start gap-1.5">
                <Briefcase size={12} className="text-[var(--acube-gold)]" />
                <span className="truncate">{profileData.role || 'Contributor'}</span>
              </p>
              <div className="flex items-center justify-center sm:justify-start gap-2 mt-2.5 flex-wrap">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${
                  currentUser?.status === 'inactive'
                    ? 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                }`}>
                  {currentUser?.status === 'inactive' ? 'Inactive' : 'Active'}
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30">
                  {currentUser?.employment_type || 'Full Time Contributor'}
                </span>
              </div>
            </div>
          </div>

          {/* Profile Core Fields (Independent active inputs with individual edit pens) */}
          <div className="space-y-6">
            
            {/* 1. Name Field */}
            <div className="space-y-1.5 pb-5 border-b border-slate-200 dark:border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <User size={12} className="text-[var(--acube-gold)]" />
                  Full Name
                </span>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditingName) {
                        saveToDatabase({ name: profileData.name });
                        setIsEditingName(false);
                      } else {
                        setIsEditingName(true);
                      }
                    }}
                    className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-[var(--acube-gold)] hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
                    title={isEditingName ? "Save Name" : "Edit Name"}
                  >
                    {isEditingName ? <Check size={15} className="text-emerald-600 dark:text-emerald-400" /> : <Pencil size={13} />}
                  </button>
                )}
              </div>

              <input
                ref={nameInputRef}
                type="text"
                value={profileData.name}
                readOnly={isReadOnly || !isEditingName}
                onChange={(e) => { if (!isReadOnly) setProfileData(prev => ({ ...prev, name: e.target.value })); }}
                onKeyDown={(e) => {
                  if (!isReadOnly && e.key === 'Enter') {
                    saveToDatabase({ name: profileData.name });
                    setIsEditingName(false);
                  }
                }}
                onBlur={() => {
                  if (!isReadOnly && isEditingName) {
                    saveToDatabase({ name: profileData.name });
                    setIsEditingName(false);
                  }
                }}
                className={`w-full text-base sm:text-lg font-semibold transition-all rounded px-2.5 py-1 ${
                  !isReadOnly && isEditingName
                    ? 'bg-white dark:bg-slate-900 border border-[var(--acube-gold)] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--acube-gold)]/40 shadow-xs'
                    : 'bg-transparent text-slate-900 dark:text-slate-100 border-transparent outline-none cursor-default'
                }`}
                placeholder={isReadOnly ? 'Not specified' : 'Enter full name'}
              />
            </div>

            {/* 2. Role Field */}
            <div className="space-y-1.5 pb-5 border-b border-slate-200 dark:border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <Briefcase size={12} className="text-[var(--acube-gold)]" />
                  Role / Title
                </span>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditingRole) {
                        saveToDatabase({ role: profileData.role });
                        setIsEditingRole(false);
                      } else {
                        setIsEditingRole(true);
                      }
                    }}
                    className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-[var(--acube-gold)] hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
                    title={isEditingRole ? "Save Role" : "Edit Role"}
                  >
                    {isEditingRole ? <Check size={15} className="text-emerald-600 dark:text-emerald-400" /> : <Pencil size={13} />}
                  </button>
                )}
              </div>

              <input
                ref={roleInputRef}
                type="text"
                value={profileData.role}
                readOnly={isReadOnly || !isEditingRole}
                onChange={(e) => { if (!isReadOnly) setProfileData(prev => ({ ...prev, role: e.target.value })); }}
                onKeyDown={(e) => {
                  if (!isReadOnly && e.key === 'Enter') {
                    saveToDatabase({ role: profileData.role });
                    setIsEditingRole(false);
                  }
                }}
                onBlur={() => {
                  if (!isReadOnly && isEditingRole) {
                    saveToDatabase({ role: profileData.role });
                    setIsEditingRole(false);
                  }
                }}
                className={`w-full text-base sm:text-lg font-semibold transition-all rounded px-2.5 py-1 ${
                  !isReadOnly && isEditingRole
                    ? 'bg-white dark:bg-slate-900 border border-[var(--acube-gold)] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--acube-gold)]/40 shadow-xs'
                    : 'bg-transparent text-slate-900 dark:text-slate-100 border-transparent outline-none cursor-default'
                }`}
                placeholder={isReadOnly ? 'Not specified' : 'Enter role title'}
              />
            </div>

            {/* 3. Years of Experience Field */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <Clock size={12} className="text-[var(--acube-gold)]" />
                  Years of Experience
                </span>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditingExp) {
                        saveToDatabase({ experience: profileData.experience });
                        setIsEditingExp(false);
                      } else {
                        setIsEditingExp(true);
                      }
                    }}
                    className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-[var(--acube-gold)] hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
                    title={isEditingExp ? "Save Experience" : "Edit Experience"}
                  >
                    {isEditingExp ? <Check size={15} className="text-emerald-600 dark:text-emerald-400" /> : <Pencil size={13} />}
                  </button>
                )}
              </div>

              <input
                ref={expInputRef}
                type="text"
                value={profileData.experience}
                readOnly={isReadOnly || !isEditingExp}
                onChange={(e) => { if (!isReadOnly) setProfileData(prev => ({ ...prev, experience: e.target.value })); }}
                onKeyDown={(e) => {
                  if (!isReadOnly && e.key === 'Enter') {
                    saveToDatabase({ experience: profileData.experience });
                    setIsEditingExp(false);
                  }
                }}
                onBlur={() => {
                  if (!isReadOnly && isEditingExp) {
                    saveToDatabase({ experience: profileData.experience });
                    setIsEditingExp(false);
                  }
                }}
                className={`w-full text-base sm:text-lg font-semibold transition-all rounded px-2.5 py-1 ${
                  !isReadOnly && isEditingExp
                    ? 'bg-white dark:bg-slate-900 border border-[var(--acube-gold)] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--acube-gold)]/40 shadow-xs'
                    : 'bg-transparent text-slate-900 dark:text-slate-100 border-transparent outline-none cursor-default'
                }`}
                placeholder={isReadOnly ? 'Not specified' : 'e.g. 10+ years'}
              />
            </div>

          </div>
        </div>

        {/* ── RIGHT COLUMN: ABOUT, RESUME, SKILLS (PULSEPM THEME) ─── */}
        <div 
          className="lg:col-span-7 jira-card p-6 sm:p-8 rounded-xl shadow-lg space-y-7 transition-colors"
          style={{ background: 'var(--color-surface-solid)', border: '1px solid var(--color-border)' }}
        >
          
          {/* 1. About Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800/80">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-2">
                <FileText size={14} className="text-[var(--acube-gold)]" />
                Professional Summary & Bio
              </span>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => {
                    if (isEditingAbout) {
                      saveToDatabase({ about: profileData.about });
                      setIsEditingAbout(false);
                    } else {
                      setIsEditingAbout(true);
                    }
                  }}
                  className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-[var(--acube-gold)] hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
                  title={isEditingAbout ? "Save Biography" : "Edit Biography"}
                >
                  {isEditingAbout ? <Check size={15} className="text-emerald-600 dark:text-emerald-400" /> : <Pencil size={13} />}
                </button>
              )}
            </div>

            {!isReadOnly && isEditingAbout ? (
              <div className="space-y-2.5">
                <textarea
                  ref={aboutTextareaRef}
                  rows={5}
                  value={profileData.about}
                  onChange={(e) => setProfileData(prev => ({ ...prev, about: e.target.value }))}
                  className="w-full text-sm text-slate-900 dark:text-slate-100 p-3 bg-white dark:bg-slate-900 border border-[var(--acube-gold)] rounded-lg focus:outline-none focus:ring-1 focus:ring-[var(--acube-gold)]/40 leading-relaxed font-sans shadow-inner"
                  placeholder="Enter executive biography..."
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditingAbout(false)}
                    className="text-xs px-3 py-1 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      saveToDatabase({ about: profileData.about });
                      setIsEditingAbout(false);
                    }}
                    className="text-xs px-3.5 py-1 bg-[var(--acube-gold)] hover:bg-yellow-400 text-slate-950 font-bold rounded shadow-xs"
                  >
                    Save Summary
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed font-normal">
                  {profileData.about ? (
                    isAboutExpanded ? (
                      profileData.about
                    ) : (
                      profileData.about.length > 210 ? (
                        `${profileData.about.slice(0, 210)}...`
                      ) : (
                        profileData.about
                      )
                    )
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400 italic">
                      {isReadOnly ? 'No summary provided yet.' : 'No summary provided yet. Click the pencil icon to add a bio.'}
                    </span>
                  )}
                </p>

                {profileData.about.length > 210 && (
                  <button
                    type="button"
                    onClick={() => setIsAboutExpanded(prev => !prev)}
                    className="text-xs text-[var(--acube-gold)] font-semibold hover:underline block pt-0.5"
                  >
                    {isAboutExpanded ? 'Show less' : 'Read full summary'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 2. Resume & Career Documentation Section */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800/80">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-2">
                <ShieldCheck size={14} className="text-[var(--acube-gold)]" />
                Resume & Career Documentation
              </span>
            </div>

            {/* Hidden direct file input for Kebab Menu Import */}
            <input
              ref={directResumeInputRef}
              type="file"
              accept=".pdf,.docx,.doc,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              onChange={handleDirectResumeFileImport}
            />

            {/* Warning banner if triggered */}
            {resumeActionWarning && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg text-xs font-medium bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 animate-fade-up">
                <AlertCircle size={15} className="flex-shrink-0 text-amber-500" />
                <span>{resumeActionWarning}</span>
              </div>
            )}

            {profileData.resumeData ? (
              /* VIEW MODE: Actual Uploaded Document Display Card (clickable to preview) */
              <div
                role="button"
                tabIndex={0}
                onClick={handleOpenResumePreview}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenResumePreview();
                  }
                }}
                title="Click to preview uploaded resume document"
                className="bg-slate-50 hover:bg-slate-100/90 dark:bg-slate-900/70 dark:hover:bg-slate-900 border border-slate-200 hover:border-[var(--acube-gold)]/60 dark:border-slate-800 dark:hover:border-[var(--acube-gold)]/60 rounded-xl p-3.5 flex items-center gap-3.5 transition-all shadow-xs cursor-pointer group/resume"
              >
                {/* Format-specific badge */}
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0 ${getResumeFileMeta(profileData.resumeName).badgeClass}`}>
                  <FileText size={20} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-200 truncate group-hover/resume:text-[var(--acube-gold)] transition-colors">
                    {profileData.resumeName || 'Resume.pdf'}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    {profileData.resumeSize ? `${profileData.resumeSize} • ` : ''}
                    {getResumeFileMeta(profileData.resumeName).typeLabel} • Ready for Review
                  </p>
                </div>
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 group-hover/resume:text-[var(--acube-gold)] transition-colors pr-1">
                  <Eye size={14} />
                  <span>Preview</span>
                </span>
                {/* Action / Kebab Menu at exact place (hidden in readOnly view) */}
                {!isReadOnly && renderResumeKebabMenu()}
              </div>
            ) : (
              /* VIEW MODE: When no document is uploaded */
              <div className="flex items-center justify-between py-2.5 px-0.5 gap-3">
                <p className="text-sm font-semibold text-rose-500 dark:text-rose-400">
                  no document uploaded yet.{' '}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    (Documents uploaded are preferred more in pdf format.)
                  </span>
                </p>
                {/* Action / Kebab Menu at exact place (hidden in readOnly view) */}
                {!isReadOnly && renderResumeKebabMenu()}
              </div>
            )}
          </div>

          {/* 3. Skills Section */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800/80">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-2">
                <Sparkles size={14} className="text-[var(--acube-gold)]" />
                Technical Competencies & Skills
              </span>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => setIsEditingSkills(prev => !prev)}
                  className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-[var(--acube-gold)] hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
                  title={isEditingSkills ? "Done Editing Skills" : "Edit Skills"}
                >
                  {isEditingSkills ? <Check size={15} className="text-emerald-600 dark:text-emerald-400" /> : <Pencil size={13} />}
                </button>
              )}
            </div>

            {!isReadOnly && isEditingSkills && (
              <form onSubmit={handleAddSkill} className="flex gap-2 mb-3">
                <input
                  type="text"
                  value={newSkillInput}
                  onChange={(e) => setNewSkillInput(e.target.value)}
                  placeholder="Add skill (e.g. Next.js, Kubernetes, Docker)..."
                  className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[var(--acube-gold)] text-slate-900 dark:text-slate-100 font-sans"
                />
                <button
                  type="submit"
                  className="bg-[var(--acube-gold)] hover:bg-yellow-400 text-slate-950 font-bold px-3.5 py-1.5 rounded-lg text-xs flex items-center gap-1 shadow-xs transition-colors"
                >
                  <Plus size={13} /> Add
                </button>
              </form>
            )}

            {/* Pill Badges matching PulsePM Design Language in both Light & Dark modes */}
            <div className="flex flex-wrap gap-2 pt-1">
              {profileData.skills.map((skill, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-slate-100 hover:bg-slate-200/80 text-slate-800 border border-slate-200/90 dark:bg-slate-900/90 dark:hover:bg-slate-800 dark:text-slate-200 dark:border-slate-700/80 hover:border-[var(--acube-gold)]/60 dark:hover:border-[var(--acube-gold)]/60 transition-all shadow-2xs"
                >
                  <span>{skill}</span>
                  {!isReadOnly && isEditingSkills && (
                    <button
                      type="button"
                      onClick={() => handleRemoveSkill(skill)}
                      className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 p-0.5 ml-0.5"
                      title="Remove skill"
                    >
                      <X size={12} />
                    </button>
                  )}
                </span>
              ))}
              {profileData.skills.length === 0 && (
                <span className="text-xs text-slate-500 dark:text-slate-400 italic">
                  {isReadOnly ? 'No skills listed yet.' : 'No skills listed yet. Click pencil icon to add skills.'}
                </span>
              )}
            </div>
          </div>

        </div>

      </div>
      )}

      {/* ── PROFILE PHOTO MODAL (Remove Existing Image / Upload New Image) ── */}
      {!isReadOnly && showAvatarModal && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs animate-fade-in"
          onClick={() => setShowAvatarModal(false)}
        >
          <div 
            className="jira-card w-full max-w-sm rounded-2xl shadow-2xl p-6 space-y-5 border border-slate-200 dark:border-slate-800 transition-all transform scale-100"
            style={{ background: 'var(--color-surface-solid)' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-[var(--acube-gold)] flex items-center justify-center">
                  <Camera size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Profile Photo</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Choose an option for your avatar</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAvatarModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            {/* Current Photo Preview */}
            <div className="flex flex-col items-center justify-center py-2 space-y-2">
              <div className="w-24 h-24 rounded-full overflow-hidden border-2 border-[var(--acube-gold)] shadow-md flex items-center justify-center bg-slate-100 dark:bg-slate-900">
                {profileData.avatarUrl ? (
                  <img 
                    src={profileData.avatarUrl} 
                    alt="Profile preview" 
                    className="w-full h-full object-cover" 
                  />
                ) : (
                  <span 
                    className="text-2xl font-black text-[var(--acube-gold)]"
                    style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                  >
                    {getInitials(profileData.name)}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">
                {profileData.avatarUrl ? 'Current Profile Image' : 'Default Monogram Avatar'}
              </p>
            </div>

            {/* Actions: Upload a new image & Remove the existing image */}
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={handleTriggerUploadImage}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-[var(--acube-gold)] hover:bg-yellow-400 text-slate-950 flex items-center justify-center gap-2 shadow-xs transition-all hover:scale-[1.01] cursor-pointer"
              >
                <Upload size={14} />
                <span>Upload a new image</span>
              </button>

              <button
                type="button"
                onClick={handleRemoveAvatar}
                disabled={!profileData.avatarUrl}
                className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-all ${
                  profileData.avatarUrl
                    ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/30 hover:scale-[1.01] cursor-pointer'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800 cursor-not-allowed opacity-60'
                }`}
              >
                <Trash2 size={14} />
                <span>{profileData.avatarUrl ? 'Remove the existing image' : 'No existing image to remove'}</span>
              </button>
            </div>

            {/* Cancel button */}
            <div className="pt-2 text-center border-t border-slate-100 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setShowAvatarModal(false)}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 font-medium transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── RESUME DOCUMENT PREVIEW MODAL (Portaled to body for center-viewport display) ── */}
      {resumePreviewOpen && createPortal(
        <div
          className="fixed inset-0 w-screen h-screen z-[10050] flex items-center justify-center p-4 sm:p-6 bg-black/75 backdrop-blur-sm animate-fade-in"
          onClick={() => setResumePreviewOpen(false)}
        >
          <div
            className="jira-card w-full max-w-5xl rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
            style={{ background: 'var(--color-surface-solid)', height: '86vh' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Preview Modal Header */}
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${getResumeFileMeta(profileData.resumeName).badgeClass}`}>
                  <FileText size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {profileData.resumeName || 'Resume.pdf'}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {profileData.resumeSize ? `${profileData.resumeSize} • ` : ''}
                    {getResumeFileMeta(profileData.resumeName).typeLabel}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {resumePreviewUrl && (resumePreviewMime === 'application/pdf' || (profileData.resumeName || '').toLowerCase().endsWith('.pdf')) && (
                  <a
                    href={resumePreviewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors"
                    title="Open PDF in new browser tab"
                  >
                    <ExternalLink size={13} />
                    <span className="hidden sm:inline">New Tab</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleMenuDownload}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--acube-gold)] hover:bg-yellow-400 text-slate-950 transition-colors cursor-pointer"
                  title="Download resume document"
                >
                  <Download size={13} />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setResumePreviewOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title="Close preview"
                  aria-label="Close preview"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Preview Modal Content */}
            <div className="flex-1 min-h-0 bg-slate-100 dark:bg-slate-950 flex items-center justify-center overflow-hidden">
              {resumePreviewError ? (
                <div className="max-w-md text-center p-6 space-y-3">
                  <AlertCircle size={32} className="mx-auto text-amber-500" />
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {resumePreviewError}
                  </p>
                  <button
                    type="button"
                    onClick={handleMenuDownload}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-[var(--acube-gold)] hover:bg-yellow-400 text-slate-950 cursor-pointer"
                  >
                    <Download size={14} />
                    <span>Download Document</span>
                  </button>
                </div>
              ) : resumePreviewUrl && (resumePreviewMime === 'application/pdf' || (profileData.resumeName || '').toLowerCase().endsWith('.pdf')) ? (
                <iframe
                  src={resumePreviewUrl}
                  title={profileData.resumeName || 'Resume Preview'}
                  className="w-full h-full border-0 bg-white"
                />
              ) : resumePreviewUrl && resumePreviewMime?.startsWith('image/') ? (
                <div className="w-full h-full overflow-auto flex items-center justify-center p-4">
                  <img
                    src={resumePreviewUrl}
                    alt={profileData.resumeName || 'Resume preview'}
                    className="max-w-full max-h-full object-contain rounded-lg shadow-lg"
                  />
                </div>
              ) : (
                <div className="max-w-md text-center p-6 space-y-3">
                  <FileText size={36} className="mx-auto text-blue-500" />
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Inline browser preview is available for PDF documents.
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    This file ({profileData.resumeName || 'Document'}) is a non-PDF format. Download it to view it locally. (Documents uploaded are preferred more in pdf format.)
                  </p>
                  <button
                    type="button"
                    onClick={handleMenuDownload}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-[var(--acube-gold)] hover:bg-yellow-400 text-slate-950 cursor-pointer"
                  >
                    <Download size={14} />
                    <span>Download Document</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
