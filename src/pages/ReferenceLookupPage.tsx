import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { ResultsPanel, type JobResults } from '../components/ResultsPanel';

interface LookupResponse {
  referenceCode: string;
  jobStatus: string;
  analysisMode?: string;
  results?: JobResults;
  error?: string;
  tileStale?: boolean;
}

export function ReferenceLookupPage() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<LookupResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [lookupInput, setLookupInput] = useState('');
  const baseUrl = import.meta.env.VITE_GATEWAY_URL as string;

  async function fetchLookup(refCode: string) {
    setLoading(true);
    setNotFound(false);
    try {
      const res = await axios.get<LookupResponse>(`${baseUrl}/api/lookup/${refCode}`);
      setData(res.data);
    } catch (err: unknown) {
      if (
        err &&
        typeof err === 'object' &&
        'response' in err &&
        (err as { response?: { status?: number } }).response?.status === 404
      ) {
        setNotFound(true);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (code) fetchLookup(code);
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll if still processing
  useEffect(() => {
    if (!data || data.jobStatus === 'COMPLETED' || data.jobStatus === 'FAILED') return;
    const id = setInterval(async () => {
      if (!code) return;
      try {
        const res = await axios.get<LookupResponse>(`${baseUrl}/api/lookup/${code}`);
        setData(res.data);
      } catch { /* continue */ }
    }, 3000);
    return () => clearInterval(id);
  }, [data, code, baseUrl]);

  function handleLookupSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = lookupInput.trim().toUpperCase();
    if (trimmed) navigate(`/lookup/${trimmed}`);
  }

  if (loading) {
    return (
      <div className="min-h-full bg-slate-900 flex items-center justify-center text-slate-400">
        Loading...
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="min-h-full bg-slate-900 flex flex-col items-center justify-center gap-6 p-8">
        <p className="text-slate-400 text-lg">Result not found.</p>
        <p className="text-slate-500 text-sm">The reference code <span className="font-mono text-slate-300">{code}</span> does not exist.</p>
        <form onSubmit={handleLookupSubmit} className="flex gap-2">
          <input type="text" value={lookupInput} onChange={(e) => setLookupInput(e.target.value)}
            placeholder="Try another code..." className="bg-slate-700 border border-slate-600 text-white text-sm rounded px-3 py-2 focus:outline-none focus:ring-1 focus:ring-emerald-500" />
          <button type="submit" className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-sm transition">Look Up</button>
        </form>
        <Link to="/" className="text-emerald-400 hover:text-emerald-300 text-sm transition">Go to Dashboard</Link>
      </div>
    );
  }

  if (!data) return null;

  const isPending = data.jobStatus === 'PENDING' || data.jobStatus === 'PROCESSING';
  const isFailed = data.jobStatus === 'FAILED';

  return (
    <div className="min-h-full bg-slate-900 text-white">
      {/* Navbar */}
      <header className="h-14 flex items-center justify-between px-6 bg-slate-900 border-b border-slate-700">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
          <span className="font-semibold text-base">Mine Tracker</span>
        </div>
        <Link to="/" className="text-sm text-slate-400 hover:text-white transition">Dashboard</Link>
      </header>

      <div className="max-w-2xl mx-auto p-6">
        <p className="text-slate-400 text-sm mb-6 font-mono">
          Reference: <span className="text-emerald-400">{data.referenceCode ?? code}</span>
        </p>

        {isPending && (
          <div className="text-center py-12">
            <svg className="animate-spin h-10 w-10 text-emerald-500 mx-auto mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
            </svg>
            <p className="text-slate-300">Analysis in progress... checking every 3 seconds.</p>
          </div>
        )}

        {isFailed && (
          <div className="bg-red-950/40 border border-red-800 rounded-lg p-4 text-red-400">
            Analysis failed. {data.error ?? ''}
          </div>
        )}

        {data.jobStatus === 'COMPLETED' && data.results && (
          <div className="bg-slate-800 rounded-xl border border-slate-700 overflow-hidden">
            <ResultsPanel
              results={data.results}
              analysisMode={(data.analysisMode ?? 'DEGRADATION') as 'DEGRADATION' | 'RECLAMATION'}
              referenceCode={data.referenceCode ?? code ?? ''}
              onRetry={() => navigate('/')}
              onExportQGIS={() => {/* export not available on public lookup */}}
            />
          </div>
        )}

        {/* Lookup another */}
        <div className="mt-8 pt-6 border-t border-slate-700">
          <p className="text-slate-500 text-sm mb-3">Look up another result:</p>
          <form onSubmit={handleLookupSubmit} className="flex gap-2">
            <input type="text" value={lookupInput} onChange={(e) => setLookupInput(e.target.value)}
              placeholder="MFT-XXXXXX"
              className="flex-1 bg-slate-700 border border-slate-600 text-white text-sm rounded px-3 py-2 focus:outline-none focus:ring-1 focus:ring-emerald-500" />
            <button type="submit" className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-sm transition">
              Look Up
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}