import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Clock, ClipboardList, MessageSquare,
  ChevronDown, ChevronUp, CheckCircle, ShieldAlert, Send, Paperclip,
  X, Check, Edit2, Save, Edit3, Filter, Edit, Flower, Ship, AlertOctagon, MessageCircle, MoreHorizontal, Trash2, ArrowRightLeft, UserCircle, Download
} from 'lucide-react';
import { Image as ImageIcon, Eye, Upload } from 'lucide-react';
import ColumnCustomizationModal from '../../components/modals/ColumnCustomizationModal';

import { defectApi } from '../../services/defectApi';
import { blobUploadService } from '../../services/blobUploadService';
import { generateId } from '../../services/idGenerator';
import { useAuth } from '../../context/AuthContext';
import AttachmentLink from '../../components/shared/AttachmentLink';
import { Info, Lock } from 'lucide-react';
// import { FilterHeader, DraggableTh, DefectSourceFilter, EquipmentFilter } from '../vessel/VesselDashboard';
import {
  FilterHeader,
  PrManagerPopover,
  EquipmentFilter,
  DefectSourceFilter,
  FloatingSelectWithIcon,
  InlineDateEdit,
  FloatingSelectText,
  OwnerFloatingSelectWithIcon
} from '../../components/shared/TableControls';

import {
  DndContext,
  closestCenter
} from '@dnd-kit/core';

import {
  SortableContext,
  useSortable,
  horizontalListSortingStrategy,
  arrayMove
} from '@dnd-kit/sortable';

import { CSS } from '@dnd-kit/utilities';
import {
  STATUS_OPTIONS, FILTER_STATUS_OPTIONS, PRIORITY_OPTIONS, DEADLINE_STATUS_OPTIONS, PR_STATUS_OPTIONS, COMPONENT_OPTIONS, DEFECT_SOURCE_OPTIONS,
  DEFECT_SOURCE_MAP, formatDate, toLocalDateInput, getDeadlineStatus, getDefectSourceLabel, paginate, SHORE_COLUMN_DEFINITIONS, COLUMN_MIN_WIDTHS
} from '../../components/shared/constants';

// --- CSS STYLES FOR SYSTEM MESSAGES ---
const systemMessageStyle = {
  display: 'flex',
  justifyContent: 'center',
  margin: '15px 0',
  width: '100%'
};

const systemPillStyle = {
  backgroundColor: '#f1f5f9',
  border: '1px solid #e2e8f0',
  color: '#64748b',
  fontSize: '11px',
  fontWeight: '600',
  padding: '4px 12px',
  borderRadius: '12px',
  textAlign: 'center',
  textTransform: 'uppercase',
  letterSpacing: '0.5px'
};

export const OWNER_OPTIONS = [
  { label: "Owner", value: true },
  { label: "Not Owner", value: false }
];


/**
 * SUB-COMPONENT: ThreadSection
 */



const useColumnResize = (setColumnWidths) => {
  const startXRef = useRef(0);
  const colRef = useRef(null);

  const onMouseMove = (e) => {
    if (!colRef.current) return;

    const delta = e.clientX - startXRef.current;

    setColumnWidths(prev => {
      const minWidth = COLUMN_MIN_WIDTHS[colRef.current] || 60;
      const newWidth = prev[colRef.current] + delta;

      return {
        ...prev,
        [colRef.current]: Math.max(newWidth, minWidth)
      };
    });

    startXRef.current = e.clientX;
  };

  const onMouseUp = () => {
    colRef.current = null;
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
  };

  const onMouseDown = (e, colKey) => {
    startXRef.current = e.clientX;
    colRef.current = colKey;

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  return { onMouseDown };
};


const ThreadSection = ({ defectId, defectStatus, closureRemarks }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [replyText, setReplyText] = useState("");
  const [files, setFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [mentionList, setMentionList] = useState([]);
  const [showMentions, setShowMentions] = useState(false);
  const [taggedUsers, setTaggedUsers] = useState([]);
  const [cursorPosition, setCursorPosition] = useState(0);
  const threadScrollRef = useRef(null);

  // ✅ Determine if this user has authority to approve (Shore/Admin)
  const canApprove = user?.role === 'SHORE' || user?.role === 'ADMIN';

  const { data: threads = [], isLoading } = useQuery({
    queryKey: ['threads', defectId],
    queryFn: () => defectApi.getThreads(defectId),
    enabled: !!defectId
  });

  const { data: vesselUsers = [] } = useQuery({
    queryKey: ['vessel-users', defectId],
    queryFn: () => defectApi.getVesselUsers(defectId),
    enabled: !!defectId
  });

  useEffect(() => {
    if (!threadScrollRef.current) return;

    threadScrollRef.current.scrollTop =
      threadScrollRef.current.scrollHeight;

  }, [threads]);

  const handleTextChange = (e) => {
    const text = e.target.value;
    const cursorPos = e.target.selectionStart;
    setReplyText(text);
    setCursorPosition(cursorPos);

    const textBeforeCursor = text.slice(0, cursorPos);
    const lastAtIndex = textBeforeCursor.lastIndexOf('@');

    if (lastAtIndex !== -1 && (lastAtIndex === 0 || text[lastAtIndex - 1] === ' ')) {
      const searchTerm = textBeforeCursor.slice(lastAtIndex + 1);
      const filtered = vesselUsers.filter(u =>
        u.name.toLowerCase().includes(searchTerm.toLowerCase()) &&
        u.id !== user?.id  // ✅ Exclude current user
      );
      setMentionList(filtered);
      setShowMentions(filtered.length > 0);
    } else {
      setShowMentions(false);
    }
  };

  const selectMention = (user) => {
    const textBeforeCursor = replyText.slice(0, cursorPosition);
    const lastAtIndex = textBeforeCursor.lastIndexOf('@');
    const textAfterCursor = replyText.slice(cursorPosition);
    const newText = replyText.slice(0, lastAtIndex) + `@${user.name} ` + textAfterCursor;
    setReplyText(newText);
    setTaggedUsers([...taggedUsers, user.id]);
    setShowMentions(false);
  };

  const handleReply = async () => {
    if (!replyText && files.length === 0) return;
    setIsUploading(true);

    try {
      const threadId = generateId();
      const uploadedAttachments = [];

      for (const file of files) {
        const attachmentId = generateId();
        const path = await blobUploadService.uploadBinary(file, defectId, attachmentId);
        uploadedAttachments.push({
          id: attachmentId,
          thread_id: threadId,
          file_name: file.name,
          file_size: file.size,
          content_type: file.type,
          blob_path: path
        });
      }

      await defectApi.createThread({
        id: threadId,
        defect_id: defectId,
        author: user?.job_title || "Superintendent",
        body: replyText,
        tagged_user_ids: taggedUsers
      });
      setTaggedUsers([]);

      for (const meta of uploadedAttachments)
        await defectApi.createAttachment(meta);

      setReplyText("");
      setFiles([]);
      queryClient.invalidateQueries(['threads', defectId]);
    } catch (err) {
      alert("Failed to send reply: " + err.message);
    } finally {
      setIsUploading(false);
    }
  };

  // ✅ Handle Approval / Rejection
  const handleDecision = async (decision) => {
    if (!window.confirm(`Are you sure you want to ${decision} this closure request?`)) return;

    const newStatus = decision === 'ACCEPT' ? 'CLOSED' : 'OPEN';

    try {
      await defectApi.updateDefect(defectId, { status: newStatus });
      queryClient.invalidateQueries(['defects']);
      queryClient.invalidateQueries(['threads', defectId]);
    } catch (err) {
      alert("Action failed: " + err.message);
    }
  };

  if (isLoading)
    return <div style={{ padding: '20px', color: '#64748b' }}>Loading conversation...</div>;

  return (
    <div className="thread-container">
      {/* HEADER */}
      <div style={{ padding: '12px 15px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', fontWeight: '600', fontSize: '13px', color: '#334155', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <MessageSquare size={16} /> Discussion & Updates
      </div>

      {/* MESSAGES AREA */}
      <div
        ref={threadScrollRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '15px',
          height: '400px',
          background: '#fafafa'
        }}
      >
        {threads.length === 0 ? (
          <p style={{ textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>No messages yet.</p>
        ) : (
          threads.map(t => {
            if (t.is_system_message) {
              return (
                <div key={t.id} style={{ textAlign: 'center', margin: '15px 0' }}>
                  <span style={{ background: '#f1f5f9', fontSize: '11px', padding: '4px 12px', borderRadius: '12px', color: '#64748b', fontWeight: '600' }}>
                    {t.body} • {new Date(t.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              );
            }

            const isMyMessage = t.user_id === user?.id;
            return (
              <div key={t.id} style={{ display: 'flex', justifyContent: isMyMessage ? 'flex-end' : 'flex-start', marginBottom: '15px' }}>
                <div style={{ maxWidth: '70%', padding: '12px', background: isMyMessage ? '#dcf8c6' : 'white', borderRadius: isMyMessage ? '12px 12px 2px 12px' : '12px 12px 12px 2px', border: '1px solid #e2e8f0', boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', gap: '10px' }}>
                    <strong style={{ fontSize: '13px', color: isMyMessage ? '#065f46' : '#1e293b' }}>{t.author}</strong>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>{new Date(t.created_at).toLocaleString()}</span>
                  </div>
                  <p style={{ fontSize: '14px', color: '#334155', margin: '0' }}>{t.body}</p>
                  {t.attachments?.length > 0 && (
                    <div style={{ marginTop: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {t.attachments.map(a => <AttachmentLink key={a.id} attachment={a} />)}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ✅ PENDING CLOSURE APPROVAL BOX - BETWEEN MESSAGES AND INPUT */}
      {defectStatus === 'PENDING_CLOSURE' && (
        <div style={{
          padding: '10px 15px',
          background: '#fff7ed',
          borderTop: '1px solid #fdba74',
          borderBottom: '1px solid #fdba74',
          width: '100%',
          boxSizing: 'border-box'
        }}>
          <div style={{
            display: 'flex',
            gap: '10px',
            alignItems: 'flex-start',
            maxWidth: '100%'
          }}>
            <AlertOctagon size={20} color="#ea580c" style={{ marginTop: '2px', flexShrink: 0 }} />
            <div style={{
              flex: 1,
              minWidth: 0,
              overflow: 'hidden'
            }}>
              <h4 style={{
                margin: '0 0 5px 0',
                color: '#9a3412',
                fontSize: '14px',
                fontWeight: '700'
              }}>
                Closure Requested
              </h4>
              <p style={{
                margin: 0,
                fontSize: '13px',
                color: '#334155',
                fontStyle: 'italic',
                marginBottom: '10px',
                wordWrap: 'break-word',
                overflowWrap: 'break-word',
                whiteSpace: 'pre-wrap',      // ✅ Preserve line breaks and wrap text
                wordBreak: 'break-word',     // ✅ Break long words if needed
                maxWidth: '100%',            // ✅ Don't exceed parent width
                overflow: 'hidden'           // ✅ Hide any overflow
              }}>
                {closureRemarks || 'No remarks provided.'}
              </p>

              {/* Only show buttons to Shore/Admin */}
              {canApprove ? (
                <div style={{
                  display: 'flex',
                  gap: '10px',
                  flexWrap: 'wrap'
                }}>
                  <button
                    onClick={() => handleDecision('ACCEPT')}
                    style={{
                      background: '#16a34a',
                      color: 'white',
                      border: 'none',
                      padding: '6px 12px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      cursor: 'pointer',
                      fontWeight: '600',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    <CheckCircle size={14} /> Accept & Close
                  </button>
                  <button
                    onClick={() => handleDecision('REJECT')}
                    style={{
                      background: '#dc2626',
                      color: 'white',
                      border: 'none',
                      padding: '6px 12px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      cursor: 'pointer',
                      fontWeight: '600',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    <X size={14} /> Reject
                  </button>
                </div>
              ) : (
                <div style={{
                  fontSize: '12px',
                  color: '#ea580c',
                  fontWeight: '600'
                }}>
                  ⏳ Waiting for Shore Approval...
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* INPUT SECTION OR CLOSED STATE */}
      {defectStatus !== 'CLOSED' ? (
        <div style={{ padding: '12px', borderTop: '1px solid #e2e8f0', background: 'white' }}>
          <div style={{ position: 'relative' }}>
            <textarea
              style={{
                width: '100%',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                padding: '10px 70px 10px 10px',
                fontSize: '13px',
                height: '80px',      // 👈 FIXED
                resize: 'none',      // 👈 IMPORTANT
                outline: 'none'
              }}
              placeholder="Type an update (@ to mention)..."
              value={replyText}
              onChange={handleTextChange}
            />

            {/* SEND BUTTON INSIDE TEXTAREA */}
            <button
              onClick={handleReply}
              disabled={isUploading || (!replyText && files.length === 0)}
              style={{
                position: 'absolute',
                bottom: '27px',
                right: '15px',
                background: '#ea580c',
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                padding: '6px 12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '12px',
                fontWeight: '600'
              }}
            >
              <Send size={20} />
            </button>

            {/* MENTIONS DROPDOWN */}
            {showMentions && (
              <div
                style={{
                  position: 'absolute',
                  bottom: '80px',
                  left: '10px',
                  background: 'white',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                  zIndex: 100,
                  maxWidth: '250px',
                  maxHeight: '200px',
                  overflowY: 'auto'
                }}
              >
                {mentionList.map(u => (
                  <div
                    key={u.id}
                    onClick={() => selectMention(u)}
                    style={{
                      padding: '8px 12px',
                      cursor: 'pointer',
                      borderBottom: '1px solid #f1f5f9',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '13px'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                    onMouseLeave={(e) => e.currentTarget.style.background = 'white'}
                  >
                    <UserCircle size={14} /> {u.name}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ATTACHMENT ROW */}
          <div style={{ display: 'flex', alignItems: 'center', marginTop: '8px' }}>
            <label
              style={{
                cursor: 'pointer',
                color: '#64748b',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '12px'
              }}
            >
              <Paperclip size={16} />
              <input type="file" multiple hidden onChange={e => setFiles(Array.from(e.target.files))} />
              {files.length > 0 ? `${files.length} file(s)` : 'Attach'}
            </label>
          </div>
        </div>

      ) : (
        <div style={{ padding: '12px', borderTop: '1px solid #e2e8f0', textAlign: 'center', background: '#f8fafc', color: '#64748b', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
          <Lock size={14} /> Thread Locked (Defect Closed)
        </div>
      )}
    </div>
  );
};


const BeforeAfterImageUpload = ({ defectId, type, isMandatory, defectStatus, onToggleRequired }) => {
  const queryClient = useQueryClient();
  const [files, setFiles] = useState([]);
  const [previewImages, setPreviewImages] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [showSidebar, setShowSidebar] = useState(false);

  const isClosed = defectStatus === 'CLOSED';

  const { data: existingImages = [] } = useQuery({
    queryKey: [`${type}-images`, defectId],
    queryFn: async () => {
      const images = await defectApi.getDefectImages(defectId, type);
      return images || [];
    }
  });

  const handleFileChange = (e) => {
    if (isClosed) return;

    const newFiles = Array.from(e.target.files);
    const MAX_SIZE = 1024 * 1024;
    const validFiles = [];
    const rejectedFiles = [];

    newFiles.forEach(file => {
      if (file.size > MAX_SIZE) {
        rejectedFiles.push(`${file.name} (${(file.size / 1024 / 1024).toFixed(2)}MB)`);
      } else if (file.type.startsWith('image/')) {
        validFiles.push(file);
        const reader = new FileReader();
        reader.onload = (e) => {
          setPreviewImages(prev => [...prev, {
            id: generateId(),
            url: e.target.result,
            name: file.name,
            isPreview: true
          }]);
        };
        reader.readAsDataURL(file);
      }
    });

    if (rejectedFiles.length > 0) {
      alert(`⚠️ Files exceeding 1MB:\n${rejectedFiles.join('\n')}`);
    }

    if (validFiles.length > 0) {
      setFiles(prev => [...prev, ...validFiles]);
    }
  };

  const handleUpload = async () => {
    if (files.length === 0 || isClosed) return;
    setIsUploading(true);
    try {
      for (const file of files) {
        const imageId = generateId();
        const blobPath = await blobUploadService.uploadBinary(file, defectId, imageId);
        await defectApi.saveDefectImage({
          id: imageId,
          defect_id: defectId,
          image_type: type,
          file_name: file.name,
          file_size: file.size,
          blob_path: blobPath
        });
      }
      alert('✅ Images uploaded successfully!');
      setFiles([]);
      setPreviewImages([]);
      queryClient.invalidateQueries([`${type}-images`, defectId]);
    } catch (err) {
      alert('❌ Upload failed: ' + err.message);
    } finally {
      setIsUploading(false);
    }
  };

  const allImages = [
    ...existingImages.map(img => ({ id: img.id, url: img.image_url, name: img.file_name, uploaded: true })),
    ...previewImages
  ];

  const totalCount = allImages.length;

  return (
    <div style={{ padding: '12px', background: isClosed ? '#f8fafc' : 'white', borderRadius: '8px', border: '1px solid #e2e8f0', opacity: isClosed ? 0.7 : 1 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <h4 style={{ margin: 0, fontSize: '13px', color: '#334155', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <ImageIcon size={14} />
          {type === 'before' ? 'Before' : 'After'}
          {totalCount > 0 && (
            <span style={{ fontSize: '10px', background: '#e0f2fe', color: '#0369a1', padding: '2px 6px', borderRadius: '10px', fontWeight: '600' }}>
              {totalCount}
            </span>
          )}
        </h4>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          {/* ✅ NEW: Compact Requirement Toggle Badge */}
          {!isClosed && onToggleRequired && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                onToggleRequired();
              }}
              style={{
                cursor: 'pointer',
                padding: '4px 8px',
                borderRadius: '12px',
                border: isMandatory ? '1px solid #dc2626' : '1px solid #3b82f6',
                background: isMandatory ? '#fee2e2' : '#dbeafe',
                fontSize: '10px',
                fontWeight: '700',
                color: isMandatory ? '#dc2626' : '#1e40af',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                transition: 'all 0.2s ease',
                userSelect: 'none'
              }}
              title={`Click to toggle requirement level`}
            >
              <div style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                border: isMandatory ? '2px solid #dc2626' : '2px solid #3b82f6',
                background: 'white'
              }} />
              {isMandatory ? '⚠️ MANDATORY' : '📸 IMAGE REQUIRED'}
            </div>)}

          {totalCount > 0 && (
            <button
              onClick={() => setShowSidebar(true)}
              style={{
                background: '#0ea5e9',
                color: 'white',
                border: 'none',
                borderRadius: '4px',
                padding: '4px 8px',
                fontSize: '11px',
                fontWeight: '600',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <Eye size={12} /> View
            </button>
          )}
        </div>
      </div>

      {!isClosed && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="file"
            multiple
            accept="image/*"
            id={`${type}-upload-${defectId}`}
            onChange={handleFileChange}
            hidden
          />
          <label
            htmlFor={`${type}-upload-${defectId}`}
            style={{
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              color: '#ea580c',
              fontWeight: '600',
              fontSize: '11px',
              padding: '6px 10px',
              border: '1px dashed #cbd5e1',
              borderRadius: '4px',
              background: '#f8fafc',
              transition: 'all 0.2s'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = '#ea580c';
              e.currentTarget.style.background = '#fff7ed';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = '#cbd5e1';
              e.currentTarget.style.background = '#f8fafc';
            }}
          >
            <Upload size={12} /> Upload
          </label>

          {files.length > 0 && (
            <button
              onClick={handleUpload}
              disabled={isUploading}
              style={{
                background: '#10b981',
                color: 'white',
                border: 'none',
                borderRadius: '4px',
                padding: '6px 10px',
                fontSize: '11px',
                fontWeight: '600',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              {isUploading ? 'Uploading...' : `Upload (${files.length})`}
            </button>
          )}
        </div>
      )}

      {isClosed && (
        <div style={{ fontSize: '11px', color: '#64748b', textAlign: 'center', padding: '8px' }}>
          <Lock size={12} style={{ display: 'inline', marginRight: '4px' }} />
          Upload disabled (Defect closed)
        </div>
      )}

      {isMandatory && (
        <div style={{
          marginTop: '8px',
          background: '#fef3c7',
          border: '1px solid #fbbf24',
          borderRadius: '4px',
          padding: '6px',
          fontSize: '10px',
          color: '#92400e',
          fontWeight: '600',
          textAlign: 'center'
        }}>
          ⚠️ MANDATORY
        </div>
      )}

      {showSidebar && (
        <ImageSidebar
          images={allImages}
          onClose={() => setShowSidebar(false)}
          title={`${type === 'before' ? 'Before' : 'After'} Images`}
        />
      )}
    </div>
  );
};

const ImageGalleryModal = ({ images, initialIndex = 0, onClose }) => {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  if (!images || images.length === 0) return null;

  const handlePrev = () => setCurrentIndex((prev) => (prev === 0 ? images.length - 1 : prev - 1));
  const handleNext = () => setCurrentIndex((prev) => (prev === images.length - 1 ? 0 : prev + 1));

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(0, 0, 0, 0.95)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        cursor: 'pointer'
      }}
    >
      <button
        onClick={(e) => { e.stopPropagation(); onClose(); }}
        style={{
          position: 'absolute',
          top: '20px',
          right: '20px',
          background: 'white',
          border: 'none',
          borderRadius: '50%',
          width: '40px',
          height: '40px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
          zIndex: 10000
        }}
      >
        <X size={20} />
      </button>

      {images.length > 1 && (
        <>
          <button
            onClick={(e) => { e.stopPropagation(); handlePrev(); }}
            style={{
              position: 'absolute',
              left: '20px',
              background: 'white',
              border: 'none',
              borderRadius: '50%',
              width: '40px',
              height: '40px',
              cursor: 'pointer',
              fontSize: '20px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
            }}
          >
            ‹
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); handleNext(); }}
            style={{
              position: 'absolute',
              right: '20px',
              background: 'white',
              border: 'none',
              borderRadius: '50%',
              width: '40px',
              height: '40px',
              cursor: 'pointer',
              fontSize: '20px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
            }}
          >
            ›
          </button>
        </>
      )}

      <div style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
        <img
          src={images[currentIndex].url}
          alt={images[currentIndex].name}
          style={{
            maxWidth: '85vw',
            maxHeight: '85vh',
            objectFit: 'contain',
            borderRadius: '8px'
          }}
        />
        <p style={{ color: 'white', marginTop: '15px', fontSize: '14px' }}>
          {currentIndex + 1} / {images.length} - {images[currentIndex].name}
        </p>
      </div>
    </div>
  );
};


const ImageSidebar = ({ images, onClose, title }) => {
  const [selectedIndex, setSelectedIndex] = useState(null);

  return (
    <>
      <div
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: '320px',
          background: 'white',
          boxShadow: '-4px 0 12px rgba(0,0,0,0.15)',
          zIndex: 1000,
          display: 'flex',
          flexDirection: 'column',
          borderLeft: '1px solid #e2e8f0'
        }}
      >
        <div style={{
          padding: '15px 20px',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: '#f8fafc'
        }}>
          <h3 style={{ margin: 0, fontSize: '15px', color: '#334155', fontWeight: '700' }}>
            {title} ({images.length})
          </h3>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: '#94a3b8',
              padding: '4px',
              display: 'flex'
            }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '15px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {images.map((img, idx) => (
              <div
                key={img.id}
                onClick={() => setSelectedIndex(idx)}
                style={{
                  position: 'relative',
                  borderRadius: '8px',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  border: '2px solid #e2e8f0',
                  transition: 'all 0.2s'
                }}
                onMouseEnter={(e) => e.currentTarget.style.borderColor = '#ea580c'}
                onMouseLeave={(e) => e.currentTarget.style.borderColor = '#e2e8f0'}
              >
                <img
                  src={img.url}
                  alt={img.name}
                  style={{
                    width: '100%',
                    height: '180px',
                    objectFit: 'cover'
                  }}
                />
                <div style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  right: 0,
                  background: 'linear-gradient(to top, rgba(0,0,0,0.7), transparent)',
                  padding: '8px',
                  color: 'white'
                }}>
                  <p style={{
                    margin: 0,
                    fontSize: '11px',
                    fontWeight: '600',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}>
                    {img.name}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {selectedIndex !== null && (
        <ImageGalleryModal
          images={images}
          initialIndex={selectedIndex}
          onClose={() => setSelectedIndex(null)}
        />
      )}
    </>
  );
};


const ShoreDashboard = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const location = useLocation();

  // const [expandedRow, setExpandedRow] = useState(null);
  // const [openThreadRow, setOpenThreadRow] = useState(null);

  const { user } = useAuth();

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const rowRefs = useRef({});
  const [expandedDescId, setExpandedDescId] = useState(null);
  const [activeDescDefect, setActiveDescDefect] = useState(null);
  const [descDraft, setDescDraft] = useState('');
  const [activePrId, setActivePrId] = useState(null);
  const [showColumnModal, setShowColumnModal] = useState(false);
  const [closureModalOpen, setClosureModalOpen] = useState(false);
  const [closureDefect, setClosureDefect] = useState(null);
  const [closureValidation, setClosureValidation] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const isShoreUser = user?.role === 'SHORE' || user?.job_title?.toLowerCase().includes('superintendent');


  const [filters, setFilters] = useState({
    date_identified_from: '',
    date_identified_to: '',
    date_identified_sort: '',
    target_close_date: '',
    target_close_date_sort: '',
    equipment: [],
    vessel: [],
    description: '',
    priority: '',
    status: '',
    pr_number: '',
    pr_status: '',
    defect_source: [],
    deadline_status: '',
    is_owner: ''
  });

  const [visibleColumns, setVisibleColumns] = useState([
    'date',
    'deadline',
    'source',
    'equipment',
    'description',
    'priority',
    "owner",
    'status',
    'deadline_icon',
    'chat',
    'pr_details'
  ]);

  const [expandedId, setExpandedId] = useState(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const [isEditMode, setIsEditMode] = useState(false);

  const [columnWidths, setColumnWidths] = useState({
    sno: 20,
    date_identified: 20,
    target_close_date: 20,
    defect_source: 20,
    equipment: 20,
    pr_number: 20
  });

  const { onMouseDown } = useColumnResize(setColumnWidths);
  // --- QUERY: FETCH ALL DEFECTS ---
  const { data: defects = [], isLoading } = useQuery({
    queryKey: ['defects', 'global-list'],
    queryFn: () => defectApi.getDefects()
  });

  const { data: userPreferences, isLoading: preferencesLoading } = useQuery({
    queryKey: ['user-preferences'],
    queryFn: defectApi.getUserPreferences,
    staleTime: 5 * 60 * 1000, // Cache for 5 minutes
  });

  const updateColumnsMutation = useMutation({
    mutationFn: defectApi.updateColumnPreferences,
    onSuccess: (data) => {
      console.log('✅ Column preferences saved to database');
    },
    onError: (error) => {
      console.error('❌ Failed to save column preferences:', error);
    }
  });

  useEffect(() => {
    if (!userPreferences?.preferences?.vessel_columns) return;

    const columns = userPreferences.preferences.vessel_columns;

    console.log('📥 Loading saved column order from database:', columns);

    // Handle migration from old structure
    if (columns.includes('priority_status')) {
      const migrated = columns
        .filter(c => c !== 'priority_status')
        .concat(['priority', 'status', 'deadline_icon', 'chat']);

      console.log('🔄 Migrating old column structure:', migrated);
      setVisibleColumns(migrated);
      updateColumnsMutation.mutate(migrated);
    } else {
      // ✅ Use saved order as-is
      setVisibleColumns(columns);
    }
  }, [userPreferences, location.pathname]);

  // ✅ NEW: Mutation to save column preferences


  useEffect(() => {
    const handleOpenModal = () => {
      console.log('🎯 Opening column customization modal');
      setShowColumnModal(true);
    };

    window.addEventListener('openColumnCustomization', handleOpenModal);

    return () => {
      window.removeEventListener('openColumnCustomization', handleOpenModal);
    };
  }, []);


  const pendingOpenDefectRef = useRef(null);
  const isNotificationRef = useRef(false);
  const hasNavigatedRef = useRef(false); // ✅ NEW: Track if we've already navigated

  useEffect(() => {
    const highlightDefectId = searchParams.get('highlightDefectId');
    const targetId = highlightDefectId || location.state?.autoOpenDefectId;

    if (!targetId || defects.length === 0) return;

    // ✅ Prevent re-running after we've already handled this defect
    if (hasNavigatedRef.current === targetId) return;

    const defectIndex = defects.findIndex(d => d.id === targetId);
    if (defectIndex === -1) return;

    console.log('🎯 Auto-opening defect:', targetId);

    isNotificationRef.current = true;
    pendingOpenDefectRef.current = targetId;
    hasNavigatedRef.current = targetId; // ✅ Mark as handled

    // Clear all filters to ensure defect is visible
    setFilters({
      date_identified_from: '',
      date_identified_to: '',
      date_identified_sort: '',
      target_close_date: '',
      target_close_date_sort: '',
      equipment: [],
      vessel: [],          // ⭐ MISSING
      description: '',
      priority: '',
      status: '',
      pr_number: '',
      pr_status: '',
      defect_source: [],
      deadline_status: '',
      is_owner: ''         // ⭐ MISSING
    });


    // Calculate target page
    const targetPage = Math.ceil((defectIndex + 1) / pageSize);
    console.log(`📄 Defect is on page ${targetPage}, current page: ${currentPage}`);
    console.group("🔎 PAGE VERIFICATION");
    console.log("Clicked defect:", targetId);
    console.log("Defect index:", defectIndex);
    console.log("Page size:", pageSize);
    console.log("Expected page:", targetPage);
    console.log("Current page BEFORE set:", currentPage);
    console.groupEnd();


    // ✅ Navigate to target page (second effect will handle expansion)
    setCurrentPage(targetPage);

    // Clean up query params
    if (highlightDefectId) {
      searchParams.delete('highlightDefectId');
      setSearchParams(searchParams, { replace: true });
    }

    if (location.state?.autoOpenDefectId) {
      window.history.replaceState({}, document.title);
    }

  }, [defects, pageSize, searchParams, setSearchParams, location.state]); // ✅ Removed currentPage



  useEffect(() => {
    if (pendingOpenDefectRef.current) return;

    setCurrentPage(1);
  }, [filters]);

  useEffect(() => {
    const handleClickOutside = () => setExpandedDescId(null);
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);


  const getDeadlineStatus = (targetCloseDate) => {
    if (!targetCloseDate) return 'NORMAL';

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const deadline = new Date(targetCloseDate);
    deadline.setHours(0, 0, 0, 0);

    const diffDays = Math.ceil(
      (deadline - today) / (1000 * 60 * 60 * 24)
    );

    if (diffDays < 0) return 'OVERDUE';
    if (diffDays <= 15) return 'WARNING';
    return 'NORMAL';
  };


  const activeDefects = defects.filter(d => d.status !== 'CLOSED');

  const openCount = defects.filter(d => d.status === 'OPEN').length;
  const highPriorityCount = defects.filter(d => d.priority === 'HIGH').length;
  const criticalCount = defects.filter(d => d.priority === 'CRITICAL').length;
  const closedCount = defects.filter(d => d.status === 'CLOSED').length;

  const overdueCount = defects.filter(
    d => getDeadlineStatus(d.target_close_date) === 'OVERDUE'
  ).length;
  const pendingClosureCount = defects.filter(d =>
    d.status !== 'CLOSED' &&
    d.after_image_required === true &&
    (!d.after_images || d.after_images.length === 0)
  ).length;

  const equipmentList = useMemo(() => {
    if (!defects || defects.length === 0) return [];
    return [...new Set(defects.map(d => d.equipment_name).filter(Boolean))];
  }, [defects]);

  const handleFilterChange = (field, value) => {
    setFilters(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const VESSEL_OPTIONS = useMemo(() => {
    return Array.from(
      new Set(
        defects
          .map(d => d.vessel_name)
          .filter(Boolean)
      )
    ).sort();
  }, [defects]);

  const DeadlineIcon = ({ date }) => {
    const status = getDeadlineStatus(date);

    const config = {
      NORMAL: {
        color: '#00a115',
        title: 'Deadline OK'
      },
      WARNING: {
        color: '#f59e0b',
        title: 'Deadline within 15 days'
      },
      OVERDUE: {
        color: '#dc2626',
        title: 'Deadline crossed'
      }
    };

    return (
      <Clock
        size={20}
        color={config[status].color}
        title={config[status].title}
      />
    );
  };

  const getPriorityIcon = (priority) => {
    const colorMap = {
      CRITICAL: '#dc2626',   // red
      HIGH: '#f97316',       // orange
      MEDIUM: '#2563eb',     // blue
      LOW: '#16a34a'      // green
    };

    return (
      <AlertTriangle
        size={20}
        color={colorMap[priority] || '#94a3b8'}
      />
    );
  };

  const getStatusIcon = (status) => {
    if (status === 'CLOSED') {
      return <Flower size={20} color="#22c55e" title="Closed" />;
    }
    if (status === 'PENDING_CLOSURE') {
      return <AlertOctagon size={20} color="#f59e0b" title="Pending Closure" />;
    }
    return <Flower size={20} color="#3b82f6" title="Open" />;
  };
  const filteredData = useMemo(() => {
    let data = defects.filter(d => {
      const prString = d.pr_entries?.map(p => p.pr_number).join(', ') || '';

      const reportDate = d.date_identified
        ? new Date(d.date_identified.split('T')[0])
        : null;

      const fromDate = filters.date_identified_from
        ? new Date(filters.date_identified_from)
        : null;

      const toDate = filters.date_identified_to
        ? new Date(filters.date_identified_to)
        : null;

      const matchReportDate =
        (!fromDate || (reportDate && reportDate >= fromDate)) &&
        (!toDate || (reportDate && reportDate <= toDate));

      const matchDeadline = (() => {
        if (!filters.target_close_date) return true;
        if (!d.target_close_date) return false;

        const defectDeadline = new Date(d.target_close_date.split('T')[0]);
        const filterDate = new Date(filters.target_close_date);

        return defectDeadline < filterDate;
      })();


      const matchSource =
        filters.defect_source.length === 0 ||
        filters.defect_source.includes(d.defect_source);


      const matchEquip =
        filters.equipment.length === 0 ||
        filters.equipment.includes(d.equipment_name);

      const matchDesc =
        !filters.description ||
        d.description.toLowerCase().includes(filters.description.toLowerCase());

      const matchPrior =
        !filters.priority || d.priority === filters.priority;

      const matchStatus =
        isEditMode
          ? d.status === 'OPEN'
          : !filters.status || d.status === filters.status;

      const matchPrNo =
        !filters.pr_number ||
        prString.toLowerCase().includes(filters.pr_number.toLowerCase());

      const matchPrStatus =
        !filters.pr_status || d.pr_status === filters.pr_status;

      const matchDeadlineStatus =
        !filters.deadline_status ||
        getDeadlineStatus(d.target_close_date) === filters.deadline_status;

      const matchOwner =
        filters.is_owner === '' ||
        String(d.is_owner) === filters.is_owner;


      return (
        matchReportDate &&
        matchDeadline &&
        matchEquip &&
        matchDesc &&
        matchPrior &&
        matchStatus &&
        matchPrNo &&
        matchPrStatus &&
        matchSource &&
        matchDeadlineStatus &&
        matchOwner
      );
    });

    /* 🔽 SORTING LOGIC (SINGLE COLUMN AT A TIME) */
    if (filters.date_identified_sort) {
      data.sort((a, b) => {
        const da = a.date_identified ? new Date(a.date_identified) : null;
        const db = b.date_identified ? new Date(b.date_identified) : null;
        if (!da || !db) return 0;
        return filters.date_identified_sort === 'asc'
          ? da - db
          : db - da;
      });
    }


    if (filters.target_close_date_sort) {
      data.sort((a, b) => {
        const da = a.target_close_date ? new Date(a.target_close_date) : null;
        const db = b.target_close_date ? new Date(b.target_close_date) : null;
        if (!da || !db) return 0;
        return filters.target_close_date_sort === 'asc'
          ? da - db
          : db - da;
      });
    }

    return data;
  }, [defects, filters, isEditMode]);

  const totalPages = Math.max(1, Math.ceil(filteredData.length / pageSize));

  const paginatedData = useMemo(
    () => paginate(filteredData, currentPage, pageSize),
    [filteredData, currentPage, pageSize]
  );


  const DEFECTS_QUERY_KEY = ['defects', 'global-list'];

  const updateMutation = useMutation({
    mutationFn: ({ id, updates }) =>
      defectApi.updateDefect(id, updates),

    onMutate: async ({ id, updates }) => {
      // 1️⃣ Cancel ongoing fetch
      await queryClient.cancelQueries(DEFECTS_QUERY_KEY);

      // 2️⃣ Snapshot previous data
      const previousDefects = queryClient.getQueryData(DEFECTS_QUERY_KEY);

      // 3️⃣ Optimistic update
      queryClient.setQueryData(DEFECTS_QUERY_KEY, (old = []) =>
        old.map(d =>
          d.id === id ? { ...d, ...updates } : d
        )
      );

      return { previousDefects };
    },

    onError: (err, variables, context) => {
      // 4️⃣ Rollback on error
      if (context?.previousDefects) {
        queryClient.setQueryData(
          DEFECTS_QUERY_KEY,
          context.previousDefects
        );
      }
    },

    onSettled: () => {
      // 5️⃣ Sync with backend
      queryClient.invalidateQueries(DEFECTS_QUERY_KEY);
    }
  });

  const handleInlineUpdate = async (id, field, value) => {
    const defect = defects.find(d => d.id === id);
    if (!defect || defect[field] === value) return;

    // ✅ If changing status to CLOSED, open enhanced modal
    if (field === 'status' && value === 'CLOSED') {
      try {
        // Validate images first
        const validation = await defectApi.validateDefectImages(id);

        // Store data and open modal
        setClosureDefect(defect);
        setClosureValidation(validation);
        setClosureModalOpen(true);

      } catch (error) {
        alert('❌ Error validating defect: ' + error.message);
      }
      return;
    }

    updateMutation.mutate({ id, updates: { [field]: value } });
  };

  const scrollRowBelowHeader = (rowId) => {
    const anchor = document.getElementById(`row-${rowId}`);
    if (!anchor) return;

    anchor.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    });
  };
  const handleKpiFilter = (type) => {
    setCurrentPage(1);

    setFilters(prev => {
      switch (type) {
        case 'OPEN':
          return prev.status === 'OPEN'
            ? { ...prev, status: '' } // 🔁 toggle off
            : { ...prev, status: 'OPEN', priority: '', deadline_status: '' };

        case 'HIGH':
          return prev.priority === 'HIGH'
            ? { ...prev, priority: '' }
            : { ...prev, priority: 'HIGH', status: '', deadline_status: '' };

        case 'CRITICAL':
          return prev.priority === 'CRITICAL'
            ? { ...prev, priority: '' }
            : { ...prev, priority: 'CRITICAL', status: '', deadline_status: '' };

        case 'OVERDUE':
          return prev.deadline_status === 'OVERDUE'
            ? { ...prev, deadline_status: '' }
            : { ...prev, deadline_status: 'OVERDUE', status: '', priority: '' };

        case 'CLOSED':
          return prev.status === 'CLOSED'
            ? { ...prev, status: '' }
            : { ...prev, status: 'CLOSED', priority: '', deadline_status: '' };

        default:
          return prev;
      }
    });
  };

  // ✅ EXCEL EXPORT HANDLER
// ✅ EXCEL EXPORT HANDLER - PRODUCTION READY
const handleExport = () => {
  console.log('📊 Initiating Excel export...');
  console.log('Current filters:', filters);
  
  // Map frontend filter names to backend API parameter names
  const activeFilters = {};
  
  // 1. DATE FILTERS
  if (filters.date_identified_from) {
    activeFilters['date_identified_from'] = filters.date_identified_from;
  }
  if (filters.date_identified_to) {
    activeFilters['date_identified_to'] = filters.date_identified_to;
  }
  
  // 2. SELECT/TEXT FILTERS
  if (filters.status) {
    activeFilters['status'] = filters.status;
  }
  if (filters.priority) {
    activeFilters['priority'] = filters.priority;
  }
  if (filters.is_owner !== '') {
    activeFilters['is_owner'] = filters.is_owner;
  }
  
  // 3. ARRAY FILTERS (Equipment, Vessel, Defect Source)
  // Backend expects single string for equipment_name (uses ILIKE)
  if (filters.equipment && filters.equipment.length > 0) {
    // Take first equipment for filtering
    activeFilters['equipment_name'] = filters.equipment[0];
  }
  
  // Backend expects single string for vessel_imo
  if (filters.vessel && filters.vessel.length > 0) {
    activeFilters['vessel_imo'] = filters.vessel[0];
  }
  
  // Backend expects single string for defect_source
  if (filters.defect_source && filters.defect_source.length > 0) {
    activeFilters['defect_source'] = filters.defect_source[0];
  }
  
  console.log('Active filters to export:', activeFilters);
  
  // 4. PREPARE VISIBLE COLUMNS
  // Filter out UI-only icons (chat, deadline_icon)
  // pr_details stays if it's in visibleColumns
  const columnsToExport = visibleColumns
    .filter(col => col !== 'chat' && col !== 'deadline_icon')
    .join(',');
  
  console.log('Columns to export:', columnsToExport);
  
  // 5. CALL EXPORT API
  defectApi.exportDefects(activeFilters, columnsToExport);
};
  const isColumnVisible = (columnId) => visibleColumns.includes(columnId);

  const calculateColspan = () => {
    // Start at 2 to account for: 1. S.No column AND 2. Vessel column
    let count = 2;

    if (isColumnVisible('date')) count++;
    if (isColumnVisible('deadline')) count++;
    if (isColumnVisible('source')) count++;
    if (isColumnVisible('equipment')) count++;
    if (isColumnVisible('description')) count++;

    // Icon columns
    if (isColumnVisible('priority')) count++;
    if (isColumnVisible('status')) count++;
    if (isColumnVisible('deadline_icon')) count++;
    if (isColumnVisible('chat')) count++;
    if (isColumnVisible('pr_details')) count++;

    // Shore only column
    if (isColumnVisible('owner')) count++;

    // Edit mode "Delete" column
    if (isEditMode) count++;

    return count;
  };


  const handlePrevPage = () => {
    if (currentPage > 1) setCurrentPage(prev => prev - 1);
  };

  const handleNextPage = () => {
    if (currentPage < totalPages) setCurrentPage(prev => prev + 1);
  };

  useEffect(() => {
    const targetId = pendingOpenDefectRef.current;
    if (!targetId) return;

    let attempts = 0;
    const maxAttempts = 10;

    const tryFindRow = () => {
      const rowEl = document.getElementById(`row-${targetId}`);

      if (!rowEl && attempts < maxAttempts) {
        attempts++;
        console.log(`⏳ Attempt ${attempts}: Row not ready yet, retrying...`);
        setTimeout(tryFindRow, 50); // Try again in 50ms
        return;
      }

      if (!rowEl) {
        console.log('❌ Row not found after max attempts');
        pendingOpenDefectRef.current = null;
        hasNavigatedRef.current = null;
        return;
      }

      console.log('✅ Row found, expanding and scrolling:', targetId);

      setExpandedId(targetId);
      setHighlightedId(targetId);

      // wait one more frame after expansion renders
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const el = document.getElementById(`row-${targetId}`);
          if (el) {
            el.scrollIntoView({
              behavior: 'smooth',
              block: 'start'
            });
          }
        });
      });


      setTimeout(() => setHighlightedId(null), 3000);

      pendingOpenDefectRef.current = null;
      hasNavigatedRef.current = null;
    };

    tryFindRow();

  }, [currentPage, paginatedData]);


  const startIndex = (currentPage - 1) * pageSize + 1
  const endIndex = Math.min(currentPage * pageSize, filteredData.length)
  const deleteMutation = useMutation({
    mutationFn: (id) => defectApi.removeDefect(id),
    onSuccess: () => {
      queryClient.invalidateQueries(['defects']);
    },
    onError: (err) => {
      alert("Failed to delete: " + err.message);
    }
  });

  const handleDelete = (id) => {
    const confirmed = window.confirm(
      "⚠️ Are you sure you want to delete this defect?\n\nThis action cannot be undone."
    );
    if (!confirmed) return;
    deleteMutation.mutate(id);
  };

  const handleSaveColumns = async (selectedColumns) => {
    setVisibleColumns(selectedColumns);
    await updateColumnsMutation.mutateAsync(selectedColumns);
  };


  const OwnerIcon = (value) => (
    <UserCircle
      size={20}
      color={value ? '#22c55e' : '#9ca3af'} // green / gray
      title={value ? 'Owner' : 'Not Owner'}
    />
  );

  const getOwnerIcon = (value) => (
    <UserCircle
      size={20}
      color={value ? '#22c55e' : '#9ca3af'} // green / gray
      title={value ? 'Owner' : 'Not Owner'}
    />
  );


  if (isLoading)
    return <div className="dashboard-container">Loading Fleet Overview...</div>;

  return (
    <div className="dashboard-container">

      <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
        <h1 className="page-title">Fleet Overview</h1>
        <button
          onClick={() => setIsEditMode(!isEditMode)}
          style={{
            background: isEditMode ? '#ea580c' : 'white',
            color: isEditMode ? 'white' : '#334155',
            border: '1px solid #cbd5e1',
            padding: '8px 16px',
            borderRadius: '6px',
            fontSize: '13px',
            fontWeight: '600',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            transition: 'all 0.2s'
          }}
        >
          <Edit3 size={16} />
          {isEditMode ? 'Exit Edit Mode' : 'Enable Edit Mode'}
        </button>
      </div>

      {/* KPI CARDS */}
      <div className="kpi-grid">


        <div
          className={`kpi-card blue ${filters.status === 'OPEN' ? 'active' : ''}`}
          style={{ cursor: 'pointer' }}
          onClick={() => handleKpiFilter('OPEN')}

        >
          <div className="kpi-icon"
          ><AlertTriangle size={24} /></div>
          <div className="kpi-data">
            <h2>{openCount}</h2>
            <p>Open Defects</p>
          </div>
        </div>

        <div
          className={`kpi-card red ${filters.priority === 'HIGH' ? 'active' : ''
            }`}
          style={{ cursor: 'pointer' }}
          onClick={() => handleKpiFilter('HIGH')}
        >
          <div className="kpi-icon">
            <AlertTriangle size={24} />
          </div>
          <div className="kpi-data">
            <h2>{highPriorityCount}</h2>
            <p>High Priority</p>
          </div>
        </div>

        <div
          className={`kpi-card red ${filters.priority === 'CRITICAL' ? 'active' : ''}`}
          style={{ cursor: 'pointer' }}
          onClick={() => handleKpiFilter('CRITICAL')}
        >
          <div className="kpi-icon">
            <AlertOctagon size={24} />
          </div>
          <div className="kpi-data">
            <h2>{criticalCount}</h2>
            <p>Critical Defects</p>
          </div>
        </div>


        {/* ✅ NEW OVERDUE CARD */}
        <div
          className={`kpi-card red ${filters.deadline_status === 'OVERDUE' ? 'active' : ''
            }`}
          style={{ cursor: 'pointer' }}
          onClick={() => handleKpiFilter('OVERDUE')}
        >
          <div className="kpi-icon">
            <Clock size={24} />
          </div>
          <div className="kpi-data">
            <h2>{overdueCount}</h2>
            <p>Overdue Defects</p>
          </div>
        </div>

        <div
          className={`kpi-card orange ${filters.pending_closure ? 'active' : ''
            }`}
          style={{ cursor: 'pointer' }}
          onClick={() =>
            setFilters(prev => ({
              ...prev,
              pending_closure: prev.pending_closure ? '' : 'YES',
              status: '',
              priority: '',
              deadline_status: ''
            }))
          }
        >
          <div className="kpi-icon">
            <Clock size={24} />
          </div>
          <div className="kpi-data">
            <h2>{pendingClosureCount}</h2>
            <p>Pending Closure</p>
          </div>
        </div>

        <div
          className={`kpi-card green ${filters.status === 'CLOSED' ? 'active' : ''
            }`}
          style={{ cursor: 'pointer' }}
          onClick={() => handleKpiFilter('CLOSED')}
        >
          <div className="kpi-icon">
            <CheckCircle size={24} />
          </div>
          <div className="kpi-data">
            <h2>{closedCount}</h2>
            <p>Total Closed</p>
          </div>
        </div>




      </div>

      {/* <div className="section-header">
        <h3>Latest 5 Defects (Global)</h3>
      </div> */}

      <div className="table-card">
        <div className='table-action-bar' style={{ justifyContent: "space-between" }}>
          {/* LEFT: Export Button */}
          <button
            onClick={handleExport}
            style={{
              background: '#10b981',
              color: 'white',
              border: 'none',
              padding: '8px 16px',
              borderRadius: '6px',
              fontSize: '13px',
              fontWeight: '600',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              transition: 'all 0.2s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = '#059669';
              e.currentTarget.style.transform = 'translateY(-1px)';
              e.currentTarget.style.boxShadow = '0 4px 6px rgba(16, 185, 129, 0.2)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = '#10b981';
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = 'none';
            }}
          >
            <Download size={16} />
            Export to Excel
          </button>

          {/* LEFT: Create Defect Button */}
          {/* <button
            onClick={() => {
              setCurrentPage(1);
              setShowCreateRow(true);
            }}

            disabled={showCreateRow}
            style={{
              background: '#ea580c',
              color: 'white',
              border: 'none',
              padding: '8px 14px',
              borderRadius: '6px',
              fontSize: '13px',
              fontWeight: '600',
              marginLeft: '10px',
              cursor: showCreateRow ? 'not-allowed' : 'pointer'
            }}
          >
            + Create Defect
          </button> */}

          {/* RIGHT: Legend */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '10px 14px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              fontSize: '13px',
              color: '#334155',
              gap: '24px',
            }}
          >
            {/* PRIORITY */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <strong>Priority:</strong>
              <span style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <AlertTriangle size={14} color="#dc2626" /> Critical
                <AlertTriangle size={14} color="#f97316" /> High
                <AlertTriangle size={14} color="#2563eb" /> Medium
                <AlertTriangle size={14} color="#16a34a" /> Low
              </span>
            </div>

            {/* STATUS */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <strong>Status:</strong>
              <span style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <Flower size={14} color="#3b82f6" /> Open
                <Flower size={14} color="#22c55e" /> Closed
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <strong>Deadline:</strong>
              <span style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <Clock size={14} color="#16a34a" /> Normal
                <Clock size={14} color="#f59e0b" /> ≤15 Days
                <Clock size={14} color="#dc2626" /> Overdue
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <strong>Owner:</strong>
              <span style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <UserCircle size={14} color="#22c55e" /> Owner
                <UserCircle size={14} color="#9ca3af" /> Not Owner
              </span>
            </div>

          </div>
        </div>
        <div className='table-scroll-wrapper'>
          <DndContext
            collisionDetection={closestCenter}
            onDragEnd={(event) => {
              const { active, over } = event;
              if (!over || active.id === over.id) return;

              // ✅ FIX: Compute new order ONCE using current state
              const oldIndex = visibleColumns.indexOf(active.id);
              const newIndex = visibleColumns.indexOf(over.id);

              if (oldIndex === -1 || newIndex === -1) return;

              // ✅ Compute the reordered array
              const reorderedColumns = arrayMove(visibleColumns, oldIndex, newIndex);

              console.log('🔄 Column reorder:', {
                from: active.id,
                to: over.id,
                oldIndex,
                newIndex,
                newOrder: reorderedColumns
              });

              // ✅ Update local state
              setVisibleColumns(reorderedColumns);

              // ✅ Save to database with the SAME reordered array
              updateColumnsMutation.mutate(reorderedColumns);
            }}
          >
            <table className="data-table">
              <thead>
                <SortableContext
                  items={visibleColumns}
                  strategy={horizontalListSortingStrategy}
                > <tr>
                    <th style={{ width: 20 }}>S.No</th>
                    <th style={{ width: 20 }}>
                      <EquipmentFilter
                        label="Vessel"
                        options={VESSEL_OPTIONS}
                        selectedValues={filters.vessel}
                        onChange={(vals) =>
                          setFilters(prev => ({ ...prev, vessel: vals }))
                        }
                        onResize={onMouseDown}
                      />
                    </th>
                    {visibleColumns.map((colId) => {
                      switch (colId) {
                        case 'date':
                          return (
                            <DraggableTh  key="date" id="date" disabled={!isEditMode} style={{ width: columnWidths.date_identified }}>
                              <FilterHeader
                                label="Report Date"
                                field="date_identified"
                                currentFilter={{
                                  from: filters.date_identified_from,
                                  to: filters.date_identified_to
                                }}
                                currentFilterSort={filters.date_identified_sort}
                                onFilterChange={(field, val) => {
                                  if (typeof val === 'object') {
                                    setFilters(prev => ({
                                      ...prev,
                                      date_identified_from: val.from || '',
                                      date_identified_to: val.to || ''
                                    }));
                                  } else {
                                    handleFilterChange(field, val);
                                  }
                                }}
                                type="date-range"
                                onResize={onMouseDown}
                              />
                            </DraggableTh>
                          );

                        case 'deadline':
                          return (
                            <DraggableTh key="deadline" id="deadline" disabled={!isEditMode} style={{ width: columnWidths.target_close_date }}>
                              <FilterHeader
                                label="Deadline"
                                field="target_close_date"
                                currentFilter={filters.target_close_date}
                                currentFilterSort={filters.target_close_date_sort}
                                onFilterChange={handleFilterChange}
                                type="date"
                                width={columnWidths.target_close_date}
                                onResize={onMouseDown}
                              />
                            </DraggableTh>
                          );

                        case 'source':
                          return (
                            <DraggableTh key="source" id="source" disabled={!isEditMode} style={{ width: columnWidths.defect_source }}>
                              <DefectSourceFilter
                                label="Source"
                                options={DEFECT_SOURCE_OPTIONS}
                                selectedValues={filters.defect_source}
                                onChange={(vals) =>
                                  setFilters(prev => ({ ...prev, defect_source: vals }))
                                }
                                width={columnWidths.defect_source}
                                onResize={onMouseDown}
                              />
                            </DraggableTh>
                          );

                        case 'equipment':
                          return (
                            <DraggableTh key="equipment" id="equipment" disabled={!isEditMode} style={{ width: columnWidths.equipment }}>
                              <EquipmentFilter
                                label="Equipment"
                                options={equipmentList || []}
                                selectedValues={filters.equipment}
                                onChange={(vals) =>
                                  setFilters(prev => ({ ...prev, equipment: vals }))
                                }
                                width={columnWidths.equipment}
                                onResize={onMouseDown}
                              />
                            </DraggableTh>
                          );

                        case 'description':
                          return (
                            <DraggableTh key="description" id="description" disabled={!isEditMode} style={{ width: 600 }}>
                              <FilterHeader
                                label="Description"
                                field="description"
                                currentFilter={filters.description}
                                onFilterChange={handleFilterChange}
                                width={columnWidths.description}
                                onResize={onMouseDown}
                              />
                            </DraggableTh>
                          );

                        case 'priority':
                          return (
                            <DraggableTh key="priority" id="priority" disabled={!isEditMode} style={{ width: 20, textAlign: 'center' }}>
                              <FilterHeader
                                label=""
                                field="priority"
                                currentFilter={filters.priority}
                                onFilterChange={handleFilterChange}
                                type="select"
                                options={PRIORITY_OPTIONS}
                              />
                            </DraggableTh>
                          );

                        case 'status':
                          return (
                            <DraggableTh key="status" id="status" disabled={!isEditMode} style={{ width: 20, textAlign: 'center' }}>
                              <FilterHeader
                                label=""
                                field="status"
                                currentFilter={filters.status}
                                onFilterChange={handleFilterChange}
                                type="select"
                                options={STATUS_OPTIONS}
                              />
                            </DraggableTh>
                          );

                        case "owner":
                          return (
                            <DraggableTh
                              key="owner" id="owner"
                              disabled={!isEditMode}
                              style={{ width: 24, textAlign: "center" }}
                            >
                              <FilterHeader
                                label="" // Leave label empty to rely on the icon
                                field="is_owner"
                                currentFilter={filters.is_owner}
                                onFilterChange={handleFilterChange}
                                type="select"
                                options={[
                                  { label: "Owner", value: "true" },
                                  { label: "Not Owner", value: "false" }
                                ]}
                                // This ensures the Superintendent sees the icon as the trigger
                                icon={<UserCircle size={14} />}
                              />
                            </DraggableTh>
                          );

                        case 'deadline_icon':
                          return (
                            <DraggableTh key="deadline_icon" id="deadline_icon" disabled={!isEditMode} style={{ width: 20, textAlign: 'center' }}>
                              <FilterHeader
                                label=""
                                field="deadline_status"
                                currentFilter={filters.deadline_status}
                                onFilterChange={handleFilterChange}
                                type="select"
                                options={DEADLINE_STATUS_OPTIONS}
                              />
                            </DraggableTh>
                          );

                        case 'chat':
                          return (
                            <DraggableTh key="chat" id="chat" disabled={!isEditMode} style={{ width: 20, textAlign: 'center' }}>
                              <div className="filter-header">
                                <span>💬</span>
                              </div>
                            </DraggableTh>
                          );

                        case 'pr_details':
                          return (
                            <DraggableTh key="pr_details" id="pr_details" disabled={!isEditMode} style={{ width: columnWidths.pr_number }}>
                              <FilterHeader
                                label="PR Details"
                                field="pr_number"
                                currentFilter={filters.pr_number}
                                onFilterChange={handleFilterChange}
                                width={columnWidths.pr_number}
                                onResize={onMouseDown}
                              />
                            </DraggableTh>
                          );

                        default:
                          return null;
                      }
                    })}

                    {isEditMode && <th style={{ width: 10 }}>Delete</th>}
                  </tr>
                </SortableContext>
              </thead>

              <tbody>
                {paginatedData.map((defect, index) => {
                  const isClosed = defect.status === 'CLOSED';
                  const activePrs = defect.pr_entries?.filter(p => !p.is_deleted) || [];
                  const visiblePrs = activePrs.slice(0, 2);
                  const extraCount = activePrs.length - visiblePrs.length;
                  return (
                    <React.Fragment key={defect.id}>
                      <tr
                        ref={(el) => (rowRefs.current[defect.id] = el)}
                        className={expandedId === defect.id ? 'expanded-row-header' : ''}
                        style={{
                          background: highlightedId === defect.id
                            ? '#fef3c7'
                            : expandedId === defect.id ? '#f0f9ff' : 'transparent',
                          borderLeft: highlightedId === defect.id ? '4px solid #f59e0b' : 'none',
                          transition: 'background 0.5s ease',
                          width: 20
                        }}
                      >


                        <td className="s-no" style={{ textAlign: "center" }}>
                          {/* ✅ SCROLL ANCHOR (IMPORTANT) */}
                          <div id={`row-${defect.id}`} className="row-anchor" />
                          {(currentPage - 1) * pageSize + index + 1}
                        </td>
                        <td style={{ width: 20 }}>{defect.vessel_name}</td>

                        {visibleColumns.map(colId => {
                          switch (colId) {
                            case 'date':
                              return (
                                <td key="date" style={{ width: columnWidths.date_identified }}>
                                  <span>{formatDate(defect.date_identified)}</span>
                                </td>)

                            case 'deadline':
                              return (
                                <td key="deadline" style={{ width: columnWidths.target_close_date }}>
                                  {isEditMode && !isClosed ? (
                                    <InlineDateEdit
                                      value={defect.target_close_date}
                                      min={toLocalDateInput(defect.date_identified)}
                                      disabled={isClosed}
                                      onSave={(val) =>
                                        handleInlineUpdate(defect.id, 'target_close_date', val)
                                      }
                                    />
                                  ) : (
                                    <span>{formatDate(defect.target_close_date)}</span>
                                  )}
                                </td>
                              )

                            case 'source':
                              return (
                                <td key="source" style={{ width: columnWidths.defect_source }}>
                                  {isEditMode && !isClosed ? (
                                    <FloatingSelectText
                                      value={defect.defect_source}
                                      options={DEFECT_SOURCE_OPTIONS}
                                      onChange={(val) =>
                                        handleInlineUpdate(defect.id, 'defect_source', val)
                                      }
                                    />
                                  ) : (
                                    <span>
                                      {DEFECT_SOURCE_MAP[defect.defect_source] || defect.defect_source}
                                    </span>
                                  )}

                                </td>
                              )

                            case "equipment":
                              return (
                                <td key="equipment" style={{ width: columnWidths.equipment }}>
                                  {isEditMode && !isClosed ? (
                                    <FloatingSelectText
                                      value={defect.equipment_name}
                                      options={COMPONENT_OPTIONS}
                                      onChange={(val) =>
                                        handleInlineUpdate(defect.id, 'equipment_name', val)
                                      }
                                      width="160px"
                                    />
                                  ) : (
                                    <span>{defect.equipment_name}</span>
                                  )}

                                </td>
                              )
                            case "description":
                              return (
                                <td key="description" className='desc_width' style={{ maxWidth: '250px', position: 'relative', width: columnWidths.description, minWidth: "10px", whiteSpace: "normal" }}>
                                  {isEditMode && !isClosed ? (
                                    <>
                                      {/* COLLAPSED VIEW - 2 LINES */}
                                      <div
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setExpandedDescId(
                                            expandedDescId === defect.id ? null : defect.id
                                          );
                                          setActiveDescDefect(defect);
                                          setDescDraft(defect.description);
                                        }}
                                        style={{
                                          cursor: 'pointer',
                                          fontSize: '13px',
                                          display: '-webkit-box',
                                          WebkitLineClamp: 2,
                                          WebkitBoxOrient: 'vertical',
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                          lineHeight: '1.4',
                                          maxHeight: '2.8em', // 2 lines * 1.4 line-height
                                          textDecoration: 'underline',
                                          textDecorationStyle: 'dashed',
                                          textDecorationColor: '#cbd5e1',
                                          textUnderlineOffset: '2px',
                                          textTransform: 'uppercase',
                                        }}
                                      >
                                        <span style={{ borderBottom: '1px dashed #cbd5e1', paddingBottom: '1px', display: 'inline' }}>
                                          {defect.description}
                                        </span>
                                      </div>

                                      {/* EDIT DROPDOWN */}
                                      {expandedDescId === defect.id && (
                                        <div
                                          onClick={(e) => e.stopPropagation()}
                                          style={{
                                            position: 'absolute',
                                            top: '100%',
                                            left: 0,
                                            width: '100%',
                                            background: 'white',
                                            border: '1px solid #e2e8f0',
                                            borderRadius: '6px',
                                            padding: '10px',
                                            marginTop: '4px',
                                            zIndex: 50,
                                            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                                            fontSize: '13px'
                                          }}
                                        >
                                          <textarea
                                            autoFocus
                                            value={descDraft}
                                            onChange={(e) => setDescDraft(e.target.value)}
                                            style={{
                                              width: '100%',
                                              minHeight: '80px',
                                              fontSize: '13px',
                                              padding: '6px',
                                              border: '1px solid #cbd5e1',
                                              borderRadius: '4px',
                                              resize: 'vertical'
                                            }}
                                          />

                                          <div
                                            style={{
                                              display: 'flex',
                                              justifyContent: 'flex-end',
                                              gap: '8px',
                                              marginTop: '6px'
                                            }}
                                          >
                                            <button
                                              onClick={() => {
                                                handleInlineUpdate(
                                                  defect.id,
                                                  'description',
                                                  descDraft
                                                );
                                                setExpandedDescId(null);
                                                setActiveDescDefect(null);
                                              }}
                                              style={{
                                                background: '#ea580c',
                                                color: 'white',
                                                border: 'none',
                                                borderRadius: '4px',
                                                padding: '4px 10px',
                                                fontSize: '11px',
                                                fontWeight: '600',
                                                cursor: 'pointer'
                                              }}
                                            >
                                              Save
                                            </button>

                                            <button
                                              onClick={() => {
                                                setExpandedDescId(null);
                                                setActiveDescDefect(null);
                                              }}
                                              style={{
                                                background: 'transparent',
                                                border: 'none',
                                                color: '#ea580c',
                                                fontSize: '11px',
                                                fontWeight: '600',
                                                cursor: 'pointer'
                                              }}
                                            >
                                              Close
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </>
                                  ) : (
                                    <>
                                      {/* ✅ COLLAPSED VIEW (2 LINES) - CLICK TO OPEN */}
                                      <div
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setExpandedDescId(
                                            expandedDescId === defect.id ? null : defect.id
                                          );
                                        }}
                                        style={{
                                          cursor: 'pointer',
                                          fontSize: '13px',
                                          display: '-webkit-box',
                                          WebkitLineClamp: 2,
                                          WebkitBoxOrient: 'vertical',
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                          lineHeight: '1.4',
                                          maxHeight: '2.8em', // 2 lines * 1.4 line-height
                                          textTransform: 'uppercase',
                                        }}
                                        title="Click to view full description"
                                      >
                                        {defect.description}
                                      </div>

                                      {/* ✅ EXPANDED DROPDOWN VIEW */}
                                      {expandedDescId === defect.id && (
                                        <div
                                          onClick={(e) => e.stopPropagation()}
                                          style={{
                                            position: 'absolute',
                                            top: '100%',
                                            left: 0,
                                            width: '100%',
                                            background: 'white',
                                            border: '1px solid #e2e8f0',
                                            borderRadius: '6px',
                                            padding: '10px',
                                            marginTop: '4px',
                                            zIndex: 50,
                                            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                                            whiteSpace: 'pre-wrap',
                                            fontSize: '13px',
                                            textTransform: 'uppercase',

                                          }}
                                        >
                                          {defect.description}
                                          <div
                                            style={{
                                              textAlign: 'right',
                                              marginTop: '6px',
                                              fontSize: '11px',
                                              color: '#ea580c',
                                              cursor: 'pointer',
                                              fontWeight: '600'
                                            }}
                                            onClick={() => setExpandedDescId(null)}
                                          >
                                            Close
                                          </div>
                                        </div>
                                      )}
                                    </>
                                  )}
                                </td>
                              )
                            case "priority":
                              return (
                                <td key="priority" style={{ width: 20, textAlign: 'center' }}>
                                  {isEditMode && !isClosed ? (
                                    <FloatingSelectWithIcon
                                      icon={getPriorityIcon(defect.priority)}
                                      value={defect.priority}
                                      options={PRIORITY_OPTIONS}
                                      iconRenderer={getPriorityIcon}
                                      disabled={defect.status === 'CLOSED'}
                                      onChange={(val) =>
                                        handleInlineUpdate(defect.id, 'priority', val)
                                      }
                                    />
                                  ) : (
                                    <span title={"Priority: " + defect.priority}>
                                      {getPriorityIcon(defect.priority)}
                                    </span>
                                  )}
                                </td>
                              )
                            case "status":
                              return (
                                <td key="status" style={{ width: 20, textAlign: 'center' }}>
                                  {/* If PENDING_CLOSURE: Show icon as read-only (waiting for approval) */}
                                  {defect.status === 'PENDING_CLOSURE' ? (
                                    <div style={{ cursor: 'not-allowed', opacity: 0.9 }} title="Pending Approval - Review Required">
                                      {getStatusIcon(defect.status)}
                                    </div>
                                  ) : (
                                    isEditMode && !isClosed ? (
                                      <FloatingSelectWithIcon
                                        icon={getStatusIcon(defect.status)}
                                        value={defect.status}
                                        options={STATUS_OPTIONS}
                                        iconRenderer={getStatusIcon}
                                        disabled={defect.status === 'CLOSED'}
                                        onChange={(val) =>
                                          handleInlineUpdate(defect.id, 'status', val)
                                        }
                                      />
                                    ) : (
                                      <span title={"Status: " + defect.status}>
                                        {getStatusIcon(defect.status)}
                                      </span>
                                    )
                                  )}
                                </td>
                              )
                            case "owner":
                              return (
                                <td key="owner" style={{ width: 24, textAlign: "center" }}>
                                  {isEditMode && !isClosed ? (
                                    <OwnerFloatingSelectWithIcon
                                      icon={getOwnerIcon(defect.is_owner)}
                                      value={defect.is_owner}
                                      // We pass booleans to match the getOwnerIcon logic
                                      options={[true, false]}
                                      iconRenderer={getOwnerIcon}
                                      disabled={isClosed}
                                      onChange={(val) =>
                                        handleInlineUpdate(defect.id, 'is_owner', val)
                                      }
                                      // Helper to show text labels for booleans inside the dropdown
                                      labelRenderer={(val) => (val ? "Owner" : "Not Owner")}
                                    />
                                  ) : (
                                    <span title={defect.is_owner ? "Owner" : "Non Owner"}>
                                      {getOwnerIcon(defect.is_owner)}
                                    </span>
                                  )}
                                </td>
                              );

                            case "chat":
                              return (
                                <td key="chat" style={{ width: 20, textAlign: 'center' }}>
                                  <button
                                    title={expandedId === defect.id ? "Close Discussion" : "Open Discussion"}
                                    onClick={() => {
                                      const isOpening = expandedId !== defect.id;
                                      setExpandedId(isOpening ? defect.id : null);

                                      if (isOpening) {
                                        setTimeout(() => {
                                          scrollRowBelowHeader(defect.id);
                                        }, 50);
                                      }
                                    }}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      cursor: 'pointer',
                                      padding: '4px'
                                    }}
                                  >
                                    <MessageCircle
                                      size={20}
                                      color={expandedId === defect.id ? '#ea580c' : '#545454'}
                                    />
                                  </button>
                                </td>
                              )
                            case "deadline_icon":
                              return (
                                <td key="deadline_icon" style={{ width: 20, textAlign: 'center' }}>
                                  <span title={"Deadline:" + getDeadlineStatus(defect.target_close_date)}>
                                    <DeadlineIcon date={defect.target_close_date} />
                                  </span>
                                </td>
                              )

                            case "pr_details":
                              return (
                                <td key="pr_details" style={{ width: 20, position: 'relative', textAlign: 'center' }}>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActivePrId(defect.id);
                                    }}
                                    title={
                                      activePrs.length === 0
                                        ? 'No PR Numbers'
                                        : 'View PR Numbers'
                                    }
                                    style={{
                                      border: 'none',
                                      background: 'transparent',
                                      cursor: 'pointer',
                                      padding: '4px',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center'
                                    }}
                                  >
                                    <MoreHorizontal
                                      size={18}
                                      color={activePrs.length === 0 ? '#dc2626' : '#475569'}
                                    />
                                  </button>

                                  {/* PR Manager Popover */}
                                  {activePrId === defect.id && (
                                    <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 100 }}>
                                      <PrManagerPopover
                                        defect={defect}
                                        onClose={() => setActivePrId(null)}
                                        onRefresh={() => queryClient.invalidateQueries(['defects'])}
                                      />
                                    </div>
                                  )}
                                </td>
                              )
                            default:
                              return null;
                          }
                        })}

                        {isEditMode && (
                          <td style={{ textAlign: 'center' }}>
                            <button
                              className="action-btn"
                              onClick={() => handleDelete(defect.id)}
                              style={{ color: '#ef4444', border: 'none', background: 'none', cursor: 'pointer' }}
                              title="Delete Defect"
                            >
                              <Trash2 size={18} />
                            </button>
                          </td>
                        )}
                      </tr>
                      {
                        expandedId === defect.id && (
                          <tr>
                            <td colSpan={calculateColspan()} style={{ padding: 0 }}>
                              <div style={{ background: '#f8fafc', padding: '20px', borderBottom: '1px solid #e2e8f0' }}>
                                {isClosed && (
                                  <div style={{
                                    background: '#fef3c7',
                                    border: '1px solid #fbbf24',
                                    borderRadius: '8px',
                                    padding: '12px',
                                    marginBottom: '20px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '10px',
                                    fontSize: '13px',
                                    color: '#92400e',
                                    fontWeight: '600'
                                  }}>
                                    <Lock size={16} />
                                    CLOSED - Read Only Mode (All editing disabled)
                                  </div>
                                )}
                                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '20px', height: "450px" }}>
                                  <ThreadSection
                                    defectId={defect.id}
                                    defectStatus={defect.status}
                                    closureRemarks={defect.closure_remarks}
                                  />
                                  {/* ✅ RIGHT COLUMN: Evidence & Requirements */}
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>

                                    {/* ✅ Image Upload Sections with Compact Toggle Badges */}
                                    <BeforeAfterImageUpload
                                      defectId={defect.id}
                                      type="before"
                                      isMandatory={defect.before_image_required}
                                      defectStatus={defect.status}
                                      onToggleRequired={() => handleInlineUpdate(defect.id, 'before_image_required', !defect.before_image_required)}
                                    />
                                    <BeforeAfterImageUpload
                                      defectId={defect.id}
                                      type="after"
                                      isMandatory={defect.after_image_required}
                                      defectStatus={defect.status}
                                      onToggleRequired={() => handleInlineUpdate(defect.id, 'after_image_required', !defect.after_image_required)}
                                    />
                                  </div>

                                </div>
                              </div>
                            </td>
                          </tr>
                        )
                      }
                    </React.Fragment>
                  );
                })}

                {filteredData.length === 0 && (
                  <tr><td colSpan={calculateColspan()} style={{ textAlign: 'center', padding: '30px', color: '#94a3b8' }}>No records match the filters.</td></tr>
                )}
              </tbody>
            </table>
          </DndContext>
        </div>

        <div
          style={{
            zIndex: 10,
            padding: '15px 25px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: '#f8fafc',
            borderTop: '1px solid #e2e8f0'
          }}
        >
          {/* LEFT: Showing count */}
          <div
            style={{
              fontSize: '13px',
              color: '#64748b'
            }}
          >
            Showing <b>{startIndex}</b> to <b>{endIndex}</b> of <b>{filteredData.length}</b> defects

          </div>

          {/* RIGHT: Page size + pagination */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '20px'
            }}
          >
            {/* PAGE SIZE SELECTOR */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600 }}>Show</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                style={{
                  padding: '4px 8px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  fontSize: '13px',
                  cursor: 'pointer'
                }}
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
              <span style={{ fontSize: '13px', fontWeight: 600 }}>per page</span>
            </div>

            {/* PAGE INFO */}
            <div style={{ fontSize: '13px', color: '#94a3b8', fontWeight: '600' }}>
              Page <span style={{ color: '#1e293b' }}>{currentPage}</span> of {totalPages}
            </div>

            {/* NAV BUTTONS */}
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={handlePrevPage}
                disabled={currentPage === 1}
                className="pag-btn"
              >
                <ChevronDown size={20} style={{ transform: 'rotate(90deg)' }} />
              </button>

              <button
                onClick={handleNextPage}
                disabled={currentPage >= totalPages}
                className="pag-btn"
              >
                <ChevronDown size={20} style={{ transform: 'rotate(-90deg)' }} />
              </button>
            </div>
          </div>
        </div>


        {/* ✅ Column Customization Modal */}
        <ColumnCustomizationModal
          isOpen={showColumnModal}
          onClose={() => setShowColumnModal(false)}
          currentColumns={visibleColumns}
          availableColumns={SHORE_COLUMN_DEFINITIONS}
          onSave={handleSaveColumns}
        />


        {closureModalOpen && closureDefect && (
          <EnhancedClosureModal
            defect={closureDefect}
            validation={closureValidation}
            onClose={() => {
              setClosureModalOpen(false);
              setClosureDefect(null);
              setClosureValidation(null);
            }}
            onSuccess={() => {
              queryClient.invalidateQueries(['defects']);
              setClosureModalOpen(false);
              setClosureDefect(null);
              setClosureValidation(null);
            }}
          />
        )}
      </div>
    </div>
  );
};

export default ShoreDashboard;

const DraggableTh = ({ id, children, disabled }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition
  } = useSortable({ id, disabled });

  const style = {
    transform: transform ? CSS.Transform.toString(transform) : undefined,
    transition,
    opacity: disabled ? 1 : 0.95
  };


  return (
    <th ref={setNodeRef} style={style}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
        {!disabled && (
          <span
            {...attributes}
            {...listeners}
            style={{ cursor: 'grab', display: 'flex' }}
          >
            <ArrowRightLeft size={10} />
          </span>
        )}
        {children}
      </div>
    </th>
  );
};