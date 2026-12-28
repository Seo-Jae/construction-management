import { confirmAction } from '../utils/erpFeedback.js';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Box,
  Button,
  CircularProgress,
  Paper,
  Typography,
} from '@mui/material';
import { supabase } from '../supabaseClient';
import DashboardToast from '../components/DashboardToast.jsx';
import DashboardScheduleHistoryDialog from '../components/DashboardScheduleHistoryDialog.jsx';
import { canArchiveSavedSchedule } from '../utils/dashboardScheduleHistory.js';

const RECORD_ID = 'main-dashboard';

const WEEKDAY_LABELS = [
  '일',
  '월',
  '화',
  '수',
  '목',
  '금',
  '토',
];

const pad2 = (value) =>
  String(value).padStart(2, '0');

const toDateKey = (date) =>
  [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate()),
  ].join('-');

const createId = () =>
  `${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 9)}`;

const createEmptySiteSchedule = () => ({
  id: createId(),
  constructionCompany: '',
  siteName: '',
  trade: '',
  briefingAt: '',
  bidAt: '',
  attendees: '',
  note: '',
});

const createEmptyMeeting = () => ({
  id: createId(),
  dateTime: '',
  siteName: '',
  meetingName: '',
  meetingContent: '',
  attendees: '',
});

const hasSiteScheduleContent = (
  schedule,
) =>
  [
    schedule?.constructionCompany,
    schedule?.siteName,
    schedule?.trade,
    schedule?.briefingAt,
    schedule?.bidAt,
    schedule?.attendees,
    schedule?.note,
  ].some(
    (value) =>
      String(value || '').trim(),
  );

const normalizeSiteSchedules = (
  savedSchedules,
) => {
  const savedRows = Array.isArray(
    savedSchedules,
  )
    ? savedSchedules
    : [];

  return savedRows
    .map((schedule) => {
      const isLegacyAutoProjectRow =
        !Object.prototype.hasOwnProperty.call(
          schedule || {},
          'constructionCompany',
        ) &&
        !Object.prototype.hasOwnProperty.call(
          schedule || {},
          'siteName',
        ) &&
        Object.prototype.hasOwnProperty.call(
          schedule || {},
          'projectName',
        );

      return {
        id:
          String(schedule?.id || '') ||
          createId(),
        constructionCompany:
          String(
            schedule?.constructionCompany ||
              '',
          ),
        siteName: isLegacyAutoProjectRow
          ? ''
          : String(
              schedule?.siteName ||
                schedule?.projectName ||
                '',
            ),
        trade:
          String(schedule?.trade || ''),
        briefingAt:
          String(
            schedule?.briefingAt || '',
          ),
        bidAt:
          String(schedule?.bidAt || ''),
        attendees:
          String(
            schedule?.attendees || '',
          ),
        note:
          String(schedule?.note || ''),
      };
    })
    .filter(hasSiteScheduleContent);
};

const hasMeetingContent = (
  meeting,
) =>
  [
    meeting?.dateTime,
    meeting?.siteName,
    meeting?.meetingName,
    meeting?.meetingContent,
    meeting?.attendees,
  ].some(
    (value) =>
      String(value || '').trim(),
  );

const normalizeMeetings = (meetings) => {
  const savedRows = Array.isArray(meetings)
    ? meetings
    : [];

  return savedRows
    .map((meeting) => ({
      id:
        String(meeting?.id || '') ||
        createId(),
      dateTime:
        String(meeting?.dateTime || ''),
      siteName:
        String(
          meeting?.siteName ||
            meeting?.projectName ||
            '',
        ),
      meetingName:
        String(
          meeting?.meetingName || '',
        ),
      meetingContent:
        String(
          meeting?.meetingContent ||
            meeting?.title ||
            '',
        ),
      attendees:
        String(
          meeting?.attendees || '',
        ),
    }))
    .filter(hasMeetingContent);
};

const getDatePart = (dateTime) =>
  String(dateTime || '').slice(0, 10);

const getTimePart = (dateTime) =>
  String(dateTime || '').slice(11, 16);

const buildCalendarDays = (
  cursor,
) => {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();

  const firstDay =
    new Date(year, month, 1);

  const gridStart =
    new Date(
      year,
      month,
      1 - firstDay.getDay(),
    );

  return Array.from(
    { length: 42 },
    (_, index) => {
      const date =
        new Date(gridStart);

      date.setDate(
        gridStart.getDate() + index,
      );

      return {
        date,
        dateKey: toDateKey(date),
        isCurrentMonth:
          date.getMonth() === month,
      };
    },
  );
};

const getScheduleDisplayName = (
  schedule,
) =>
  String(
    schedule?.siteName ||
      schedule?.constructionCompany ||
      '미지정',
  ).trim();

const buildCalendarEvents = (
  siteSchedules,
  meetings,
) => {
  const map = new Map();

  const pushEvent = (
    dateKey,
    event,
  ) => {
    if (!dateKey) {
      return;
    }

    if (!map.has(dateKey)) {
      map.set(dateKey, []);
    }

    map.get(dateKey).push(event);
  };

  siteSchedules.forEach((schedule) => {
    const displayName =
      getScheduleDisplayName(schedule);

    pushEvent(
      getDatePart(
        schedule.briefingAt,
      ),
      {
        id:
          `briefing-${schedule.id}`,
        type: 'briefing',
        label:
          `현설 ${displayName}`,
        time:
          getTimePart(
            schedule.briefingAt,
          ),
      },
    );

    pushEvent(
      getDatePart(
        schedule.bidAt,
      ),
      {
        id:
          `bid-${schedule.id}`,
        type: 'bid',
        label:
          `입찰 ${displayName}`,
        time:
          getTimePart(
            schedule.bidAt,
          ),
      },
    );
  });

  meetings.forEach((meeting) => {
    if (!meeting.dateTime) {
      return;
    }

    const meetingLabel =
      String(
        meeting.meetingName ||
          meeting.siteName ||
          '미지정',
      ).trim();

    pushEvent(
      getDatePart(
        meeting.dateTime,
      ),
      {
        id:
          `meeting-${meeting.id}`,
        type: 'meeting',
        label:
          `회의 ${meetingLabel}`,
        time:
          getTimePart(
            meeting.dateTime,
          ),
      },
    );
  });

  return map;
};

function PanelHeader({ title, subtitle, rightContent }) {
  return (
    <header className="erp-section-heading">
      <h2>{title}</h2>
      {subtitle && <span className="erp-caption">{subtitle}</span>}
      <div className="erp-actions">{rightContent}</div>
    </header>
  );
}

const siteColumns = [
  ['constructionCompany', '건설사명'], ['siteName', '현장명'], ['trade', '공종'],
  ['briefingAt', '현설일시', 'datetime-local'], ['bidAt', '입찰일시', 'datetime-local'],
  ['attendees', '참석자'], ['note', '비고'],
];
const meetingColumns = [
  ['dateTime', '회의일시', 'datetime-local'], ['siteName', '현장'], ['meetingName', '회의명'],
  ['meetingContent', '회의내용'], ['attendees', '참석자'],
];

function scheduleEntries(rows, site) {
  return rows.flatMap((row) => {
    const events = site
      ? [['현설', row.briefingAt], ['입찰', row.bidAt]].filter(([, time]) => time)
      : [['회의', row.dateTime]];
    if (!events.length) events.push(['현설·입찰', '']);
    return events.map(([type, time]) => ({
      row, type, time,
      title: site ? row.siteName || row.constructionCompany : row.meetingName || row.meetingContent,
      detail: site
        ? [row.siteName && row.constructionCompany, row.trade, row.attendees, row.note]
        : [row.siteName, row.meetingName && row.meetingContent, row.attendees],
    }));
  }).sort((a, b) => (a.time || '9999').localeCompare(b.time || '9999'));
}

function SchedulePanel({
  site = false, rows, selectedId, onSelect, onHistory, historyReady, canEdit, saving,
  onChange, onAdd, onDelete, onSave,
}) {
  const [expanded, setExpanded] = useState(false);
  const title = site ? '현장설명 · 입찰 현황' : '현장회의 일정';
  const columns = site ? siteColumns : meetingColumns;
  const selectedRow = useRef(null);
  useEffect(() => {
    if (expanded) selectedRow.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded, selectedId]);

  const showEditor = (row) => {
    setExpanded(true);
    if (row) onSelect(row.id);
    else onAdd();
  };
  return (
    <section className={'erp-plan' + (expanded ? ' is-expanded' : '')}>
      <PanelHeader title={title} rightContent={<>
        {site && <Button size="small" onClick={onHistory}>과거 이력</Button>}
        {(expanded || rows.length > 0) && (
          <Button size="small" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
            {expanded ? '목록 보기' : canEdit ? '일정 편집' : '전체 보기'}
          </Button>
        )}
        {canEdit && <>
          <Button size="small" variant="outlined" disabled={saving} onClick={() => showEditor()}>행 추가</Button>
          {expanded && <>
            <Button size="small" variant="outlined" color="error" onClick={onDelete}
              disabled={saving || (site && !historyReady) || !rows.length}>삭제</Button>
            <Button size="small" variant="contained" disabled={saving} onClick={onSave}>
              {saving ? '저장 중' : '저장'}
            </Button>
          </>}
        </>}
      </>} />
      {expanded ? (
        <div className="erp-edit-scroll">
          <table aria-label={title} className={site ? 'erp-edit is-site' : 'erp-edit'}>
            <thead><tr>{columns.map(([key, label, type]) => (
              <th key={key} className={type === 'datetime-local' ? 'erp-datetime' : undefined}>{label}</th>
            ))}</tr></thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.id} className={row.id === selectedId ? 'is-selected' : undefined}
                  ref={row.id === selectedId ? selectedRow : null} onMouseDown={() => onSelect(row.id)}>
                  {columns.map(([key, label, type]) => (
                    <td key={key}>
                      <input aria-label={title + ' ' + (index + 1) + '행 ' + label} readOnly={!canEdit}
                        type={type || 'text'} placeholder={label} value={row[key] || ''}
                        onFocus={() => onSelect(row.id)}
                        onChange={event => onChange(index, key, event.target.value)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="erp-agenda">
          {scheduleEntries(rows, site).map(({ row, type, time, title: name, detail }) => (
            <button type="button" key={row.id + type} onClick={() => showEditor(row)}>
              <time dateTime={time || undefined}>{time ? getDatePart(time).slice(2).replaceAll('-', '.') : '일시 미정'}</time>
              <span>{getTimePart(time)}</span>
              {site && <span className={type === '현설' ? 'erp-missing' : 'erp-event-type'}>{type}</span>}
              <span className="erp-event-name">
                <strong>{name || '일정 입력'}</strong>
                <small>{detail.filter(Boolean).join(' · ')}</small>
              </span>
              <span aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      )}
      {!rows.length && <p className="erp-no-events">등록된 일정이 없습니다.</p>}
    </section>
  );
}

function CalendarPanel({
  cursor,
  onPreviousMonth,
  onNextMonth,
  onToday,
  events,
}) {
  const days = useMemo(
    () =>
      buildCalendarDays(cursor),
    [cursor],
  );

  const todayKey = toDateKey(
    new Date(),
  );

  const title =
    `${cursor.getFullYear()}년 ` +
    `${cursor.getMonth() + 1}월`;

  return (
    <Paper
      variant="outlined"
      sx={{
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        borderColor: '#cbd5e1',
        boxShadow: 'none',
        overflow: 'hidden',
      }}
    >
      <PanelHeader
        title="일정 캘린더"
        subtitle={<span className="erp-calendar-key"><span>현설</span><span>입찰</span><span>회의</span></span>}
        rightContent={
          <>
            <Button
              size="small"
              variant="outlined"
              aria-label="이전 달"
              onClick={onPreviousMonth}
              sx={{
                minWidth: 30,
                px: 0.5,
                fontWeight: 600,
              }}
            >
              ‹
            </Button>

            <Button
              size="small"
              variant="outlined"
              onClick={onToday}
              sx={{
                minWidth: 42,
                px: 0.6,
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              오늘
            </Button>

            <Button
              size="small"
              variant="outlined"
              aria-label="다음 달"
              onClick={onNextMonth}
              sx={{
                minWidth: 30,
                px: 0.5,
                fontWeight: 600,
              }}
            >
              ›
            </Button>
          </>
        }
      />

      <Typography
        sx={{
          py: 0.55,
          textAlign: 'center',
          color: '#0f172a',
          fontSize: 14,
          fontWeight: 600,
          borderBottom:
            '1px solid #e2e8f0',
        }}
      >
        {title}
      </Typography>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns:
            'repeat(7, minmax(0, 1fr))',
          borderLeft:
            '1px solid #dbe3ee',
        }}
      >
        {WEEKDAY_LABELS.map(
          (label, index) => (
            <Box
              key={label}
              sx={{
                py: 0.45,
                borderRight:
                  '1px solid #dbe3ee',
                borderBottom:
                  '1px solid #dbe3ee',
                bgcolor: '#f8fafc',
                color:
                  index === 0
                    ? '#dc2626'
                    : index === 6
                      ? '#2563eb'
                      : '#475569',
                textAlign: 'center',
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {label}
            </Box>
          ),
        )}
      </Box>

      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns:
            'repeat(7, minmax(0, 1fr))',
          gridTemplateRows:
            'repeat(6, minmax(86px, auto))',
          borderLeft:
            '1px solid #dbe3ee',
        }}
      >
        {days.map(
          ({
            date,
            dateKey,
            isCurrentMonth,
          }) => {
            const dayEvents =
              events.get(dateKey) || [];

            const isToday =
              dateKey === todayKey;

            return (
              <Box
                key={dateKey}
                sx={{
                  minWidth: 0,
                  p: 0.4,
                  borderRight:
                    '1px solid #dbe3ee',
                  borderBottom:
                    '1px solid #dbe3ee',
                  bgcolor: isToday
                    ? '#fffbeb'
                    : '#ffffff',
                  opacity:
                    isCurrentMonth
                      ? 1
                      : 0.48,
                  overflow: 'hidden',
                }}
              >
                <Typography
                  sx={{
                    mb: 0.3,
                    color:
                      date.getDay() === 0
                        ? '#dc2626'
                        : date.getDay() === 6
                          ? '#2563eb'
                          : '#334155',
                    fontSize: 12,
                    fontWeight:
                      isToday ? 700 : 500,
                  }}
                >
                  {date.getDate()}
                </Typography>

                <Box
                  sx={{
                    display: 'grid',
                    gap: 0.25,
                  }}
                >
                  {dayEvents
                    .slice(0, 4)
                    .map((event) => {
                      const style =
                        event.type ===
                        'briefing'
                          ? {
                              color:
                                '#991b1b',
                              bgcolor:
                                '#fee2e2',
                            }
                          : event.type ===
                              'bid'
                            ? {
                                color:
                                  '#1d4ed8',
                                bgcolor:
                                  '#dbeafe',
                              }
                            : {
                                color:
                                  '#166534',
                                bgcolor:
                                  '#dcfce7',
                              };

                      return (
                        <Box
                          key={event.id}
                          title={
                            `${event.time} ` +
                            `${event.label}`
                          }
                          sx={{
                            minWidth: 0,
                            px: 0.35,
                            py: 0.2,
                            borderRadius: 0.65,
                            ...style,
                            fontSize: 12,
                            fontWeight: 600,
                            lineHeight: 1.25,
                            overflow: 'hidden',
                            textOverflow:
                              'ellipsis',
                            whiteSpace:
                              'nowrap',
                          }}
                        >
                          {event.time
                            ? `${event.time} `
                            : ''}
                          {event.label}
                        </Box>
                      );
                    })}
                </Box>
              </Box>
            );
          },
        )}
      </Box>
    </Paper>
  );
}

export default function AdminDashboardScheduleBoard({ canEdit = false }) {
  const [loadFailed, setLoadFailed] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const [savedSiteSchedules, setSavedSiteSchedules] = useState([]);
  const [siteSchedules, setSiteSchedules] =
    useState(() =>
      normalizeSiteSchedules([]),
    );

  const [meetings, setMeetings] =
    useState(() =>
      normalizeMeetings([]),
    );

  const [calendarCursor, setCalendarCursor] =
    useState(() => {
      const today = new Date();

      return new Date(
        today.getFullYear(),
        today.getMonth(),
        1,
      );
    });

  const [loading, setLoading] =
    useState(true);

  const [saving, setSaving] =
    useState(false);

  const [errorMessage, setErrorMessage] =
    useState('');

  const [successMessage, setSuccessMessage] =
    useState('');

  const [
    selectedSiteScheduleId,
    setSelectedSiteScheduleId,
  ] = useState('');

  const [
    selectedMeetingId,
    setSelectedMeetingId,
  ] = useState('');

  const loadScheduleBoard =
    useCallback(async () => {
      setLoading(true);
      setLoadFailed(false);
      setErrorMessage('');

      try {
        const {
          data,
          error,
        } = await supabase
          .from(
            'admin_dashboard_planning',
          )
          .select(
            `
            id,
            site_schedules,
            meeting_schedules,
            updated_at
          `,
          )
          .eq('id', RECORD_ID)
          .maybeSingle();

        if (error) {
          throw error;
        }

        setSiteSchedules(
          normalizeSiteSchedules(
            data?.site_schedules,
          ),
        );
        setSavedSiteSchedules(normalizeSiteSchedules(data?.site_schedules));
        const { error: historyError } = await supabase.from('admin_dashboard_site_history').select('id').limit(0);
        setHistoryReady(!historyError);

        setMeetings(
          normalizeMeetings(
            data?.meeting_schedules,
          ),
        );

        setSelectedSiteScheduleId('');
        setSelectedMeetingId('');
      } catch (error) {
        console.error(
          'Dashboard 일정 조회 실패:',
          error,
        );

        setSiteSchedules(
          normalizeSiteSchedules([]),
        );

        setMeetings(
          normalizeMeetings([]),
        );

        setLoadFailed(true);
        setErrorMessage('일정을 불러오지 못했습니다. 잠시 후 다시 조회해 주세요.');
      } finally {
        setLoading(false);
      }
    }, []);

  useEffect(() => {
    loadScheduleBoard();
  }, [loadScheduleBoard]);

  const handleToastClose = () => {
    setErrorMessage('');
    setSuccessMessage('');
  };

  const events = useMemo(
    () =>
      buildCalendarEvents(
        siteSchedules,
        meetings,
      ),
    [meetings, siteSchedules],
  );

  const handleSiteScheduleChange = (
    index,
    field,
    value,
  ) => {
    if (!canEdit) return;

    setSiteSchedules((previous) =>
      previous.map(
        (schedule, scheduleIndex) =>
          scheduleIndex === index
            ? {
                ...schedule,
                [field]: value,
              }
            : schedule,
      ),
    );

    setSuccessMessage('');
  };

  const handleMeetingChange = (
    index,
    field,
    value,
  ) => {
    if (!canEdit) return;

    setMeetings((previous) =>
      previous.map(
        (meeting, meetingIndex) =>
          meetingIndex === index
            ? {
                ...meeting,
                [field]: value,
              }
            : meeting,
      ),
    );

    setSuccessMessage('');
  };

  const handleAddSiteSchedule = () => {
    if (!canEdit) return;

    const row =
      createEmptySiteSchedule();

    setSiteSchedules((previous) => [
      ...previous,
      row,
    ]);

    setSelectedSiteScheduleId(
      row.id,
    );

    setSuccessMessage('');
  };

  const handleDeleteSiteSchedule = async () => {
    if (!canEdit || saving || !historyReady) return;
    const target = siteSchedules.find((row) => row.id === selectedSiteScheduleId) || siteSchedules.at(-1);
    if (!target) return;
    if (hasSiteScheduleContent(target)) {
      if (!canArchiveSavedSchedule(target, savedSiteSchedules)) {
        setErrorMessage('새로 작성하거나 수정한 내용은 먼저 저장한 뒤 삭제해주세요. 저장된 내용은 과거 이력에 남습니다.');
        return;
      }
      if (!(await confirmAction(`${target.siteName || target.constructionCompany || '선택한 일정'}을 삭제할까요? 삭제 즉시 저장되며 과거 이력에서 다시 볼 수 있습니다.`))) return;
      await handleSave(siteSchedules.filter((row) => row.id !== target.id), target);
      return;
    }
    setSiteSchedules((previous) => previous.filter((row) => row.id !== target.id));
    setSelectedSiteScheduleId('');
    setSuccessMessage('빈 행을 삭제했습니다.');
  };

  const handleAddMeeting = () => {
    if (!canEdit) return;

    const row =
      createEmptyMeeting();

    setMeetings((previous) => [
      ...previous,
      row,
    ]);

    setSelectedMeetingId(row.id);
    setSuccessMessage('');
  };

  const handleDeleteMeeting = () => {
    if (!canEdit) return;

    setMeetings((previous) => {
      if (previous.length === 0) {
        return previous;
      }

      const targetId =
        selectedMeetingId ||
        previous[
          previous.length - 1
        ].id;

      const next = previous.filter(
        (row) => row.id !== targetId,
      );

      setSelectedMeetingId('');

      return next;
    });

    setSuccessMessage('');
  };

  const handleSave = async (schedules = siteSchedules, deletedSchedule = null) => {
    if (saving) return;
    const schedulesToSave = Array.isArray(schedules) ? schedules : siteSchedules;
    if (!canEdit) {
      setErrorMessage('Dashboard 조회 권한에서는 일정을 저장할 수 없습니다.');
      return;
    }

    setSaving(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) {
        throw userError;
      }

      if (!user?.id) {
        throw new Error(
          '로그인 사용자 정보를 확인하지 못했습니다.',
        );
      }

      const { error } = await supabase.rpc(
        'save_admin_dashboard_planning_v52_13',
        {
          p_record_id: RECORD_ID,
          p_site_schedules: schedulesToSave,
          p_meeting_schedules: meetings,
        },
      );

      if (error) {
        throw error;
      }

      setSavedSiteSchedules(schedulesToSave.map((row) => ({ ...row })));
      if (deletedSchedule) {
        setSiteSchedules((previous) => previous.filter((row) => row.id !== deletedSchedule.id));
        setSelectedSiteScheduleId('');
        const { data: history, error: historyError } = await supabase.from('admin_dashboard_site_history')
          .select('id').eq('board_id', RECORD_ID).eq('schedule_id', deletedSchedule.id).limit(1);
        if (historyError || !history?.length) {
          setErrorMessage('삭제는 저장되었지만 과거 이력 등록을 확인하지 못했습니다. 이력 조회 권한과 DB 보관 기능을 확인해주세요.');
          return;
        }
        setSuccessMessage('삭제했습니다. 과거 이력에서 확인할 수 있습니다.');
        return;
      }
      setSuccessMessage(
        '일정을 저장했습니다.',
      );
    } catch (error) {
      console.error(
        'Dashboard 일정 저장 실패:',
        error,
      );

      setErrorMessage(
        error?.message ||
          'Dashboard 일정을 저장하지 못했습니다.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Paper
        variant="outlined"
        sx={{
          minHeight: 280,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 1,
          borderColor: '#cbd5e1',
        }}
      >
        <CircularProgress size={20} />

        <Typography
          sx={{
            color: '#64748b',
            fontSize: 13,
          }}
        >
          Dashboard 일정을 불러오는 중입니다.
        </Typography>
      </Paper>
    );
  }

  return (
    <Box
      className="admin-dashboard-no-print"
      sx={{
        mt: 1.5,
      }}
    >
      <DashboardToast message={errorMessage || successMessage}
        severity={errorMessage ? 'error' : 'success'} onClose={handleToastClose} />
      {loadFailed ? (
        <div className="erp-empty">
          일정을 불러오지 못했습니다.
          <Button variant="outlined" onClick={loadScheduleBoard}>일정 다시 조회</Button>
        </div>
      ) : (
        <div className="erp-planning">
          <SchedulePanel site rows={siteSchedules} onHistory={() => setHistoryOpen(true)} historyReady={historyReady}
            selectedId={selectedSiteScheduleId} saving={saving} canEdit={canEdit}
            onChange={handleSiteScheduleChange} onSelect={setSelectedSiteScheduleId}
            onAdd={handleAddSiteSchedule} onDelete={handleDeleteSiteSchedule} onSave={handleSave} />
          {historyOpen && <DashboardScheduleHistoryDialog boardId={RECORD_ID} onClose={() => setHistoryOpen(false)} />}
          <SchedulePanel rows={meetings} selectedId={selectedMeetingId} saving={saving} canEdit={canEdit}
            onChange={handleMeetingChange} onSelect={setSelectedMeetingId}
            onAdd={handleAddMeeting} onDelete={handleDeleteMeeting} onSave={handleSave} />
          <div className="erp-calendar">
            <CalendarPanel
              cursor={calendarCursor}
              events={events}
              onPreviousMonth={() =>
                setCalendarCursor(
                  (previous) =>
                    new Date(
                      previous.getFullYear(),
                      previous.getMonth() - 1,
                      1,
                    ),
                )
              }
              onNextMonth={() =>
                setCalendarCursor(
                  (previous) =>
                    new Date(
                      previous.getFullYear(),
                      previous.getMonth() + 1,
                      1,
                    ),
                )
              }
              onToday={() => {
                const today =
                  new Date();

                setCalendarCursor(
                  new Date(
                    today.getFullYear(),
                    today.getMonth(),
                    1,
                  ),
                );
              }}
            />
          </div>
        </div>
      )}
    </Box>
  );
}
