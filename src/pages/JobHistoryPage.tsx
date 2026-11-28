import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import client from '../api/client';

interface JobSummary {
  _id: string;
  referenceCode: string;
  createdAt: string;
  jobStatus: string;
  analysisMode: string;
  parameters: {
    indexType: string;
  };
  results?: {
    hectaresChanged: number;
  };
}

interface JobsResponse {
  jobs: JobSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export function JobHistoryPage() {
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [indexFilter, setIndexFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function fetchJobs(p: number) {
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string> = { page: String(p), pageSize: '10' };
      if (indexFilter) params.indexType = indexFilter;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;
      const { data } = await client.get<JobsResponse>('/api/jobs', { params });
      setJobs(data.jobs);
      setTotal(data.total);
    } catch {
      setError('Failed to load history. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchJobs(1); setPage(1); }, [indexFilter, dateFrom, dateTo]); // eslint-disable-line react-hooks/exhaustive-deps

  const pageCount = Math.ceil(total / 10);

  return (
    <div className="min-h-full bg-slate-900 text-white p-6">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-xl font-semibold">Analysis History</h1>
          <Link to="/" className="text-sm text-emerald-400 hover:text-emerald-300 transition">
            Back to Dashboard
          </Link>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap gap-3 mb-5 bg-slate-800 rounded-lg p-4 border border-slate-700">
          <div>
            <label className="text-slate-400 text-xs block mb-1">Index</label>
            <select value={indexFilter} onChange={(e) => setIndexFilter(e.target.value)}
              className="bg-slate-700 border border-slate-600 text-white text-sm rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-emerald-500">
              <option value="">All</option>
              <option value="NDVI">NDVI</option>
              <option value="NDBI">NDBI</option>
              <option value="NDWI">NDWI</option>
            </select>
          </div>
          <div>
            <label className="text-slate-400 text-xs block mb-1">From</label>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)}
              className="bg-slate-700 border border-slate-600 text-white text-sm rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-emerald-500" />
          </div>
          <div>
            <label className="text-slate-400 text-xs block mb-1">To</label>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)}
              className="bg-slate-700 border border-slate-600 text-white text-sm rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-emerald-500" />
          </div>
        </div>

        {/* Table */}
        {loading && <p className="text-slate-400 text-sm">Loading...</p>}
        {error && <p className="text-red-400 text-sm">{error}</p>}
        {!loading && !error && (
          <>
            <div className="overflow-x-auto rounded-lg border border-slate-700">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-800 text-slate-400 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Index</th>
                    <th className="px-4 py-3">Mode</th>
                    <th className="px-4 py-3">Hectares</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700">
                  {jobs.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">No analyses found.</td></tr>
                  )}
                  {jobs.map((job) => (
                    <tr key={job._id} className="bg-slate-900 hover:bg-slate-800 transition">
                      <td className="px-4 py-3 font-mono text-emerald-400 text-xs">{job.referenceCode}</td>
                      <td className="px-4 py-3 text-slate-300">{new Date(job.createdAt).toLocaleDateString()}</td>
                      <td className="px-4 py-3 text-slate-300">{job.parameters.indexType}</td>
                      <td className="px-4 py-3 text-slate-300 capitalize">{job.analysisMode.toLowerCase()}</td>
                      <td className="px-4 py-3 text-slate-300">
                        {job.results?.hectaresChanged != null ? job.results.hectaresChanged.toFixed(2) : '--'}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                          job.jobStatus === 'COMPLETED' ? 'bg-emerald-800 text-emerald-200' :
                          job.jobStatus === 'FAILED' ? 'bg-rose-800 text-rose-200' :
                          'bg-slate-700 text-slate-300'}`}>
                          {job.jobStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Link to={`/lookup/${job.referenceCode}`}
                          className="text-emerald-400 hover:text-emerald-300 text-xs transition">
                          View
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {pageCount > 1 && (
              <div className="flex items-center gap-2 mt-4 justify-end">
                <button disabled={page <= 1} onClick={() => { setPage(p => { const n = p - 1; fetchJobs(n); return n; }); }}
                  className="px-3 py-1 text-sm bg-slate-700 text-slate-300 rounded disabled:opacity-40 hover:bg-slate-600 transition">
                  Prev
                </button>
                <span className="text-slate-400 text-sm">{page} / {pageCount}</span>
                <button disabled={page >= pageCount} onClick={() => { setPage(p => { const n = p + 1; fetchJobs(n); return n; }); }}
                  className="px-3 py-1 text-sm bg-slate-700 text-slate-300 rounded disabled:opacity-40 hover:bg-slate-600 transition">
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}