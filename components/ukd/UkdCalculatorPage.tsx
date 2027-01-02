import React from 'react';
import { UkdCalculator } from './UkdCalculator';

/** Yönetici, kulüp ve antrenör panelindeki UKD hesaplama sayfası. */
const UkdCalculatorPage: React.FC = () => (
  <div className="mx-auto max-w-4xl space-y-4">
    <div>
      <h1 className="text-2xl font-bold text-white">UKD Hesapla</h1>
      <p className="text-sm text-slate-400">Turnuvadan sonra öğrencinin UKD puanının ne olacağını görün.</p>
    </div>
    <UkdCalculator />
  </div>
);

export default UkdCalculatorPage;
