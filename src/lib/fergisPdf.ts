// Genera el PDF del resumen quincenal de Fergis (se carga solo al pulsar el botón).
// Usa las fuentes estándar de jsPDF (Latin-1): evitar emojis y el signo "−" (U+2212).

export interface FergisPdfRow {
  date: string; // dd/mm/aaaa
  schedule: string; // "2:00 p. m. - 3:00 p. m."
  minutes: number;
  client: string;
  service: string;
  price: number;
  hours: number;
  hourlyRate: number;
  deduction: number;
  percent: number;
  commission: number;
  tip: number;
  forFergis: number;
  note?: string; // ej. "valor hora corregido (se ingresó S/ 4.12)"
}

export interface FergisPdfData {
  periodLabel: string;
  fileSuffix: string; // ej. "2026-11-16_2026-11-30"
  monthlySalary: number;
  monthlyHours: number;
  hourlyRate: number;
  defaultPercent: number;
  salaryQuincena: number;
  totalHours: number;
  totalDeduction: number;
  totalCommission: number;
  totalTips: number;
  tipsCount: number;
  totalPay: number;
  totalCharged: number;
  spaKeeps: number;
  rows: FergisPdfRow[];
  tipOnlyRows: { date: string; schedule: string; client: string; service: string; tip: number }[];
  pendingCount: number;
}

const money = (n: number) => `S/ ${n.toFixed(2)}`;
// "2:00 p. m." → "2:00 pm" para que el horario quepa en una línea
const shortTime = (t: string) => t.replace(/\s?a\.\s?m\./g, ' am').replace(/\s?p\.\s?m\./g, ' pm');
const signed = (n: number) => `${n >= 0 ? '+' : '-'} ${money(Math.abs(n))}`;

const BROWN: [number, number, number] = [111, 54, 18];
const GREY: [number, number, number] = [110, 100, 92];
const LIGHT: [number, number, number] = [246, 239, 230];

export async function downloadFergisPdf(d: FergisPdfData): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const M = 14;
  let y = 16;

  // Encabezado
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...BROWN);
  doc.text('Adranna Spa', M, y);
  doc.setFontSize(12);
  doc.text('Resumen de quincena - Fergis', M, y + 7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...GREY);
  doc.text(`Quincena: ${d.periodLabel}`, pageW - M, y, { align: 'right' });
  const now = new Date();
  doc.text(
    `Generado: ${now.toLocaleDateString('es-PE')} ${now.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}`,
    pageW - M,
    y + 5,
    { align: 'right' }
  );
  y += 13;
  doc.setDrawColor(...BROWN);
  doc.setLineWidth(0.4);
  doc.line(M, y, pageW - M, y);
  y += 5;

  // Resumen del pago
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    theme: 'plain',
    styles: { fontSize: 10, cellPadding: 2, textColor: [40, 30, 25] },
    columnStyles: { 0: { cellWidth: 70, fontStyle: 'bold' }, 2: { halign: 'right', fontStyle: 'bold' } },
    body: [
      ['Sueldo de la quincena', `${money(d.monthlySalary)} / 2`, money(d.salaryQuincena)],
      [
        'Descuento por horas en masajes',
        `${d.totalHours.toFixed(2)} h x ${money(d.hourlyRate)}`,
        `- ${money(d.totalDeduction)}`,
      ],
      [
        'Comisión por masajes',
        `${d.defaultPercent}% de lo cobrado (${money(d.totalCharged)})`,
        `+ ${money(d.totalCommission)}`,
      ],
      ['Propinas de clientes', `${d.tipsCount} ${d.tipsCount === 1 ? 'propina' : 'propinas'}`, `+ ${money(d.totalTips)}`],
    ],
    foot: [['TOTAL A PAGAR', '', money(d.totalPay)]],
    footStyles: { fillColor: LIGHT, textColor: BROWN, fontStyle: 'bold', fontSize: 12, halign: 'right' },
    didParseCell: (h) => {
      if (h.section === 'foot' && h.column.index === 0) h.cell.styles.halign = 'left';
    },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = (doc as any).lastAutoTable.finalY + 5;

  // Explicación del valor hora
  doc.setFillColor(...LIGHT);
  const explanation = [
    `Valor de la hora = sueldo mensual ${money(d.monthlySalary)} / ${d.monthlyHours} horas de trabajo al mes = ${money(d.hourlyRate)} por hora.`,
    'Fergis cobra su sueldo por estar en recepción. El tiempo que pasa dando masajes no está en recepción, por eso',
    `se descuenta por minuto trabajado (30 min = media hora). A cambio gana el ${d.defaultPercent}% del masaje y la propina completa.`,
  ];
  doc.roundedRect(M, y, pageW - 2 * M, 17, 2, 2, 'F');
  doc.setFontSize(8.5);
  doc.setTextColor(40, 30, 25);
  doc.setFont('helvetica', 'bold');
  doc.text(explanation[0], M + 3, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.text(explanation[1], M + 3, y + 10);
  doc.text(explanation[2], M + 3, y + 14);
  y += 22;

  // Detalle por cliente
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...BROWN);
  doc.text('Detalle de masajes', M, y);
  y += 2;

  const body: string[][] = d.rows.map((r) => [
    r.date,
    `${shortTime(r.schedule)}\n${r.minutes} min`,
    `${r.client}\n${r.service}`,
    money(r.price),
    `- ${money(r.deduction)}\n${r.hours.toFixed(2)} h x ${money(r.hourlyRate)}${r.note ? `\n${r.note}` : ''}`,
    `+ ${money(r.commission)}\n${r.percent}% de ${money(r.price)}`,
    r.tip > 0 ? `+ ${money(r.tip)}` : '-',
    signed(r.forFergis),
  ]);
  for (const t of d.tipOnlyRows) {
    body.push([t.date, shortTime(t.schedule), `${t.client}\n${t.service} (solo propina)`, '-', '-', '-', `+ ${money(t.tip)}`, `+ ${money(t.tip)}`]);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [['Fecha', 'Horario', 'Cliente / Servicio', 'Precio', 'Descuento', 'Comisión', 'Propina', 'Para Fergis']],
    body: body.length > 0 ? body : [['', '', 'Sin masajes completados en esta quincena', '', '', '', '', '']],
    foot: [
      [
        'Totales',
        '',
        `${d.rows.length} ${d.rows.length === 1 ? 'masaje' : 'masajes'}`,
        money(d.totalCharged),
        `- ${money(d.totalDeduction)}`,
        `+ ${money(d.totalCommission)}`,
        `+ ${money(d.totalTips)}`,
        signed(d.totalCommission - d.totalDeduction + d.totalTips),
      ],
    ],
    styles: { fontSize: 7.5, cellPadding: 1.6, valign: 'middle', textColor: [40, 30, 25] },
    headStyles: { fillColor: BROWN, textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: LIGHT, textColor: [40, 30, 25], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [252, 249, 245] },
    columnStyles: {
      0: { cellWidth: 17 },
      1: { cellWidth: 29 },
      3: { halign: 'right', cellWidth: 16 },
      4: { halign: 'right', cellWidth: 27 },
      5: { halign: 'right', cellWidth: 26 },
      6: { halign: 'right', cellWidth: 16 },
      7: { halign: 'right', cellWidth: 19, fontStyle: 'bold' },
    },
    didParseCell: (h) => {
      if (h.section === 'foot' && h.column.index >= 3) h.cell.styles.halign = 'right';
      if (h.section === 'body' && h.column.index === 4) h.cell.styles.textColor = [160, 40, 40];
      if (h.section === 'body' && h.column.index === 5) h.cell.styles.textColor = [20, 110, 80];
    },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = (doc as any).lastAutoTable.finalY + 4;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  if (d.pendingCount > 0) {
    doc.text(
      `${d.pendingCount} ${d.pendingCount === 1 ? 'masaje programado no está finalizado' : 'masajes programados no están finalizados'} y no se incluye${d.pendingCount === 1 ? '' : 'n'} en el pago.`,
      M,
      y
    );
    y += 5;
  }

  const ensureSpace = (needed: number) => {
    if (y + needed > doc.internal.pageSize.getHeight() - 12) {
      doc.addPage();
      y = 16;
    }
  };

  // Lo que gana el spa
  ensureSpace(20);
  doc.setFillColor(...LIGHT);
  doc.roundedRect(M, y, pageW - 2 * M, 14, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...BROWN);
  doc.text('Lo que gana el spa con los masajes de Fergis', M + 3, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(40, 30, 25);
  doc.text(
    `Cobrado ${money(d.totalCharged)} - comisión ${money(d.totalCommission)} + horas descontadas ${money(d.totalDeduction)}. Las propinas son 100% de Fergis.`,
    M + 3,
    y + 10.5
  );
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...BROWN);
  doc.text(money(d.spaKeeps), pageW - M - 3, y + 8.5, { align: 'right' });
  y += 30;

  // Firmas
  ensureSpace(20);
  doc.setDrawColor(...GREY);
  doc.setLineWidth(0.2);
  const sigW = 65;
  doc.line(M, y, M + sigW, y);
  doc.line(pageW - M - sigW, y, pageW - M, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  doc.text('Fergis', M + sigW / 2, y + 4.5, { align: 'center' });
  doc.text('Administración', pageW - M - sigW / 2, y + 4.5, { align: 'center' });

  doc.save(`Fergis_quincena_${d.fileSuffix}.pdf`);
}
