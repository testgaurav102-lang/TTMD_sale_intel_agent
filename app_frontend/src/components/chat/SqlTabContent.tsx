import React, { useState, useCallback, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel } from './CollapsiblePanel';
import { useSqlQuery } from '@/api/datasets/hooks';
import { useTranslation } from '@/i18n';
import { CopyToClipboardButton } from '@/components/ui-custom/copy-to-clipboard-button';
import { Play, Loader2, AlertCircle, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface SqlTabContentProps {
  initialSql?: string | null;
}

const PAGE_SIZE = 50;
const MAX_ROWS = 100000;

export const SqlTabContent: React.FC<SqlTabContentProps> = ({ initialSql }) => {
  const { t } = useTranslation();
  const [sql, setSql] = useState(initialSql || '');
  const [result, setResult] = useState<{
    data: Record<string, unknown>[];
    columns: string[];
    rowCount: number;
    executionTimeMs: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const totalPages = result ? Math.ceil(result.data.length / PAGE_SIZE) : 0;
  const displayData = result ? result.data.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : [];

  const { mutate: runQuery, isPending: isRunning } = useSqlQuery();

  useEffect(() => {
    setPage(1);
    if (initialSql) {
      setSql(initialSql);
      runQuery(
        { query: initialSql, maxRows: MAX_ROWS },
        {
          onSuccess: response => {
            if (response.success && response.data) {
              setResult({
                data: response.data,
                columns: response.columns || [],
                rowCount: response.row_count,
                executionTimeMs: response.execution_time_ms || 0,
              });
            } else {
              setError(response.error || 'Query returned no results');
            }
          },
          onError: err => {
            setError(err instanceof Error ? err.message : 'Query execution failed');
          },
        }
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSql]);

  const handleRun = useCallback(() => {
    const trimmed = sql.trim();
    if (!trimmed) return;

    setError(null);
    setResult(null);
    setPage(1);

    runQuery(
      { query: trimmed, maxRows: MAX_ROWS },
      {
        onSuccess: response => {
          if (response.success && response.data) {
            setResult({
              data: response.data,
              columns: response.columns || [],
              rowCount: response.row_count,
              executionTimeMs: response.execution_time_ms || 0,
            });
          } else {
            setError(response.error || 'Query returned no results');
          }
        },
        onError: err => {
          setError(err instanceof Error ? err.message : 'Query execution failed');
        },
      }
    );
  }, [sql, runQuery]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRun();
      }
    },
    [handleRun]
  );

  const hasSql = !!sql.trim();

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {isRunning && (
        <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {t('Executing query...')}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 text-green-500" />
            <span>
              {result.rowCount} rows in {result.executionTimeMs}ms
            </span>
          </div>
          <div className="max-h-[400px] overflow-auto rounded-md border">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  {result.columns.map(col => (
                    <TableHead key={col} className="font-semibold whitespace-nowrap">
                      {col}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayData.map((row, ri) => (
                  <TableRow key={ri}>
                    {result.columns.map(col => (
                      <TableCell key={col} className="max-w-[300px] truncate">
                        {row[col] != null ? String(row[col]) : ''}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {result.data.length > PAGE_SIZE
                ? `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, result.data.length)} of ${result.data.length}`
                : `${result.data.length} rows`}
            </span>
            {totalPages > 1 && (
              <div className="flex items-center gap-1">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page <= 1}
                >
                  <ChevronLeft className="mr-1 size-4" />
                  Previous
                </Button>
                <span className="px-2 tabular-nums">
                  {page} / {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                >
                  Next
                  <ChevronRight className="ml-1 size-4" />
                </Button>
              </div>
            )}
          </div>
        </>
      )}

      <CollapsiblePanel header={t('SQL Query')}>
        <div className="flex flex-col gap-2">
          <textarea
            value={sql}
            onChange={e => setSql(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder='SELECT * FROM "dataset_name" LIMIT 100'
            className="min-h-[120px] w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-sm focus:ring-2 focus:ring-ring focus:outline-none"
            spellCheck={false}
          />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={handleRun} disabled={!hasSql || isRunning}>
                {isRunning ? (
                  <Loader2 className="mr-1 size-4 animate-spin" />
                ) : (
                  <Play className="mr-1 size-4" />
                )}
                {isRunning ? t('Running...') : t('Run Query')}
              </Button>
              <CopyToClipboardButton content={sql} label={t('Copy SQL')} />
            </div>
            <span className="text-xs text-muted-foreground">Cmd+Enter</span>
          </div>
        </div>
      </CollapsiblePanel>
    </div>
  );
};
