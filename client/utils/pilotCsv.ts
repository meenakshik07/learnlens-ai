import type { PilotSessionRecord } from '../types';

function escapeCsvCell(value: unknown): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildPilotSessionsCsv(sessions: PilotSessionRecord[]): string {
  const headers = [
    'session_id',
    'participant_code',
    'chapter_title',
    'difficulty',
    'language',
    'status',
    'pre_score',
    'pre_total',
    'pre_time_sec',
    'pre_confusion_1_5',
    'post_score',
    'post_total',
    'post_time_sec',
    'post_confusion_1_5',
    'score_change',
    'confusion_change',
    'started_at',
    'completed_at',
  ];

  const rows = sessions.map((s) => {
    const scoreChange =
      typeof s.postScore === 'number' ? s.postScore - s.preScore : '';
    const confusionChange =
      typeof s.postConfusion === 'number' ? s.postConfusion - s.preConfusion : '';
    return [
      s.id,
      s.participantCode || 'anonymous',
      s.chapterTitle,
      s.difficulty,
      s.language,
      s.status,
      s.preScore,
      s.preTotal,
      s.preTimeSec,
      s.preConfusion,
      typeof s.postScore === 'number' ? s.postScore : '',
      typeof s.postTotal === 'number' ? s.postTotal : '',
      typeof s.postTimeSec === 'number' ? s.postTimeSec : '',
      typeof s.postConfusion === 'number' ? s.postConfusion : '',
      scoreChange,
      confusionChange,
      s.startedAt,
      s.completedAt || '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\r\n');
}

export function downloadPilotSessionsCsv(sessions: PilotSessionRecord[]): void {
  const csv = buildPilotSessionsCsv(sessions);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `learnlens_pilot_results_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
