import type { CoachAiReport, Student } from '../types';
import { stripMarkdownBold } from './parseAiInsightText';

export function getStudentParentPhone(student: Student): string {
  return (
    student.fatherPhone?.trim() ||
    student.motherPhone?.trim() ||
    student.parentPhone?.trim() ||
    student.contactNumbers?.[0]?.trim() ||
    ''
  );
}

export function getParentDisplayName(student: Student): string {
  return (
    student.fatherName?.trim() ||
    student.motherName?.trim() ||
    student.parentName?.trim() ||
    'Veli'
  );
}

export function buildCoachReportClipboardText(
  student: Student,
  report: Pick<CoachAiReport, 'summary' | 'eksiklikler' | 'hamleler' | 'title' | 'createdAt'>
): string {
  const date = new Date(report.createdAt).toLocaleString('tr-TR');
  return [
    `${report.title}`,
    `Öğrenci: ${student.name}`,
    `Tarih: ${date}`,
    '',
    'ÖZET',
    stripMarkdownBold(report.summary),
    '',
    'EKSİKLİKLER',
    stripMarkdownBold(report.eksiklikler),
    '',
    'ÇALIŞMA PLANI',
    stripMarkdownBold(report.hamleler),
  ].join('\n');
}
