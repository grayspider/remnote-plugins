import React from 'react';

export function Loading({ message, progress, error }: { message: string; progress?: number; error?: string }) {
  return (
    <div className="kg-loading">
      <div className="kg-loading-card">
        {!error && (
          <div className="kg-orbit">
            <b />
            <i />
            <i />
            <i />
          </div>
        )}
        <div className={error ? 'kg-error' : ''}>{error ?? message}</div>
        {progress !== undefined && !error && (
          <div className="kg-progress">
            <div style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}
