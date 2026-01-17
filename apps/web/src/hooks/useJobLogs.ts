import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../lib/auth';

export interface JobLog {
  id: string;
  level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
  message: string;
  createdAt: string;
}

export interface JobStatus {
  status: string;
  error?: string;
}

interface UseJobLogsResult {
  logs: JobLog[];
  status: JobStatus | null;
  isConnected: boolean;
  isComplete: boolean;
  error: string | null;
}

/**
 * Hook to subscribe to real-time job logs via SSE
 */
export function useJobLogs(jobId: string | null): UseJobLogsResult {
  const { token } = useAuth();
  const [logs, setLogs] = useState<JobLog[]>([]);
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!jobId || !token) {
      return;
    }

    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
    const url = `${apiUrl}/api/events/jobs/${jobId}/logs`;

    // EventSource doesn't support custom headers, so we need to use fetch
    // with a ReadableStream for SSE with auth
    const controller = new AbortController();

    const connect = async () => {
      try {
        const response = await fetch(url, {
          headers: {
            'Authorization': `Bearer ${token}`,
            'Accept': 'text/event-stream',
          },
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Failed to connect: ${response.status}`);
        }

        if (!response.body) {
          throw new Error('No response body');
        }

        setIsConnected(true);
        setError(null);

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();

          if (done) {
            break;
          }

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          let eventType = '';
          let eventData = '';

          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventType = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              eventData = line.slice(5).trim();
            } else if (line === '' && eventType && eventData) {
              // Process event
              try {
                const data = JSON.parse(eventData);

                switch (eventType) {
                  case 'connected':
                    console.log('SSE connected to job:', data.jobId);
                    break;
                  case 'log':
                    setLogs((prev) => [...prev, data as JobLog]);
                    break;
                  case 'status':
                    setStatus(data as JobStatus);
                    break;
                  case 'complete':
                    setStatus(data as JobStatus);
                    setIsComplete(true);
                    break;
                }
              } catch (e) {
                console.error('Failed to parse SSE event:', e);
              }

              eventType = '';
              eventData = '';
            }
          }
        }
      } catch (err) {
        if (err instanceof Error && err.name !== 'AbortError') {
          setError(err.message);
          setIsConnected(false);
        }
      }
    };

    connect();

    return () => {
      controller.abort();
      setIsConnected(false);
    };
  }, [jobId, token]);

  return { logs, status, isConnected, isComplete, error };
}
