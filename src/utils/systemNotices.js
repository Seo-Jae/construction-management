// v52.48.5.44.88 공지사항 공통 조회·정규화
import { noticeTargetsFor } from './noticeDisplay.js';
import { supabase } from '../supabaseClient';

export const SYSTEM_NOTICE_BUCKET = 'system-notice-images';

export const formatSystemNoticeDate = (value, includeTime = false) => {
  if (!value) return '';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value).slice(0, includeTime ? 16 : 10).replace(/-/g, '.');
  }

  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(includeTime
      ? { hour: '2-digit', minute: '2-digit', hour12: false }
      : {}),
  })
    .format(date)
    .replace(/\. /g, '.')
    .replace(/\.$/, '');
};

export const normalizeSystemNotice = (notice) => ({
  ...notice,
  summary: String(notice?.summary || notice?.content || '').trim(),
  content: String(
    notice?.content || notice?.summary || '',
  ).trim(),
  image_paths: Array.isArray(notice?.image_paths)
    ? notice.image_paths.filter(Boolean)
    : [],
  published_at:
    notice?.published_at || notice?.updated_at || notice?.created_at || '',
});

export const SYSTEM_NOTICE_FIELDS =
  'id, category, title, summary, content, image_paths, display_target, published_at, created_at, updated_at';

export const fetchSystemNotices = async ({ screen = 'dashboard' } = {}) => {
  let query = supabase.from('system_notice_posts')
    .select(SYSTEM_NOTICE_FIELDS)
    .eq('is_published', true);
  if (screen !== 'manage') query = query.in('display_target', noticeTargetsFor(screen));
  const { data, error } = await query
    .order('published_at', { ascending: false })
    .order('updated_at', { ascending: false });
  // Never fall back to unfiltered legacy notices on a failed or empty read.
  if (error) throw error;
  return (data || []).map(normalizeSystemNotice);
};
