import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Something went wrong while loading Kollur Kart.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Kollur Kart render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen flex flex-col items-center justify-center px-6 text-center gap-4"
          style={{ backgroundColor: 'var(--kk-canvas)', color: 'var(--kk-ink)' }}
        >
          <div
            className="max-w-sm w-full p-6 rounded-3xl space-y-3"
            style={{
              backgroundColor: 'var(--kk-surface)',
              border: '1px solid var(--kk-border)',
              boxShadow: 'var(--kk-shadow)',
            }}
          >
            <h1 className="text-lg font-bold">Kollur Kart</h1>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--kk-ink-muted)' }}>
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="kk-morph-btn w-full py-3 text-sm font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--kk-primary)',
                color: 'var(--kk-primary-contrast)',
              }}
            >
              Retry
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
