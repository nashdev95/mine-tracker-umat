import { useEffect, useRef, useState } from 'react';
import type { Polygon } from 'geojson';
import { Link } from 'react-router-dom';
import { MapPanel } from '../components/MapPanel';
import { AnalysisPanel, type AnalysisParams } from '../components/AnalysisPanel';
import { LoadingState } from '../components/LoadingState';
import { ResultsPanel, type JobResults } from '../components/ResultsPanel';
import { SyncedMapView } from '../components/SyncedMapView';
import { useAuth } from '../contexts/AuthContext';
import client from '../api/client';

type WorkflowState = 'idle' | 'polling' | 'timeout' | 'results' | 'error';

interface AoiState {
  geojson: Polygon;
  areaHa: number;
}

interface JobResponse {
  jobStatus: string;
  results?: JobResults & { tileStale?: boolean };
  error?: string;
}

// Derive a sensible map center from an AOI polygon
function polygonCenter(poly: Polygon): [number, number] {
  const ring = poly.coordinates[0]!;
  const lats = ring.map(c => c[1]!);
  const lngs = ring.map(c => c[0]!);
  const lat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const lng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
  return [lat, lng];
}

export function MainLayout() {
  const auth = useAuth();

  // AOI state
  const [aoi, setAoi] = useState<AoiState | null>(null);
  const [previewPolygon, setPreviewPolygon] = useState<number[][] | null>(null);

  // Workflow state
  const [workflowState, setWorkflowState] = useState<WorkflowState>('idle');
  const [jobId,          setJobId]         = useState<string | null>(null);
  const [referenceCode,  setReferenceCode] = useState<string | null>(null);
  const [jobResults,     setJobResults]    = useState<JobResults | null>(null);
  const [analysisMode,   setAnalysisMode]  = useState<'DEGRADATION' | 'RECLAMATION'>('DEGRADATION');
  const [analysisParams, setAnalysisParams] = useState<AnalysisParams | null>(null);
  const [tileUrl,  setTileUrl]  = useState<string | null>(null);
  const [tileStale, setTileStale] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Compare mode (side-by-side) — only available when results exist
  const [compareMode, setCompareMode] = useState(false);

  const intervalRef  = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollStartRef = useRef<number | null>(null);
  const isPolling    = workflowState === 'polling' || workflowState === 'timeout';

  // ── Polling loop ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isPolling || !jobId) return;
    pollStartRef.current = Date.now();
    intervalRef.current = setInterval(async () => {
      const elapsed = Date.now() - (pollStartRef.current ?? Date.now());
      if (elapsed >= 120_000) {
        clearInterval(intervalRef.current ?? undefined);
        setWorkflowState('error');
        setErrorMessage('Analysis timed out. Please try again.');
        return;
      }
      if (elapsed >= 90_000 && workflowState === 'polling') setWorkflowState('timeout');
      try {
        const { data } = await client.get<JobResponse>(`/api/jobs/${jobId}`);
        if (data.jobStatus === 'COMPLETED' && data.results) {
          clearInterval(intervalRef.current ?? undefined);
          setJobResults(data.results);
          setTileUrl(data.results.tileUrl);
          setTileStale(data.results.tileStale ?? false);
          setWorkflowState('results');
        } else if (data.jobStatus === 'FAILED') {
          clearInterval(intervalRef.current ?? undefined);
          setErrorMessage(data.error ?? 'Analysis failed. Please try again.');
          setWorkflowState('error');
        }
      } catch { /* continue */ }
    }, 3_000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [jobId, isPolling]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Handlers ───────────────────────────────────────────────────────────────
  function handleJobCreated(id: string, refCode: string, mode: 'DEGRADATION' | 'RECLAMATION', params: AnalysisParams) {
    setJobId(id); setReferenceCode(refCode); setAnalysisMode(mode); setAnalysisParams(params);
    setWorkflowState('polling');
    setCompareMode(false);
  }

  function handleRetry() {
    if (intervalRef.current) clearInterval(intervalRef.current);
    setWorkflowState('idle');
    setJobId(null); setReferenceCode(null); setJobResults(null);
    setTileUrl(null); setTileStale(false); setErrorMessage(null); setAnalysisParams(null);
    setCompareMode(false);
  }

  function handleExportQGIS() {
    if (!jobResults || !referenceCode || !analysisParams) return;
    const formulas: Record<string, string> = {
      NDVI: 'NDVI = (B8 - B4) / (B8 + B4)',
      NDBI: 'NDBI = (B11 - B8) / (B11 + B8)',
      NDWI: 'NDWI = (B3 - B8) / (B3 + B8)',
    };
    const exportData = {
      referenceCode, geojson: aoi?.geojson, ...analysisParams,
      indexFormula: formulas[analysisParams.indexType],
      threshold: 0.35,
      hectaresChanged: jobResults.hectaresChanged,
      pixelCount: Math.round((jobResults.hectaresChanged * 10000) / 100),
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = `mft-export-${referenceCode}.json`; a.click();
    URL.revokeObjectURL(url);
  }

  const isResults = workflowState === 'results' && !!jobResults && !!tileUrl;

  // Map center derived from AOI (falls back to Tarkwa)
  const mapCenter: [number, number] = aoi ? polygonCenter(aoi.geojson) : [5.3, -2.0];

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full">

      {/* ── Navbar ─────────────────────────────────────────────────────────── */}
      <header className="h-14 flex-shrink-0 flex items-center justify-between px-4 bg-slate-900 border-b border-slate-700">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
          <span className="text-white font-semibold text-base tracking-tight">Mine Tracker</span>
        </div>

        <div className="flex items-center gap-3">
          {/* Compare toggle — only shown when results are ready */}
          {isResults && (
            <button
              onClick={() => setCompareMode(m => !m)}
              className={`text-sm px-3 py-1 rounded border transition font-medium ${
                compareMode
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'text-emerald-400 border-emerald-700 hover:border-emerald-500 hover:text-emerald-300'
              }`}
            >
              {compareMode ? 'Exit Compare' : 'Compare'}
            </button>
          )}

          <Link to="/history"
            className="text-sm text-emerald-400 hover:text-emerald-300 border border-emerald-700 px-3 py-1 rounded hover:border-emerald-500 transition">
            History
          </Link>
          <span className="text-slate-400 text-sm hidden sm:block">{auth.user?.email}</span>
          <button onClick={auth.logout}
            className="text-sm text-slate-400 hover:text-white border border-slate-600 px-3 py-1 rounded hover:border-slate-400 transition">
            Log out
          </button>
        </div>
      </header>

      {/* ── Body ───────────────────────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">

        {/* ── COMPARE MODE: two synced maps, no sidebar ────────────────────── */}
        {compareMode && isResults && aoi ? (
          <div className="flex-1 min-w-0">
            <SyncedMapView
              center={mapCenter}
              zoom={13}
              tileUrl={tileUrl!}
              t1TileUrl={jobResults?.t1TileUrl ?? ""}
              aoiGeojson={aoi.geojson}
              analysisMode={analysisMode}
            />
          </div>
        ) : (

          /* ── NORMAL MODE: map + sidebar ─────────────────────────────────── */
          <>
            <div className="flex-1 min-w-0">
              <MapPanel
                onAoiChange={setAoi}
                tileUrl={tileUrl ?? undefined}
                tileStale={tileStale}
                previewPolygon={previewPolygon}
              />
            </div>

            <aside className="w-80 flex-shrink-0 bg-slate-800 border-l border-slate-700 overflow-y-auto">

              {workflowState === 'idle' && (
                <AnalysisPanel aoi={aoi} onJobCreated={handleJobCreated} onPreviewCoordinates={setPreviewPolygon} />
              )}

              {(workflowState === 'polling' || workflowState === 'timeout') && referenceCode && (
                <LoadingState
                  referenceCode={referenceCode}
                  message={workflowState === 'timeout' ? 'Still processing... this is taking longer than usual.' : 'Analysis in progress...'}
                />
              )}

              {isResults && referenceCode && (
                <ResultsPanel
                  results={jobResults!}
                  analysisMode={analysisMode}
                  referenceCode={referenceCode}
                  onRetry={handleRetry}
                  onExportQGIS={handleExportQGIS}
                />
              )}

              {workflowState === 'error' && (
                <div className="flex flex-col items-center justify-center h-full p-6 text-center gap-4">
                  <p className="text-red-400 text-sm">{errorMessage ?? 'Something went wrong.'}</p>
                  {referenceCode && <p className="text-slate-500 text-xs font-mono">Ref: {referenceCode}</p>}
                  <button onClick={handleRetry}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-sm font-medium transition">
                    Try Again
                  </button>
                </div>
              )}
            </aside>
          </>
        )}
      </div>
    </div>
  );
}