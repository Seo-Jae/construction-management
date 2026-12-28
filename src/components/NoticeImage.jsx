import { useEffect, useState } from 'react';
import { Box, Typography } from '@mui/material';
import { supabase } from '../supabaseClient';
import { SYSTEM_NOTICE_BUCKET } from '../utils/systemNotices.js';

// Fetch only the open notice's attachments through the same access policy as its text.
export default function NoticeImage({ path, alt, preview = false }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true;
    let url;
    setSrc('');
    supabase.storage.from(SYSTEM_NOTICE_BUCKET).download(path).then(({ data, error }) => {
      if (!active) return;
      if (error || !/^image\/(png|jpeg|webp|gif)$/i.test(data?.type)) {
        setSrc(null);
        return;
      }
      url = URL.createObjectURL(data);
      setSrc(url);
    }).catch(() => { if (active) setSrc(null); });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  if (!src) return <Typography sx={{ p: 1, fontSize: 12 }}>
    {src === null ? '이미지를 불러오지 못했습니다.' : '이미지 불러오는 중…'}
  </Typography>;
  if (preview) return <Box component="img" src={src} alt={alt}
    sx={{ display: 'block', width: '100%', height: 105, objectFit: 'cover' }} />;
  return <Box component="a" href={src} target="_blank" rel="noreferrer"
    sx={{ display: 'block', overflow: 'hidden', borderRadius: 1.5, border: '1px solid #e2e8f0', bgcolor: '#f8fafc' }}>
    <Box component="img" src={src} alt={alt}
      sx={{ display: 'block', width: '100%', maxHeight: 440, objectFit: 'contain' }} />
  </Box>;
}
