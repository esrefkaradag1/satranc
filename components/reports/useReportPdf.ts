import { useState } from 'react';
import { useApp } from '../../AppContext';
import type { Student } from '../../types';
import { getParentDisplayName, getStudentParentPhone } from '../../lib/coachReportShare';
import { isStudentNotificationsEnabled } from '../../lib/studentNotificationUtils';
import { blobToBase64, buildReportPdf, downloadBlob, type ReportDoc } from '../../lib/reportPdf';
import { sendWhatsAppMessage } from '../../services/whatsappClient';

/** Raporu PDF olarak indirme ve veliye WhatsApp'tan PDF ekiyle gönderme. */
export function useReportPdf() {
  const { showToast } = useApp();
  const [busy, setBusy] = useState<'download' | 'whatsapp' | null>(null);

  const download = async (doc: ReportDoc, name: string) => {
    setBusy('download');
    try {
      downloadBlob(await buildReportPdf(doc), `${name}.pdf`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'PDF oluşturulamadı.', 'error');
    } finally {
      setBusy(null);
    }
  };

  /** Gönderildiyse true. */
  const sendToParent = async (student: Student, doc: ReportDoc, name: string): Promise<boolean> => {
    if (!isStudentNotificationsEnabled(student)) {
      showToast('Pasif öğrencilere mesaj gönderilmez.', 'warning');
      return false;
    }
    const phone = getStudentParentPhone(student);
    if (!phone) {
      showToast('Veli telefon numarası yok. Öğrenci profilinden ekleyin.', 'warning');
      return false;
    }
    setBusy('whatsapp');
    try {
      const base64 = await blobToBase64(await buildReportPdf(doc));
      const r = await sendWhatsAppMessage({
        phone,
        message: `Merhaba ${getParentDisplayName(student)},\n\n${student.name} için hazırlanan rapor ektedir.\n\nİyi çalışmalar.`,
        file: { name: `${name}.pdf`, base64 },
        studentId: student.id,
        studentName: student.name,
        branchOffice: student.branchOffice,
        studentStatus: student.status,
        openManualFallback: false,
      });
      const ok = r.ok && r.mode === 'api';
      showToast(ok ? 'Rapor PDF olarak WhatsApp gönderimine verildi.' : r.error || 'WhatsApp gönderilemedi.', ok ? 'success' : 'error');
      return ok;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'PDF gönderilemedi.', 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };

  return { busy, download, sendToParent };
}
