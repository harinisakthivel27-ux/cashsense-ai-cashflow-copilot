import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  type ChartConfiguration,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  type Plugin,
  PointElement,
  Tooltip,
} from 'chart.js';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { formatMoney } from '../../shared/money.ts';
import type { ForecastDay, ShortfallWindow } from '../../shared/types.ts';

Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip
);

const SKY_RAMP = [
  '#0369A1',
  '#0284C7',
  '#0EA5E9',
  '#38BDF8',
  '#7DD3FC',
  '#BAE6FD',
  '#475569',
  '#94A3B8',
];

export function SpendingDoughnutChart({
  data,
  currencySymbol,
  locale,
}: {
  data: Array<{ categoryName: string; total: number }>;
  currencySymbol: string;
  locale: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    chartRef.current?.destroy();

    const top = data.slice(0, 7);
    const otherTotal = data.slice(7).reduce((s, d) => s + d.total, 0);
    const slices = otherTotal > 0 ? [...top, { categoryName: 'Other', total: otherTotal }] : top;

    const config: ChartConfiguration<'doughnut'> = {
      type: 'doughnut',
      data: {
        labels: slices.map((s) => s.categoryName),
        datasets: [
          {
            data: slices.map((s) => s.total / 100),
            backgroundColor: slices.map((_, idx) => SKY_RAMP[idx % SKY_RAMP.length]),
            borderColor: '#FFFFFF',
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '66%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              boxWidth: 10,
              boxHeight: 10,
              padding: 12,
              color: '#334155',
              font: { family: 'DM Sans, sans-serif', size: 12 },
            },
          },
          tooltip: {
            callbacks: {
              label(ctx) {
                const raw = Number(ctx.raw ?? 0) * 100;
                return ` ${ctx.label}: ${formatMoney(raw, currencySymbol, locale)}`;
              },
            },
          },
        },
      },
    };

    chartRef.current = new Chart(canvas, config);
    return () => {
      chartRef.current?.destroy();
    };
  }, [data, currencySymbol, locale]);

  if (data.length === 0) {
    return (
      <div className="flex h-60 items-center justify-center text-sm text-[#64748B]">
        No outgoing expenses in the last 30 days.
      </div>
    );
  }

  const totalSpend = data.reduce((s, d) => s + d.total, 0);
  const topCat = data[0];

  return (
    <div>
      <div className="h-64 w-full">
        <canvas ref={canvasRef} aria-label="30-day spending breakdown chart" />
      </div>
      <p className="mt-3 text-xs text-[#64748B] tabular-nums">
        30-day total spend: <span className="font-medium text-[#0F172A]">{formatMoney(totalSpend, currencySymbol, locale)}</span>
        {topCat ? ` · Top category: ${topCat.categoryName} (${formatMoney(topCat.total, currencySymbol, locale)})` : ''}
      </p>
    </div>
  );
}

export function IncomeExpenseBarChart({
  data,
  currencySymbol,
  locale,
}: {
  data: Array<{ month: string; income: number; expense: number }>;
  currencySymbol: string;
  locale: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    chartRef.current?.destroy();

    const config: ChartConfiguration<'bar'> = {
      type: 'bar',
      data: {
        labels: data.map((d) => d.month),
        datasets: [
          {
            label: 'Income',
            data: data.map((d) => d.income / 100),
            backgroundColor: '#38BDF8',
            borderRadius: 6,
            maxBarThickness: 28,
          },
          {
            label: 'Expenses',
            data: data.map((d) => d.expense / 100),
            backgroundColor: '#0369A1',
            borderRadius: 6,
            maxBarThickness: 28,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              boxWidth: 10,
              boxHeight: 10,
              color: '#334155',
              font: { family: 'DM Sans, sans-serif', size: 12 },
            },
          },
          tooltip: {
            callbacks: {
              label(ctx) {
                const raw = Number(ctx.raw ?? 0) * 100;
                return ` ${ctx.dataset.label}: ${formatMoney(raw, currencySymbol, locale)}`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#64748B', font: { size: 11 } },
          },
          y: {
            grid: { color: '#F1F5F9' },
            ticks: {
              color: '#64748B',
              font: { size: 11 },
              callback(value) {
                return formatMoney(Number(value) * 100, currencySymbol, locale, { compact: true });
              },
            },
          },
        },
      },
    };

    chartRef.current = new Chart(canvas, config);
    return () => {
      chartRef.current?.destroy();
    };
  }, [data, currencySymbol, locale]);

  if (data.length === 0) {
    return (
      <div className="flex h-60 items-center justify-center text-sm text-[#64748B]">
        Add or import transactions to see monthly cash flow.
      </div>
    );
  }

  const latest = data[data.length - 1];
  return (
    <div>
      <div className="h-64 w-full">
        <canvas ref={canvasRef} aria-label="Monthly income versus expenses bar chart" />
      </div>
      <p className="mt-3 text-xs text-[#64748B] tabular-nums">
        Latest month ({latest.month}): Income{' '}
        <span className="font-medium text-[#059669]">{formatMoney(latest.income, currencySymbol, locale)}</span>
        {' · '}Expenses{' '}
        <span className="font-medium text-[#0F172A]">{formatMoney(latest.expense, currencySymbol, locale)}</span>
      </p>
    </div>
  );
}

export interface ForecastChartHandle {
  exportPng: () => void;
}

export const ForecastLineChart = forwardRef<
  ForecastChartHandle,
  {
    days: ForecastDay[];
    shortfalls: ShortfallWindow[];
    safetyBuffer: number;
    currencySymbol: string;
    locale: string;
    lowestBalance: number;
    lowestDate: string;
  }
>(function ForecastLineChart(
  { days, shortfalls, safetyBuffer, currencySymbol, locale, lowestBalance, lowestDate },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useImperativeHandle(ref, () => ({
    exportPng() {
      if (!chartRef.current) return;
      const url = chartRef.current.toBase64Image('image/png', 1);
      const link = document.createElement('a');
      link.download = `cashsense-forecast-${new Date().toISOString().slice(0, 10)}.png`;
      link.href = url;
      link.click();
    },
  }));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || days.length === 0) return;
    chartRef.current?.destroy();

    const labels = days.map((d) => d.date);
    const shortfallShadePlugin: Plugin<'line'> = {
      id: 'shortfallShading',
      beforeDatasetsDraw(chart) {
        const { ctx, chartArea, scales } = chart;
        if (!chartArea || !scales.x) return;
        ctx.save();
        ctx.fillStyle = 'rgba(220, 38, 38, 0.08)';
        for (const win of shortfalls) {
          const startIdx = labels.indexOf(win.startDate);
          const endIdx = labels.indexOf(win.endDate);
          if (startIdx === -1 || endIdx === -1) continue;
          const x1 = scales.x.getPixelForValue(startIdx);
          const x2 = scales.x.getPixelForValue(endIdx);
          const width = Math.max(8, x2 - x1);
          ctx.fillRect(x1, chartArea.top, width, chartArea.bottom - chartArea.top);
        }
        ctx.restore();
      },
    };

    const config: ChartConfiguration<'line'> = {
      type: 'line',
      data: {
        labels: days.map((d) => d.date.slice(5)),
        datasets: [
          {
            label: 'Projected Balance',
            data: days.map((d) => d.balance / 100),
            borderColor: '#38BDF8',
            backgroundColor: 'rgba(56, 189, 248, 0.12)',
            borderWidth: 2.5,
            fill: true,
            tension: 0.25,
            pointRadius: days.map((d) => (d.balance < safetyBuffer ? 3.5 : 0)),
            pointHoverRadius: 5,
            pointBackgroundColor: days.map((d) => (d.balance < safetyBuffer ? '#DC2626' : '#0284C7')),
          },
          {
            label: 'Safety Buffer',
            data: days.map(() => safetyBuffer / 100),
            borderColor: '#94A3B8',
            borderDash: [6, 5],
            borderWidth: 1.5,
            pointRadius: 0,
            fill: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              boxWidth: 12,
              color: '#334155',
              font: { family: 'DM Sans, sans-serif', size: 12 },
            },
          },
          tooltip: {
            callbacks: {
              title(items) {
                const idx = items[0]?.dataIndex ?? 0;
                return days[idx]?.date ?? '';
              },
              label(ctx) {
                const raw = Number(ctx.raw ?? 0) * 100;
                return ` ${ctx.dataset.label}: ${formatMoney(raw, currencySymbol, locale)}`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: 8, color: '#64748B', font: { size: 11 } },
          },
          y: {
            grid: { color: '#F1F5F9' },
            ticks: {
              color: '#64748B',
              font: { size: 11 },
              callback(value) {
                return formatMoney(Number(value) * 100, currencySymbol, locale, { compact: true });
              },
            },
          },
        },
      },
      plugins: [shortfallShadePlugin],
    };

    chartRef.current = new Chart(canvas, config);
    return () => {
      chartRef.current?.destroy();
    };
  }, [days, shortfalls, safetyBuffer, currencySymbol, locale]);

  return (
    <div>
      <div className="h-72 w-full">
        <canvas ref={canvasRef} aria-label="Cash flow forecast projection chart" />
      </div>
      <p className="mt-3 text-xs text-[#64748B] tabular-nums">
        Lowest projected balance:{' '}
        <span className={lowestBalance < safetyBuffer ? 'font-semibold text-[#DC2626]' : 'font-semibold text-[#0F172A]'}>
          {formatMoney(lowestBalance, currencySymbol, locale)}
        </span>{' '}
        on {lowestDate}
        {shortfalls.length > 0 ? ` · ${shortfalls.length} shortfall window(s) shaded in red` : ' · Above safety buffer throughout'}
      </p>
    </div>
  );
});
