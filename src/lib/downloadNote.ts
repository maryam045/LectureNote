import type { LectureNote } from '../types';

function sanitizeFilename(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'lecture-note';
}

export function buildMarkdownExport(params: {
  note: LectureNote;
  courseLabel: string;
  folderLabel?: string;
}): string {
  const { note, courseLabel, folderLabel } = params;
  const dateStr = note.createdAt?.toDate
    ? note.createdAt.toDate().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });

  const lines: string[] = [
    `# ${note.title}`,
    '',
    `- **Course:** ${courseLabel}`,
  ];

  if (folderLabel) lines.push(`- **Folder:** ${folderLabel}`);
  if (note.lecturer) lines.push(`- **Lecturer:** ${note.lecturer}`);
  if (note.sharedFromUsername) lines.push(`- **Shared by:** @${note.sharedFromUsername}`);
  lines.push(`- **Date:** ${dateStr}`);
  lines.push('');

  if (note.summary) {
    lines.push('## Executive Summary', '', note.summary, '');
  }

  if (note.keyTakeaways && note.keyTakeaways.length > 0) {
    lines.push('## Key Takeaways', '');
    note.keyTakeaways.forEach((item) => lines.push(`- ${item}`));
    lines.push('');
  }

  if (note.keyTerms && note.keyTerms.length > 0) {
    lines.push('## Key Vocabulary & Concepts', '');
    note.keyTerms.forEach((term) => lines.push(`- ${term}`));
    lines.push('');
  }

  lines.push('## Lecture Notes', '', note.content || '_No written notes._', '');

  if (note.transcript) {
    lines.push('## Speech Transcript', '', note.transcript, '');
  }

  return lines.join('\n');
}

export function buildPlainTextExport(params: {
  note: LectureNote;
  courseLabel: string;
  folderLabel?: string;
}): string {
  const md = buildMarkdownExport(params);
  return md
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadNoteAsMarkdown(params: {
  note: LectureNote;
  courseLabel: string;
  folderLabel?: string;
}) {
  const filename = `${sanitizeFilename(params.note.title)}.md`;
  const content = buildMarkdownExport(params);
  triggerFileDownload(filename, content, 'text/markdown;charset=utf-8');
}

export function downloadNoteAsText(params: {
  note: LectureNote;
  courseLabel: string;
  folderLabel?: string;
}) {
  const filename = `${sanitizeFilename(params.note.title)}.txt`;
  const content = buildPlainTextExport(params);
  triggerFileDownload(filename, content, 'text/plain;charset=utf-8');
}
