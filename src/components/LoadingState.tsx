interface LoadingStateProps {
  referenceCode: string;
  message?: string;
}

export function LoadingState({
  referenceCode,
  message = 'Analysis in progress...',
}: LoadingStateProps) {
  return (
    <div className="flex flex-col items-center justify-center h-full p-8 text-center">
      <svg
        className="animate-spin h-12 w-12 text-emerald-500 mb-5"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        aria-label="Loading"
      >
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
      </svg>
      <p className="text-white font-semibold text-lg mb-3">{message}</p>
      <div className="bg-slate-700 rounded-lg px-4 py-3 mb-4 w-full max-w-xs">
        <p className="text-slate-400 text-xs uppercase tracking-wider mb-1">Reference code</p>
        <p className="text-emerald-400 font-mono text-base font-semibold tracking-wider">{referenceCode}</p>
      </div>
      <p className="text-slate-500 text-xs leading-relaxed max-w-xs">
        You can close this tab and look up your results later using the reference code above.
      </p>
    </div>
  );
}