import { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, MenuItem, Paper, TextField, Typography } from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined';
import DialogCloseButton from './DialogCloseButton.jsx';
import NoticeImage from './NoticeImage.jsx';
import { NOTICE_TARGETS } from '../utils/noticeDisplay.js';
import { SYSTEM_NOTICE_BUCKET, SYSTEM_NOTICE_FIELDS, formatSystemNoticeDate, normalizeSystemNotice } from '../utils/systemNotices.js';
import { supabase } from '../supabaseClient';

const NOTICE_CATEGORIES = ['공지', '안내', '업데이트'];

const createEmptyNoticeDraft = () => ({
  id: '',
  category: '공지',
  display_target: 'dashboard',
  title: '',
  summary: '',
  content: '',
  image_paths: [],
  published_at: '',
});

export default function SystemNoticeEditor({ notices: noticeAdminRows, create, onClose, onSaved }) {
  const [noticeDraft, setNoticeDraft] = useState(() =>
    create || !noticeAdminRows.length ? createEmptyNoticeDraft() : normalizeSystemNotice(noticeAdminRows[0]));
  const [noticeImageFiles, setNoticeImageFiles] = useState([]);
  const [noticeSaving, setNoticeSaving] = useState(false);
  const [noticeErrorMessage, setNoticeErrorMessage] =
    useState('');

  const handleSelectNoticeDraft = (notice) => {
    setNoticeDraft(normalizeSystemNotice(notice));
    setNoticeImageFiles([]);
    setNoticeErrorMessage('');
  };

  const handleNewNoticeDraft = () => {
    setNoticeDraft(createEmptyNoticeDraft());
    setNoticeImageFiles([]);
    setNoticeErrorMessage('');
  };

  const handleChangeNoticeDraft = (field, value) => {
    setNoticeDraft((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const handleAddNoticeImages = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';

    const invalidType = files.find(
      (file) => !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type),
    );
    if (invalidType) {
      setNoticeErrorMessage('JPG, PNG, WEBP, GIF 이미지만 첨부할 수 있습니다.');
      return;
    }

    const oversized = files.find((file) => file.size > 8 * 1024 * 1024);
    if (oversized) {
      setNoticeErrorMessage(`이미지는 장당 8MB 이하여야 합니다: ${oversized.name}`);
      return;
    }

    const availableCount = Math.max(
      0,
      5 - (noticeDraft.image_paths?.length || 0) - noticeImageFiles.length,
    );
    if (files.length > availableCount) {
      setNoticeErrorMessage('공지 이미지에는 최대 5장까지 첨부할 수 있습니다.');
      return;
    }

    setNoticeImageFiles((previous) => [...previous, ...files]);
    setNoticeErrorMessage('');
  };

  const handleSaveNotice = async () => {
    if (noticeSaving) return;

    const prepared = {
      ...noticeDraft,
      category: String(noticeDraft.category || '').trim(),
      title: String(noticeDraft.title || '').trim(),
      summary: String(noticeDraft.summary || '').trim(),
      content: String(noticeDraft.content || '').trim(),
      image_paths: Array.isArray(noticeDraft.image_paths)
        ? noticeDraft.image_paths.filter(Boolean)
        : [],
    };

    if (!prepared.category || !prepared.title || !prepared.summary || !prepared.content) {
      setNoticeErrorMessage(
        '분류, 제목, 간략 내용, 상세 내용을 모두 입력해주세요.',
      );
      return;
    }

    setNoticeSaving(true);
    setNoticeErrorMessage('');

    const noticeId = prepared.id || window.crypto.randomUUID();
    const uploadedPaths = [];
    const original = noticeAdminRows.find(
      (notice) => String(notice.id) === String(prepared.id),
    );
    const originalPaths = original?.image_paths || [];
    const removedPaths = originalPaths.filter(
      (path) => !prepared.image_paths.includes(path),
    );

    try {
      for (const [index, file] of noticeImageFiles.entries()) {
        const extension = String(file.name || '')
          .split('.')
          .pop()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '') || 'jpg';
        const path = `${noticeId}/${Date.now()}-${index}-${window.crypto.randomUUID().slice(0, 8)}.${extension}`;
        const uploadResult = await supabase.storage
          .from(SYSTEM_NOTICE_BUCKET)
          .upload(path, file, {
            contentType: file.type,
            cacheControl: '0',
            upsert: false,
          });

        if (uploadResult.error) throw uploadResult.error;
        uploadedPaths.push(path);
      }

      const now = new Date().toISOString();
      const payload = {
        display_target: prepared.display_target,
        category: prepared.category,
        title: prepared.title,
        summary: prepared.summary,
        content: prepared.content,
        image_paths: [...prepared.image_paths, ...uploadedPaths],
        is_published: true,
        updated_at: now,
      };

      const saveQuery = prepared.id
        ? supabase
            .from('system_notice_posts')
            .update(payload)
            .eq('id', prepared.id)
        : supabase
            .from('system_notice_posts')
            .insert({
              id: noticeId,
              ...payload,
              published_at: now,
            });

      const { data, error } = await saveQuery.select(SYSTEM_NOTICE_FIELDS).single();

      if (error) throw error;

      uploadedPaths.length = 0; // The saved row now owns these uploads.
      if (removedPaths.length > 0) {
        const removeResult = await supabase.storage
          .from(SYSTEM_NOTICE_BUCKET)
          .remove(removedPaths).catch(error => ({ error }));
        if (removeResult.error) {
          console.error('공지사항 기존 이미지 삭제 오류:', removeResult.error);
        }
      }

      onSaved(normalizeSystemNotice(data), !prepared.id);
    } catch (error) {
      console.error('Main 공지사항 저장 오류:', error);

      if (uploadedPaths.length > 0) {
        await supabase.storage
          .from(SYSTEM_NOTICE_BUCKET)
          .remove(uploadedPaths).catch(cleanupError => console.error('공지 첨부 정리 오류:', cleanupError));
      }

      setNoticeErrorMessage(
        error?.message ||
          '공지사항을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      );
    } finally {
      setNoticeSaving(false);
    }
  };

  return (
    <NoticeManageDialog
      open
      notices={noticeAdminRows}
      draft={noticeDraft}
      imageFiles={noticeImageFiles}
      saving={noticeSaving}
      errorMessage={noticeErrorMessage}
      onSelect={handleSelectNoticeDraft}
      onNew={handleNewNoticeDraft}
      onChange={handleChangeNoticeDraft}
      onAddImages={handleAddNoticeImages}
      onRemoveImage={(path) =>
        setNoticeDraft((previous) => ({
          ...previous,
          image_paths: (previous.image_paths || []).filter(
            (item) => item !== path,
          ),
        }))
      }
      onRemoveNewImage={(index) =>
        setNoticeImageFiles((previous) =>
          previous.filter((_, itemIndex) => itemIndex !== index),
        )
      }
      onClose={onClose}
      onSave={handleSaveNotice}
    />
  );
}

export function NoticeManageDialog({
  open,
  notices,
  draft,
  imageFiles,
  saving,
  errorMessage,
  onSelect,
  onNew,
  onChange,
  onAddImages,
  onRemoveImage,
  onRemoveNewImage,
  onClose,
  onSave,
}) {
  return (
    <Dialog
      open={open}
      onClose={saving ? undefined : onClose}
      className="erp-dialog"
      fullWidth
      maxWidth="lg"
      slotProps={{
        paper: {
          sx: {
            height: { xs: '92vh', md: '82vh' },
            maxHeight: { xs: '92vh', md: '820px' },
          },
        },
      }}
    >
      <DialogTitle
        sx={{
          pb: 1,
          fontSize: '1.05rem',
          fontWeight: 900,
        }}
      >
        공지사항 관리
        <DialogCloseButton onClick={onClose} disabled={saving} />
      </DialogTitle>

      <DialogContent dividers sx={{ p: 0, minHeight: 0, overflow: 'hidden' }}>
        <Box
          sx={{
            height: '100%',
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '300px minmax(0, 1fr)' },
            gridTemplateRows: { xs: '210px minmax(0, 1fr)', md: '1fr' },
          }}
        >
          <Box
            sx={{
              minHeight: 0,
              overflowY: 'auto',
              p: 1.25,
              bgcolor: '#f8fafc',
              borderRight: { md: '1px solid #e2e8f0' },
              borderBottom: { xs: '1px solid #e2e8f0', md: 'none' },
            }}
          >
            <Button
              fullWidth
              variant="contained"
              startIcon={<AddOutlinedIcon />}
              onClick={onNew}
              disabled={saving}
              sx={{
                mb: 1,
                justifyContent: 'flex-start',
                fontWeight: 900,
              }}
            >
              새 공지 작성
            </Button>

            {notices.map((notice) => {
              const selected = String(draft?.id) === String(notice.id);
              return (
                <Paper
                  key={notice.id}
                  component="button"
                  type="button"
                  variant="outlined"
                  onClick={() => onSelect(notice)}
                  disabled={saving}
                  sx={{
                    width: '100%',
                    mb: 0.7,
                    p: 1,
                    display: 'block',
                    textAlign: 'left',
                    font: 'inherit',
                    cursor: 'pointer',
                    borderColor: selected ? '#60a5fa' : '#e2e8f0',
                    bgcolor: selected ? '#eff6ff' : '#ffffff',
                  }}
                >
                  <Typography noWrap sx={{ color: '#1e293b', fontSize: '0.75rem', fontWeight: 900 }}>
                    {notice.title}
                  </Typography>
                  <Box sx={{ mt: 0.6, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                    <Typography sx={{ color: '#64748b', fontSize: 12 }}>
                      {formatSystemNoticeDate(notice.published_at || notice.updated_at)}
                    </Typography>
                    <Box component="span" sx={{ fontSize: 12, fontWeight: 600, px: 0.85, py: 0.25, borderRadius: '3px',
                      bgcolor: notice.display_target === 'dashboard' ? '#eaf1f8' : '#fff3dd',
                      color: notice.display_target === 'dashboard' ? '#26527c' : '#874913' }}>
                      {NOTICE_TARGETS[notice.display_target]}
                    </Box>
                  </Box>
                </Paper>
              );
            })}
          </Box>

          <Box sx={{ minWidth: 0, minHeight: 0, overflowY: 'auto', p: { xs: 1.5, md: 2.5 } }}>
            <Typography
              sx={{
                mb: 1.5,
                color: '#334155',
                fontSize: '0.82rem',
                fontWeight: 900,
              }}
            >
              {draft?.id ? '공지 수정' : '새 공지 작성'}
            </Typography>

            {errorMessage && (
              <Alert severity="error" sx={{ mb: 1.5 }}>
                {errorMessage}
              </Alert>
            )}

            <Box component="fieldset" disabled={saving} sx={{ p: 0, border: 0, m: 0, mb: 2, minWidth: 0 }}>
              <Typography component="legend" sx={{ fontSize: 13, fontWeight: 700, mb: 0.75, px: 0 }}>표시 위치</Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {Object.entries(NOTICE_TARGETS).map(([value, label]) => (
                  <Box key={value} component="label" sx={{
                    display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.85,
                    cursor: saving ? 'default' : 'pointer', fontSize: 13, fontWeight: 600, borderRadius: '3px',
                    border: '1px solid', borderColor: draft.display_target === value ? '#246496' : '#c8d6e4',
                    bgcolor: draft.display_target === value ? '#edf5fc' : '#fff', color: '#234963',
                    '& input': { m: 0, accentColor: '#205f90' },
                  }}>
                    <input type="radio" name="notice-target" value={value} checked={draft.display_target === value}
                      onChange={() => onChange('display_target', value)} />
                    {label}
                  </Box>
                ))}
              </Box>
              <Typography className="erp-dialog-hint" data-warning={draft.display_target === 'dashboard' ? undefined : true} sx={{ mt: 0.75 }}>
                {draft.display_target === 'dashboard' ? '로그인한 회원에게만 표시됩니다.'
                  : '로그인하지 않아도 누구나 본문과 첨부 이미지를 볼 수 있습니다.'}
              </Typography>
            </Box>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '130px minmax(0, 1fr)' },
                gap: 1.2,
              }}
            >
              <TextField
                select
                size="small"
                label="분류"
                value={draft?.category || '공지'}
                disabled={saving}
                onChange={(event) => onChange('category', event.target.value)}
              >
                {NOTICE_CATEGORIES.map((category) => (
                  <MenuItem key={category} value={category}>
                    {category}
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                size="small"
                label="제목"
                value={draft?.title || ''}
                disabled={saving}
                inputProps={{ maxLength: 120 }}
                onChange={(event) => onChange('title', event.target.value)}
              />

              <TextField
                multiline
                minRows={2}
                label="목록에 표시할 간략 내용"
                value={draft?.summary || ''}
                disabled={saving}
                inputProps={{ maxLength: 500 }}
                onChange={(event) => onChange('summary', event.target.value)}
                sx={{
                  gridColumn: { xs: 'auto', sm: '1 / -1' },
                }}
              />

              <TextField
                multiline
                minRows={7}
                label="상세 내용"
                value={draft?.content || ''}
                disabled={saving}
                inputProps={{ maxLength: 10000 }}
                onChange={(event) => onChange('content', event.target.value)}
                sx={{
                  gridColumn: { xs: 'auto', sm: '1 / -1' },
                }}
              />
            </Box>

            <Box sx={{ mt: 1.5, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Button
                component="label"
                variant="outlined"
                size="small"
                startIcon={<AddPhotoAlternateOutlinedIcon />}
                disabled={saving || ((draft?.image_paths?.length || 0) + imageFiles.length >= 5)}
              >
                이미지 추가
                <input
                  hidden
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  onChange={onAddImages}
                />
              </Button>
              <Typography sx={{ color: '#64748b', fontSize: 12 }}>
                최대 5장 · 장당 8MB 이하
              </Typography>
            </Box>

            {((draft?.image_paths?.length || 0) > 0 || imageFiles.length > 0) && (
              <Box
                sx={{
                  mt: 1.2,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))',
                  gap: 1,
                }}
              >
                {(draft?.image_paths || []).map((path) => (
                  <Box key={path} sx={{ position: 'relative', border: '1px solid #e2e8f0', borderRadius: 1, overflow: 'hidden' }}>
                    <NoticeImage preview path={path} alt="기존 공지 첨부" />
                    <IconButton
                      size="small"
                      aria-label="기존 이미지 제거"
                      onClick={() => onRemoveImage(path)}
                      disabled={saving}
                      sx={{ position: 'absolute', top: 4, right: 4, bgcolor: 'rgba(255,255,255,0.92)', '&:hover': { bgcolor: '#ffffff' } }}
                    >
                      <DeleteOutlinedIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Box>
                ))}

                {imageFiles.map((file, index) => (
                  <Box key={`${file.name}-${file.lastModified}-${index}`} sx={{ position: 'relative', p: 1, minHeight: 105, border: '1px solid #bfdbfe', borderRadius: 1, bgcolor: '#eff6ff' }}>
                    <Typography sx={{ pr: 3, color: '#1e3a8a', fontSize: 12, fontWeight: 800, overflowWrap: 'anywhere' }}>
                      {file.name}
                    </Typography>
                    <Typography sx={{ mt: 0.5, color: '#64748b', fontSize: 12 }}>
                      {(file.size / 1024 / 1024).toFixed(2)}MB · 저장 예정
                    </Typography>
                    <IconButton
                      size="small"
                      aria-label="새 이미지 제거"
                      onClick={() => onRemoveNewImage(index)}
                      disabled={saving}
                      sx={{ position: 'absolute', top: 4, right: 4 }}
                    >
                      <DeleteOutlinedIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        </Box>
      </DialogContent>

      <DialogActions sx={{ px: 2.5, py: 1.5 }}>
        <Button onClick={onClose} disabled={saving}>
          취소
        </Button>
        <Button
          variant="contained"
          onClick={onSave}
          disabled={saving}
        >
          {saving ? '저장 중...' : '저장'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
