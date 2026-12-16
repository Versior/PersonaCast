import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('PersonaCast 页面渲染失败。', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <main
        role="alert"
        style={{
          alignItems: 'center',
          background: '#090d17',
          boxSizing: 'border-box',
          color: '#e9eef8',
          display: 'flex',
          fontFamily: 'Inter, system-ui, sans-serif',
          justifyContent: 'center',
          minHeight: '100vh',
          padding: 24,
          width: '100%',
        }}
      >
        <section
          style={{
            background: '#111827',
            border: '1px solid #273449',
            borderRadius: 16,
            boxShadow: '0 24px 80px rgba(0, 0, 0, 0.38)',
            maxWidth: 520,
            padding: '32px 36px',
            width: '100%',
          }}
        >
          <h1 style={{ fontSize: 22, margin: '0 0 12px' }}>页面遇到问题</h1>
          <p
            style={{
              color: '#aebbd0',
              lineHeight: 1.65,
              margin: '0 0 24px',
              overflowWrap: 'anywhere',
              whiteSpace: 'pre-wrap',
            }}
          >
            {error.message || '页面渲染发生异常。'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              background: '#6d8cff',
              border: 0,
              borderRadius: 9,
              color: '#08101f',
              cursor: 'pointer',
              font: 'inherit',
              fontWeight: 650,
              padding: '11px 16px',
            }}
          >
            重新加载页面
          </button>
        </section>
      </main>
    );
  }
}

export default ErrorBoundary;
