import { useRef, useEffect } from 'react';
import { useJobLogs, JobLog } from '../hooks/useJobLogs';

interface JobLogsProps {
  jobId: string;
  autoScroll?: boolean;
}

const levelColors: Record<string, string> = {
  DEBUG: 'text-gray-500',
  INFO: 'text-blue-600',
  WARN: 'text-yellow-600',
  ERROR: 'text-red-600',
};

const levelBgColors: Record<string, string> = {
  DEBUG: 'bg-gray-100',
  INFO: 'bg-blue-50',
  WARN: 'bg-yellow-50',
  ERROR: 'bg-red-50',
};

function LogEntry({ log }: { log: JobLog }) {
  const time = new Date(log.createdAt).toLocaleTimeString();

  return (
    <div className={`px-3 py-1.5 font-mono text-sm ${levelBgColors[log.level] || 'bg-gray-50'}`}>
      <span className="text-gray-400 mr-2">{time}</span>
      <span className={`font-semibold mr-2 ${levelColors[log.level] || 'text-gray-600'}`}>
        [{log.level}]
      </span>
      <span className="text-gray-800">{log.message}</span>
    </div>
  );
}

export function JobLogs({ jobId, autoScroll = true }: JobLogsProps) {
  const { logs, status, isConnected, isComplete, error } = useJobLogs(jobId);
  const containerRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new logs arrive
  useEffect(() => {
    if (autoScroll && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  return (
    <div className="border rounded-lg overflow-hidden bg-white">
      {/* Header */}
      <div className="px-4 py-2 bg-gray-50 border-b flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="font-medium text-gray-700">Job Logs</span>
          {status && (
            <span
              className={`px-2 py-0.5 rounded text-xs font-medium ${
                status.status === 'COMPLETED'
                  ? 'bg-green-100 text-green-700'
                  : status.status === 'FAILED'
                  ? 'bg-red-100 text-red-700'
                  : status.status === 'RUNNING'
                  ? 'bg-blue-100 text-blue-700'
                  : 'bg-gray-100 text-gray-700'
              }`}
            >
              {status.status}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-sm">
          {isConnected && !isComplete && (
            <span className="flex items-center gap-1 text-green-600">
              <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
              Live
            </span>
          )}
          {isComplete && <span className="text-gray-500">Completed</span>}
          {error && <span className="text-red-500">{error}</span>}
        </div>
      </div>

      {/* Logs */}
      <div
        ref={containerRef}
        className="h-96 overflow-y-auto divide-y divide-gray-100"
      >
        {logs.length === 0 ? (
          <div className="p-4 text-center text-gray-500">
            {isConnected ? 'Waiting for logs...' : 'Connecting...'}
          </div>
        ) : (
          logs.map((log) => <LogEntry key={log.id} log={log} />)
        )}
      </div>

      {/* Error message */}
      {status?.error && (
        <div className="px-4 py-2 bg-red-50 border-t text-red-700 text-sm">
          Error: {status.error}
        </div>
      )}
    </div>
  );
}
