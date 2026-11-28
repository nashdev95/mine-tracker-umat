import { getDescriptor, getFootballFields, getTrendArrow } from '../utils/summaryUtils';

export interface JobResults {
  hectaresChanged: number;
  acresChanged: number;
  percentageChange: number;
  aoiTotalHectares: number;
  ndviT1Mean: number;
  ndviT2Mean: number;
  tileUrl: string;
  t1TileUrl?: string;   // Sentinel-2 T1 true-colour tile (optional — may be empty if generation failed)
  summary: string;
}

interface ResultsPanelProps {
  results: JobResults;
  analysisMode: 'DEGRADATION' | 'RECLAMATION';
  referenceCode: string;
  onRetry: () => void;
  onExportQGIS: () => void;
}

const DESCRIPTOR_COLOR: Record<string, string> = {
  'minimal change': 'bg-slate-600 text-slate-200',
  'moderate change': 'bg-amber-700 text-amber-100',
  'significant change': 'bg-rose-700 text-rose-100',
};

function TrendArrow({ direction }: { direction: 'up' | 'down' | 'flat' }) {
  if (direction === 'up') return <span className="text-emerald-400 text-xl font-bold">(+)</span>;
  if (direction === 'down') return <span className="text-rose-400 text-xl font-bold">(-)</span>;
  return <span className="text-slate-400 text-xl font-bold">(=)</span>;
}

export function ResultsPanel({
  results,
  analysisMode,
  referenceCode,
  onRetry,
  onExportQGIS,
}: ResultsPanelProps) {
  const isDeg = analysisMode === 'DEGRADATION';
  const verb = isDeg ? 'lost' : 'restored';
  const descriptor = getDescriptor(results.percentageChange);
  const arrowDir = getTrendArrow(results.ndviT1Mean, results.ndviT2Mean);
  const footballFields = getFootballFields(results.hectaresChanged);

  return (
    <div className="flex flex-col gap-4 p-4 overflow-y-auto h-full">
      <h2 className="text-white font-semibold text-base">Results</h2>

      {/* Stat cards */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: 'Hectares', value: results.hectaresChanged.toFixed(2) },
          { label: 'Acres', value: results.acresChanged.toFixed(2) },
          { label: 'Change', value: `${results.percentageChange.toFixed(1)}%` },
        ].map((s) => (
          <div key={s.label} className="bg-slate-700 rounded p-2 text-center">
            <p className="text-emerald-400 font-bold text-sm">{s.value}</p>
            <p className="text-slate-400 text-xs mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Index trend */}
      <div className="bg-slate-700 rounded p-3 flex items-center justify-between text-sm">
        <div className="text-center">
          <p className="text-slate-400 text-xs">T1 Mean</p>
          <p className="text-white font-mono">{results.ndviT1Mean.toFixed(2)}</p>
        </div>
        <TrendArrow direction={arrowDir} />
        <div className="text-center">
          <p className="text-slate-400 text-xs">T2 Mean</p>
          <p className="text-white font-mono">{results.ndviT2Mean.toFixed(2)}</p>
        </div>
      </div>

      {/* Descriptor badge */}
      <div>
        <span className={`inline-block text-xs font-medium px-2.5 py-1 rounded-full ${DESCRIPTOR_COLOR[descriptor] ?? 'bg-slate-600 text-slate-200'}`}>
          {descriptor}
        </span>
      </div>

      {/* Football fields */}
      <p className="text-slate-300 text-sm">
        ~{' '}
        <span className="font-semibold text-white">{footballFields}</span>
        {' '}football field{footballFields !== 1 ? 's' : ''} of vegetation {verb}
      </p>

      {/* Summary */}
      <div className="bg-slate-700 rounded p-3">
        <p className="text-slate-300 text-xs leading-relaxed">{results.summary}</p>
      </div>

      {/* Map legend */}
      <div className="flex items-center gap-3 text-xs text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-3 rounded-sm bg-red-500"></span>Degradation
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-3 rounded-sm bg-emerald-500"></span>Reclamation
        </span>
        <span className="text-emerald-400 font-medium">(active)</span>
      </div>

      {/* Reference code */}
      <p className="text-slate-500 text-xs font-mono">Ref: {referenceCode}</p>

      {/* Buttons */}
      <div className="flex flex-col gap-2 mt-auto">
        <button
          onClick={onExportQGIS}
          className="w-full py-2 border border-slate-500 text-slate-300 rounded text-sm hover:bg-slate-700 transition">
          Export for QGIS
        </button>
        <button
          onClick={onRetry}
          className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-sm font-medium transition">
          New Analysis
        </button>
      </div>
    </div>
  );
}