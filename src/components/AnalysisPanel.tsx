import { useRef, useState, type FormEvent, type ChangeEvent } from 'react';
import type { Polygon } from 'geojson';
import proj4 from 'proj4';
import client from '../api/client';
import * as turf from '@turf/turf';

// ── proj4: register UTM Zone 30N (EPSG:32630) used by mining surveyors in Ghana ──
proj4.defs('EPSG:32630', '+proj=utm +zone=30 +datum=WGS84 +units=m +no_defs');

// ── GEE quota protection constants ──────────────────────────────────────────────
const SENTINEL2_MIN = '2015-07-01';               // Sentinel-2 launch date
const MAX_WINDOW_DAYS = 184;                       // ~6 months per period

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
export interface AnalysisParams {
  t1Start: string; t1End: string; t2Start: string; t2End: string;
  indexType: 'NDVI' | 'NDBI' | 'NDWI';
  analysisMode: 'DEGRADATION' | 'RECLAMATION';
}

interface AnalysisPanelProps {
  aoi: { geojson: Polygon; areaHa: number } | null;
  onJobCreated: (jobId: string, referenceCode: string, mode: 'DEGRADATION' | 'RECLAMATION', params: AnalysisParams) => void;
  onPreviewCoordinates?: (coords: number[][] | null) => void;
  disabled?: boolean;
}

interface CreateJobResponse { jobId: string; referenceCode: string; status: string; }
interface CoordRow { id: number; a: string; b: string; }  // a=lng or easting, b=lat or northing

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
const INDEX_OPTIONS = [
  { value: 'NDVI' as const, label: 'NDVI - Vegetation Health' },
  { value: 'NDBI' as const, label: 'NDBI - Built-up/Surface' },
  { value: 'NDWI' as const, label: 'NDWI - Water Bodies' },
];

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p className="mt-0.5 text-xs text-red-400">{msg}</p>;
}

const inputCls = (err?: string) =>
  `w-full bg-slate-700 border ${err ? 'border-red-500' : 'border-slate-600'} text-white text-sm rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-emerald-500 transition`;

function HelpIcon({ onClick, active }: { onClick: () => void; active: boolean }) {
  return (
    <button type="button" onClick={onClick}
      className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-xs font-bold transition flex-shrink-0 ${active ? 'bg-emerald-500 text-white' : 'bg-slate-600 text-slate-300 hover:bg-slate-500'}`}>
      ?
    </button>
  );
}

function InfoPopover({ show, title, children }: { show?: boolean; title: string; children: React.ReactNode }) {
  if (!show) return null;
  return (
    <div className="mt-2 mb-2 bg-slate-900 border border-emerald-700 rounded-lg p-3 text-xs text-slate-300 space-y-2">
      <p className="font-semibold text-emerald-400">{title}</p>
      {children}
    </div>
  );
}

/** Return days between two YYYY-MM-DD strings. Returns NaN if either is invalid. */
function daysBetween(a: string, b: string): number {
  const da = new Date(a).getTime();
  const db = new Date(b).getTime();
  if (isNaN(da) || isNaN(db)) return NaN;
  return Math.round(Math.abs(db - da) / 86_400_000);
}

let nextId = 1;
const mkRow = (): CoordRow => ({ id: nextId++, a: '', b: '' });

// ─────────────────────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────────────────────
export function AnalysisPanel({ aoi, onJobCreated, onPreviewCoordinates, disabled }: AnalysisPanelProps) {
  // form state
  const [t1Start, setT1Start] = useState('');
  const [t1End,   setT1End]   = useState('');
  const [t2Start, setT2Start] = useState('');
  const [t2End,   setT2End]   = useState('');
  const [indexType, setIndexType] = useState<'NDVI' | 'NDBI' | 'NDWI'>('NDVI');
  const [analysisMode, setAnalysisMode] = useState<'DEGRADATION' | 'RECLAMATION'>('DEGRADATION');
  const [notifyEmail, setNotifyEmail] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState('');

  // help popovers
  const [showDateHelp, setShowDateHelp] = useState(false);
  const [showModeHelp, setShowModeHelp] = useState(false);

  // coordinate panel
  const [showCoordInput, setShowCoordInput] = useState(false);
  const [coordMode, setCoordMode] = useState<'latlon' | 'utm'>('latlon');
  const [coordRows, setCoordRows] = useState<CoordRow[]>([mkRow(), mkRow(), mkRow()]);
  const [coordError, setCoordError] = useState('');
  const csvInputRef = useRef<HTMLInputElement>(null);

  // ── row helpers ────────────────────────────────────────────────────────────
  function updateRow(id: number, field: 'a' | 'b', value: string) {
    setCoordRows(rows => rows.map(r => r.id === id ? { ...r, [field]: value } : r));
  }
  function addRow() { setCoordRows(rows => [...rows, mkRow()]); }
  function removeRow(id: number) {
    setCoordRows(rows => rows.length > 3 ? rows.filter(r => r.id !== id) : rows);
  }

  // ── CSV import ─────────────────────────────────────────────────────────────
  function handleCSVImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = (ev.target?.result as string) ?? '';
      const lines = text.split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith('#'));
      const parsed: CoordRow[] = [];
      const bad: string[] = [];
      for (const line of lines) {
        const parts = line.trim().split(/[,\t ]+/).map(p => p.trim()).filter(Boolean);
        if (parts.length < 2) { bad.push(line); continue; }
        const a = parseFloat(parts[0]!);
        const b = parseFloat(parts[1]!);
        if (isNaN(a) || isNaN(b)) { bad.push(line); continue; }
        parsed.push({ id: nextId++, a: String(a), b: String(b) });
      }
      if (parsed.length === 0) { setCoordError('Could not parse any coordinates from the CSV.'); return; }
      setCoordError(bad.length > 0 ? `Imported ${parsed.length} points. Skipped ${bad.length} line(s).` : '');
      setCoordRows(parsed.length >= 3 ? parsed : [...parsed, ...Array(3 - parsed.length).fill(null).map(() => mkRow())]);
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  // ── preview ────────────────────────────────────────────────────────────────
  function handlePreviewCoords() {
    setCoordError('');
    const valid = coordRows.filter(r => r.a.trim() !== '' && r.b.trim() !== '');
    if (valid.length < 3) { setCoordError('Enter at least 3 complete coordinate pairs.'); return; }

    const pairs: number[][] = [];
    for (const r of valid) {
      const a = parseFloat(r.a);
      const b = parseFloat(r.b);
      if (isNaN(a) || isNaN(b)) {
        setCoordError(`Invalid number in row: "${r.a}", "${r.b}"`); return;
      }

      if (coordMode === 'utm') {
        // Convert UTM Zone 30N (Easting, Northing) → WGS84 [lng, lat]
        try {
          const [lng, lat] = proj4('EPSG:32630', 'WGS84', [a, b]);
          if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
            setCoordError(`UTM conversion out of range for Easting ${a}, Northing ${b}. Check values are in metres for Zone 30N.`); return;
          }
          pairs.push([lng, lat]);
        } catch {
          setCoordError(`UTM conversion failed for Easting ${a}, Northing ${b}.`); return;
        }
      } else {
        // Lat/Lon — first column is Longitude, second is Latitude
        if (a < -180 || a > 180 || b < -90 || b > 90) {
          setCoordError(`Out-of-range: Lng ${a}, Lat ${b}. Lng must be -180 to 180, Lat -90 to 90.`); return;
        }
        pairs.push([a, b]);
      }
    }

    const geojson: Polygon = { type: 'Polygon', coordinates: [[...pairs, pairs[0]!]] };
    const areaHa = turf.area(turf.feature(geojson)) / 10_000;
    if (areaHa < 0.5) { setCoordError(`Area too small (${areaHa.toFixed(3)} ha). Minimum is 0.5 ha.`); return; }

    onPreviewCoordinates?.(pairs);
    setShowCoordInput(false);
  }

  // ── date validation ────────────────────────────────────────────────────────
  function validate(): boolean {
    const e: Record<string, string> = {};

    if (!t1Start) e.t1Start = 'Required';
    if (!t1End)   e.t1End   = 'Required';
    if (!t2Start) e.t2Start = 'Required';
    if (!t2End)   e.t2End   = 'Required';

    // Sentinel-2 launch floor
    if (t1Start && t1Start < SENTINEL2_MIN) e.t1Start = `Min date is ${SENTINEL2_MIN} (Sentinel-2 launch)`;
    if (t1End   && t1End   < SENTINEL2_MIN) e.t1End   = `Min date is ${SENTINEL2_MIN}`;
    if (t2Start && t2Start < SENTINEL2_MIN) e.t2Start = `Min date is ${SENTINEL2_MIN}`;
    if (t2End   && t2End   < SENTINEL2_MIN) e.t2End   = `Min date is ${SENTINEL2_MIN}`;

    // Window ordering
    if (t1Start && t1End && t1Start > t1End)
      e.t1End = 'T1 end must be on or after T1 start';
    if (t2Start && t2End && t2Start > t2End)
      e.t2End = 'T2 end must be on or after T2 start';
    if (t1End && t2Start && t1End >= t2Start)
      e.t2Start = 'T2 must start after T1 ends (no overlap)';

    // 6-month window cap (GEE quota protection)
    const t1Span = daysBetween(t1Start, t1End);
    const t2Span = daysBetween(t2Start, t2End);
    if (!isNaN(t1Span) && t1Span > MAX_WINDOW_DAYS)
      e.t1End = `T1 window is ${t1Span} days. Max is ${MAX_WINDOW_DAYS} days (~6 months) to protect GEE quota.`;
    if (!isNaN(t2Span) && t2Span > MAX_WINDOW_DAYS)
      e.t2End = `T2 window is ${t2Span} days. Max is ${MAX_WINDOW_DAYS} days (~6 months) to protect GEE quota.`;

    setErrors(e);
    return Object.keys(e).length === 0;
  }

  // ── submit ─────────────────────────────────────────────────────────────────
  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setApiError('');
    if (!aoi || !validate()) return;
    setLoading(true);
    try {
      const { data } = await client.post<CreateJobResponse>('/api/jobs/analyze', {
        boundary: aoi.geojson, t1Start, t1End, t2Start, t2End, indexType, analysisMode,
        notifyEmail: notifyEmail.trim() || undefined,
      });
      onJobCreated(data.jobId, data.referenceCode, analysisMode, { t1Start, t1End, t2Start, t2End, indexType, analysisMode });
    } catch (err: unknown) {
      const msg = err && typeof err === 'object' && 'response' in err
        ? (err as { response?: { data?: { message?: string } } }).response?.data?.message : undefined;
      setApiError(typeof msg === 'string' ? msg : 'Submission failed. Please try again.');
    } finally { setLoading(false); }
  }

  const canSubmit = !!aoi && !loading && !disabled;

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5 p-4 h-full overflow-y-auto" noValidate>
      <h2 className="text-white font-semibold text-base">Analyze Area</h2>

      {!aoi && (
        <p className="text-slate-400 text-xs bg-slate-700/50 rounded p-2 border border-slate-600">
          Draw a polygon on the map to define your area of interest, or enter coordinates below.
        </p>
      )}

      {/* ── T1 ─────────────────────────────────────────────────────── */}
      <div>
        <div className="flex items-center gap-1.5 mb-1.5">
          <p className="text-slate-300 text-xs font-medium">T1 - Baseline period</p>
          <HelpIcon onClick={() => setShowDateHelp(!showDateHelp)} active={showDateHelp} />
        </div>
        {showDateHelp && (
          <InfoPopover show title="How the date periods work">
            <p><strong>T1 (Baseline)</strong> is your &ldquo;before&rdquo; snapshot. Pick a 2&ndash;3 month range when the area was in its original state.</p>
            <p><strong>T2 (Comparison)</strong> is your &ldquo;after&rdquo; snapshot. Pick a later range to detect change.</p>
            <p>The system pulls all Sentinel-2 images in each window, removes clouds, and creates a median composite.</p>
            <ul className="list-disc list-inside space-y-0.5 ml-1">
              <li><strong>Min date:</strong> 1 Jul 2015 (Sentinel-2 launch)</li>
              <li><strong>Max window:</strong> 6 months per period (GEE quota)</li>
              <li>T1 must end before T2 starts</li>
              <li>Use the same season for both to avoid seasonal bias</li>
            </ul>
          </InfoPopover>
        )}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-slate-400 text-xs">Start</label>
            <input type="date" value={t1Start} min={SENTINEL2_MIN} onChange={e => setT1Start(e.target.value)} className={inputCls(errors.t1Start)} />
            <FieldError msg={errors.t1Start} />
          </div>
          <div>
            <label className="text-slate-400 text-xs">End</label>
            <input type="date" value={t1End} min={SENTINEL2_MIN} onChange={e => setT1End(e.target.value)} className={inputCls(errors.t1End)} />
            <FieldError msg={errors.t1End} />
          </div>
        </div>
      </div>

      {/* ── T2 ─────────────────────────────────────────────────────── */}
      <div>
        <div className="flex items-center gap-1.5 mb-1.5">
          <p className="text-slate-300 text-xs font-medium">T2 - Comparison period</p>
          <span className="text-slate-500 text-[10px]">(must start after T1 ends)</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-slate-400 text-xs">Start</label>
            <input type="date" value={t2Start} min={SENTINEL2_MIN} onChange={e => setT2Start(e.target.value)} className={inputCls(errors.t2Start)} />
            <FieldError msg={errors.t2Start} />
          </div>
          <div>
            <label className="text-slate-400 text-xs">End</label>
            <input type="date" value={t2End} min={SENTINEL2_MIN} onChange={e => setT2End(e.target.value)} className={inputCls(errors.t2End)} />
            <FieldError msg={errors.t2End} />
          </div>
        </div>
      </div>

      {/* ── Index ───────────────────────────────────────────────────── */}
      <div>
        <label className="text-slate-300 text-xs font-medium block mb-1">Spectral Index</label>
        <select value={indexType} onChange={e => setIndexType(e.target.value as 'NDVI' | 'NDBI' | 'NDWI')}
          className="w-full bg-slate-700 border border-slate-600 text-white text-sm rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-emerald-500">
          {INDEX_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>

      {/* ── Mode ────────────────────────────────────────────────────── */}
      <div>
        <div className="flex items-center gap-1.5 mb-1.5">
          <p className="text-slate-300 text-xs font-medium">Analysis Mode</p>
          <HelpIcon onClick={() => setShowModeHelp(!showModeHelp)} active={showModeHelp} />
        </div>
        {showModeHelp && (
          <InfoPopover show title="Degradation vs Reclamation">
            <p><strong className="text-rose-400">Degradation</strong> detects vegetation <em>loss</em>. Flags pixels where NDVI dropped &gt; 0.35. Shows in <span className="text-rose-400">red</span>.</p>
            <p><strong className="text-emerald-400">Reclamation</strong> detects vegetation <em>recovery</em>. Flags pixels where NDVI increased &gt; 0.35. Shows in <span className="text-emerald-400">green</span>.</p>
          </InfoPopover>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={() => setAnalysisMode('DEGRADATION')}
            className={`flex-1 py-1.5 rounded text-sm font-medium transition ${analysisMode === 'DEGRADATION' ? 'bg-rose-600 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'}`}>
            Degradation
          </button>
          <button type="button" onClick={() => setAnalysisMode('RECLAMATION')}
            className={`flex-1 py-1.5 rounded text-sm font-medium transition ${analysisMode === 'RECLAMATION' ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'}`}>
            Reclamation
          </button>
        </div>
      </div>

      {/* ── Notifications ───────────────────────────────────────────── */}
      <div>
        <label className="text-slate-300 text-xs font-medium block mb-1">
          Notifications <span className="text-slate-500">(optional)</span>
        </label>
        <input type="email" value={notifyEmail} onChange={e => setNotifyEmail(e.target.value)}
          placeholder="your@email.com"
          className="w-full bg-slate-700 border border-slate-600 text-white text-sm rounded px-2 py-1.5 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500" />
      </div>

      {/* ── Coordinate input (supervisor) ───────────────────────────── */}
      <div>
        <button type="button" onClick={() => setShowCoordInput(!showCoordInput)}
          className="text-xs text-emerald-400 hover:text-emerald-300 transition flex items-center gap-1">
          <span>{showCoordInput ? '\u25BC' : '\u25B6'}</span>
          Enter coordinates (supervisor)
        </button>

        {showCoordInput && (
          <div className="mt-2 bg-slate-900 rounded-lg border border-slate-600 overflow-hidden">

            {/* Header: mode toggle + CSV import */}
            <div className="flex items-center justify-between px-3 py-2 bg-slate-800 border-b border-slate-700 gap-2">
              {/* CRS toggle */}
              <div className="flex rounded overflow-hidden border border-slate-600 text-[10px] font-medium">
                <button type="button"
                  onClick={() => { setCoordMode('latlon'); setCoordError(''); }}
                  className={`px-2 py-1 transition ${coordMode === 'latlon' ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-400 hover:bg-slate-600'}`}>
                  Lat / Lon
                </button>
                <button type="button"
                  onClick={() => { setCoordMode('utm'); setCoordError(''); }}
                  className={`px-2 py-1 transition ${coordMode === 'utm' ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-400 hover:bg-slate-600'}`}>
                  UTM 30N
                </button>
              </div>
              {/* CSV import */}
              <div className="flex items-center gap-2">
                <input ref={csvInputRef} type="file" accept=".csv,.txt" className="hidden" onChange={handleCSVImport} />
                <button type="button" onClick={() => csvInputRef.current?.click()}
                  className="text-[10px] text-slate-400 hover:text-emerald-400 border border-slate-600 hover:border-emerald-600 px-2 py-0.5 rounded transition">
                  Import CSV
                </button>
              </div>
            </div>

            {/* UTM info banner */}
            {coordMode === 'utm' && (
              <div className="px-3 py-1.5 bg-emerald-950/50 border-b border-emerald-900 text-[10px] text-emerald-400">
                UTM Zone 30N (EPSG:32630) — Enter Easting (m) and Northing (m). Auto-converts to WGS84.
              </div>
            )}

            {/* Column labels */}
            <div className="grid grid-cols-[1.5rem_1fr_1fr_1.5rem] gap-1 px-3 pt-2 pb-0.5">
              <span />
              <span className="text-slate-500 text-[10px] uppercase tracking-wider">
                {coordMode === 'utm' ? 'Easting (m)' : 'Longitude'}
              </span>
              <span className="text-slate-500 text-[10px] uppercase tracking-wider">
                {coordMode === 'utm' ? 'Northing (m)' : 'Latitude'}
              </span>
              <span />
            </div>

            {/* Rows */}
            <div className="px-3 pb-2 space-y-1.5 max-h-52 overflow-y-auto">
              {coordRows.map((row, idx) => (
                <div key={row.id} className="grid grid-cols-[1.5rem_1fr_1fr_1.5rem] gap-1 items-center">
                  <span className="text-slate-600 text-[10px] text-right pr-0.5 select-none">{idx + 1}</span>
                  <input type="number" step="any"
                    placeholder={coordMode === 'utm' ? '545000' : '-2.0'}
                    value={row.a} onChange={e => updateRow(row.id, 'a', e.target.value)}
                    className="bg-slate-700 border border-slate-600 text-white text-xs rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-emerald-500 w-full" />
                  <input type="number" step="any"
                    placeholder={coordMode === 'utm' ? '590000' : '5.3'}
                    value={row.b} onChange={e => updateRow(row.id, 'b', e.target.value)}
                    className="bg-slate-700 border border-slate-600 text-white text-xs rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-emerald-500 w-full" />
                  <button type="button" onClick={() => removeRow(row.id)} disabled={coordRows.length <= 3}
                    className="text-slate-600 hover:text-red-400 disabled:opacity-25 text-sm leading-none transition">&times;</button>
                </div>
              ))}
            </div>

            {/* Footer */}
            <div className="px-3 pb-3 space-y-2 border-t border-slate-700 pt-2">
              <button type="button" onClick={addRow}
                className="flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 transition">
                <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-700 text-white text-xs leading-none">+</span>
                Add point
              </button>
              {coordError && <p className="text-xs text-amber-400">{coordError}</p>}
              <button type="button" onClick={handlePreviewCoords}
                className="w-full py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded transition">
                Preview Area on Map
              </button>
              <p className="text-slate-600 text-[10px] leading-tight">
                {coordMode === 'utm'
                  ? 'CSV: one point per line, easting,northing in metres.'
                  : 'CSV: one point per line, lng,lat or lat,lng.'} Min 3 points.
              </p>
            </div>
          </div>
        )}
      </div>

      {apiError && (
        <p className="text-xs text-red-400 bg-red-950/40 border border-red-800 rounded p-2">{apiError}</p>
      )}

      <button type="submit" disabled={!canSubmit}
        className="mt-auto w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold rounded transition">
        {loading ? 'Submitting...' : 'Analyze Target'}
      </button>
    </form>
  );
}