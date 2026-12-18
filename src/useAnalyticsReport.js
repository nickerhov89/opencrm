import {useEffect, useState} from 'react';
import {appPath} from './app-base.js';

export function useAnalyticsReport(path, revision) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    setResult(null);
    if (!path) return;
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(appPath(path), {signal: controller.signal});
        const report = await response.json().catch(() => null);
        if (!response.ok || !report) throw new Error(report?.error || 'Не удалось загрузить отчёт');
        if (!controller.signal.aborted) setResult({path, revision, report});
      } catch (error) {
        if (!controller.signal.aborted) setResult({path, revision, error: error.message});
      }
    }

    void load();
    return () => controller.abort();
  }, [path, revision]);

  const current = path && result?.path === path && result.revision === revision ? result : null;
  return {report: current?.report, error: current?.error, loading: !!path && !current};
}
