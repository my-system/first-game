import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Terjadi kesalahan aplikasi.' };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Aetheria ErrorBoundary caught:', error, info);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 bg-[#0b1220] text-[#f5f3ef] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#111b30] border border-[#d4af72]/40 rounded-xl p-6 text-center space-y-4">
            <h1 className="font-display text-xl font-bold text-white">Terjadi Gangguan Sistem</h1>
            <p className="text-xs text-[#9fb2cc] break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-[#d4af72] text-[#0b1220] font-semibold text-sm cursor-pointer"
            >
              Muat Ulang Permainan
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
